// Découpe et habille un clip dans le navigateur, sans serveur ni dépendance.
// Le rendu se fait en temps réel : un clip de 60 s prend environ 60 s.

export type Word = { word: string; start: number; end: number };

export type Style = {
  aspect: "9:16" | "1:1" | "4:5" | "16:9";
  layout: "fill" | "fit" | "gaming";
  /** Recadrage horizontal en mode "fill" : 0 = gauche, 1 = droite. */
  focusX: number;
  /** Coin de la facecam en mode "gaming". */
  facecam: "tl" | "tr" | "bl" | "br";
  captions: "none" | "simple" | "highlight";
  highlightColor: string;
  captionPosition: "middle" | "bottom";
  showTitle: boolean;
  quality: 720 | 1080;
};

export function canvasSize(style: Pick<Style, "aspect" | "quality">) {
  const [w, h] = style.aspect.split(":").map(Number);
  const short = style.quality;
  const even = (n: number) => Math.round(n / 2) * 2;
  return w <= h
    ? { width: short, height: even((short * h) / w) }
    : { width: even((short * w) / h), height: short };
}

/** Regroupe les mots en sous-titres courts, coupés aux pauses et à la ponctuation. */
export function groupWords(words: Word[], maxWords = 4, maxChars = 22): Word[][] {
  const groups: Word[][] = [];
  let current: Word[] = [];
  for (const w of words) {
    const word = w.word.trim();
    if (!word) continue;
    const last = current[current.length - 1];
    const length = current.reduce((n, x) => n + x.word.length + 1, 0) + word.length;
    if (
      last &&
      (current.length >= maxWords || length > maxChars || w.start - last.end > 0.6 || /[.!?…]$/.test(last.word))
    ) {
      groups.push(current);
      current = [];
    }
    current.push({ ...w, word });
  }
  if (current.length) groups.push(current);
  return groups;
}

export function pickMime(candidates: string[]): string {
  const found = candidates.find((m) => MediaRecorder.isTypeSupported(m));
  if (!found) throw new Error("Ce navigateur ne sait pas enregistrer de vidéo. Utilise Chrome ou Edge.");
  return found;
}

function once(target: HTMLMediaElement, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const ok = () => (cleanup(), resolve());
    const ko = () => (cleanup(), reject(new Error("Fichier illisible par le navigateur (utilise un MP4 H.264 ou WebM).")));
    const cleanup = () => {
      target.removeEventListener(event, ok);
      target.removeEventListener("error", ko);
    };
    target.addEventListener(event, ok);
    target.addEventListener("error", ko);
  });
}

async function openSegment(file: Blob, start: number) {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.playsInline = true;
  video.preload = "auto";
  const audio = new AudioContext();
  const close = () => {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
    void audio.close();
  };
  try {
    const loaded = once(video, "loadedmetadata");
    video.src = url;
    await loaded;
    if (start >= video.duration) {
      throw new Error("Ce fichier est plus court que le début du clip : est-ce bien la même vidéo ?");
    }
    if (Math.abs(video.currentTime - start) > 0.01) {
      const seeked = once(video, "seeked");
      video.currentTime = start;
      await seeked;
    }
    // Le son va vers l'enregistreur uniquement, pas vers les haut-parleurs.
    const sink = audio.createMediaStreamDestination();
    audio.createMediaElementSource(video).connect(sink);
    await audio.resume();
    return { video, sink, close };
  } catch (e) {
    close();
    throw e;
  }
}

export function record(stream: MediaStream, options: MediaRecorderOptions) {
  const recorder = new MediaRecorder(stream, options);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType }));
    recorder.onerror = () => reject(new Error("L'enregistrement a échoué."));
  });
  return { recorder, done };
}

type RunOptions = { signal?: AbortSignal; onProgress?: (ratio: number) => void };

const AUDIO_BPS = 160_000;
/** Taille max d'un clip rangé dans le dossier (limite du bucket : 50 Mo, on garde une marge). */
const MAX_FILE_BITS = 46_000_000 * 8;

/** Réduit le débit vidéo pour que les longs clips tiennent sous la limite du stockage. */
export function fitBitrate(wanted: number, seconds: number): number {
  const allowed = MAX_FILE_BITS / Math.max(1, seconds) - AUDIO_BPS;
  return Math.round(Math.max(1_200_000, Math.min(wanted, allowed)));
}

/** Extrait la piste audio du segment (pour la transcription). */
export async function extractAudio(
  file: Blob,
  start: number,
  end: number,
  { signal, onProgress }: RunOptions = {},
): Promise<Blob> {
  const { video, sink, close } = await openSegment(file, start);
  try {
    const { recorder, done } = record(sink.stream, {
      mimeType: pickMime(["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]),
      audioBitsPerSecond: 32_000,
    });
    recorder.start(1000);
    await video.play();
    await new Promise<void>((resolve, reject) => {
      const timer = setInterval(() => {
        onProgress?.(Math.min(1, (video.currentTime - start) / (end - start)));
        if (signal?.aborted) (clearInterval(timer), reject(new Error("Annulé")));
        else if (video.currentTime >= end || video.ended) (clearInterval(timer), resolve());
      }, 100);
    });
    recorder.stop();
    return await done;
  } finally {
    close();
  }
}

type Rect = { x: number; y: number; w: number; h: number };

/** Dessine `src` pour remplir `dst` en rognant ce qui dépasse. */
function cover(ctx: CanvasRenderingContext2D, el: CanvasImageSource, src: Rect, dst: Rect, fx = 0.5) {
  const scale = Math.max(dst.w / src.w, dst.h / src.h);
  const sw = dst.w / scale;
  const sh = dst.h / scale;
  ctx.drawImage(el, src.x + (src.w - sw) * fx, src.y + (src.h - sh) / 2, sw, sh, dst.x, dst.y, dst.w, dst.h);
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  style: Style,
  blur: HTMLCanvasElement,
) {
  const { width: W, height: H } = ctx.canvas;
  const full: Rect = { x: 0, y: 0, w: video.videoWidth, h: video.videoHeight };
  const out: Rect = { x: 0, y: 0, w: W, h: H };

  if (style.layout === "fill") return cover(ctx, video, full, out, style.focusX);

  if (style.layout === "gaming") {
    const w = full.w * 0.3;
    const h = full.h * 0.3;
    const cam: Rect = {
      x: style.facecam.endsWith("l") ? 0 : full.w - w,
      y: style.facecam.startsWith("t") ? 0 : full.h - h,
      w,
      h,
    };
    const top = Math.round(H * 0.35);
    cover(ctx, video, cam, { x: 0, y: 0, w: W, h: top });
    cover(ctx, video, full, { x: 0, y: top, w: W, h: H - top });
    return;
  }

  // "fit" : image entière sur un fond flou (réduction puis agrandissement, peu coûteux).
  const b = blur.getContext("2d")!;
  cover(b, video, full, { x: 0, y: 0, w: blur.width, h: blur.height });
  ctx.drawImage(blur, 0, 0, W, H);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(0, 0, W, H);
  const scale = Math.min(W / full.w, H / full.h);
  ctx.drawImage(video, (W - full.w * scale) / 2, (H - full.h * scale) / 2, full.w * scale, full.h * scale);
}

function wrap(ctx: CanvasRenderingContext2D, words: string[], maxWidth: number): number[][] {
  const lines: number[][] = [[]];
  words.forEach((word, i) => {
    const line = lines[lines.length - 1];
    const text = [...line.map((j) => words[j]), word].join(" ");
    if (line.length && ctx.measureText(text).width > maxWidth) lines.push([i]);
    else line.push(i);
  });
  return lines;
}

function drawText(
  ctx: CanvasRenderingContext2D,
  words: string[],
  centerY: number,
  size: number,
  active: number,
  color: string,
) {
  const W = ctx.canvas.width;
  ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.lineJoin = "round";
  ctx.lineWidth = size * 0.22;
  ctx.strokeStyle = "#000";
  const space = ctx.measureText(" ").width;
  const lines = wrap(ctx, words, W * 0.88);
  lines.forEach((line, row) => {
    const widths = line.map((i) => ctx.measureText(words[i]).width);
    let x = (W - widths.reduce((a, b) => a + b, 0) - space * (line.length - 1)) / 2;
    const y = centerY + (row - (lines.length - 1) / 2) * size * 1.25;
    line.forEach((i, k) => {
      ctx.strokeText(words[i], x, y);
      ctx.fillStyle = i === active ? color : "#fff";
      ctx.fillText(words[i], x, y);
      x += widths[k] + space;
    });
  });
}

export async function renderClip(
  file: Blob,
  clip: { start: number; end: number; title: string },
  style: Style,
  words: Word[],
  { signal, onProgress }: RunOptions = {},
): Promise<{ blob: Blob; extension: "mp4" | "webm" }> {
  const mimeType = pickMime([
    "video/mp4;codecs=avc1.640028,mp4a.40.2",
    "video/mp4;codecs=avc1,mp4a.40.2",
    "video/webm;codecs=vp9,opus",
    "video/webm",
  ]);
  const { video, sink, close } = await openSegment(file, clip.start);
  try {
    const canvas = document.createElement("canvas");
    Object.assign(canvas, canvasSize(style));
    const ctx = canvas.getContext("2d", { alpha: false })!;
    const blur = document.createElement("canvas");
    blur.width = Math.max(2, Math.round(canvas.width / 24));
    blur.height = Math.max(2, Math.round(canvas.height / 24));
    const groups = style.captions === "none" ? [] : groupWords(words);
    const size = Math.round(Math.min(canvas.width, canvas.height) * 0.075);

    const draw = () => {
      const t = video.currentTime - clip.start;
      drawFrame(ctx, video, style, blur);
      if (style.showTitle) drawText(ctx, clip.title.split(/\s+/), canvas.height * 0.12, size * 0.8, -1, "#fff");
      const group = groups.find((g, i) => {
        const until = Math.min(g[g.length - 1].end + 0.3, groups[i + 1]?.[0].start ?? Infinity);
        return t >= g[0].start && t < until;
      });
      if (group) {
        let active = -1;
        if (style.captions === "highlight") {
          group.forEach((w, i) => t >= w.start && (active = i));
        }
        const y = canvas.height * (style.captionPosition === "middle" ? 0.55 : 0.78);
        drawText(ctx, group.map((w) => w.word.toLocaleUpperCase()), y, size, active, style.highlightColor);
      }
    };

    draw();
    const stream = new MediaStream([
      ...canvas.captureStream(30).getVideoTracks(),
      ...sink.stream.getAudioTracks(),
    ]);
    const { recorder, done } = record(stream, {
      mimeType,
      videoBitsPerSecond: fitBitrate(style.quality === 1080 ? 8_000_000 : 5_000_000, clip.end - clip.start),
      audioBitsPerSecond: AUDIO_BPS,
    });
    recorder.start(1000);
    await video.play();

    let frame = 0;
    let onVisibility = () => {};
    try {
      await new Promise<void>((resolve, reject) => {
        // Un onglet masqué n'est plus redessiné : on met tout en pause.
        onVisibility = () => {
          if (document.hidden) {
            video.pause();
            recorder.pause();
          } else {
            recorder.resume();
            void video.play();
          }
        };
        document.addEventListener("visibilitychange", onVisibility);
        signal?.addEventListener("abort", () => reject(new Error("Annulé")), { once: true });
        const loop = () => {
          if (signal?.aborted) return reject(new Error("Annulé"));
          if (video.currentTime >= clip.end || video.ended) return resolve();
          draw();
          onProgress?.(Math.min(1, (video.currentTime - clip.start) / (clip.end - clip.start)));
          frame = requestAnimationFrame(loop);
        };
        loop();
        if (document.hidden) onVisibility();
      });
    } finally {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", onVisibility);
      if (recorder.state !== "inactive") recorder.stop();
    }
    const blob = await done;
    return { blob, extension: blob.type.includes("mp4") ? "mp4" : "webm" };
  } finally {
    close();
  }
}
