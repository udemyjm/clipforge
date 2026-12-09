"use client";

import { useState } from "react";
import type { Job, JobStatus } from "@/lib/types";
import { cssAspect } from "@/lib/formats";

const STATUS: Record<JobStatus, { label: string; className: string }> = {
  queued: { label: "En file", className: "bg-zinc-800 text-zinc-300" },
  processing: { label: "Génération…", className: "bg-amber-500/15 text-amber-300" },
  done: { label: "Terminée", className: "bg-emerald-500/15 text-emerald-300" },
  failed: { label: "Échec", className: "bg-red-500/15 text-red-300" },
};

export default function JobCard({
  job,
  onDelete,
}: {
  job: Job;
  onDelete: (id: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState<"download" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const status = STATUS[job.status as JobStatus] ?? STATUS.failed;
  const active = job.status === "queued" || job.status === "processing";

  async function download() {
    if (!job.video_url) return;
    setBusy("download");
    setError(null);
    try {
      const res = await fetch(job.video_url);
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `clipforge-${job.id.slice(0, 8)}.mp4`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Téléchargement impossible, réessaie.");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!window.confirm("Supprimer cette vidéo définitivement ?")) return;
    setBusy("delete");
    setError(null);
    try {
      await onDelete(job.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Suppression impossible.");
      setBusy(null);
    }
  }

  return (
    <article className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/60">
      {job.status === "done" && job.video_url && (
        <video
          src={job.video_url}
          controls
          playsInline
          preload="metadata"
          style={{ aspectRatio: cssAspect(job.aspect) }}
          className="max-h-[28rem] w-full bg-black object-contain"
        />
      )}
      {active && (
        <div
          style={{ aspectRatio: cssAspect(job.aspect) }}
          className="flex max-h-[28rem] w-full items-center justify-center bg-zinc-900"
        >
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-violet-400" />
        </div>
      )}

      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${status.className}`}>
            {status.label}
          </span>
          <span className="text-xs text-zinc-500">
            {job.aspect} · {job.duration_s} s · {new Date(job.created_at).toLocaleString("fr-FR")}
          </span>
        </div>

        <p className="text-sm text-zinc-300">{job.prompt}</p>

        {job.status === "failed" && job.error && (
          <p className="text-sm text-red-400">{job.error}</p>
        )}
        {error && <p className="text-sm text-red-400">{error}</p>}

        <div className="flex flex-wrap gap-2">
          {job.status === "done" && job.video_url && (
            <button
              onClick={download}
              disabled={busy !== null}
              className="rounded-md bg-violet-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-violet-500 disabled:opacity-50"
            >
              {busy === "download" ? "Téléchargement…" : "Télécharger"}
            </button>
          )}
          <button
            onClick={remove}
            disabled={active || busy !== null}
            title={active ? "Disponible une fois la génération terminée" : undefined}
            className="rounded-md border border-zinc-800 px-3 py-1.5 text-sm text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-40"
          >
            {busy === "delete" ? "Suppression…" : "Supprimer"}
          </button>
        </div>
      </div>
    </article>
  );
}
