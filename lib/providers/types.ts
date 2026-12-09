import type { Aspect } from "../formats";

export interface VideoProvider {
  readonly name: string;
  generate(prompt: string, durationS: number, aspect?: Aspect): Promise<{ videoUrl: string }>;
}
