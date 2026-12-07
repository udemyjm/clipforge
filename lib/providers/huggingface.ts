import { Client } from "@gradio/client";
import { ProviderError, QuotaExceededError } from "./errors";
import type { VideoProvider } from "./types";

// Space de référence : zerogpu-aoti/wan2-2-fp8da-aoti (Wan 2.2 14B + Lightning LoRA, 16 fps).
// Pas d'api_name explicite dans le Space : Gradio expose la fonction sous son nom.
// Si tu changes de Space, vérifie "Use via API" : endpoint, paramètres et ordre.
const API_NAME = "/generate_video";
const MIN_DURATION_S = 0.5;
const MAX_DURATION_S = 5.1;
// Doit rester sous maxDuration (300 s) de la route /api/generate.
const TIMEOUT_MS = 270_000;

const PROVIDER = "huggingface";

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

function extractUrl(value: unknown): string | undefined {
  if (typeof value === "string") return value;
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

      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new ProviderError("Délai dépassé côté Hugging Face", PROVIDER)),
          TIMEOUT_MS,
        );
      });

      // Les autres paramètres (negative_prompt, guidance, steps, seed) gardent leurs valeurs par défaut.
      const result = await Promise.race([
        client.predict(API_NAME, {
          prompt,
          duration_seconds: duration,
          randomize_seed: true,
        }),
        timeout,
      ]);

      const data = (result as { data?: unknown[] }).data;
      const videoUrl = extractUrl(Array.isArray(data) ? data[0] : undefined);
      if (!videoUrl) {
        throw new ProviderError("Réponse du Space sans URL de vidéo", PROVIDER);
      }
      return { videoUrl };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      const message = toMessage(err);
      // ZeroGPU : "You have exceeded your GPU quota (...)"
      if (/quota/i.test(message)) {
        throw new QuotaExceededError(message, PROVIDER, { cause: err });
      }
      throw new ProviderError(message, PROVIDER, { cause: err });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
