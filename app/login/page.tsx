"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type State = "idle" | "sending" | "sent" | "error";

function LoginForm() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<State>("idle");
  const [message, setMessage] = useState<string | null>(
    searchParams.get("error") ? "Le lien est invalide ou expiré. Demande-en un nouveau." : null,
  );

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("sending");
    setMessage(null);

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=/studio` },
    });

    if (error) {
      setState("error");
      setMessage(
        error.status === 429
          ? "Trop de demandes d'email. Patiente un peu avant de réessayer."
          : error.message,
      );
      return;
    }
    setState("sent");
  }

  if (state === "sent") {
    return (
      <p className="rounded-lg border border-zinc-800 bg-zinc-900 p-4 text-sm text-zinc-300">
        Lien envoyé à <span className="font-medium text-white">{email}</span>. Ouvre-le depuis le
        même navigateur.
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <input
        type="email"
        required
        autoComplete="email"
        placeholder="toi@exemple.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-white placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
      />
      <button
        type="submit"
        disabled={state === "sending"}
        className="rounded-lg bg-violet-600 px-4 py-2.5 font-medium text-white transition hover:bg-violet-500 disabled:opacity-50"
      >
        {state === "sending" ? "Envoi…" : "Recevoir un lien de connexion"}
      </button>
      {message && <p className="text-sm text-red-400">{message}</p>}
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Connexion</h1>
        <p className="mt-1 text-sm text-zinc-400">Un lien magique, pas de mot de passe.</p>
      </div>
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
