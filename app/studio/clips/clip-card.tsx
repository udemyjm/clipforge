"use client";

import { useState } from "react";
import { formatTime, parseTimestamp, type Clip, type ClipFile } from "@/lib/clips/options";
import type { Style } from "@/lib/clips/render";
import StylePanel from "./style-panel";
import { Field, inputClass } from "./ui";

export type ClipEdit = { start: number; end: number; title: string; style: Style };
export type CardState = "idle" | "queued" | "working";

export default function ClipCard({
  videoId,
  clip,
  file,
  defaultStyle,
  state,
  step,
  error,
  locked,
  onGenerate,
}: {
  videoId: string;
  clip: Clip;
  /** Clip déjà fabriqué, s'il existe. */
  file: ClipFile | undefined;
  /** Format choisi à l'étape de réglage, utilisé tant que le clip n'a pas été modifié. */
  defaultStyle: Style;
  state: CardState;
  step: string;
  error: string | undefined;
  /** Un autre clip est en cours de fabrication : on ne peut pas en lancer un second. */
  locked: boolean;
  onGenerate: (edit?: ClipEdit) => void;
}) {
  const baseStart = file?.start_s ?? clip.start;
  const baseEnd = file?.end_s ?? clip.end;
  const baseTitle = file?.title ?? clip.title;
  const baseStyle = file?.style ?? defaultStyle;

  const [editing, setEditing] = useState(false);
  const [from, setFrom] = useState(formatTime(baseStart));
  const [to, setTo] = useState(formatTime(baseEnd));
  const [title, setTitle] = useState(baseTitle);
  const [style, setStyle] = useState<Style>(baseStyle);
  const [source, setSource] = useState(false);

  const start = parseTimestamp(from);
  const end = parseTimestamp(to);
  const valid = start !== null && end !== null && end > start && end - start <= 200 && title.trim() !== "";
  const tags = clip.hashtags.map((h) => `#${h}`).join(" ");
  const shown = file?.style ?? style;
  const [aw, ah] = shown.aspect.split(":").map(Number);
  const busy = state !== "idle";

  function regenerate() {
    if (!valid || start === null || end === null) return;
    setEditing(false);
    onGenerate({ start, end, title: title.trim(), style });
  }

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-medium text-zinc-100">{baseTitle}</h3>
        <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
          Score {clip.score}
        </span>
      </div>
      <p className="text-sm text-zinc-400">{clip.reason}</p>
      <p className="text-sm text-violet-300">{tags}</p>

      {/* Résultat : le clip fabriqué, au format demandé. */}
      <div className="mx-auto w-full" style={{ maxWidth: `min(100%, ${Math.round((28 * aw) / ah)}rem)` }}>
        {file?.url && state !== "working" ? (
          <video
            key={file.id}
            src={file.url}
            controls
            playsInline
            preload="metadata"
            style={{ aspectRatio: `${aw} / ${ah}` }}
            className="w-full rounded-lg bg-black"
          />
        ) : (
          <div
            style={{ aspectRatio: `${aw} / ${ah}` }}
            className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-700 bg-black/40 p-4 text-center text-sm"
          >
            {state === "working" && <span className="text-amber-300">{step || "Préparation…"}</span>}
            {state === "queued" && <span className="text-zinc-400">En attente…</span>}
            {state === "idle" && <span className="text-zinc-500">Clip pas encore fabriqué</span>}
          </div>
        )}
      </div>
      {file && (
        <p className="text-center text-xs text-zinc-500">
          {formatTime(file.start_s)} → {formatTime(file.end_s)} · {file.style.aspect} · {file.style.quality}p ·{" "}
          {(file.size_bytes / 1_000_000).toFixed(1)} Mo
        </p>
      )}

      {source && (
        <iframe
          title={`Passage d'origine : ${baseTitle}`}
          src={`https://www.youtube-nocookie.com/embed/${videoId}?start=${Math.floor(baseStart)}&end=${Math.ceil(baseEnd)}&autoplay=1&rel=0`}
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
          className="aspect-video w-full rounded-lg bg-black"
        />
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {file?.download_url && (
          <a href={file.download_url} className="rounded-md bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-500">
            Télécharger
          </a>
        )}
        {!file && state === "idle" && (
          <button
            onClick={() => onGenerate()}
            disabled={locked}
            className="rounded-md bg-violet-600 px-3 py-1.5 font-medium text-white hover:bg-violet-500 disabled:opacity-50"
          >
            Fabriquer ce clip
          </button>
        )}
        <button
          onClick={() => setEditing((e) => !e)}
          disabled={busy}
          className="rounded-md border border-zinc-800 px-3 py-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
        >
          {editing ? "Fermer" : "Modifier"}
        </button>
        <button onClick={() => setSource((s) => !s)} className="rounded-md border border-zinc-800 px-3 py-1.5 text-zinc-300 hover:bg-zinc-800">
          {source ? "Masquer l'original" : "Voir l'original"}
        </button>
        <button
          onClick={() => void navigator.clipboard.writeText(`${baseTitle}\n${tags}`)}
          className="rounded-md border border-zinc-800 px-3 py-1.5 text-zinc-300 hover:bg-zinc-800"
        >
          Copier titre + hashtags
        </button>
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}

      {editing && (
        <div className="flex flex-col gap-3 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
          <Field label="Titre">
            <input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
          </Field>
          <div className="flex items-center gap-2 text-sm text-zinc-500">
            <input aria-label="Début" value={from} onChange={(e) => setFrom(e.target.value)} className={`${inputClass} w-24`} />
            à
            <input aria-label="Fin" value={to} onChange={(e) => setTo(e.target.value)} className={`${inputClass} w-24`} />
            <span>{valid && start !== null && end !== null ? `${Math.round(end - start)} s` : "temps invalides (200 s max)"}</span>
          </div>
          <StylePanel style={style} onChange={setStyle} disabled={false} showSource={false} />
          <button
            onClick={regenerate}
            disabled={!valid || locked}
            className="self-start rounded-md bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-50"
          >
            Fabriquer à nouveau avec ces réglages
          </button>
        </div>
      )}
    </article>
  );
}
