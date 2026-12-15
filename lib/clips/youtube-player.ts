import type { PlayerAdapter } from "./capture";

type YTPlayer = {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  destroy(): void;
};
type YTApi = {
  Player: new (
    target: HTMLElement,
    options: {
      width: string;
      height: string;
      videoId: string;
      playerVars: Record<string, string | number>;
      events: { onReady: () => void; onError: (e: { data: number }) => void };
    },
  ) => YTPlayer;
};

let loading: Promise<YTApi> | null = null;

function loadYouTubeApi(): Promise<YTApi> {
  loading ??= new Promise<YTApi>((resolve, reject) => {
    const w = window as unknown as { YT?: YTApi; onYouTubeIframeAPIReady?: () => void };
    if (w.YT?.Player) return resolve(w.YT);
    const previous = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(w.YT as YTApi);
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = () => {
      loading = null;
      reject(new Error("Impossible de charger le lecteur YouTube."));
    };
    document.head.append(script);
  });
  return loading;
}

/** Crée un lecteur YouTube sans commandes dans `box`. */
export async function createYouTubePlayer(box: HTMLElement, videoId: string) {
  const YT = await loadYouTubeApi();
  const target = document.createElement("div");
  box.replaceChildren(target);

  return new Promise<{ player: PlayerAdapter; duration: number }>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Le lecteur YouTube ne répond pas.")), 20_000);
    const yt: YTPlayer = new YT.Player(target, {
      width: "100%",
      height: "100%",
      videoId,
      playerVars: {
        controls: 0,
        disablekb: 1,
        fs: 0,
        iv_load_policy: 3,
        rel: 0,
        modestbranding: 1,
        playsinline: 1,
        origin: location.origin,
      },
      events: {
        onReady: () => {
          void (async () => {
            for (let i = 0; i < 30 && !(yt.getDuration() > 0); i++) await new Promise((r) => setTimeout(r, 100));
            clearTimeout(timer);
            resolve({
              duration: yt.getDuration(),
              player: {
                play(from) {
                  yt.seekTo(from, true);
                  yt.playVideo();
                },
                time: () => yt.getCurrentTime(),
                duration: () => yt.getDuration(),
                stop() {
                  try {
                    yt.pauseVideo();
                    yt.destroy();
                  } catch {
                    /* lecteur déjà détruit */
                  }
                },
              },
            });
          })();
        },
        onError: (e) => {
          clearTimeout(timer);
          reject(
            new Error(
              e.data === 101 || e.data === 150
                ? "Le propriétaire de cette vidéo interdit son intégration : enregistrement impossible. Utilise le fichier source."
                : "YouTube refuse de lire cette vidéo ici.",
            ),
          );
        },
      },
    });
  });
}
