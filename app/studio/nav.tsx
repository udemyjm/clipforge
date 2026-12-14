import Link from "next/link";

const TABS = [
  { key: "generate", href: "/studio", label: "Générer" },
  { key: "clips", href: "/studio/clips", label: "Clipping" },
] as const;

export default function StudioNav({ active }: { active: (typeof TABS)[number]["key"] }) {
  return (
    <nav className="mb-6 flex gap-1 border-b border-zinc-800">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
            active === t.key
              ? "border-violet-500 text-white"
              : "border-transparent text-zinc-500 hover:text-zinc-300"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
