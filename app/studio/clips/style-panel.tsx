import type { Style } from "@/lib/clips/render";
import { Field, inputClass, Select } from "./ui";

export default function StylePanel({
  style,
  onChange,
  file,
  onFile,
  disabled,
  showSource = true,
}: {
  style: Style;
  onChange: (style: Style) => void;
  file?: File | null;
  onFile?: (file: File | null) => void;
  disabled: boolean;
  /** Champ « fichier source » : à l'étape de réglage, pas dans la modification d'un clip. */
  showSource?: boolean;
}) {
  const set = <K extends keyof Style>(key: K, value: Style[K]) => onChange({ ...style, [key]: value });

  return (
    <fieldset disabled={disabled} className="flex flex-col gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
      {showSource && (
        <>
          <Field label="Fichier vidéo source (facultatif, il reste sur ton PC)">
            <input
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/x-matroska"
              onChange={(e) => onFile?.(e.target.files?.[0] ?? null)}
              className={inputClass}
            />
          </Field>
          <p className="text-xs text-zinc-500">
            {file
              ? "Les clips seront découpés dans ce fichier : plus rapide, meilleure qualité, et aucune autorisation à donner."
              : "Sans fichier, chaque clip est enregistré depuis YouTube pendant sa lecture (Chrome, Edge ou Brave sur ordinateur) : le navigateur te demande d'autoriser le partage de l'onglet, et il faut compter la durée du clip pour l'enregistrement, puis autant pour le rendu. La même vidéo en MP4 (YouTube Studio, menu de la vidéo, Télécharger) est bien plus simple."}
          </p>
        </>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Select label="Format" value={style.aspect} onChange={(v) => set("aspect", v)} options={[["9:16", "9:16 · Shorts / TikTok"], ["4:5", "4:5"], ["1:1", "1:1 · carré"], ["16:9", "16:9 · paysage"]]} />
        <Select label="Cadrage" value={style.layout} onChange={(v) => set("layout", v)} options={[["fit", "Entier + fond flou"], ["fill", "Plein écran recadré"], ["gaming", "Gaming avec facecam"]]} />
        <Select label="Qualité" value={style.quality} onChange={(v) => set("quality", v)} options={[[1080, "1080p"], [720, "720p (PC lent)"]]} />
        <Select label="Sous-titres" value={style.captions} onChange={(v) => set("captions", v)} options={[["highlight", "Mot actif surligné"], ["simple", "Simples"], ["none", "Aucun"]]} />
        <Select label="Position" value={style.captionPosition} onChange={(v) => set("captionPosition", v)} options={[["bottom", "En bas"], ["middle", "Au milieu"]]} />
        <Field label="Couleur du mot actif">
          <input type="color" value={style.highlightColor} onChange={(e) => set("highlightColor", e.target.value)} className="h-10 w-full rounded-lg border border-zinc-800 bg-zinc-900" />
        </Field>
      </div>
      {style.layout === "fill" && (
        <Field label="Position du recadrage (gauche à droite)">
          <input type="range" min={0} max={1} step={0.05} value={style.focusX} onChange={(e) => set("focusX", Number(e.target.value))} />
        </Field>
      )}
      {style.layout === "gaming" && (
        <Select label="Où est la facecam ?" value={style.facecam} onChange={(v) => set("facecam", v)} options={[["tl", "En haut à gauche"], ["tr", "En haut à droite"], ["bl", "En bas à gauche"], ["br", "En bas à droite"]]} />
      )}
      <label className="flex items-center gap-2 text-sm text-zinc-300">
        <input type="checkbox" checked={style.showTitle} onChange={(e) => set("showTitle", e.target.checked)} />
        Incruster le titre en haut
      </label>
    </fieldset>
  );
}
