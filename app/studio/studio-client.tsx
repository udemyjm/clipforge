"use client";

import { useCallback, useEffect, useState } from "react";
import type { Job } from "@/lib/types";
import { ASPECTS, ASPECT_KEYS, DEFAULT_ASPECT, DURATIONS, type Aspect } from "@/lib/formats";
import JobCard from "./job-card";

const MAX_PROMPT = 500;
const POLL_MS = 5000;

export default function StudioClient() {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [duration, setDuration] = useState<number>(3);
  const [aspect, setAspect] = useState<Aspect>(DEFAULT_ASPECT);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/jobs", { cache: "no-store" });
      if (!res.ok) throw new Error("Impossible de charger tes vidéos.");
      const data = (await res.json()) as { jobs: Job[] };
      setJobs(data.jobs);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Erreur réseau.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Polling toutes les 5 s tant qu'un job est en cours.
  const hasActive = jobs?.some((j) => j.status === "queued" || j.status === "processing") ?? false;
  useEffect(() => {
    if (!hasActive) return;
    const id = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(id);
  }, [hasActive, load]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, durationS: duration, aspect }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "La génération n'a pas pu démarrer.");
      }
      setPrompt("");
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Erreur réseau.");
    } finally {
      setSubmitting(false);
    }
  }

  const onDelete = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/jobs/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "Suppression impossible.");
      }
      setJobs((prev) => prev?.filter((j) => j.id !== id) ?? prev);
    },
    [],
  );

  return (
    <div className="flex flex-col gap-10">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div>
          <label htmlFor="prompt" className="mb-1.5 block text-sm font-medium text-zinc-300">
            Décris ta vidéo
          </label>
          <textarea
            id="prompt"
            required
            minLength={3}
            maxLength={MAX_PROMPT}
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="A red fox running through a snowy forest at sunrise, wide shot, cinematic"
            className="w-full resize-y rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
          />
          <div className="mt-1 flex items-start justify-between gap-3 text-xs text-zinc-500">
            <p>
              Écris en <strong className="font-medium text-zinc-400">anglais</strong>, avec une scène complète
              (sujet, action, décor, lumière) : le modèle suit bien mieux.
            </p>
            <p className="shrink-0">
              {prompt.length}/{MAX_PROMPT}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="sm:w-40">
            <label htmlFor="duration" className="mb-1.5 block text-sm font-medium text-zinc-300">
              Durée
            </label>
            <select
              id="duration"
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
            >
              {DURATIONS.map((d) => (
                <option key={d} value={d}>
                  {d} secondes
                </option>
              ))}
            </select>
          </div>
          <div className="sm:w-48">
            <label htmlFor="aspect" className="mb-1.5 block text-sm font-medium text-zinc-300">
              Format
            </label>
            <select
              id="aspect"
              value={aspect}
              onChange={(e) => setAspect(e.target.value as Aspect)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
            >
              {ASPECT_KEYS.map((k) => (
                <option key={k} value={k}>
                  {ASPECTS[k].label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={submitting || prompt.trim().length < 3}
            className="rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-violet-500 disabled:opacity-50 sm:flex-1"
          >
            {submitting ? "Envoi…" : "Générer"}
          </button>
        </div>

        {formError && <p className="text-sm text-red-400">{formError}</p>}
      </form>

      <section className="flex flex-col gap-4">
        <h2 className="text-sm font-medium uppercase tracking-wide text-zinc-500">Tes vidéos</h2>

        {jobs === null && !loadError && <p className="text-sm text-zinc-500">Chargement…</p>}

        {loadError && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-red-900/50 bg-red-950/30 p-3 text-sm text-red-300">
            <span>{loadError}</span>
            <button
              onClick={() => void load()}
              className="rounded-md border border-red-900 px-3 py-1 hover:bg-red-950"
            >
              Réessayer
            </button>
          </div>
        )}

        {jobs?.length === 0 && (
          <p className="text-sm text-zinc-500">Rien pour l&apos;instant. Lance ta première génération.</p>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {jobs?.map((job) => (
            <JobCard key={job.id} job={job} onDelete={onDelete} />
          ))}
        </div>
      </section>
    </div>
  );
}
