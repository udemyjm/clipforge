import { Client, handle_file } from "@gradio/client";
import { ProviderError, QuotaExceededError } from "./errors";
import type { VideoProvider } from "./types";
import { ASPECTS, DEFAULT_ASPECT, MAX_DURATION_S, type Aspect } from "../formats";
import { toEnglishScene } from "./scene";

const PROVIDER = "huggingface";
const MIN_DURATION_S = 0.5;
// Le Space réserve 60-75 s de GPU par appel : au-delà de 150 s sans résultat, le quota gratuit est
// presque sûrement épuisé (le Space ne renvoie alors aucun message). Reste sous maxDuration (300 s).
const TIMEOUT_MS = 150_000;
// Utilisé seulement si le Space attend un nombre d'images plutôt qu'une durée (Wan 2.2 TI2V-5B : 24 fps).
const FRAMES_FPS = 24;
// Repli si la description de l'API du Space est illisible (Space Wan 2.2 Lightning de référence).
const FALLBACK_ENDPOINT = "/generate_video";

type ApiShape = {
  named_endpoints?: Record<
    string,
    { parameters?: { parameter_name?: string; parameter_has_default?: boolean }[] }
  >;
};

// Space texte vers image qui fournit l'image de départ aux Spaces image vers vidéo (Wan 2.2 TI2V).
const DEFAULT_IMAGE_SPACE = "evalstate/flux1_schnell";
const IMAGE_TIMEOUT_MS = 45_000;

// Messages émis par client.submit() : état de la file puis résultat.
type GradioMessage = {
  type?: string;
  data?: unknown;
  stage?: string;
  position?: number;
  message?: string;
};
type SubmitJob = AsyncIterable<GradioMessage> & { cancel?: () => unknown };

function toMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  if (err && typeof err === "object") {
    const o = err as Record<string, unknown>;
    if (typeof o.message === "string" && o.message) return o.message;
    if (typeof o.title === "string" && o.title) return o.title;
    try {
      return JSON.stringify(err);
    } catch {
      /* ignore */
    }
  }
  return "Erreur inconnue";
}

function toProviderError(err: unknown): ProviderError {
  const message = toMessage(err);
  // ZeroGPU : "You have exceeded your GPU quota (...)" ou "No GPU was available after 60s".
  if (/quota|no gpu was available/i.test(message)) {
    return new QuotaExceededError(message, PROVIDER, { cause: err });
  }
  if (/could not resolve app config|could not get space|space metadata|paused|sleeping/i.test(message)) {
    return new ProviderError(
      "Space Hugging Face injoignable (introuvable, en pause ou en erreur) ou token refusé. Vérifie HF_SPACE_ID et HF_TOKEN.",
      PROVIDER,
      { cause: err },
    );
  }
  if (/unauthorized|invalid.*token/i.test(message)) {
    return new ProviderError("Token Hugging Face refusé. Vérifie HF_TOKEN.", PROVIDER, { cause: err });
  }
  return new ProviderError(message, PROVIDER, { cause: err });
}

/** Réglages optionnels (JSON) fusionnés aux paramètres du Space, ex. {"width":832,"height":512}. */
function extraParams(): Record<string, unknown> {
  const raw = process.env.HF_EXTRA_PARAMS;
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* ignoré ci-dessous */
  }
  console.warn("[huggingface] HF_EXTRA_PARAMS n'est pas un objet JSON valide, ignoré");
  return {};
}

// LTX Video comprend surtout l'anglais et suit mieux des descriptions de scène complètes.
// On complète le prompt sans toucher à ce que l'utilisateur a écrit (le job garde son texte d'origine).
const FRAMING: Record<Aspect, string> = {
  "16:9": "camera tracking the subject, the whole subject fully visible and centered in frame",
  "9:16": "vertical framing, medium-wide shot, camera tracking the subject, the whole subject fully visible and centered in frame",
  "1:1": "centered composition, camera tracking the subject, the whole subject fully visible in frame",
  "4:3": "camera tracking the subject, the whole subject fully visible and centered in frame",
};
const STYLE = "natural smooth motion, sharp details, realistic, high quality";
const NEGATIVE =
  "worst quality, inconsistent motion, blurry, jittery, distorted, deformed, cropped, cut off, out of frame, " +
  "headless, extra limbs, text, subtitles, captions, watermark, logo";

function enhancePrompt(prompt: string, aspect: Aspect): string {
  return `${prompt.trim().replace(/[.\s]+$/, "")}. ${FRAMING[aspect]}, ${STYLE}`;
}

/** Prompt de l'image de départ : une photo nette du sujet (pas de mots de mouvement). */
function imagePrompt(scene: string, aspect: Aspect): string {
  return `${scene.trim().replace(/[.\s]+$/, "")}. ${FRAMING[aspect]}, realistic photo, sharp details`;
}

/** Wan attend 4k + 1 images. */
function framesFor(durationS: number) {
  return 4 * Math.round((durationS * FRAMES_FPS) / 4) + 1;
}

/**
 * Lit l'API du Space pour trouver l'endpoint de génération et nommer les paramètres.
 * Les paramètres non renseignés gardent leurs valeurs par défaut (image optionnelle, steps, seed…).
 */
function buildCall(
  info: ApiShape | undefined,
  prompt: string,
  durationS: number,
  extras: Record<string, unknown>,
  size: { width: number; height: number },
) {
  const candidates = Object.entries(info?.named_endpoints ?? {})
    .map(([name, endpoint]) => ({
      name,
      params: (endpoint.parameters ?? []).map((p) => p.parameter_name ?? ""),
      // Image de départ exigée (sans valeur par défaut) : le client Gradio refuse de lancer sans elle.
      requiredImage: (endpoint.parameters ?? []).find(
        (p) => /image|img/i.test(p.parameter_name ?? "") && p.parameter_has_default === false,
      )?.parameter_name,
    }))
    .filter((e) => e.params.some((p) => /^prompt$/i.test(p)));
  const chosen = candidates.find((e) => /generat|video/i.test(e.name)) ?? candidates[0];

  if (!chosen) {
    const payload: Record<string, unknown> = {
      prompt,
      duration_seconds: durationS,
      randomize_seed: true,
      width: size.width,
      height: size.height,
      ...extras,
    };
    return { endpoint: FALLBACK_ENDPOINT, payload, imageParam: undefined as string | undefined };
  }

  const payload: Record<string, unknown> = {};
  for (const name of chosen.params) {
    if (/^prompt$/i.test(name)) payload[name] = prompt;
    // LTX arrondit le nombre d'images vers le bas (3 s demandées = 2,97 s, affiché « 0:02 ») : petite marge.
    else if (/duration/i.test(name)) payload[name] = /_ui$/i.test(name) ? Math.min(8.5, durationS + 0.3) : durationS;
    else if (/^(num_)?frames?$/i.test(name)) payload[name] = framesFor(durationS);
    else if (/randomi[sz]e.*seed/i.test(name)) payload[name] = true;
    else if (/^negative/i.test(name)) payload[name] = NEGATIVE;
  }
  // Les réglages ne s'appliquent que s'ils correspondent à un paramètre de l'endpoint.
  for (const [key, value] of Object.entries(extras)) {
    if (chosen.params.includes(key)) payload[key] = value;
  }
  // Le format choisi par l'utilisateur prime sur HF_EXTRA_PARAMS (height_ui / width_ui, height / width…).
  for (const name of chosen.params) {
    if (/^height/i.test(name)) payload[name] = size.height;
    else if (/^width/i.test(name)) payload[name] = size.width;
  }
  return { endpoint: chosen.name, payload, imageParam: chosen.requiredImage };
}

/**
 * Crée l'image de départ d'une vidéo à partir du texte (Space texte vers image).
 * Sans elle, un Space image vers vidéo anime une image vide et la vidéo reste grise.
 */
async function createStartImage(prompt: string, size: { width: number; height: number }, token: string): Promise<string> {
  const spaceId = process.env.HF_IMAGE_SPACE_ID?.trim() || DEFAULT_IMAGE_SPACE;
  const hfToken = token as `hf_${string}`;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Passées via une variable : le nom de l'option dépend de la version de @gradio/client.
    const options = { hf_token: hfToken, token: hfToken };
    const client = await Client.connect(spaceId, options);
    let info: ApiShape | undefined;
    try {
      const viewApi = (client as unknown as { view_api?: () => Promise<unknown> }).view_api;
      info = viewApi ? ((await viewApi.call(client)) as ApiShape) : undefined;
    } catch {
      /* repli sur l'endpoint par défaut */
    }
    const chosen = Object.entries(info?.named_endpoints ?? {})
      .map(([name, e]) => ({ name, params: (e.parameters ?? []).map((p) => p.parameter_name ?? "") }))
      .find((e) => e.params.some((p) => /^prompt$/i.test(p)));
    const names = chosen?.params ?? ["prompt", "width", "height", "randomize_seed"];
    const payload: Record<string, unknown> = {};
    for (const name of names) {
      if (/^prompt$/i.test(name)) payload[name] = prompt;
      else if (/^width$/i.test(name)) payload[name] = size.width;
      else if (/^height$/i.test(name)) payload[name] = size.height;
      else if (/randomi[sz]e.*seed/i.test(name)) payload[name] = true;
    }
    console.log(
      `[huggingface] image de départ : ${spaceId} ${chosen?.name ?? "/infer"} ${size.width}x${size.height} « ${prompt} »`,
    );

    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new ProviderError(`Pas d'image de départ après ${IMAGE_TIMEOUT_MS / 1000} s (Space ${spaceId} saturé ou quota GPU épuisé).`, PROVIDER)),
        IMAGE_TIMEOUT_MS,
      );
    });
    const result = (await Promise.race([client.predict(chosen?.name ?? "/infer", payload), timeout])) as { data?: unknown[] };
    const url = (result.data ?? []).map(extractUrl).find(Boolean);
    if (!url) throw new ProviderError("Le Space d'images n'a renvoyé aucune image", PROVIDER);
    // On transmet l'adresse de l'image : le Space vidéo la télécharge lui-même. Envoyer le fichier depuis
    // Vercel (upload) laissait le Space Wan sans aucune réponse pendant 110 s.
    return url;
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    throw toProviderError(err);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function extractUrl(value: unknown): string | undefined {
  if (typeof value === "string") return /^https?:\/\//.test(value) ? value : undefined;
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    if (typeof o.url === "string") return o.url;
    if (o.video) return extractUrl(o.video); // { video: { url, path }, subtitles }
  }
  return undefined;
}

export class HuggingFaceProvider implements VideoProvider {
  readonly name = PROVIDER;

  constructor(
    private readonly spaceOverride?: string,
    private readonly timeoutMs: number = TIMEOUT_MS,
  ) {}

  async generate(prompt: string, durationS: number, aspect: Aspect = DEFAULT_ASPECT): Promise<{ videoUrl: string }> {
    const spaceId = this.spaceOverride ?? process.env.HF_SPACE_ID;
    const token = process.env.HF_TOKEN;
    if (!spaceId || !token) {
      throw new ProviderError("HF_SPACE_ID ou HF_TOKEN manquant", PROVIDER);
    }

    const duration = Math.min(MAX_DURATION_S, Math.max(MIN_DURATION_S, durationS));
    let timer: ReturnType<typeof setTimeout> | undefined;
    let beat: ReturnType<typeof setInterval> | undefined;

    try {
      // Le nom de l'option dépend de la version de @gradio/client : `hf_token` (1.x) ou `token`.
      // Passée via une variable pour ne pas être bloquée par le contrôle des propriétés en trop.
      const hfToken = token as `hf_${string}`;
      const options = { hf_token: hfToken, token: hfToken };
      const client = await Client.connect(spaceId, options);

      let info: ApiShape | undefined;
      try {
        const viewApi = (client as unknown as { view_api?: () => Promise<unknown> }).view_api;
        info = viewApi ? ((await viewApi.call(client)) as ApiShape) : undefined;
      } catch (err) {
        console.warn("[huggingface] description de l'API illisible, repli sur l'endpoint par défaut :", toMessage(err));
      }

      const size = ASPECTS[aspect] ?? ASPECTS[DEFAULT_ASPECT];
      const began = Date.now();
      // Texte réécrit en scène anglaise (les modèles comprennent mal le français).
      const scene = await toEnglishScene(prompt);
      const fullPrompt = enhancePrompt(scene, aspect);
      console.log(`[huggingface] scène : « ${scene} »`);
      const { endpoint, payload, imageParam } = buildCall(info, fullPrompt, duration, extraParams(), size);
      if (imageParam) {
        payload[imageParam] = handle_file(await createStartImage(imagePrompt(scene, aspect), size, token));
      }
      // L'image de départ a pris du temps : le reste du délai va à la vidéo.
      const videoTimeoutMs = Math.max(30_000, this.timeoutMs - (Date.now() - began));
      console.log(
        `[huggingface] ${spaceId} ${endpoint} paramètres :`,
        Object.entries(payload)
          .map(([k, v]) => (k === "prompt" ? k : `${k}=${String(v)}`))
          .join(", "),
      );

      const job = client.submit(endpoint, payload) as unknown as SubmitJob;
      const startedAt = Date.now();
      let lastKey = "";
      // Sans message du Space, on le sait au moins dans les logs.
      beat = setInterval(
        () => console.log(`[huggingface] ${spaceId} : toujours rien après ${Math.round((Date.now() - startedAt) / 1000)} s`),
        20_000,
      );

      const consume = (async (): Promise<unknown[]> => {
        const iterator = (job as AsyncIterable<GradioMessage>)[Symbol.asyncIterator]();
        for (;;) {
          const next = await iterator.next();
          const elapsed = Math.round((Date.now() - startedAt) / 1000);
          if (next.done) break;
          const msg = next.value;
          console.log(`[huggingface] message « ${msg.type ?? "?"} » après ${elapsed} s`);
          if (msg.type === "status") {
            const key = `${msg.stage ?? ""}:${msg.position ?? ""}`;
            if (key !== lastKey) {
              lastKey = key;
              const position = msg.position !== undefined ? ` (position ${msg.position} dans la file)` : "";
              console.log(`[huggingface] état « ${msg.stage ?? "?"} » après ${elapsed} s${position}`);
            }
            if (msg.stage === "error") {
              throw new Error(msg.message || "Erreur renvoyée par le Space");
            }
          } else if (msg.type === "data" && Array.isArray(msg.data)) {
            return msg.data as unknown[];
          }
        }
        throw new ProviderError("Le Space n'a renvoyé aucune vidéo", PROVIDER);
      })();

      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          // Annule le calcul côté Space pour ne pas consommer le quota GPU inutilement.
          try {
            void Promise.resolve(job.cancel?.()).catch(() => undefined);
          } catch {
            /* ignore */
          }
          reject(
            new ProviderError(
              `Pas de réponse du Space ${spaceId} après ${Math.round(this.timeoutMs / 1000)} s : le quota GPU gratuit de Hugging Face est probablement épuisé (ou le Space est saturé). Réessaie plus tard.`,
              PROVIDER,
            ),
          );
        }, videoTimeoutMs);
      });

      const data = await Promise.race([consume, timeout]);

      let videoUrl: string | undefined;
      for (const item of data) {
        videoUrl = extractUrl(item);
        if (videoUrl) break;
      }
      if (!videoUrl) {
        throw new ProviderError("Réponse du Space sans URL de vidéo", PROVIDER);
      }
      return { videoUrl };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      throw toProviderError(err);
    } finally {
      if (timer) clearTimeout(timer);
      if (beat) clearInterval(beat);
    }
  }
}
