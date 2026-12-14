import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import StudioClient from "./studio-client";
import StudioNav from "./nav";

export default async function StudioPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <header className="mb-8 flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold tracking-tight">ClipForge</h1>
        <form action="/auth/signout" method="post" className="flex items-center gap-3 text-sm">
          <span className="hidden truncate text-zinc-500 sm:inline">{user.email}</span>
          <button
            type="submit"
            className="rounded-md border border-zinc-800 px-3 py-1.5 text-zinc-300 transition hover:bg-zinc-900"
          >
            Déconnexion
          </button>
        </form>
      </header>
      <StudioNav active="generate" />
      <StudioClient />
    </main>
  );
}
