import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { ASPECT_KEYS, DEFAULT_ASPECT, type Aspect } from "@/lib/formats";
import { generateVideo, ProviderError, QuotaExceededError } from "@/lib/providers";

type JobInput = { id: string; user_id: string; prompt: string; duration_s: number; aspect: string };

function toAspect(value: string): Aspect {
  return (ASPECT_KEYS as string[]).includes(value) ? (value as Aspect) : DEFAULT_ASPECT;
}

function userMessage(err: unknown): string {
  if (err instanceof QuotaExceededError) {
    return "Quota GPU du jour épuisé côté Hugging Face. Réessaie plus tard.";
  }
  const message = err instanceof Error ? err.message : "Erreur inconnue";
  return message.slice(0, 500);
}

/** Exécuté en arrière-plan via after(). Utilise le service role : pas de session utilisateur ici. */
export async function processJob(job: JobInput) {
  const admin = createAdminClient();

  try {
    await admin.from("video_jobs").update({ status: "processing" }).eq("id", job.id);

    const { videoUrl } = await generateVideo(job.prompt, job.duration_s, toAspect(job.aspect));

    // Ne jamais envoyer le token hors de Hugging Face.
    const headers: Record<string, string> = {};
    const host = new URL(videoUrl).hostname;
    if (process.env.HF_TOKEN && (host.endsWith(".hf.space") || host.endsWith("huggingface.co"))) {
      headers.Authorization = `Bearer ${process.env.HF_TOKEN}`;
    }
    const res = await fetch(videoUrl, { headers });
    if (!res.ok) {
      throw new ProviderError(`Téléchargement de la vidéo impossible (${res.status})`, "download");
    }
    const bytes = new Uint8Array(await res.arrayBuffer());

    const path = `${job.user_id}/${job.id}.mp4`;
    const { error: uploadError } = await admin.storage
      .from("videos")
      .upload(path, bytes, { contentType: "video/mp4", upsert: true });
    if (uploadError) throw new Error(`Upload impossible : ${uploadError.message}`);

    await admin
      .from("video_jobs")
      .update({ status: "done", video_path: path, error: null })
      .eq("id", job.id);
  } catch (err) {
    console.error(`[job ${job.id}]`, err);
    const { error } = await admin
      .from("video_jobs")
      .update({ status: "failed", error: userMessage(err) })
      .eq("id", job.id);
    if (error) console.error(`[job ${job.id}] mise à jour 'failed' impossible`, error);
  }
}
