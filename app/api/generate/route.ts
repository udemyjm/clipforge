import { after, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { ASPECT_KEYS, DEFAULT_ASPECT, MAX_DURATION_S } from "@/lib/formats";
import { processJob } from "@/lib/jobs/process";

export const maxDuration = 300; // Vercel Hobby : plafond 300 s (applique aussi à after())

const DAILY_LIMIT = 3;

const bodySchema = z.object({
  prompt: z.string().trim().min(3, "Prompt trop court").max(500, "500 caractères maximum"),
  durationS: z.number().int().min(2).max(MAX_DURATION_S).default(3),
  aspect: z.enum(ASPECT_KEYS).default(DEFAULT_ASPECT),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Corps JSON invalide" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Requête invalide" },
      { status: 400 },
    );
  }
  const { prompt, durationS, aspect } = parsed.data;

  // Limite : 3 jobs par jour (UTC). Doublée d'un trigger SQL.
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const { count, error: countError } = await supabase
    .from("video_jobs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("created_at", startOfDay.toISOString());
  if (countError) {
    console.error("[api/generate] comptage des jobs impossible :", countError.message);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
  if ((count ?? 0) >= DAILY_LIMIT) {
    return NextResponse.json(
      { error: `Limite de ${DAILY_LIMIT} vidéos par jour atteinte. Reviens demain.` },
      { status: 429 },
    );
  }

  const { data: job, error: insertError } = await supabase
    .from("video_jobs")
    .insert({ user_id: user.id, prompt, duration_s: durationS, aspect, status: "queued" })
    .select("id, user_id, prompt, duration_s, aspect, status, video_path, error, created_at")
    .single();
  if (insertError || !job) {
    if (insertError) console.error("[api/generate] insertion du job impossible :", insertError.message);
    const limited = insertError?.message.includes("daily_limit_reached");
    return NextResponse.json(
      { error: limited ? "Limite journalière atteinte." : "Création du job impossible" },
      { status: limited ? 429 : 500 },
    );
  }

  after(() => processJob(job));

  return NextResponse.json({ job }, { status: 202 });
}
