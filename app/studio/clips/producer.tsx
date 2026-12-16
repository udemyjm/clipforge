"use client";

import { useEffect, useRef, useState } from "react";
import { captureClip, captureSupported, type Captured } from "@/lib/clips/capture";
import type { Language } from "@/lib/clips/options";
import { extractAudio, renderClip, type Style, type Word } from "@/lib/clips/render";
import { createYouTubePlayer } from "@/lib/clips/youtube-player";

export type ProduceRequest = {
  videoId: string;
  language: Language;
  start: number;
  end: number;
  title: string;
  style: Style;
  /** Fichier source local ; sans lui, le passage est enregistré depuis le lecteur YouTube. */
  file: File | null;
};

export type Produced = { blob: Blob; extension: "mp4" | "webm" };

export const CANCELLED = "Annulé";

/**
 * Fabrique un clip fini (format, cadrage, sous-titres) dans le navigateur.
 * `overlay` est à afficher dans la page : il porte le lecteur YouTube pendant l'enregistrement.
 */
export function useClipProducer() {
  const [recording, setRecording] = useState(false);
  const [hint, setHint] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const transcripts = useRef(new Map<string, Word[]>());

  useEffect(() => () => abort.current?.abort(), []);

  async function transcribe(audio: Blob, language: Language, signal: AbortSignal, onStep: (s: string) => void) {
    onStep("2/3 · Transcription…");
    const form = new FormData();
    form.append("audio", audio);
    form.append("language", language);
    const res = await fetch("/api/transcribe", { method: "POST", body: form, signal });
    const body = (await res.json().catch(() => null)) as { words?: Word[]; error?: string } | null;
    if (!res.ok || !body?.words) throw new Error(body?.error ?? "Transcription impossible.");
    return body.words;
  }

  async function wordsFromFile(req: ProduceRequest, file: File, signal: AbortSignal, onStep: (s: string) => void) {
    const key = `${file.name}:${file.size}:${req.language}:${req.start}:${req.end}`;
    const cached = transcripts.current.get(key);
    if (cached) return cached;
    const audio = await extractAudio(file, req.start, req.end, {
      signal,
      onProgress: (r) => onStep(`1/3 · Écoute du son ${Math.round(r * 100)} %`),
    });
    const words = await transcribe(audio, req.language, signal, onStep);
    transcripts.current.set(key, words);
    return words;
  }

  /** Enregistre le passage pendant que YouTube le joue dans l'onglet. */
  async function recordFromYouTube(req: ProduceRequest, signal: AbortSignal, onStep: (s: string) => void): Promise<Captured> {
    setRecording(true);
    try {
      // Laisse React afficher la zone du lecteur avant de la remplir.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const box = boxRef.current;
      if (!box) throw new Error("Zone d'enregistrement introuvable.");
      setHint("Chargement du lecteur YouTube…");
      const yt = await createYouTubePlayer(box, req.videoId);
      setHint("Autorise le partage de cet onglet, avec le son, puis ne touche à rien (ne change pas d'onglet).");
      return await captureClip(box, yt.player, { start: req.start, end: req.end, expectedDuration: yt.duration }, {
        signal,
        onStatus: (text) => {
          setHint(text);
          onStep(`1/3 · ${text}`);
        },
      });
    } finally {
      boxRef.current?.replaceChildren();
      setRecording(false);
    }
  }

  async function produce(req: ProduceRequest, onStep: (s: string) => void): Promise<Produced> {
    if (!req.file && !captureSupported()) {
      throw new Error("Sans fichier source, utilise Chrome, Edge ou Brave sur ordinateur.");
    }
    if (!(req.end > req.start) || req.end - req.start > 200) {
      throw new Error("Temps invalides (200 s maximum par clip).");
    }
    const controller = new AbortController();
    abort.current = controller;
    try {
      let source: Blob;
      let range = { start: req.start, end: req.end };
      let words: Word[] = [];
      const wantCaptions = req.style.captions !== "none";
      if (req.file) {
        source = req.file;
        if (wantCaptions) words = await wordsFromFile(req, req.file, controller.signal, onStep);
      } else {
        const rec = await recordFromYouTube(req, controller.signal, onStep);
        source = rec.video;
        range = { start: 0, end: rec.seconds };
        if (wantCaptions) words = await transcribe(rec.audio, req.language, controller.signal, onStep);
      }
      return await renderClip(source, { ...range, title: req.title }, req.style, words, {
        signal: controller.signal,
        onProgress: (r) => onStep(`3/3 · Rendu ${Math.round(r * 100)} % · garde cet onglet visible`),
      });
    } finally {
      if (abort.current === controller) abort.current = null;
    }
  }

  function cancel() {
    abort.current?.abort();
  }

  const overlay = recording ? (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black p-4">
      <p className="max-w-xl text-center text-sm text-amber-300">{hint}</p>
      <div
        ref={boxRef}
        className="pointer-events-none bg-zinc-950"
        style={{ width: "min(100%, calc((100vh - 140px) * 16 / 9))", aspectRatio: "16 / 9" }}
      />
      <button onClick={cancel} className="rounded-md border border-zinc-700 px-4 py-1.5 text-sm text-zinc-200 hover:bg-zinc-900">
        Annuler
      </button>
    </div>
  ) : null;

  return { produce, cancel, overlay };
}
