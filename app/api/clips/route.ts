import { after, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { analyzeClipJob } from "@/lib/clips/analyze";
import { LENGTH_KEYS, parseYouTubeId, type ClipFile, type ClipJob } from "@/lib/clips/options";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

const DAILY_LIMIT = 5;
const STALE_AFTER_MS = 6 * 60 * 1000;
const COLUMNS = "id, video_id, video_title, video_author, options, status, clips, error, created_at";
const FILE_COLUMNS = "id, job_id, clip_index, start_s, end_s, title, style, path, size_bytes, created_at";

const seconds = z.number().min(0).max(86_400).nullable();
const styleSchema = z.object({
  aspect: z.enum(["9:16", "1:1", "4:5", "16:9"]),
  layout: z.enum(["fill", "fit", "gaming"]),
  focusX: z.number().min(0).max(1),
  facecam: z.enum(["tl", "tr", "bl", "br"]),
  captions: z.enum(["none", "simple", "highlight"]),
  highlightColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  captionPosition: z.enum(["middle", "bottom"]),
  showTitle: z.boolean(),
  quality: z.union([z.literal(720), z.literal(1080)]),
});
const bodySchema = z
  .object({
    url: z.string().max(300),
    videoTitle: z.string().trim().max(200).nullable(),
    videoAuthor: z.string().trim().max(200).nullable(),
    length: z.enum(LENGTH_KEYS),
    count: z.number().int().min(1).max(10),
    language: z.enum(["auto", "fr", "en"]),
    topic: z.string().trim().max(200),
    from: seconds,
    to: seconds,
    style: styleSchema,
  })
  .refine((b) => b.from === null || b.to === null || b.to > b.from, {
    message: "La fin de la portion doit être après le début",
  });

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const { data, error } = await supabase
    .from("clip_jobs")
    .select(COLUMNS)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    console.error("[api/clips] lecture impossible :", error.message);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
  const jobs = (data as unknown as Omit<ClipJob, "files">[]).map((j) => ({ ...j, files: [] as ClipFile[] }));

  // Clips déjà rendus, avec une URL signée d'une heure pour les lire.
  if (jobs.length > 0) {
    const { data: rows, error: filesError } = await supabase
      .from("clip_files")
      .select(FILE_COLUMNS)
      .in("job_id", jobs.map((j) => j.id))
      .order("clip_index");
    if (filesError) {
      console.error("[api/clips] lecture des fichiers impossible :", filesError.message);
      return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
    }
    const files = rows ?? [];
    const paths = files.map((f) => f.path);
    const [play, download] = await Promise.all([
      supabase.storage.from("clips").createSignedUrls(paths, 3600),
      supabase.storage.from("clips").createSignedUrls(paths, 3600, { download: true }),
    ]);
    const toMap = (r: typeof play) => new Map((r.data ?? []).map((s) => [s.path, s.signedUrl]));
    const playUrls = toMap(play);
    const downloadUrls = toMap(download);
    for (const f of files) {
      const { path, ...rest } = f;
      jobs.find((j) => j.id === f.job_id)?.files.push({
        ...(rest as unknown as ClipFile),
        url: playUrls.get(path) ?? null,
        download_url: downloadUrls.get(path) ?? null,
      });
    }
  }

  const stale = jobs.filter(
    (j) => j.status === "processing" && Date.now() - new Date(j.created_at).getTime() > STALE_AFTER_MS,
  );
  if (stale.length > 0) {
    const message = "Analyse interrompue (délai dépassé). Essaie une vidéo plus courte.";
    await createAdminClient()
      .from("clip_jobs")
      .update({ status: "failed", error: message })
      .in("id", stale.map((j) => j.id));
    for (const j of stale) Object.assign(j, { status: "failed", error: message });
  }

  return NextResponse.json({ jobs }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Requête invalide" },
      { status: 400 },
    );
  }
  const { url, videoTitle, videoAuthor, ...options } = parsed.data;
  const videoId = parseYouTubeId(url);
  if (!videoId) return NextResponse.json({ error: "Lien YouTube non reconnu" }, { status: 400 });

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const { count } = await supabase
    .from("clip_jobs")
    .select("id", { count: "exact", head: true })
    .gte("created_at", startOfDay.toISOString());
  const limitMessage = `Limite de ${DAILY_LIMIT} analyses par jour atteinte.`;
  if ((count ?? 0) >= DAILY_LIMIT) {
    return NextResponse.json({ error: limitMessage }, { status: 429 });
  }

  const { data: job, error } = await supabase
    .from("clip_jobs")
    .insert({
      user_id: user.id,
      video_id: videoId,
      video_title: videoTitle,
      video_author: videoAuthor,
      options,
    })
    .select("id")
    .single();
  if (error || !job) {
    console.error("[api/clips] insertion impossible :", error?.message);
    const limited = error?.message.includes("daily_limit_reached");
    return NextResponse.json(
      { error: limited ? limitMessage : "Création impossible" },
      { status: limited ? 429 : 500 },
    );
  }

  after(() => analyzeClipJob(job.id, videoId, options));
  return NextResponse.json({ id: job.id }, { status: 202 });
}
