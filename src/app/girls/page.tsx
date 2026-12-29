import type { Metadata } from "next";
import Link from "next/link";
import { GIRLS } from "@/data/girls";
import { liveCommunityGirls } from "@/lib/communityGirls";
import BrandWordmark from "@/components/BrandWordmark";
import GirlCardPreview from "@/components/GirlCardPreview";

export const metadata: Metadata = {
  title: "Meet the Girls — HOEZ.online",
  description:
    `${GIRLS.length} fictional AI companions, each with their own personality. Chat and unlock art with credits. 18+ fictional AI characters.`,
};

export default async function GirlsPage() {
  const community = await liveCommunityGirls().catch(() => []);
  return (
    <div className="flex flex-1 flex-col bg-[#080808] text-white">
      <nav className="sticky top-0 z-20 mx-auto flex w-full max-w-6xl items-center justify-between border-b border-white/10 bg-black/95 px-4 py-5 backdrop-blur-xl sm:px-6">
        <Link href="/" className="text-lg">
          <BrandWordmark />
        </Link>
        <Link href="/" className="text-sm font-semibold text-neutral-400 hover:text-white">
          ← Back
        </Link>
      </nav>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-8 text-center sm:px-6">
        <span className="inline-flex items-center gap-2 rounded-full border border-[#d8ab5f]/30 bg-[#d8ab5f]/10 px-4 py-1.5 text-xs font-bold uppercase tracking-widest text-[#f7dfa6]">
          The Roster
        </span>
        <h1 className="mt-4 text-3xl font-black tracking-tight sm:text-5xl">
          Meet the Girls
        </h1>
        <p className="mx-auto mt-3 max-w-lg text-balance text-neutral-400">
          {GIRLS.length} fictional companions, {GIRLS.length} personalities. Chat free for a bit, then
          keep it going with credits. 18+ only — fictional AI characters, not
          real people.
        </p>

        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
          {GIRLS.map((g) => (
            <Link
              key={g.id}
              href={`/girls/${g.id}`}
              className="group relative aspect-[3/4] overflow-hidden rounded-xl border border-white/10"
            >
              <GirlCardPreview girlId={g.id} girlName={g.name} sizes="(min-width: 768px) 25vw, 50vw" />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-3 pt-8 text-left">
                <p className="text-sm font-bold text-white">{g.name}</p>
                <p className="text-[11px] leading-tight text-neutral-300">{g.tagline}</p>
              </div>
            </Link>
          ))}
          {community.map((c) => (
            <Link
              key={c.id}
              href={`/girls/${c.id}`}
              className="group relative aspect-[3/4] overflow-hidden rounded-xl border border-[#d8ab5f]/30"
            >
              <span className="absolute inset-0 block bg-gradient-to-br from-[#2a1220] to-[#0a0a0a]" />
              <span className="absolute left-2 top-2 z-10 rounded-full bg-[#d8ab5f] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-black">AI companion</span>
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-3 pt-8 text-left">
                <p className="text-sm font-bold text-white">{c.name}</p>
                <p className="text-[11px] leading-tight text-neutral-300">{c.tagline}</p>
              </div>
            </Link>
          ))}
        </div>
      </main>

      <footer className="border-t border-white/10 px-6 py-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-3 text-center text-xs text-neutral-500">
          <p>
            All the girls are 100% AI-generated fictional characters — no real
            people. 18+ only.
          </p>
        </div>
      </footer>
    </div>
  );
}
