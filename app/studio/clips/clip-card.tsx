"use client";

import { useEffect, useRef, useState } from "react";
import { formatTime, parseTimestamp, type Clip, type Language } from "@/lib/clips/options";
import { extractAudio, renderClip, type Style, type Word } from "@/lib/clips/render";
import { inputClass } from "./ui";

export default function ClipCard({
  id,
  videoId,
  language,
  clip,
  style,
  file,
  busyClip,
  setBusyClip,
}: {
  id: string;
  videoId: string;
  language: Language;
  clip: Clip;
  style: Style;
  file: File | null;
  busyClip: string | null;
  setBusyClip: (id: string | null) => void;
}) {
  const [from, setFrom] = useState(formatTime(clip.start));
  const [to, setTo] = useState(formatTime(clip.end));
  const [preview, setPreview] = useState(false);
  const [step, setStep] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState<{ url: string; name: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const transcript = useRef<{ key: string; words: Word[] } | null>(null);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => () => void (output && URL.revokeObjectURL(output.url)), [output]);

  const start = parseTimestamp(from);
  const end = parseTimestamp(to);
  const valid = start !== null && end !== null && end > start && end - start <= 200;
  const busy = busyClip === id;

  async function getWords(source: File, s: number, e: number, signal: AbortSignal): Promise<Word[]> {
    const key = `${source.name}:${source.size}:${s}:${e}`;
    if (transcript.current?.key === key) return transcript.current.words;
    const audio = await extractAudio(source, s, e, {
      signal,
      onProgress: (r) => setStep(`1/2 · Écoute du son ${Math.round(r * 100)} %`),
    });
    setStep("1/2 · Transcription…");
    const form = new FormData();
    form.append("audio", audio);
    form.append("language", language);
    const res = await fetch("/api/transcribe", { method: "POST", body: form, signal });
    const body = (await res.json().catch(() => null)) as { words?: Word[]; error?: string } | null;
    if (!res.ok || !body?.words) throw new Error(body?.error ?? "Transcription impossible.");
    transcript.current = { key, words: body.words };
    return body.words;
  }

  async function exportClip() {
    if (!file || !valid) return;
    const controller = new AbortController();
    abort.current = controller;
    setBusyClip(id);
    setError(null);
    setOutput(null);
    try {
      const words = style.captions === "none" ? [] : await getWords(file, start, end, controller.signal);
      const { blob, extension } = await renderClip(file, { start, end, title: clip.title }, style, words, {
        signal: controller.signal,
        onProgress: (r) => setStep(`Rendu ${Math.round(r * 100)} % · garde cet onglet visible`),
      });
      const slug = clip.title.normalize("NFD").replace(/[^\w ]/g, "").trim().replace(/ +/g, "-").slice(0, 50);
      setOutput({ url: URL.createObjectURL(blob), name: `${slug || "clip"}.${extension}` });
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Export impossible.");
    } finally {
      setStep("");
      setBusyClip(null);
    }
  }

  const tags = clip.hashtags.map((h) => `#${h}`).join(" ");

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-medium text-zinc-100">{clip.title}</h3>
        <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
          Score {clip.score}
        </span>
      </div>
      <p className="text-sm text-zinc-400">{clip.reason}</p>
      <p className="text-sm text-violet-300">{tags}</p>

      <div className="flex items-center gap-2 text-sm text-zinc-500">
        <input aria-label="Début" value={from} onChange={(e) => setFrom(e.target.value)} disabled={busy} className={`${inputClass} w-24`} />
        à
        <input aria-label="Fin" value={to} onChange={(e) => setTo(e.target.value)} disabled={busy} className={`${inputClass} w-24`} />
        <span>{valid ? `${Math.round(end - start)} s` : "temps invalides (200 s max)"}</span>
      </div>

      {preview && valid && (
        <iframe
          title={clip.title}
          src={`https://www.youtube-nocookie.com/embed/${videoId}?start=${Math.floor(start)}&end=${Math.ceil(end)}&autoplay=1&rel=0`}
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
          className="aspect-video w-full rounded-lg bg-black"
        />
      )}
      {output && <video src={output.url} controls playsInline className="max-h-[28rem] w-full rounded-lg bg-black" />}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button onClick={() => setPreview((p) => !p)} disabled={!valid} className="rounded-md border border-zinc-800 px-3 py-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40">
          {preview ? "Fermer l'aperçu" : "Aperçu"}
        </button>
        {busy ? (
          <button onClick={() => abort.current?.abort()} className="rounded-md border border-zinc-800 px-3 py-1.5 text-zinc-300 hover:bg-zinc-800">
            Annuler
          </button>
        ) : (
          <button
            onClick={() => void exportClip()}
            disabled={!file || !valid || busyClip !== null}
            title={file ? undefined : "Choisis d'abord le fichier vidéo"}
            className="rounded-md bg-violet-600 px-3 py-1.5 font-medium text-white hover:bg-violet-500 disabled:opacity-50"
          >
            Exporter
          </button>
        )}
        {output && (
          <a href={output.url} download={output.name} className="rounded-md bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-500">
            Télécharger
          </a>
        )}
        <button onClick={() => void navigator.clipboard.writeText(`${clip.title}\n${tags}`)} className="rounded-md border border-zinc-800 px-3 py-1.5 text-zinc-300 hover:bg-zinc-800">
          Copier titre + hashtags
        </button>
        {busy && <span className="text-amber-300">{step}</span>}
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}
    </article>
  );
}
