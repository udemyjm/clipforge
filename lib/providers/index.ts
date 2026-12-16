import { ProviderError } from "./errors";
import { HuggingFaceProvider } from "./huggingface";
import type { VideoProvider } from "./types";
import type { Aspect } from "../formats";

export { ProviderError, QuotaExceededError } from "./errors";
export type { VideoProvider } from "./types";

// Reste sous maxDuration (300 s) même si le Space prioritaire et le Space de repli échouent tous les deux.
const PRIMARY_TIMEOUT_WITH_FALLBACK_MS = 110_000;

/** Essaie les Spaces dans l'ordre : le suivant prend le relais si le précédent échoue (quota, panne, délai). */
class SpaceChain implements VideoProvider {
  readonly name = "huggingface";

  constructor(private readonly spaces: HuggingFaceProvider[]) {}

  async generate(prompt: string, durationS: number, aspect?: Aspect) {
    for (const [i, space] of this.spaces.entries()) {
      try {
        return await space.generate(prompt, durationS, aspect);
      } catch (err) {
        if (!(err instanceof ProviderError) || i === this.spaces.length - 1) throw err;
        console.warn(`[providers] Space n°${i + 1} en échec, bascule sur le suivant :`, err.message);
      }
    }
    throw new ProviderError("Aucun Space configuré", "huggingface");
  }
}

// HF_SPACE_ID : Space prioritaire (Wan 2.2). HF_FALLBACK_SPACE_ID (optionnel) : Space de repli.
export function getProvider(): VideoProvider {
  const fallback = process.env.HF_FALLBACK_SPACE_ID?.trim();
  if (!fallback) return new HuggingFaceProvider();
  return new SpaceChain([
    new HuggingFaceProvider(undefined, PRIMARY_TIMEOUT_WITH_FALLBACK_MS),
    new HuggingFaceProvider(fallback),
  ]);
}

export function generateVideo(prompt: string, durationS: number, aspect?: Aspect) {
  return getProvider().generate(prompt, durationS, aspect);
}
