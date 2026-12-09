import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Job } from "@/lib/types";

export const dynamic = "force-dynamic";

const SIGNED_URL_TTL_S = 3600;
// Au-delà, la fonction after() a forcément été tuée (maxDuration 300 s) : le job est mort.
const STALE_AFTER_MS = 6 * 60 * 1000;

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const { data, error } = await supabase
    .from("video_jobs")
    .select("id, user_id, prompt, duration_s, aspect, status, video_path, error, created_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    console.error("[api/jobs] lecture des jobs impossible :", error.message);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }

  const now = Date.now();

  // Pas de cron : on marque ici les jobs bloqués comme échoués.
  const stale = data.filter(
    (j) =>
      (j.status === "queued" || j.status === "processing") &&
      now - new Date(j.created_at).getTime() > STALE_AFTER_MS,
  );
  if (stale.length > 0) {
    const message = "Génération interrompue (délai dépassé). Réessaie.";
    await createAdminClient()
      .from("video_jobs")
      .update({ status: "failed", error: message })
      .in(
        "id",
        stale.map((j) => j.id),
      );
    for (const j of stale) {
      j.status = "failed";
      j.error = message;
    }
  }

  const paths = data.filter((j) => j.status === "done" && j.video_path).map((j) => j.video_path!);
  const urlByPath = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await supabase.storage
      .from("videos")
      .createSignedUrls(paths, SIGNED_URL_TTL_S);
    signed?.forEach((s) => {
      if (s.path && s.signedUrl) urlByPath.set(s.path, s.signedUrl);
    });
  }

  const jobs: Job[] = data.map((j) => ({
    ...j,
    video_url: j.video_path ? (urlByPath.get(j.video_path) ?? null) : null,
  }));

  return NextResponse.json({ jobs }, { headers: { "Cache-Control": "no-store" } });
}
