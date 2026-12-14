import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024; // limite de corps de requête Vercel : 4,5 Mo

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const key = process.env.GROQ_API_KEY;
  if (!key) {
    return NextResponse.json(
      { error: "Sous-titres indisponibles : GROQ_API_KEY n'est pas configurée." },
      { status: 503 },
    );
  }

  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  const language = form?.get("language");
  if (!(audio instanceof Blob) || audio.size === 0 || audio.size > MAX_BYTES) {
    return NextResponse.json({ error: "Audio invalide ou trop lourd" }, { status: 400 });
  }

  const body = new FormData();
  body.append("file", audio, "clip.webm");
  body.append("model", "whisper-large-v3-turbo");
  body.append("response_format", "verbose_json");
  body.append("timestamp_granularities[]", "word");
  if (language === "fr" || language === "en") body.append("language", language);

  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body,
  });
  if (!res.ok) {
    console.error("[transcribe] Groq", res.status, (await res.text()).slice(0, 500));
    return NextResponse.json(
      { error: res.status === 429 ? "Quota Groq atteint, réessaie plus tard." : "Transcription impossible." },
      { status: res.status === 429 ? 429 : 502 },
    );
  }
  const data = (await res.json()) as { words?: { word: string; start: number; end: number }[] };
  return NextResponse.json({ words: data.words ?? [] });
}
