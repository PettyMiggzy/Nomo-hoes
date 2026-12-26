import Image from "next/image";
import Link from "next/link";
import { GNOMES } from "@/data/gnomes";
import { PRICING, packPerks, fmt } from "@/lib/pricing";

// Only links with a real href render; add X's once there's an account.
const SOCIALS = [
  { label: "Telegram", href: "https://t.me/nomohoesz", handle: "t.me/nomohoesz" },
];

const NOHOES_CA = process.env.NOHOES_CONTRACT;

const TOKEN_SHEET = [
  { label: "Chain", value: "Robinhood (4663)" },
  { label: "Pay with", value: "Credits (USDG)" },
  { label: "VIP Pass", value: `${fmt(PRICING.vipPriceCredits)} or burn ${PRICING.vipPriceNohoes} $NOHOES` },
  { label: "$NOHOES supply", value: "69" },
];

const FEATURED = GNOMES.slice(0, 8);

const [, gardener, lord] = PRICING.packs;
const gardenerPerks = packPerks(gardener.usd);
const lordPerks = packPerks(lord.usd);

const PACKAGES = [
  {
    name: "Free Taste",
    price: "Free",
    detail: "No wallet needed",
    perks: [`${PRICING.guestFreeMessages} free messages a day`, `${PRICING.walletFreeMessages} a day when you connect a wallet`, "Peek at 18+ teasers"],
    cta: { label: "Chat Free Now", href: "/gnomes" },
    featured: false,
    vip: false,
  },
  {
    name: "VIP Pass",
    price: fmt(PRICING.vipPriceCredits),
    detail: `or burn ${PRICING.vipPriceNohoes} $NOHOES · ${PRICING.vipDays} days`,
    perks: [
      `${PRICING.vipFreeMessages} free messages a day`,
      `${PRICING.vipFreeMessages / PRICING.walletFreeMessages}x a regular wallet`,
      "Every premium photo & clip unlocked",
      "VIP badge",
    ],
    cta: { label: "Get VIP", href: "/credits" },
    featured: false,
    vip: true,
  },
  {
    name: gardener.name,
    price: fmt(gardener.usd),
    detail: "Most popular",
    perks: [`${gardenerPerks.messages} extra messages`, `or ${gardenerPerks.pics} custom 18+ pics`, "Credits never expire"],
    cta: { label: "Buy Credits", href: "/credits" },
    featured: true,
    vip: false,
  },
  {
    name: lord.name,
    price: fmt(lord.usd),
    detail: "For the committed",
    perks: [`${lordPerks.messages} extra messages`, `or ${lordPerks.pics} custom 18+ pics`, "Credits never expire"],
    cta: { label: "Buy Credits", href: "/credits" },
    featured: false,
    vip: false,
  },
];

export default async function Home() {
  return (
    <div className="flex flex-1 flex-col bg-black text-white">
      <nav className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-6">
        <span className="text-lg font-black tracking-tight text-yellow-400">HOEZ.online</span>
        <div className="hidden items-center gap-6 text-sm font-semibold text-neutral-400 sm:flex">
          <Link href="/gnomes" className="hover:text-white">
            The Girls
          </Link>
          <Link href="/marketplace" className="hover:text-white">
            Marketplace
          </Link>
          <Link href="/messages" className="hover:text-white">
            Messages
          </Link>
          <Link href="/security" className="hover:text-white">
            Security
          </Link>
          <Link href="/credits" className="hover:text-white">
            Credits
          </Link>
          {SOCIALS.map((s) => (
            <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" className="hover:text-white">
              {s.label}
            </a>
          ))}
        </div>
      </nav>

      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto flex w-full max-w-5xl flex-col items-center gap-10 px-6 pb-20 pt-10 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-yellow-400/30 bg-yellow-400/10 px-4 py-1.5 text-xs font-bold uppercase tracking-widest text-yellow-400">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-yellow-400" />
            18+ Fictional AI Companions
          </span>

          <div className="relative h-56 w-56 overflow-hidden rounded-3xl border-2 border-yellow-400/30 shadow-[0_0_60px_-10px_rgba(250,204,21,0.3)] sm:h-72 sm:w-72">
            <Image
              src="/gnomes/emily.webp"
              alt="HOEZ.online companion"
              fill
              priority
              sizes="(min-width: 640px) 18rem, 14rem"
              className="object-cover"
            />
          </div>

          <div className="space-y-4">
            <h1 className="text-4xl font-black tracking-tight text-white sm:text-6xl">HOEZ.online</h1>
            <p className="mx-auto max-w-xl text-balance text-lg text-neutral-400">
              24 real-looking women. 24 personalities. Start chatting free —
              no wallet, no signup. Grab a VIP Pass for more, and see what
              they&apos;re hiding. 18+ only.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/gnomes"
              className="rounded-full bg-yellow-400 px-6 py-3 text-sm font-bold text-black transition hover:bg-yellow-300"
            >
              Chat Free Now
            </Link>
            {SOCIALS.map((s) => (
              <a
                key={s.label}
                href={s.href}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full border border-white/15 bg-white px-6 py-3 text-sm font-bold text-black transition hover:bg-neutral-200"
              >
                {s.label}
              </a>
            ))}
          </div>
        </section>

        {/* Packages */}
        <section className="mx-auto w-full max-w-5xl px-6 pb-20">
          <div className="mb-6 text-center">
            <h2 className="text-sm font-bold uppercase tracking-widest text-neutral-400">Packages</h2>
            <p className="mt-2 text-neutral-400">Everyone gets free messages. Keep going with credits — top up with USDG.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PACKAGES.map((p) => (
              <div
                key={p.name}
                className={`flex flex-col rounded-2xl border p-5 text-left ${
                  p.featured
                    ? "border-yellow-400/60 bg-yellow-400/10 shadow-[0_0_40px_-12px_rgba(250,204,21,0.6)]"
                    : p.vip
                      ? "border-amber-400/50 bg-amber-400/5"
                      : "border-white/10 bg-neutral-900/60"
                }`}
              >
                <p className={`text-xs font-bold uppercase tracking-widest ${p.vip ? "text-amber-400" : "text-yellow-400"}`}>
                  {p.name}
                </p>
                <p className="mt-2 text-2xl font-black text-white">{p.price}</p>
                <p className="text-xs text-neutral-500">{p.detail}</p>
                <ul className="mt-4 flex-1 space-y-2 text-sm text-neutral-300">
                  {p.perks.map((perk) => (
                    <li key={perk} className="flex gap-2">
                      <span className="text-yellow-400">✓</span>
                      {perk}
                    </li>
                  ))}
                </ul>
                <Link
                  href={p.cta.href}
                  className={`mt-5 rounded-full px-4 py-2 text-center text-sm font-bold transition ${
                    p.featured
                      ? "bg-yellow-400 text-black hover:bg-yellow-300"
                      : "border border-white/15 text-white hover:bg-white/5"
                  }`}
                >
                  {p.cta.label}
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* Gnome gallery */}
        <section className="mx-auto w-full max-w-5xl px-6 pb-20">
          <div className="mb-6 flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-widest text-neutral-400">
              Featured Creators
            </h2>
            <Link href="/gnomes" className="text-sm font-bold text-yellow-400 hover:text-yellow-300">
              See all 24 →
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
            {FEATURED.map((g) => (
              <Link
                key={g.id}
                href={`/gnomes/${g.id}`}
                className="group relative aspect-[4/5] overflow-hidden rounded-xl border border-white/10"
              >
                <Image
                  src={`/gnomes/${g.id}.webp`}
                  alt={g.name}
                  fill
                  sizes="(min-width: 768px) 20vw, 33vw"
                  className="object-cover transition duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-2 pt-6">
                  <p className="text-[11px] font-semibold leading-tight text-white">{g.name}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Token sheet */}
        <section className="mx-auto w-full max-w-3xl px-6 pb-20">
          <div className="rounded-2xl border border-white/10 bg-neutral-900/60 p-6 sm:p-8">
            <div className="mb-6 flex items-center justify-between border-b border-white/10 pb-4">
              <h2 className="font-mono text-sm font-bold uppercase tracking-widest text-neutral-400">
                Access Sheet
              </h2>
              <span className="font-mono text-xs text-neutral-500">USDG</span>
            </div>
            <dl className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              {TOKEN_SHEET.map((item) => (
                <div key={item.label}>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    {item.label}
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-bold text-white">{item.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Contract address */}
        <section className="mx-auto w-full max-w-3xl px-6 pb-24">
          <div className="rounded-2xl border border-dashed border-white/15 p-6 text-center sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-widest text-neutral-500">
              Contract Address
            </p>
            <p className="mt-2 break-all font-mono text-lg font-bold text-neutral-300">
              {NOHOES_CA ?? "Revealed at launch"}
            </p>
            <p className="mx-auto mt-3 max-w-md text-sm text-neutral-500">
              We will never DM you a contract address first. The only real CA
              is the one above and in our official Telegram — anything else is
              a scam.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 px-6 py-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-3 text-center text-xs text-neutral-500">
          <p>
            18+ only. Every creator is a fictional AI character — no real
            people. $NOMO has no intrinsic value or expectation of financial
            return; nothing on this site is financial advice.
          </p>
          <p>© {new Date().getFullYear()} HOEZ.online. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}