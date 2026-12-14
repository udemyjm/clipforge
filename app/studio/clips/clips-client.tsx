"use client";

import { useCallback, useEffect, useState } from "react";
import {
  COUNTS,
  LANGUAGES,
  LENGTHS,
  LENGTH_KEYS,
  parseTimestamp,
  parseYouTubeId,
  type ClipJob,
  type Language,
  type LengthKey,
} from "@/lib/clips/options";
import type { Style } from "@/lib/clips/render";
import ClipCard from "./clip-card";
import StylePanel from "./style-panel";
import { Field, inputClass, Select } from "./ui";

const DEFAULT_STYLE: Style = {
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

export default function ClipsClient() {
  const [url, setUrl] = useState("");
  const [length, setLength] = useState<LengthKey>("m");
  const [count, setCount] = useState<number>(5);
  const [language, setLanguage] = useState<Language>("auto");
  const [topic, setTopic] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [jobs, setJobs] = useState<ClipJob[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [style, setStyle] = useState<Style>(DEFAULT_STYLE);
  const [file, setFile] = useState<File | null>(null);
  const [busyClip, setBusyClip] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/clips", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setJobs(((await res.json()) as { jobs: ClipJob[] }).jobs);
    } catch {
      setError("Impossible de charger tes analyses.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const hasActive = jobs?.some((j) => j.status === "processing") ?? false;
  useEffect(() => {
    if (!hasActive) return;
    const id = setInterval(() => void load(), 5000);
    return () => clearInterval(id);
  }, [hasActive, load]);

  const job = jobs?.find((j) => j.id === selectedId) ?? jobs?.[0] ?? null;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!parseYouTubeId(url)) return setError("Lien YouTube non reconnu.");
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
        body: JSON.stringify({ url, length, count, language, topic, from: start, to: end }),
      });
      const body = (await res.json().catch(() => null)) as { id?: string; error?: string } | null;
      if (!res.ok || !body?.id) throw new Error(body?.error ?? "L'analyse n'a pas pu démarrer.");
      setSelectedId(body.id);
      setFile(null);
      setUrl("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur réseau.");
    } finally {
      setSubmitting(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Supprimer cette analyse ?")) return;
    const res = await fetch(`/api/clips/${id}`, { method: "DELETE" });
    if (!res.ok) return setError("Suppression impossible.");
    setSelectedId(null);
    await load();
  }

  return (
    <div className="flex flex-col gap-8">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field label="Lien YouTube (vidéo publique)">
          <input
            type="url"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=…"
            className={inputClass}
          />
        </Field>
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
            <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="début" className={inputClass} />
          </Field>
          <Field label="Jusqu'à">
            <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="fin" className={inputClass} />
          </Field>
        </div>
        <button
          type="submit"
          disabled={submitting || !url.trim()}
          className="rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-violet-500 disabled:opacity-50"
        >
          {submitting ? "Envoi…" : "Trouver les clips"}
        </button>
        {error && <p className="text-sm text-red-400">{error}</p>}
      </form>

      {jobs === null && !error && <p className="text-sm text-zinc-500">Chargement…</p>}

      {job && (
        <section className="flex flex-col gap-4">
          <div className="flex gap-2">
            <select
              aria-label="Analyse affichée"
              className={inputClass}
              value={job.id}
              disabled={busyClip !== null}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setFile(null);
              }}
            >
              {jobs?.map((j) => (
                <option key={j.id} value={j.id}>
                  {new Date(j.created_at).toLocaleString("fr-FR")} · {j.clips?.[0]?.title ?? j.video_id}
                </option>
              ))}
            </select>
            <button
              onClick={() => void remove(job.id)}
              disabled={busyClip !== null || job.status === "processing"}
              className="rounded-lg border border-zinc-800 px-3 text-sm text-zinc-300 hover:bg-zinc-900 disabled:opacity-40"
            >
              Supprimer
            </button>
          </div>

          {job.status === "processing" && (
            <p className="text-sm text-amber-300">Analyse en cours, compte une à quelques minutes…</p>
          )}
          {job.status === "failed" && <p className="text-sm text-red-400">{job.error}</p>}

          {job.status === "done" && job.clips && (
            <>
              <StylePanel style={style} onChange={setStyle} file={file} onFile={setFile} disabled={busyClip !== null} />
              {job.clips.map((clip, i) => (
                <ClipCard
                  key={`${job.id}-${i}`}
                  id={`${job.id}-${i}`}
                  videoId={job.video_id}
                  language={job.options.language}
                  clip={clip}
                  style={style}
                  file={file}
                  busyClip={busyClip}
                  setBusyClip={setBusyClip}
                />
              ))}
            </>
          )}
        </section>
      )}
    </div>
  );
}
