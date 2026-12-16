import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  // Les fichiers rendus sont supprimés avec l'analyse (la RLS limite tout à ses propres lignes).
  const { data: files } = await supabase.from("clip_files").select("path").eq("job_id", id);
  const paths = (files ?? []).map((f) => f.path);
  if (paths.length > 0) {
    const { error: storageError } = await supabase.storage.from("clips").remove(paths);
    if (storageError) {
      console.error("[api/clips] suppression des fichiers impossible :", storageError.message);
      return NextResponse.json({ error: "Suppression impossible" }, { status: 500 });
    }
  }

  const { error } = await supabase.from("clip_jobs").delete().eq("id", id);
  if (error) return NextResponse.json({ error: "Suppression impossible" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
