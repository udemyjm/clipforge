import { LENGTHS, parseTimestamp, type Clip, type ClipOptions } from "./options";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Valide la réponse du modèle : il peut se tromper sur les durées et les bornes. */
export function normalizeClips(raw: unknown, options: ClipOptions): Clip[] {
  const list = (raw as { clips?: unknown } | null)?.clips;
  if (!Array.isArray(list)) return [];
  const { min, max } = LENGTHS[options.length];

  const clips: Clip[] = [];
  for (const item of list as Record<string, unknown>[]) {
    const start = parseTimestamp(str(item?.start, 12));
    let end = parseTimestamp(str(item?.end, 12));
    if (start === null || end === null || end <= start) continue;
    if (options.from !== null && start < options.from) continue;
    if (options.to !== null && start >= options.to) continue;
    // Tolérance pour ne pas couper une phrase, puis plafond.
    if (end - start < min * 0.7) continue;
    end = Math.min(end, start + max * 1.15);

    clips.push({
      start,
      end: Math.round(end),
      title: str(item.title, 100) || "Clip",
      hook: str(item.hook, 200),
      reason: str(item.reason, 300),
      score: Math.min(99, Math.max(0, Math.round(Number(item.score) || 0))),
      hashtags: Array.isArray(item.hashtags)
        ? item.hashtags
            .map((h) => str(h, 40).replace(/^#+/, "").replace(/\s+/g, ""))
            .filter(Boolean)
            .slice(0, 8)
        : [],
    });
  }
  return clips.sort((a, b) => b.score - a.score).slice(0, options.count);
}
