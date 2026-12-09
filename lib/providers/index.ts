import { HuggingFaceProvider } from "./huggingface";
import type { VideoProvider } from "./types";
import type { Aspect } from "../formats";

export { ProviderError, QuotaExceededError } from "./errors";
export type { VideoProvider } from "./types";

// Un seul provider pour l'instant. Pour en ajouter un : implémenter VideoProvider
// dans ce dossier et le choisir ici (variable d'env, fallback, etc.).
export function getProvider(): VideoProvider {
  return new HuggingFaceProvider();
}

export function generateVideo(prompt: string, durationS: number, aspect?: Aspect) {
  return getProvider().generate(prompt, durationS, aspect);
}
