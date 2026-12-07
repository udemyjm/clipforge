import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col items-center justify-center gap-6 px-6 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">ClipForge</h1>
      <p className="text-zinc-400">Décris une scène, récupère un clip vidéo généré par IA.</p>
      <Link
        href="/studio"
        className="rounded-lg bg-violet-600 px-5 py-2.5 font-medium text-white transition hover:bg-violet-500"
      >
        Ouvrir le studio
      </Link>
    </main>
  );
}
