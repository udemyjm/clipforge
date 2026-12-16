"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ClipJob } from "@/lib/clips/options";
import Folder from "./folder";
import NewClip from "./new-clip";

type VideoFolder = { videoId: string; title: string; author: string | null; jobs: ClipJob[]; clipCount: number };

/** Un dossier par vidéo : toutes ses analyses et ses clips, la plus récente en tête. */
function groupByVideo(jobs: ClipJob[]): VideoFolder[] {
  const map = new Map<string, VideoFolder>();
  for (const job of jobs) {
    let folder = map.get(job.video_id);
    if (!folder) {
      folder = { videoId: job.video_id, title: "", author: null, jobs: [], clipCount: 0 };
      map.set(job.video_id, folder);
    }
    folder.jobs.push(job);
    folder.title ||= job.video_title ?? "";
    folder.author ??= job.video_author;
    folder.clipCount += job.files.length;
  }
  for (const f of map.values()) f.title ||= `Vidéo ${f.videoId}`;
  return [...map.values()];
}

export default function ClipsClient() {
  const [jobs, setJobs] = useState<ClipJob[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [autoJobId, setAutoJobId] = useState<string | null>(null);
  const [sourceFiles, setSourceFiles] = useState<Record<string, File | null>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/clips", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setJobs(((await res.json()) as { jobs: ClipJob[] }).jobs);
    } catch {
      setError("Impossible de charger tes dossiers.");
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

  // Verrou : fabrication en cours, ou analyse lancée dont les clips ne sont pas encore pris en charge.
  const locked = busy || autoJobId !== null;
  const folders = useMemo(() => groupByVideo(jobs ?? []), [jobs]);
  const open = folders.find((f) => f.videoId === openId) ?? null;

  const onAutoHandled = useCallback(() => setAutoJobId(null), []);

  async function onStarted(info: { videoId: string; jobId: string; file: File | null }) {
    setError(null);
    setSourceFiles((prev) => ({ ...prev, [info.videoId]: info.file }));
    setOpenId(info.videoId);
    setAutoJobId(info.jobId);
    await load();
  }

  async function removeFolder(folder: VideoFolder) {
    if (!window.confirm(`Supprimer le dossier « ${folder.title} » et ses ${folder.clipCount} clips ?`)) return;
    const results = await Promise.all(folder.jobs.map((j) => fetch(`/api/clips/${j.id}`, { method: "DELETE" })));
    if (results.some((r) => !r.ok)) setError("Suppression incomplète, réessaie.");
    if (openId === folder.videoId) setOpenId(null);
    await load();
  }

  return (
    <div className="flex flex-col gap-8">
      <NewClip busy={locked} onStarted={onStarted} />

      {error && <p className="text-sm text-red-400">{error}</p>}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Mes vidéos</h2>
        {jobs === null && !error && <p className="text-sm text-zinc-500">Chargement…</p>}
        {jobs !== null && folders.length === 0 && (
          <p className="text-sm text-zinc-500">Aucun dossier pour l&apos;instant : colle un lien ci-dessus.</p>
        )}

        {folders.map((folder) => {
          const isOpen = folder.videoId === open?.videoId;
          return (
            <div key={folder.videoId} className="flex flex-col gap-4 rounded-xl border border-zinc-800 p-3">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setOpenId(isOpen ? null : folder.videoId)}
                  disabled={locked && !isOpen}
                  aria-expanded={isOpen}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-50"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`https://i.ytimg.com/vi/${folder.videoId}/mqdefault.jpg`}
                    alt=""
                    className="aspect-video w-24 shrink-0 rounded-md bg-black object-cover"
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium text-zinc-100">📁 {folder.title}</span>
                    <span className="truncate text-xs text-zinc-500">
                      {[folder.author, `${folder.clipCount} clip${folder.clipCount > 1 ? "s" : ""} prêt${folder.clipCount > 1 ? "s" : ""}`, new Date(folder.jobs[0].created_at).toLocaleDateString("fr-FR")]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="shrink-0 text-zinc-500">{isOpen ? "▲" : "▼"}</span>
                </button>
                <button
                  onClick={() => void removeFolder(folder)}
                  disabled={locked || folder.jobs.some((j) => j.status === "processing")}
                  className="shrink-0 rounded-lg border border-zinc-800 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-900 disabled:opacity-40"
                >
                  Supprimer
                </button>
              </div>

              {isOpen && (
                <Folder
                  key={folder.videoId}
                  jobs={folder.jobs}
                  file={sourceFiles[folder.videoId] ?? null}
                  onFile={(f) => setSourceFiles((prev) => ({ ...prev, [folder.videoId]: f }))}
                  autoJobId={autoJobId}
                  onAutoHandled={onAutoHandled}
                  reload={load}
                  onBusyChange={setBusy}
                />
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
