"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Step = "email" | "code";

const inputClass =
  "rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-white placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none";
const primaryButtonClass =
  "rounded-lg bg-violet-600 px-4 py-2.5 font-medium text-white transition hover:bg-violet-500 disabled:opacity-50";

function LoginForm() {
  const searchParams = useSearchParams();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(
    searchParams.get("error")
      ? "Ce lien a déjà été utilisé ou a expiré (certaines messageries l'ouvrent automatiquement). Demande un nouveau code."
      : null,
  );

  async function sendCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      // Repli si le template d'email contient encore le lien : il reste utilisable.
      options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=/studio` },
    });
    setBusy(false);

    if (error) {
      setMessage(
        error.status === 429
          ? "Trop de demandes d'email. Patiente un peu avant de réessayer."
          : error.message,
      );
      return;
    }
    setCode("");
    setStep("code");
  }

  async function verifyCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);

    const supabase = createClient();
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: code.trim(),
      type: "email",
    });

    if (error) {
      setBusy(false);
      setMessage("Code invalide ou expiré. Vérifie-le, ou demande un nouveau code.");
      return;
    }
    // Navigation complète : le middleware et les Server Components lisent les cookies de session.
    window.location.assign("/studio");
  }

  if (step === "code") {
    return (
      <form onSubmit={verifyCode} className="flex flex-col gap-3">
        <p className="text-sm text-zinc-300">
          Un code a été envoyé à <span className="font-medium text-white">{email}</span>. Saisis-le
          ci-dessous.
        </p>
        <input
          type="text"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          minLength={6}
          maxLength={10}
          placeholder="Code reçu par email"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          className={`${inputClass} text-center text-lg tracking-[0.3em]`}
        />
        <button type="submit" disabled={busy || code.length < 6} className={primaryButtonClass}>
          {busy ? "Vérification…" : "Valider le code"}
        </button>
        <button
          type="button"
          onClick={() => {
            setStep("email");
            setMessage(null);
          }}
          className="text-sm text-zinc-400 underline-offset-2 hover:text-zinc-200 hover:underline"
        >
          Changer d&apos;email ou renvoyer un code
        </button>
        {message && <p className="text-sm text-red-400">{message}</p>}
      </form>
    );
  }

  return (
    <form onSubmit={sendCode} className="flex flex-col gap-3">
      <input
        type="email"
        required
        autoComplete="email"
        placeholder="toi@exemple.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className={inputClass}
      />
      <button type="submit" disabled={busy} className={primaryButtonClass}>
        {busy ? "Envoi…" : "Recevoir un code de connexion"}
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
        <p className="mt-1 text-sm text-zinc-400">Un code par email, pas de mot de passe.</p>
      </div>
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
