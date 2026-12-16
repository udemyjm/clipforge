// Enregistre un passage de la vidéo YouTube directement dans l'onglet, sans téléchargement.
// Fonctionne sur Chrome / Edge / Brave de bureau (API Region Capture). Temps réel.
import { pickMime, record } from "./render";

export type PlayerAdapter = {
  /** Lance la lecture à `from` secondes. */
  play(from: number): void;
  time(): number;
  duration(): number;
  stop(): void;
};

type CropTargetApi = { fromElement(el: Element): Promise<unknown> };
type Croppable = MediaStreamTrack & { cropTo(target: unknown): Promise<void> };

export function captureSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "CropTarget" in window &&
    typeof navigator.mediaDevices?.getDisplayMedia === "function" &&
    typeof MediaRecorder !== "undefined"
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(cond: () => boolean, timeoutMs: number, signal: AbortSignal | undefined, message: string) {
  const until = Date.now() + timeoutMs;
  while (!cond()) {
    if (signal?.aborted) throw new Error("Annulé");
    if (Date.now() > until) throw new Error(message);
    await sleep(100);
  }
}

export type Captured = { video: Blob; audio: Blob; seconds: number };

export async function captureClip(
  element: HTMLElement,
  player: PlayerAdapter,
  clip: { start: number; end: number; expectedDuration: number },
  { signal, onStatus }: { signal?: AbortSignal; onStatus?: (text: string) => void } = {},
): Promise<Captured> {
  if (!captureSupported()) throw new Error("Enregistrement impossible : utilise Chrome, Edge ou Brave sur ordinateur.");

  const options = {
    video: { frameRate: 30 },
    audio: { suppressLocalAudioPlayback: false },
    preferCurrentTab: true,
    selfBrowserSurface: "include",
    systemAudio: "include",
    surfaceSwitching: "exclude",
  } as DisplayMediaStreamOptions;
  const stream = await navigator.mediaDevices.getDisplayMedia(options).catch(() => {
    throw new Error("Partage de l'onglet refusé. Clique sur « Autoriser » quand le navigateur le demande.");
  });
  const stop = () => stream.getTracks().forEach((t) => t.stop());

  try {
    const [vTrack] = stream.getVideoTracks();
    const [aTrack] = stream.getAudioTracks();
    if (vTrack?.getSettings().displaySurface && vTrack.getSettings().displaySurface !== "browser") {
      throw new Error("Il faut partager cet onglet (pas une fenêtre ni l'écran).");
    }
    if (!aTrack) throw new Error("Le son n'est pas partagé. Recommence et laisse « Partager l'audio de l'onglet » coché.");

    // Ne garde que la zone du lecteur.
    const api = (window as unknown as { CropTarget: CropTargetApi }).CropTarget;
    await (vTrack as Croppable).cropTo(await api.fromElement(element));

    // Le bandeau « partage en cours » du navigateur déplace parfois la page : on laisse se stabiliser.
    await sleep(600);
    const video = record(new MediaStream([vTrack, aTrack]), {
      mimeType: pickMime(["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]),
      videoBitsPerSecond: 8_000_000,
      audioBitsPerSecond: 160_000,
    });
    const audio = record(new MediaStream([aTrack.clone()]), {
      mimeType: pickMime(["audio/webm;codecs=opus", "audio/webm"]),
      audioBitsPerSecond: 32_000,
    });

    onStatus?.("Lecture lancée…");
    // 3 s d'avance : le titre YouTube affiché au démarrage a disparu quand l'enregistrement commence.
    player.play(Math.max(0, clip.start - 3));
    let expected = clip.expectedDuration;
    await waitFor(
      () => {
        const d = player.duration();
        if (player.time() < clip.start || !(d > 0)) return false;
        if (expected === 0) expected = d;
        return Math.abs(d - expected) < 2; // sinon : une publicité est en cours
      },
      45_000,
      signal,
      "La lecture n'a pas démarré (publicité ou vidéo bloquée). Réessaie.",
    );

    const t0 = performance.now();
    video.recorder.start(1000);
    audio.recorder.start(1000);
    const total = clip.end - clip.start;
    let failure: Error | null = null;
    while (!failure) {
      await sleep(150);
      const done = player.time() - clip.start;
      onStatus?.(`Enregistrement ${Math.round(Math.min(1, done / total) * 100)} % · ne change pas d'onglet`);
      if (signal?.aborted) failure = new Error("Annulé");
      else if (vTrack.readyState === "ended") failure = new Error("Le partage a été arrêté. Recommence.");
      else if (Math.abs(player.duration() - expected) >= 2) failure = new Error("Une publicité est passée pendant l'enregistrement. Réessaie.");
      else if (player.time() >= clip.end) break;
    }
    const seconds = (performance.now() - t0) / 1000;
    player.stop();
    video.recorder.stop();
    audio.recorder.stop();
    const [videoBlob, audioBlob] = await Promise.all([video.done, audio.done]);
    if (failure) throw failure;
    return { video: videoBlob, audio: audioBlob, seconds };
  } finally {
    stop();
  }
}
