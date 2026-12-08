"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Mode = "signin" | "signup";

const inputClass =
  "rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-white placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none";
const primaryButtonClass =
  "rounded-lg bg-violet-600 px-4 py-2.5 font-medium text-white transition hover:bg-violet-500 disabled:opacity-50";

function LoginForm() {
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    searchParams.get("error")
      ? "Ce lien a déjà été utilisé ou a expiré. Si tu as déjà confirmé ton email, connecte-toi avec ton mot de passe."
      : null,
  );

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);

    const supabase = createClient();

    if (mode === "signin") {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        setBusy(false);
        if (signInError.code === "email_not_confirmed") {
          setError("Email pas encore confirmé. Ouvre le lien reçu à l'inscription.");
        } else if (signInError.code === "invalid_credentials") {
          setError("Email ou mot de passe incorrect.");
        } else {
          setError(signInError.message);
        }
        return;
      }
      // Navigation complète : le middleware et les Server Components lisent les cookies de session.
      window.location.assign("/studio");
      return;
    }

    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=/studio` },
    });
    setBusy(false);

    if (signUpError) {
      setError(
        signUpError.status === 429
          ? "Trop de demandes d'email. Patiente un peu avant de réessayer."
          : signUpError.message,
      );
      return;
    }
    if (data.session) {
      window.location.assign("/studio");
      return;
    }
    setPassword("");
    setMode("signin");
    setNotice(
      "Compte créé. Ouvre l'email de confirmation, puis reviens te connecter ici. Si l'email indique que le lien est déjà utilisé, c'est bon : connecte-toi directement.",
    );
  }

  const isSignin = mode === "signin";

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <input
        type="email"
        required
        autoComplete="email"
        placeholder="toi@exemple.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className={inputClass}
      />
      <input
        type="password"
        required
        minLength={8}
        autoComplete={isSignin ? "current-password" : "new-password"}
        placeholder={isSignin ? "Mot de passe" : "Mot de passe (8 caractères minimum)"}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className={inputClass}
      />
      <button type="submit" disabled={busy} className={primaryButtonClass}>
        {busy ? "Patiente…" : isSignin ? "Se connecter" : "Créer mon compte"}
      </button>
      <button
        type="button"
        onClick={() => {
          setMode(isSignin ? "signup" : "signin");
          setError(null);
          setNotice(null);
        }}
        className="text-sm text-zinc-400 underline-offset-2 hover:text-zinc-200 hover:underline"
      >
        {isSignin ? "Pas de compte ? Créer un compte" : "Déjà un compte ? Se connecter"}
      </button>
      {notice && <p className="text-sm text-emerald-400">{notice}</p>}
      {error && <p className="text-sm text-red-400">{error}</p>}
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Connexion</h1>
        <p className="mt-1 text-sm text-zinc-400">Email et mot de passe.</p>
      </div>
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
