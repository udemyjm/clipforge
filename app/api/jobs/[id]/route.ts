import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  // La RLS garantit qu'on ne retrouve que ses propres jobs.
  const { data: job, error } = await supabase
    .from("video_jobs")
    .select("id, status, video_path")
    .eq("id", id)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  if (!job) return NextResponse.json({ error: "Job introuvable" }, { status: 404 });

  // Supprimer un job en cours laisserait un fichier orphelin quand after() terminera.
  if (job.status === "queued" || job.status === "processing") {
    return NextResponse.json({ error: "Génération en cours, attends la fin." }, { status: 409 });
  }

  if (job.video_path) {
    const { error: storageError } = await supabase.storage.from("videos").remove([job.video_path]);
    if (storageError) {
      return NextResponse.json({ error: "Suppression du fichier impossible" }, { status: 500 });
    }
  }

  const { error: deleteError } = await supabase.from("video_jobs").delete().eq("id", id);
  if (deleteError) return NextResponse.json({ error: "Suppression impossible" }, { status: 500 });

  return NextResponse.json({ ok: true });
}
