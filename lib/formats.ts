// Formats de sortie. Tailles multiples de 32, à nombre de pixels proche de 704x512
// pour garder un temps de génération comparable (le Space réserve 60-75 s de GPU).
export const ASPECTS = {
  "16:9": { label: "16:9 · paysage", width: 704, height: 416 },
  "9:16": { label: "9:16 · vertical", width: 416, height: 704 },
  "1:1": { label: "1:1 · carré", width: 544, height: 544 },
  "4:3": { label: "4:3", width: 608, height: 448 },
} as const;

export type Aspect = keyof typeof ASPECTS;
export const ASPECT_KEYS = Object.keys(ASPECTS) as [Aspect, ...Aspect[]];
export const DEFAULT_ASPECT: Aspect = "16:9";

// Le Space (LTX Video) accepte 0,3 à 8,5 s par appel.
export const DURATIONS = [2, 3, 5, 8] as const;
export const MAX_DURATION_S = 8;

export function cssAspect(aspect: string): string {
  const f = ASPECTS[aspect as Aspect];
  return f ? `${f.width} / ${f.height}` : "16 / 9";
}
