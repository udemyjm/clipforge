export interface VideoProvider {
  readonly name: string;
  generate(prompt: string, durationS: number): Promise<{ videoUrl: string }>;
}
