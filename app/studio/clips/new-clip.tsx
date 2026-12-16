"use client";

import { useState } from "react";
import {
  COUNTS,
  DEFAULT_STYLE,
  LANGUAGES,
  LENGTHS,
  LENGTH_KEYS,
  parseTimestamp,
  parseYouTubeId,
  type Language,
  type LengthKey,
  type VideoPreview,
} from "@/lib/clips/options";
import type { Style } from "@/lib/clips/render";
import StylePanel from "./style-panel";
import { Field, inputClass, Select } from "./ui";

function StepTitle({ n, children, done }: { n: number; children: React.ReactNode; done?: boolean }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-200">
      <span
        className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${
          done ? "bg-emerald-600 text-white" : "bg-violet-600 text-white"
        }`}
      >
        {done ? "✓" : n}
      </span>
      {children}
    </h2>
  );
}

export default function NewClip({
  busy,
  onStarted,
}: {
  /** Une génération est déjà en cours dans le navigateur. */
  busy: boolean;
  onStarted: (info: { videoId: string; jobId: string; file: File | null }) => void;
}) {
  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<VideoPreview | null>(null);
  const [checking, setChecking] = useState(false);
  const [length, setLength] = useState<LengthKey>("m");
  const [count, setCount] = useState<number>(5);
  const [language, setLanguage] = useState<Language>("auto");
  const [topic, setTopic] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [style, setStyle] = useState<Style>(DEFAULT_STYLE);
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPreview(null);
    if (!parseYouTubeId(url)) return setError("Lien YouTube non reconnu.");
    setChecking(true);
    try {
      const res = await fetch(`/api/clips/preview?url=${encodeURIComponent(url.trim())}`, { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as (VideoPreview & { error?: string }) | null;
      if (!res.ok || !body?.videoId) throw new Error(body?.error ?? "Impossible d'analyser ce lien.");
      setPreview(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau.");
    } finally {
      setChecking(false);
    }
  }

  async function launch() {
    if (!preview) return;
    setError(null);
    const start = from.trim() ? parseTimestamp(from) : null;
    const end = to.trim() ? parseTimestamp(to) : null;
    if ((from.trim() && start === null) || (to.trim() && end === null)) {
      return setError("Format de temps attendu : 12:30 ou 1:02:00.");
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/clips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: `https://www.youtube.com/watch?v=${preview.videoId}`,
          videoTitle: preview.title,
          videoAuthor: preview.author,
          length,
          count,
          language,
          topic,
          from: start,
          to: end,
          style,
        }),
      });
      const body = (await res.json().catch(() => null)) as { id?: string; error?: string } | null;
      if (!res.ok || !body?.id) throw new Error(body?.error ?? "La génération n'a pas pu démarrer.");
      onStarted({ videoId: preview.videoId, jobId: body.id, file });
      setUrl("");
      setPreview(null);
      setFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="flex flex-col gap-5 rounded-xl border border-zinc-800 bg-zinc-950 p-4 sm:p-5">
      <h1 className="text-lg font-semibold tracking-tight">Nouveau clip</h1>

      <form onSubmit={check} className="flex flex-col gap-3">
        <StepTitle n={1} done={preview !== null}>
          Lien de la vidéo
        </StepTitle>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="url"
            required
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setPreview(null);
            }}
            placeholder="https://www.youtube.com/watch?v=…"
            aria-label="Lien YouTube"
            className={inputClass}
          />
          <button
            type="submit"
            disabled={checking || !url.trim()}
            className="shrink-0 rounded-lg border border-zinc-700 px-5 py-2.5 text-sm font-medium text-zinc-100 transition hover:bg-zinc-900 disabled:opacity-50"
          >
            {checking ? "Analyse…" : "Analyser le lien"}
          </button>
        </div>
      </form>

      {preview && (
        <div className="flex gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview.thumbnail} alt="" className="aspect-video w-36 shrink-0 rounded-lg bg-black object-cover sm:w-48" />
          <div className="flex min-w-0 flex-col justify-center gap-1">
            <p className="line-clamp-2 font-medium text-zinc-100">{preview.title ?? "Vidéo YouTube"}</p>
            {preview.author && <p className="text-sm text-zinc-400">{preview.author}</p>}
            {!preview.embeddable && (
              <p className="text-xs text-amber-300">
                L&apos;intégration est interdite sur cette vidéo : l&apos;enregistrement depuis YouTube sera impossible,
                ajoute le fichier source ci-dessous.
              </p>
            )}
          </div>
        </div>
      )}

      {preview && (
        <>
          <div className="flex flex-col gap-3">
            <StepTitle n={2}>Réglages de la génération</StepTitle>
            <div className="flex flex-col gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
              <p className="text-sm font-medium text-zinc-300">Moments à trouver</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <Select label="Durée des clips" value={length} onChange={setLength} options={LENGTH_KEYS.map((k) => [k, LENGTHS[k].label] as const)} />
                <Select label="Nombre" value={count} onChange={setCount} options={COUNTS.map((n) => [n, `${n} clips`] as const)} />
                <Select label="Langue" value={language} onChange={setLanguage} options={Object.entries(LANGUAGES) as [Language, string][]} />
              </div>
              <Field label="Moments recherchés (optionnel)">
                <input
                  value={topic}
                  maxLength={200}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="ex. les anecdotes drôles, les conseils sur l'argent"
                  className={inputClass}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Analyser à partir de">
                  <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="début (ex. 12:30)" className={inputClass} />
                </Field>
                <Field label="Jusqu'à">
                  <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="fin" className={inputClass} />
                </Field>
              </div>
            </div>
            <p className="text-sm font-medium text-zinc-300">Format des clips</p>
            <StylePanel style={style} onChange={setStyle} file={file} onFile={setFile} disabled={submitting} />
          </div>

          <div className="flex flex-col gap-3">
            <StepTitle n={3}>Génération</StepTitle>
            <button
              onClick={() => void launch()}
              disabled={submitting || busy}
              className="rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-violet-500 disabled:opacity-50"
            >
              {submitting ? "Envoi…" : "Lancer la génération des clips"}
            </button>
            {busy && <p className="text-xs text-amber-300">Une génération est en cours : attends sa fin ou annule-la.</p>}
            <p className="text-xs text-zinc-500">
              Les moments sont d&apos;abord repérés, puis chaque clip est fabriqué au format choisi et rangé dans le dossier de la vidéo.
              Garde cet onglet ouvert et visible pendant la fabrication.
            </p>
          </div>
        </>
      )}

      {error && <p className="text-sm text-red-400">{error}</p>}
    </section>
  );
}
