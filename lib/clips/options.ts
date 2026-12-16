// Constantes et types partagés client / serveur.
import type { Style } from "./render";

export const LENGTHS = {
  auto: { label: "Auto (15 à 90 s)", min: 15, max: 90 },
  xs: { label: "15 à 30 s", min: 15, max: 30 },
  s: { label: "30 à 60 s", min: 30, max: 60 },
  m: { label: "60 à 90 s", min: 60, max: 90 },
  l: { label: "90 s à 3 min", min: 90, max: 180 },
} as const;
export type LengthKey = keyof typeof LENGTHS;
export const LENGTH_KEYS = Object.keys(LENGTHS) as [LengthKey, ...LengthKey[]];

export const COUNTS = [3, 5, 10] as const;

export const LANGUAGES = { auto: "Auto", fr: "Français", en: "Anglais" } as const;
export type Language = keyof typeof LANGUAGES;

export const DEFAULT_STYLE: Style = {
  aspect: "9:16",
  layout: "fit",
  focusX: 0.5,
  facecam: "tl",
  captions: "highlight",
  highlightColor: "#facc15",
  captionPosition: "bottom",
  showTitle: false,
  quality: 1080,
};

export type ClipOptions = {
  length: LengthKey;
  count: number;
  language: Language;
  /** Sujet ou type de moment recherché (vide = les meilleurs moments). */
  topic: string;
  /** Portion de la vidéo à analyser, en secondes. */
  from: number | null;
  to: number | null;
  /** Format et habillage choisis avant la génération (absent sur les anciennes analyses). */
  style?: Style;
};

/** Un clip rendu et rangé dans le dossier de sa vidéo. */
export type ClipFile = {
  id: string;
  job_id: string;
  clip_index: number;
  start_s: number;
  end_s: number;
  title: string;
  style: Style;
  size_bytes: number;
  created_at: string;
  /** URL signée (1 h) pour lire le clip. */
  url: string | null;
  /** URL signée (1 h) qui déclenche le téléchargement du fichier. */
  download_url: string | null;
};

export type VideoPreview = {
  videoId: string;
  title: string | null;
  author: string | null;
  thumbnail: string;
  /** false : le propriétaire interdit l'intégration, l'enregistrement depuis YouTube sera impossible. */
  embeddable: boolean;
};

export type Clip = {
  start: number;
  end: number;
  title: string;
  hook: string;
  reason: string;
  score: number;
  hashtags: string[];
};

export type ClipJob = {
  id: string;
  video_id: string;
  video_title: string | null;
  video_author: string | null;
  options: ClipOptions;
  status: "processing" | "done" | "failed";
  clips: Clip[] | null;
  error: string | null;
  created_at: string;
  files: ClipFile[];
};

export function parseYouTubeId(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com") {
    const [, first, second] = url.pathname.split("/");
    if (first === "watch") id = url.searchParams.get("v");
    else if (first === "shorts" || first === "live" || first === "embed") id = second ?? null;
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

/** "90", "1:30" ou "1:02:03" vers des secondes. */
export function parseTimestamp(value: string): number | null {
  const parts = value.trim().split(":");
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  return parts.reduce((total, p) => total * 60 + Number(p), 0);
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
}
