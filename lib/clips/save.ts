// Range un clip rendu dans le dossier de sa vidéo : Storage "clips" + ligne clip_files.
// Exécuté dans le navigateur avec la session de l'utilisateur (la RLS limite tout à son dossier).
import { createClient } from "@/lib/supabase/client";
import type { Json } from "@/lib/database.types";
import type { Style } from "./render";

export function slugify(text: string): string {
  const slug = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return slug || "clip";
}

export type SaveInput = {
  jobId: string;
  videoId: string;
  index: number;
  start: number;
  end: number;
  title: string;
  style: Style;
  blob: Blob;
  extension: "mp4" | "webm";
};

export async function saveClipFile(input: SaveInput): Promise<void> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Session expirée : reconnecte-toi.");

  const { data: previous } = await supabase
    .from("clip_files")
    .select("path")
    .eq("job_id", input.jobId)
    .eq("clip_index", input.index)
    .maybeSingle();

  // Le nom de fichier lisible sert aussi au téléchargement.
  const path = `${user.id}/${input.videoId}/${slugify(input.title)}-${input.index + 1}-${Date.now().toString(36)}.${input.extension}`;
  const { error: uploadError } = await supabase.storage.from("clips").upload(path, input.blob, {
    contentType: input.extension === "mp4" ? "video/mp4" : "video/webm",
    cacheControl: "3600",
  });
  if (uploadError) {
    console.error("[clips] envoi impossible :", uploadError.message);
    throw new Error(
      /exceed|too large|size/i.test(uploadError.message)
        ? "Clip trop lourd pour le stockage (50 Mo max). Choisis 720p ou un clip plus court."
        : "Envoi du clip impossible.",
    );
  }

  const { error } = await supabase.from("clip_files").upsert(
    {
      user_id: user.id,
      job_id: input.jobId,
      video_id: input.videoId,
      clip_index: input.index,
      start_s: input.start,
      end_s: input.end,
      title: input.title.slice(0, 200),
      style: input.style as unknown as Json,
      path,
      size_bytes: input.blob.size,
    },
    { onConflict: "job_id,clip_index" },
  );
  if (error) {
    console.error("[clips] enregistrement impossible :", error.message);
    await supabase.storage.from("clips").remove([path]);
    throw new Error("Enregistrement du clip impossible.");
  }

  if (previous?.path) await supabase.storage.from("clips").remove([previous.path]);
}
