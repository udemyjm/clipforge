import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parseYouTubeId, type VideoPreview } from "@/lib/clips/options";

export const dynamic = "force-dynamic";

/** Aperçu rapide d'un lien YouTube (titre, chaîne, miniature) sans passer par l'IA. */
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const videoId = parseYouTubeId(new URL(request.url).searchParams.get("url") ?? "");
  if (!videoId) return NextResponse.json({ error: "Lien YouTube non reconnu." }, { status: 400 });

  const preview: VideoPreview = {
    videoId,
    title: null,
    author: null,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    embeddable: true,
  };

  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`,
      { signal: AbortSignal.timeout(8000), cache: "no-store" },
    );
    if (res.status === 404) {
      return NextResponse.json({ error: "Vidéo introuvable ou privée." }, { status: 404 });
    }
    // 401 : la vidéo existe mais son propriétaire interdit l'intégration.
    if (res.status === 401) preview.embeddable = false;
    if (res.ok) {
      const body = (await res.json()) as { title?: string; author_name?: string };
      preview.title = body.title?.slice(0, 200) ?? null;
      preview.author = body.author_name?.slice(0, 200) ?? null;
    }
  } catch (err) {
    // Aperçu dégradé (miniature seule) : l'analyse reste possible.
    console.error("[api/clips/preview] oembed indisponible :", err);
  }

  return NextResponse.json(preview, { headers: { "Cache-Control": "no-store" } });
}
