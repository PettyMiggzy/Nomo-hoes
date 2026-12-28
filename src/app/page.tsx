import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import WalletConnect from "@/components/WalletConnect";
import AdSlot from "@/components/AdSlot";
import BrandWordmark from "@/components/BrandWordmark";
import GirlCardPreview from "@/components/GirlCardPreview";
import { GIRLS } from "@/data/girls";
import { getSession } from "@/lib/auth";
import { creditBalance, vipUntil } from "@/lib/credits";
import { PRICING, packPerks, fmt } from "@/lib/pricing";

const TELEGRAM = "https://t.me/solhoez";
const HO_CA = process.env.HOEZ_CONTRACT;
const CHAT_HREF = "/girls/emily";

const GOLD_BUTTON =
  "bg-gradient-to-b from-[#f7dfa6] to-[#d8ab5f] font-bold text-[#100d08] transition hover:brightness-110";
const PANEL = "rounded-2xl border border-white/10 bg-[#111113] shadow-[0_18px_60px_rgba(0,0,0,.22)]";

const HAIR: Record<string, string> = {
  emily: "Blonde",
  aliyah: "Black",
  mia: "Dark brown",
  sofia: "Chestnut",
  jazz: "Black",
  luna: "Black",
  nia: "Black",
  brielle: "Blonde",
  yuna: "Black",
};

const ICONS = {
  chat: "M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.7-.8L3 21l1.8-4.6A8.4 8.4 0 1 1 21 11.5Z",
  gift: "M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7c-2-5-8-4-5 0M12 7c2-5 8-4 5 0",
  lock: "M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11",
  home: "M3 11l9-8 9 8M5.5 9.5V21h13V9.5",
  crown: "M3 7l4.5 4L12 4l4.5 7L21 7l-2 12H5z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c0-4 3.6-6 8-6s8 2 8 6",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l5 5",
  wallet: "M3 6h15v3M3 6v14h18V9H3M16 14.5h2",
  image: "M4 4h16v16H4zM4 17l5-5 4 4 3-3 4 4M15.5 8.5h.01",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  bag: "M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2",
};

function Icon({ name, className = "h-5 w-5" }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={"shrink-0 " + className}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

function Trio({ ids, sizes }: { ids: { id: string; position: string }[]; sizes: string }) {
  return (
    <div className="absolute inset-0 flex">
      {ids.map(({ id, position }) => {
        const creator = GIRLS.find((girl) => girl.id === id);
        return (
          <Link key={id} href={"/girls/" + id} className="relative min-w-0 flex-1">
            <Image
              src={"/girls/gallery/" + id + "-3.webp"}
              alt={creator?.name ?? id}
              fill
              sizes={sizes}
              priority
              className="object-cover"
              style={{ objectPosition: position }}
            />
          </Link>
        );
      })}
    </div>
  );
}

async function getAccount() {
  const session = await getSession();
  if (!session) return { session: null, credits: null, vip: null };
  if (session.owner) return { session, credits: null, vip: null };

  try {
    const [credits, vip] = await Promise.all([creditBalance(session.wallet), vipUntil(session.wallet)]);
    return { session, credits, vip };
  } catch {
    return { session, credits: null, vip: null };
  }
}

export default async function Home({ searchParams }: PageProps<"/">) {
  await connection();
  const [params, account] = await Promise.all([searchParams, getAccount()]);
  const { session, credits, vip } = account;

  const param = (key: string) => {
    const value = params[key];
    return typeof value === "string" ? value : "";
  };
  const query = param("q").trim().toLowerCase();
  const hair = param("hair");
  const sort = param("sort");
  const creators = GIRLS.filter(
    (girl) =>
      (girl.name + " " + girl.tagline).toLowerCase().includes(query) &&
      (!hair || HAIR[girl.id] === hair),
  );
  if (sort === "name") creators.sort((a, b) => a.name.localeCompare(b.name));

  const displayName = session
    ? session.owner
      ? "Owner"
      : session.wallet.slice(0, 6) + "..." + session.wallet.slice(-4)
    : "Guest";
  const dailyFree = vip
    ? PRICING.vipFreeMessages
    : session
      ? PRICING.walletFreeMessages
      : PRICING.guestFreeMessages;
  const [, weekender, highRoller] = PRICING.packs;

  const sideLinks = [
    { label: "Meet the Girls", href: "#creators", icon: "search", active: true },
    { label: "My Messages", href: "/messages", icon: "chat" },
    { label: "The Girls", href: "/girls", icon: "user" },
    { label: "Creator Studio", href: "/creator", icon: "image" },
    { label: "Subscriptions", href: "/credits", icon: "crown" },
    { label: "Security", href: "/security", icon: "shield" },
  ] as const;

  const stats = [
    { icon: "chat", value: dailyFree, label: "Free messages a day" },
    { icon: "wallet", value: credits ?? "—", label: "Your credits" },
    { icon: "crown", value: vip ? "Active" : "Off", label: "VIP Pass" },
    { icon: "user", value: GIRLS.length, label: "Girls to chat with" },
  ] as const;

  const plans = [
    {
      name: "Free",
      icon: "chat",
      price: "$0",
      unit: "/ day",
      perks: [
        PRICING.guestFreeMessages + " free messages, no wallet",
        PRICING.walletFreeMessages + " per 24 hours with a wallet",
        "18+ teasers",
      ],
      cta: "Chat Free",
      href: CHAT_HREF,
    },
    {
      name: "VIP",
      icon: "crown",
      price: fmt(PRICING.vipPriceCredits),
      unit: "/ " + PRICING.vipDays + " days",
      perks: [
        "Every premium photo and clip across the roster",
        "VIP badge",
        "Or " + PRICING.vipPriceNohoes + " $HO (manual)",
      ],
      cta: "Get VIP",
      href: "/credits",
      featured: true,
    },
    {
      name: "Credits",
      icon: "wallet",
      price: fmt(weekender.usd),
      unit: weekender.name,
      perks: [
        packPerks(weekender.usd).messages + " extra messages",
        "or " + packPerks(weekender.usd).pics + " custom 18+ pics",
        highRoller.name + ": " + fmt(highRoller.usd),
        "Credits never expire",
      ],
      cta: "Buy Credits",
      href: "/credits",
    },
  ] as const;

  const contentLinks = [
    { icon: "user", label: "Portraits", count: GIRLS.length, href: "/girls" },
    { icon: "image", label: "Teasers", count: GIRLS.length * 2, href: CHAT_HREF },
    { icon: "lock", label: "Gallery", count: GIRLS.length * 3, href: CHAT_HREF },
  ] as const;

  const actions = [
    { icon: "chat", label: "Messages", href: "/messages" },
    { icon: "wallet", label: "Top Up", href: "/credits" },
    { icon: "gift", label: "Advertise", href: "/advertise" },
  ] as const;

  return (
    <div id="top" className="flex min-h-screen flex-1 flex-col bg-[#080808] text-white">
      <header className="sticky top-0 z-30 border-b border-[#d8ab5f]/25 bg-[#080808]/95 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 xl:px-8">
          <Link href="/" aria-label="HOEZ.online home">
            <BrandWordmark className="text-2xl sm:text-3xl" />
          </Link>
          <nav aria-label="Main navigation" className="hidden items-center gap-1 lg:flex">
            {[
              { label: "Home", href: "/" },
              { label: "The Girls", href: "/girls" },
              { label: "Private Chat", href: CHAT_HREF },
              { label: "Creator Studio", href: "/creator" },
              { label: "VIP", href: "/credits" },
              { label: "$HO", href: "/token" },
            ].map((item, index) => (
              <Link
                key={item.label}
                href={item.href}
                aria-current={index === 0 ? "page" : undefined}
                className={
                  "rounded-full px-4 py-2 text-sm font-semibold transition hover:text-[#f7dfa6] " +
                  (index === 0 ? "text-[#f7dfa6]" : "text-neutral-300")
                }
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="flex items-center overflow-hidden rounded-xl border border-[#d8ab5f]/45 text-xs sm:text-sm">
              <span className="flex items-center gap-2 px-2.5 py-2 sm:px-3">
                <Icon name="wallet" className="h-4 w-4 text-[#f7dfa6]" />
                <span>Credits{credits === null ? "" : ": "}</span>
                {credits !== null && <b>{credits}</b>}
              </span>
              <Link href="/credits" className={"px-3 py-2 sm:px-4 " + GOLD_BUTTON}>
                Top Up
              </Link>
            </div>
            <Link
              href="/messages"
              aria-label={"Account: " + displayName}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#d8ab5f]/55 bg-white/[0.03] transition hover:bg-[#d8ab5f]/10"
            >
              <Icon name="user" className="h-5 w-5 text-[#f7dfa6]" />
            </Link>
          </div>
          <nav aria-label="Mobile navigation" className="order-last flex w-full gap-2 overflow-x-auto border-t border-white/10 pt-2 text-sm lg:hidden">
            {[
              { label: "Home", href: "/" },
              { label: "The Girls", href: "/girls" },
              { label: "Private Chat", href: CHAT_HREF },
              { label: "Creator Studio", href: "/creator" },
              { label: "VIP", href: "/credits" },
              { label: "$HO", href: "/token" },
            ].map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className="shrink-0 rounded-full px-3 py-1.5 text-neutral-300 transition hover:bg-white/5 hover:text-[#f7dfa6]"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <main className="flex flex-1 flex-col">
        <section aria-labelledby="hero-heading" className="relative isolate overflow-hidden border-b border-white/10">
          <Trio
            sizes="(min-width: 1024px) 33vw, 50vw"
            ids={[
              { id: "aliyah", position: "45% 50%" },
              { id: "emily", position: "50% 50%" },
              { id: "mia", position: "62% 50%" },
            ]}
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black via-black/65 to-black/25" />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#080808] via-transparent to-black/20" />
          <div className="relative mx-auto flex min-h-[22rem] w-full max-w-[1600px] items-center px-5 py-12 sm:min-h-[26rem] sm:px-8 lg:min-h-[29rem] lg:px-14">
            <div className="max-w-2xl">
              <p className="mb-4 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.24em] text-[#f7dfa6] sm:text-sm">
                <span className="h-px w-8 bg-[#d8ab5f]" />
                Meet your next favorite conversation
              </p>
              <h1 id="hero-heading">
                <BrandWordmark className="text-5xl sm:text-7xl lg:text-8xl" />
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-neutral-200 sm:text-xl">
                Chat, connect, and discover exclusive content with fictional AI companions.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  href="#creators"
                  className={"inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm sm:px-6 sm:text-base " + GOLD_BUTTON}
                >
                  <Icon name="search" className="h-5 w-5" />
                  Meet the Girls
                </Link>
                <Link
                  href="/girls"
                  className="inline-flex items-center gap-2 rounded-xl border border-[#f7dfa6]/60 bg-black/45 px-5 py-3 text-sm font-semibold transition hover:bg-black/70 sm:px-6 sm:text-base"
                >
                  Meet the Girls <span aria-hidden="true">&rarr;</span>
                </Link>
              </div>
              <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium text-neutral-300 sm:text-sm">
                <span>{PRICING.guestFreeMessages} free messages to start</span>
                <span>Private conversations</span>
                <span>18+ content</span>
              </div>
            </div>
          </div>
        </section>

        <section
          id="discover"
          className="mx-auto grid w-full max-w-[1600px] gap-5 px-4 py-6 sm:px-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-6 xl:px-8"
        >
          <aside className="hidden lg:block">
            <div className={"flex h-full flex-col gap-4 p-4 " + PANEL}>
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#d8ab5f]/60 bg-[#d8ab5f]/10 text-[#f7dfa6]">
                  <Icon name="user" className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  <p className="truncate font-bold">{displayName}</p>
                  <span className="mt-1 inline-flex rounded-full border border-[#d8ab5f]/45 px-2.5 py-0.5 text-[11px] text-[#f7dfa6]">
                    {vip ? "VIP" : session ? "Member" : "Visitor"}
                  </span>
                </div>
              </div>
              <dl className="grid grid-cols-3 divide-x divide-white/10 border-y border-white/10 py-3 text-center">
                {[
                  { value: dailyFree, label: "Free / day" },
                  { value: GIRLS.length, label: "Girls" },
                  { value: credits ?? "—", label: "Credits" },
                ].map((stat) => (
                  <div key={stat.label} className="flex min-w-0 flex-col-reverse px-1">
                    <dt className="text-[10px] text-neutral-500">{stat.label}</dt>
                    <dd className="truncate text-base font-bold">{stat.value}</dd>
                  </div>
                ))}
              </dl>
              <nav aria-label="Account navigation" className="flex flex-col gap-1 text-sm">
                {sideLinks.map((item) => (
                  <Link
                    key={item.label}
                    href={item.href}
                    className={
                      "flex items-center gap-3 rounded-xl border px-3 py-2.5 transition " +
                      ("active" in item
                        ? "border-[#d8ab5f]/55 bg-[#d8ab5f]/10 text-[#f7dfa6]"
                        : "border-transparent text-neutral-300 hover:border-white/10 hover:bg-white/[0.04]")
                    }
                  >
                    <Icon name={item.icon} className="h-4 w-4" />
                    {item.label}
                  </Link>
                ))}
              </nav>
              <Link
                href="/girls"
                className="mt-auto flex gap-3 rounded-xl border border-[#d8ab5f]/35 bg-[#d8ab5f]/[0.06] p-3 transition hover:bg-[#d8ab5f]/10"
              >
                <Icon name="gift" className="h-7 w-7 shrink-0 text-[#f7dfa6]" />
                <span>
                  <b className="block text-sm">New here? Get {PRICING.guestFreeMessages} free messages</b>
                  <span className="mt-1 block text-xs leading-relaxed text-neutral-400">
                    Start a conversation with the AI companions.
                  </span>
                </span>
              </Link>
            </div>
          </aside>

          <div className="min-w-0">
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]">
              <section id="creators" aria-labelledby="creators-heading" className="scroll-mt-28">
                <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#d8ab5f]">Find your connection</p>
                    <h2 id="creators-heading" className="mt-1 flex items-center gap-2 text-2xl font-bold sm:text-3xl">
                      <span aria-hidden="true" className="text-[#f7dfa6]">&star;</span>
                      Featured AI Companions
                    </h2>
                  </div>
                  <Link href="/girls" className="text-sm font-semibold text-neutral-300 transition hover:text-[#f7dfa6]">
                    View all girls &rarr;
                  </Link>
                </div>
                {creators.length === 0 ? (
                  <p className={"p-6 text-center text-sm text-neutral-400 " + PANEL}>
                    No creators match these filters.{" "}
                    <Link href="/" className="font-bold text-[#f7dfa6]">
                      Clear filters
                    </Link>
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:gap-4 2xl:grid-cols-3">
                    {creators.map((creator) => (
                      <article
                        key={creator.id}
                        className="group overflow-hidden rounded-2xl border border-white/10 bg-[#111113] transition duration-200 hover:-translate-y-0.5 hover:border-[#d8ab5f]/65 hover:shadow-[0_18px_45px_rgba(216,171,95,.12)]"
                      >
                        <Link
                          href={"/girls/" + creator.id}
                          aria-label={"View " + creator.name}
                          className="relative block aspect-[4/5] overflow-hidden bg-neutral-900"
                        >
                          <GirlCardPreview
                            girlId={creator.id}
                            girlName={creator.name}
                            sizes="(min-width: 1536px) 22vw, (min-width: 1024px) 28vw, (min-width: 640px) 42vw, 48vw"
                          />
                          <span className="absolute left-3 top-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/65 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-100 backdrop-blur-sm">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#e7c681]" />
                            AI companion
                          </span>
                        </Link>
                        <div className="p-3 sm:p-4">
                          <div className="flex min-h-12 items-start justify-between gap-2">
                            <div className="min-w-0">
                              <Link
                                href={"/girls/" + creator.id}
                                className="text-base font-bold transition hover:text-[#f7dfa6] sm:text-lg"
                              >
                                {creator.name}
                              </Link>
                              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-neutral-400 sm:text-sm">
                                {creator.tagline}
                              </p>
                            </div>
                            <span className="mt-1 shrink-0 text-[10px] uppercase tracking-widest text-neutral-500">
                              18+
                            </span>
                          </div>
                          <div className="mt-3 grid grid-cols-2 gap-2">
                            <Link
                              href={"/girls/" + creator.id}
                              className={"flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs " + GOLD_BUTTON}
                            >
                              <Icon name="chat" className="h-3.5 w-3.5" />
                              Chat
                            </Link>
                            <Link
                              href={"/girls/" + creator.id}
                              className="flex items-center justify-center gap-1.5 rounded-lg border border-[#d8ab5f]/40 px-2 py-2 text-xs font-semibold text-neutral-200 transition hover:bg-[#d8ab5f]/10"
                            >
                              <Icon name="lock" className="h-3.5 w-3.5 text-[#f7dfa6]" />
                              Private
                            </Link>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <aside className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
                <div className="sm:col-span-2 xl:col-span-1">
                  <AdSlot price={PRICING.adPriceCredits} />
                </div>
                <form action="/#creators" className={"flex flex-col gap-3 p-4 " + PANEL}>
                  <div className="mb-1 flex items-center gap-2">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#d8ab5f]/35 bg-[#d8ab5f]/[0.07] text-[#f7dfa6]">
                      <Icon name="search" className="h-4 w-4" />
                    </span>
                    <div>
                      <h2 className="font-bold">Find Girls</h2>
                      <p className="text-xs text-neutral-500">Search and refine your picks</p>
                    </div>
                  </div>
                  <label className="text-xs font-semibold text-neutral-400" htmlFor="creator-query">Search</label>
                  <input
                    id="creator-query"
                    type="search"
                    name="q"
                    defaultValue={param("q")}
                    placeholder="Name or style..."
                    className="rounded-xl border border-white/15 bg-black/60 px-3 py-2.5 text-sm outline-none transition placeholder:text-neutral-600 focus:border-[#d8ab5f]/70"
                  />
                  <label className="text-xs font-semibold text-neutral-400" htmlFor="creator-hair">Hair colour</label>
                  <select
                    id="creator-hair"
                    name="hair"
                    defaultValue={hair}
                    className="rounded-xl border border-white/15 bg-black/60 px-3 py-2.5 text-sm outline-none focus:border-[#d8ab5f]/70"
                  >
                    <option value="">All colours</option>
                    {[...new Set(Object.values(HAIR))].map((color) => (
                      <option key={color} value={color}>{color}</option>
                    ))}
                  </select>
                  <label className="text-xs font-semibold text-neutral-400" htmlFor="creator-sort">Sort by</label>
                  <select
                    id="creator-sort"
                    name="sort"
                    defaultValue={sort}
                    className="rounded-xl border border-white/15 bg-black/60 px-3 py-2.5 text-sm outline-none focus:border-[#d8ab5f]/70"
                  >
                    <option value="">Featured first</option>
                    <option value="name">Name A-Z</option>
                  </select>
                  <button type="submit" className={"mt-1 rounded-xl py-2.5 text-sm " + GOLD_BUTTON}>
                    Apply filters
                  </button>
                </form>

                <div className={"p-4 " + PANEL}>
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="font-bold">Explore</h2>
                    <span className="text-xs text-neutral-500">More to discover</span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {contentLinks.map((item) => (
                      <Link
                        key={item.label}
                        href={item.href}
                        className="flex items-center gap-3 rounded-xl border border-white/[0.07] px-3 py-3 text-sm transition hover:border-[#d8ab5f]/50 hover:bg-white/[0.03]"
                      >
                        <Icon name={item.icon} className="h-4 w-4 text-[#f7dfa6]" />
                        <span className="flex-1">{item.label}</span>
                        {item.count !== null && <span className="text-xs font-bold text-neutral-400">{item.count}</span>}
                        <span aria-hidden="true" className="text-neutral-500">&rsaquo;</span>
                      </Link>
                    ))}
                  </div>
                </div>
              </aside>
            </div>

            <section id="account" aria-labelledby="account-heading" className="scroll-mt-24 pt-8">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#d8ab5f]">Your space</p>
                  <h2 id="account-heading" className="mt-1 flex items-center gap-2 text-2xl font-bold">
                    <Icon name="home" className="h-5 w-5 text-[#f7dfa6]" />
                    Your Account
                  </h2>
                </div>
                <WalletConnect compact knownSession={session ? { wallet: session.wallet, owner: session.owner } : null} />
              </div>

              <dl className="mb-4 grid grid-cols-2 gap-3 2xl:grid-cols-4">
                {stats.map((stat) => (
                  <div key={stat.label} className={"flex items-center gap-3 p-3 sm:p-4 " + PANEL}>
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#d8ab5f]/30 bg-[#d8ab5f]/[0.05] text-[#f7dfa6] sm:h-12 sm:w-12">
                      <Icon name={stat.icon} className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <dd className="truncate text-lg font-bold sm:text-xl">{stat.value}</dd>
                      <dt className="text-[11px] leading-tight text-neutral-400 sm:text-xs">{stat.label}</dt>
                    </div>
                  </div>
                ))}
              </dl>

              <div className="grid gap-4 2xl:grid-cols-[minmax(0,1.3fr)_minmax(16rem,0.7fr)]">
                <section aria-labelledby="plans-heading" className={"p-4 sm:p-5 " + PANEL}>
                  <div className="mb-5 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#d8ab5f]">Stay connected</p>
                      <h3 id="plans-heading" className="mt-1 text-lg font-bold">Subscriptions &amp; credits</h3>
                    </div>
                    <Link href="/credits" className="text-xs font-semibold text-[#f7dfa6] hover:text-white">
                      Manage &rarr;
                    </Link>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {plans.map((plan) => {
                      const featured = "featured" in plan;
                      return (
                        <article
                          key={plan.name}
                          className={
                            "relative flex flex-col rounded-xl border p-3 " +
                            (featured
                              ? "border-[#d8ab5f]/75 bg-[#d8ab5f]/[0.08]"
                              : "border-white/10 bg-black/20")
                          }
                        >
                          {featured && (
                            <span className={"absolute -top-2.5 right-2 rounded-full px-2 py-1 text-[9px] uppercase tracking-wider " + GOLD_BUTTON}>
                              Best value
                            </span>
                          )}
                          <p className="flex items-center gap-2 text-sm font-bold">
                            <Icon name={plan.icon} className="h-4 w-4 text-[#f7dfa6]" />
                            {plan.name}
                          </p>
                          <p className="mt-3">
                            <b className="text-lg">{plan.price}</b>{" "}
                            <span className="text-xs text-neutral-400">{plan.unit}</span>
                          </p>
                          <ul className="mt-3 flex-1 space-y-2 text-xs leading-relaxed text-neutral-300">
                            {plan.perks.map((perk) => (
                              <li key={perk} className="flex gap-2">
                                <span aria-hidden="true" className="text-[#f7dfa6]">&bull;</span>
                                {perk}
                              </li>
                            ))}
                          </ul>
                          <Link
                            href={plan.href}
                            className={
                              "mt-4 rounded-lg py-2 text-center text-xs font-bold " +
                              (featured
                                ? GOLD_BUTTON
                                : "border border-[#d8ab5f]/50 transition hover:bg-[#d8ab5f]/10")
                            }
                          >
                            {plan.cta}
                          </Link>
                        </article>
                      );
                    })}
                  </div>
                </section>

                <section aria-labelledby="quick-actions-heading" className={"p-4 sm:p-5 " + PANEL}>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#d8ab5f]">Shortcuts</p>
                  <h3 id="quick-actions-heading" className="mb-4 mt-1 text-lg font-bold">Quick Actions</h3>
                  <div className="grid grid-cols-2 gap-2">
                    {actions.map((action) => (
                      <Link
                        key={action.label}
                        href={action.href}
                        className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border border-white/10 bg-black/20 px-2 py-4 text-center text-xs font-semibold transition hover:border-[#d8ab5f]/55 hover:bg-[#d8ab5f]/[0.05]"
                      >
                        <Icon name={action.icon} className="h-5 w-5 text-[#f7dfa6]" />
                        {action.label}
                      </Link>
                    ))}
                  </div>
                </section>
              </div>
            </section>

            <section className="mt-4 rounded-2xl border border-[#d8ab5f]/20 bg-[#d8ab5f]/[0.035] p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <Icon name="shield" className="mt-0.5 h-5 w-5 text-[#f7dfa6]" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-widest text-neutral-400">Official $HO contract address</p>
                  <p className="mt-2 break-all font-mono text-sm font-semibold text-neutral-100 sm:text-base">
                    {HO_CA ?? "Revealed at launch"}
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-neutral-400">
                    We will never DM you a contract address first. The only real address is the one above and in our official{" "}
                    <a href={TELEGRAM} target="_blank" rel="noopener noreferrer" className="text-[#f7dfa6] hover:text-white">
                      Telegram
                    </a>
                    .
                  </p>
                </div>
              </div>
            </section>
          </div>
        </section>
      </main>

      <footer className="mt-8 border-t border-white/10 px-5 py-7 sm:px-6">
        <div className="mx-auto flex w-full max-w-[1600px] flex-col items-center gap-4 text-center text-xs text-neutral-500">
          <nav aria-label="Footer navigation" className="flex flex-wrap justify-center gap-x-5 gap-y-2 font-semibold text-neutral-300">
            <Link href="/girls" className="hover:text-[#f7dfa6]">The Girls</Link>
            <Link href="/messages" className="hover:text-[#f7dfa6]">Messages</Link>
            <Link href="/creator" className="hover:text-[#f7dfa6]">Creator Studio</Link>
            <Link href="/security" className="hover:text-[#f7dfa6]">Security</Link>
            <Link href="/credits" className="hover:text-[#f7dfa6]">Credits</Link>
            <Link href="/token" className="hover:text-[#f7dfa6]">$HO Token</Link>
            <a href={TELEGRAM} target="_blank" rel="noopener noreferrer" className="hover:text-[#f7dfa6]">Telegram</a>
          </nav>
          <p className="max-w-4xl leading-relaxed">
            18+ only. Every creator is a fictional AI character and all depicted characters are adults. $HO has no intrinsic value or expectation of financial return; nothing on this site is financial advice.
          </p>
          <p>&copy; {new Date().getFullYear()} HOEZ.online. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
