"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_STYLE, type ClipJob } from "@/lib/clips/options";
import { saveClipFile } from "@/lib/clips/save";
import ClipCard, { type CardState, type ClipEdit } from "./clip-card";
import { CANCELLED, useClipProducer } from "./producer";
import { inputClass } from "./ui";

type QueueItem = { key: string; jobId: string; index: number; edit?: ClipEdit };

const keyOf = (jobId: string, index: number) => `${jobId}:${index}`;

/** Contenu d'un dossier : les clips de la vidéo, leur fabrication (une à la fois) et leur historique. */
export default function Folder({
  jobs,
  file,
  onFile,
  autoJobId,
  onAutoHandled,
  reload,
  onBusyChange,
}: {
  /** Analyses de cette vidéo, la plus récente d'abord. */
  jobs: ClipJob[];
  file: File | null;
  onFile: (file: File | null) => void;
  /** Analyse dont les clips doivent être fabriqués dès qu'elle est terminée. */
  autoJobId: string | null;
  onAutoHandled: () => void;
  reload: () => Promise<void>;
  onBusyChange: (busy: boolean) => void;
}) {
  const producer = useClipProducer();
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [current, setCurrent] = useState<{ key: string; step: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [tick, setTick] = useState(0);
  const running = useRef(false);
  const cancelled = useRef(false);
  const jobsRef = useRef(jobs);
  const fileRef = useRef(file);
  jobsRef.current = jobs;
  fileRef.current = file;

  const busy = current !== null || queue.length > 0;
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  const enqueue = useCallback((items: QueueItem[]) => {
    cancelled.current = false;
    setErrors((prev) => {
      const next = { ...prev };
      for (const i of items) delete next[i.key];
      return next;
    });
    setQueue((q) => [...q, ...items.filter((i) => !q.some((x) => x.key === i.key))]);
  }, []);

  async function run(item: QueueItem) {
    const job = jobsRef.current.find((j) => j.id === item.jobId);
    const clip = job?.clips?.[item.index];
    if (!job || !clip) return;
    const existing = job.files.find((f) => f.clip_index === item.index);
    const start = item.edit?.start ?? existing?.start_s ?? clip.start;
    const end = item.edit?.end ?? existing?.end_s ?? clip.end;
    const title = item.edit?.title ?? existing?.title ?? clip.title;
    const style = item.edit?.style ?? existing?.style ?? job.options.style ?? DEFAULT_STYLE;

    setCurrent({ key: item.key, step: "Préparation…" });
    try {
      const out = await producer.produce(
        { videoId: job.video_id, language: job.options.language, start, end, title, style, file: fileRef.current },
        (step) => setCurrent({ key: item.key, step }),
      );
      setCurrent({ key: item.key, step: "Rangement dans le dossier…" });
      await saveClipFile({
        jobId: job.id,
        videoId: job.video_id,
        index: item.index,
        start,
        end,
        title,
        style,
        blob: out.blob,
        extension: out.extension,
      });
      await reload();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Fabrication impossible.";
      if (!cancelled.current && message !== CANCELLED) setErrors((prev) => ({ ...prev, [item.key]: message }));
    } finally {
      setCurrent(null);
    }
  }

  // Un seul clip à la fois : le navigateur ne sait en fabriquer qu'un.
  useEffect(() => {
    if (running.current || queue.length === 0) return;
    const [next, ...rest] = queue;
    running.current = true;
    setQueue(rest);
    void run(next).finally(() => {
      running.current = false;
      setTick((t) => t + 1);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, tick]);

  const missing = useCallback(
    (job: ClipJob) =>
      (job.clips ?? [])
        .map((_, index) => index)
        .filter((index) => !job.files.some((f) => f.clip_index === index))
        .map((index) => ({ key: keyOf(job.id, index), jobId: job.id, index })),
    [],
  );

  // Enchaîne la fabrication dès que l'analyse qui vient d'être lancée est terminée.
  useEffect(() => {
    if (!autoJobId) return;
    const job = jobs.find((j) => j.id === autoJobId);
    if (!job || job.status === "processing") return;
    if (job.status === "done") enqueue(missing(job));
    onAutoHandled();
  }, [autoJobId, jobs, enqueue, missing, onAutoHandled]);

  function cancel() {
    cancelled.current = true;
    setQueue([]);
    producer.cancel();
  }

  const stateOf = (key: string): CardState =>
    current?.key === key ? "working" : queue.some((q) => q.key === key) ? "queued" : "idle";

  const total = jobs.reduce((n, j) => n + (j.clips?.length ?? 0), 0);
  const pending = jobs.flatMap(missing);

  return (
    <div className="flex flex-col gap-4">
      {producer.overlay}

      <div className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-zinc-300">
          Fichier vidéo source de ce dossier (facultatif, il reste sur ton PC)
          <input
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/x-matroska"
            disabled={busy}
            onChange={(e) => onFile(e.target.files?.[0] ?? null)}
            className={inputClass}
          />
        </label>
        <p className="text-xs text-zinc-500">
          {file
            ? `Fichier utilisé : ${file.name}`
            : "Sans fichier, chaque clip est enregistré depuis YouTube (Chrome, Edge ou Brave sur ordinateur)."}
        </p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {busy ? (
            <button onClick={cancel} className="rounded-md border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800">
              Annuler la fabrication
            </button>
          ) : (
            pending.length > 0 && (
              <button
                onClick={() => enqueue(pending)}
                className="rounded-md bg-violet-600 px-3 py-1.5 font-medium text-white hover:bg-violet-500"
              >
                Fabriquer les {pending.length} clips manquants
              </button>
            )
          )}
          {busy && (
            <span className="text-amber-300">
              {current ? current.step : "Suite de la file…"}
              {queue.length > 0 && ` · ${queue.length} en attente`}
            </span>
          )}
          {!busy && total > 0 && pending.length === 0 && <span className="text-emerald-300">Tous les clips sont dans le dossier.</span>}
        </div>
      </div>

      {jobs.map((job) => (
        <section key={job.id} className="flex flex-col gap-3">
          <h3 className="text-xs font-medium uppercase tracking-wide text-zinc-500">
            Analyse du {new Date(job.created_at).toLocaleString("fr-FR")}
          </h3>
          {job.status === "processing" && (
            <p className="text-sm text-amber-300">Repérage des meilleurs moments, compte une à quelques minutes…</p>
          )}
          {job.status === "failed" && <p className="text-sm text-red-400">{job.error}</p>}
          {job.status === "done" &&
            job.clips?.map((clip, index) => {
              const key = keyOf(job.id, index);
              return (
                <ClipCard
                  key={key}
                  videoId={job.video_id}
                  clip={clip}
                  file={job.files.find((f) => f.clip_index === index)}
                  defaultStyle={job.options.style ?? DEFAULT_STYLE}
                  state={stateOf(key)}
                  step={current?.key === key ? current.step : ""}
                  error={errors[key]}
                  locked={busy}
                  onGenerate={(edit) => enqueue([{ key, jobId: job.id, index, edit }])}
                />
              );
            })}
        </section>
      ))}
    </div>
  );
}
