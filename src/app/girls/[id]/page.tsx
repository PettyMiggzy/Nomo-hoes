import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import BrandWordmark from "@/components/BrandWordmark";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { GIRLS, resolveGirl } from "@/data/girls";
import { PRICING } from "@/lib/pricing";
import GirlChat from "@/components/GirlChat";
import NsfwTeaser from "@/components/NsfwTeaser";
import GirlAd from "@/components/GirlAd";
import AdSlot from "@/components/AdSlot";
import PremiumGallery from "@/components/PremiumGallery";
import VoicePreview from "@/components/VoicePreview";

export function generateStaticParams() {
  return GIRLS.map((g) => ({ id: g.id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const girl = await resolveGirl(id);
  if (!girl) return {};
  return {
    title: `${girl.name} - HOEZ.online`,
    description: girl.tagline,
  };
}

export default async function GirlPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const girl = await resolveGirl(id);
  if (!girl) notFound();
  const teaserIds = girl.teaserIds ?? [1, 2];

  const teaser = (n: number) => (
    <NsfwTeaser key={n} src={`/girls/teasers/${girl.id}-${n}.webp`} alt={`${girl.name}, 18+ photo ${n}`} />
  );

  const start = GIRLS.findIndex((g) => g.id === girl.id);
  const ads = [...GIRLS.slice(start + 1), ...GIRLS.slice(0, start)].map(({ id, name, tagline }) => ({
    id,
    name,
    tagline,
  }));

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-black/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <Link href="/" className="text-lg">
            <BrandWordmark />
          </Link>
          <div className="flex items-center gap-4 text-sm">
            <Link href="/girls" className="font-semibold text-neutral-400 hover:text-white">
              All Girls
            </Link>
            <Link href="/credits" className="rounded-full bg-yellow-400 px-4 py-1.5 font-bold text-black">
              Buy Credits
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-7xl flex-1 gap-6 px-4 py-6 sm:px-6">
        {/* Left rail: the roster */}
        <aside className="hidden w-16 shrink-0 flex-col gap-3 lg:flex xl:w-56">
          <p className="hidden px-2 text-[10px] font-bold uppercase tracking-widest text-neutral-500 xl:block">
            Online now
          </p>
          {GIRLS.map((g) => (
            <Link
              key={g.id}
              href={`/girls/${g.id}`}
              className={`group flex items-center gap-3 rounded-xl p-1 transition ${
                g.id === girl.id ? "bg-yellow-400/10 ring-1 ring-yellow-400/40" : "hover:bg-white/5"
              }`}
            >
              <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full ring-1 ring-white/10">
                <Image src={`/girls/${g.id}.webp`} alt={g.name} fill sizes="3rem" className="object-cover" />
                <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-black bg-green-400" />
              </span>
              <span className="hidden min-w-0 flex-col xl:flex">
                <span className="truncate text-sm font-bold text-white">{g.name}</span>
                <span className="truncate text-[11px] text-neutral-500">{g.tagline.split(",")[0]}</span>
              </span>
            </Link>
          ))}
        </aside>

        {/* Centre */}
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="relative overflow-hidden rounded-2xl border border-white/10">
            <div className="relative h-72 w-full sm:h-96">
              <Image
                src={`/girls/${girl.id}.webp`}
                alt={girl.name}
                fill
                sizes="(max-width: 1024px) 100vw, 40rem"
                className="object-cover"
                style={{ objectPosition: "50% 18%" }}
                priority
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 flex items-end justify-between gap-3 p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-3xl font-black tracking-tight sm:text-4xl">{girl.name}</h1>
                    <span className="h-2.5 w-2.5 rounded-full bg-green-400" />
                  </div>
                  <p className="mt-1 max-w-md text-sm text-neutral-300">{girl.tagline}</p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {["AI Companion", "Online now", "Private pics", "18+"].map((t) => (
              <span
                key={t}
                className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-semibold text-neutral-300"
              >
                {t}
              </span>
            ))}
          </div>

          <VoicePreview girlId={girl.id} profile={girl.voiceProfile} />

          <div className="mt-4">
            <GirlChat girl={girl} guestFree={PRICING.guestFreeMessages} picPrice={PRICING.creditsPerImage} />
          </div>

          <section className="mt-10 w-full text-left">
            <h2 className="mb-4 text-xl font-black">More of {girl.name}</h2>
            <div className="grid grid-cols-3 gap-3">
              {[3, 4, 5].map((n) => (
                <NsfwTeaser
                  key={n}
                  src={`/girls/gallery/${girl.id}-${n}.webp`}
                  alt={`${girl.name}, 18+ photo ${n}`}
                  square
                />
              ))}
            </div>
          </section>

          <PremiumGallery girlId={girl.id} girlName={girl.name} />

          <footer className="mt-10 border-t border-white/10 py-6 text-center text-xs text-neutral-500">
            {girl.name} is a fictional AI companion, not a real person. 18+ only.
          </footer>
        </main>

        {/* Right rail */}
        <aside className="hidden w-64 shrink-0 flex-col gap-4 xl:flex">
          {teaserIds.map(teaser)}
          <GirlAd girls={ads} />
          <AdSlot />
        </aside>
      </div>

      {/* Mobile bits */}
      {teaserIds.length > 0 && (
        <div className="grid grid-cols-2 gap-4 px-4 pb-10 xl:hidden">
          {teaserIds.map(teaser)}
        </div>
      )}
    </div>
  );
}
