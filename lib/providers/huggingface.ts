import { Client } from "@gradio/client";
import { ProviderError, QuotaExceededError } from "./errors";
import type { VideoProvider } from "./types";

const PROVIDER = "huggingface";
const MIN_DURATION_S = 0.5;
const MAX_DURATION_S = 5;
// Doit rester sous maxDuration (300 s) de la route /api/generate.
const TIMEOUT_MS = 270_000;
// Utilisé seulement si le Space attend un nombre d'images plutôt qu'une durée (Wan 2.2 TI2V-5B : 24 fps).
const FRAMES_FPS = 24;
// Repli si la description de l'API du Space est illisible (Space Wan 2.2 Lightning de référence).
const FALLBACK_ENDPOINT = "/generate_video";

type ApiShape = {
  named_endpoints?: Record<string, { parameters?: { parameter_name?: string }[] }>;
};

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

/** Wan attend 4k + 1 images. */
function framesFor(durationS: number) {
  return 4 * Math.round((durationS * FRAMES_FPS) / 4) + 1;
}

/**
 * Lit l'API du Space pour trouver l'endpoint de génération et nommer les paramètres.
 * Les paramètres non renseignés gardent leurs valeurs par défaut (image optionnelle, steps, seed…).
 */
function buildCall(info: ApiShape | undefined, prompt: string, durationS: number) {
  const candidates = Object.entries(info?.named_endpoints ?? {})
    .map(([name, endpoint]) => ({
      name,
      params: (endpoint.parameters ?? []).map((p) => p.parameter_name ?? ""),
    }))
    .filter((e) => e.params.some((p) => /^prompt$/i.test(p)));
  const chosen = candidates.find((e) => /generat|video/i.test(e.name)) ?? candidates[0];

  if (!chosen) {
    const payload: Record<string, unknown> = {
      prompt,
      duration_seconds: durationS,
      randomize_seed: true,
    };
    return { endpoint: FALLBACK_ENDPOINT, payload };
  }

  const payload: Record<string, unknown> = {};
  for (const name of chosen.params) {
    if (/^prompt$/i.test(name)) payload[name] = prompt;
    else if (/duration/i.test(name)) payload[name] = durationS;
    else if (/^(num_)?frames?$/i.test(name)) payload[name] = framesFor(durationS);
    else if (/randomi[sz]e.*seed/i.test(name)) payload[name] = true;
  }
  return { endpoint: chosen.name, payload };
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

  async generate(prompt: string, durationS: number): Promise<{ videoUrl: string }> {
    const spaceId = process.env.HF_SPACE_ID;
    const token = process.env.HF_TOKEN;
    if (!spaceId || !token) {
      throw new ProviderError("HF_SPACE_ID ou HF_TOKEN manquant", PROVIDER);
    }

    const duration = Math.min(MAX_DURATION_S, Math.max(MIN_DURATION_S, durationS));
    let timer: ReturnType<typeof setTimeout> | undefined;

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

      const { endpoint, payload } = buildCall(info, prompt, duration);
      console.log(`[huggingface] ${spaceId} ${endpoint} paramètres :`, Object.keys(payload).join(", "));

      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new ProviderError("Délai dépassé côté Hugging Face", PROVIDER)),
          TIMEOUT_MS,
        );
      });

      const result = await Promise.race([client.predict(endpoint, payload), timeout]);

      const data = (result as { data?: unknown[] }).data;
      let videoUrl: string | undefined;
      for (const item of Array.isArray(data) ? data : []) {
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
    }
  }
}
