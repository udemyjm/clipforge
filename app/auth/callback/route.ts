import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// N'autorise que des chemins internes (évite une open redirect).
function safeNext(next: string | null) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/studio";
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${next}`);
    console.error("[auth/callback] échange du code impossible :", error.message);
  } else {
    console.error("[auth/callback] aucun code reçu", {
      error: searchParams.get("error"),
      error_code: searchParams.get("error_code"),
      description: searchParams.get("error_description"),
    });
  }

  return NextResponse.redirect(`${origin}/login?error=auth`);
}
