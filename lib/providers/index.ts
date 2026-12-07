import { HuggingFaceProvider } from "./huggingface";
import type { VideoProvider } from "./types";

export { ProviderError, QuotaExceededError } from "./errors";
export type { VideoProvider } from "./types";

// Un seul provider pour l'instant. Pour en ajouter un : implémenter VideoProvider
// dans ce dossier et le choisir ici (variable d'env, fallback, etc.).
export function getProvider(): VideoProvider {
  return new HuggingFaceProvider();
}

export function generateVideo(prompt: string, durationS: number) {
  return getProvider().generate(prompt, durationS);
}
