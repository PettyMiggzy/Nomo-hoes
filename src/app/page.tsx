import { Caveat } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import WalletConnect from "@/components/WalletConnect";
import { GNOMES } from "@/data/gnomes";
import { getSession } from "@/lib/auth";
import { creditBalance, vipUntil } from "@/lib/credits";
import { PRICING, packPerks, fmt } from "@/lib/pricing";

const script = Caveat({ subsets: ["latin"], weight: "700" });

const TELEGRAM = "https://t.me/solhoez";
const HO_CA = process.env.HOEZ_CONTRACT;
const CHAT_HREF = "/gnomes/emily";

const GOLD_BUTTON = "bg-gradient-to-b from-[#f7dfa6] to-[#d8ab5f] font-bold text-black transition hover:brightness-110";
const PANEL = "rounded-2xl border border-white/10 bg-[#111113] shadow-[0_18px_60px_rgba(0,0,0,.22)]";

// Hair colour as it appears in each girl's art, for the Find Creators filter.
const HAIR: Record<string, string> = {
  emily: "Blonde",
  aliyah: "Red",
  mia: "Red",
  sofia: "Black",
  jazz: "Black",
  luna: "Silver",
};

const ICONS = {
  chat: "M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.7-.8L3 21l1.8-4.6A8.4 8.4 0 1 1 21 11.5Z",
  wave: "M3 10v4M7.5 7v10M12 3v18M16.5 7v10M21 10v4",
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
      className={`shrink-0 ${className}`}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

function Wordmark({ className = "", dot = "text-white" }: { className?: string; dot?: string }) {
  return (
    <span className={`whitespace-nowrap leading-none tracking-tight text-white ${className}`}>
      <span className="font-black">HOEZ</span>
      <span className={dot}>.</span>
      <span className="font-light">online</span>
    </span>
  );
}

const FEATURES = [
  { icon: "chat", title: "Chat", detail: "with the girls" },
  { icon: "wave", title: "Voice chat", detail: "coming soon" },
  { icon: "gift", title: `${PRICING.guestFreeMessages} free`, detail: "messages" },
  { icon: "lock", title: "Private", detail: "chat rooms" },
] as const;

// Three portraits side by side that fade into the black page, like the banner art.
function Trio({ ids, sizes }: { ids: { id: string; position: string }[]; sizes: string }) {
  return (
    <div className="absolute inset-0 flex">
      {ids.map(({ id, position }) => (
        <Link key={id} href={`/gnomes/${id}`} className="relative flex-1">
          <Image
            src={`/gnomes/gallery/${id}-3.webp`}
            alt={GNOMES.find((g) => g.id === id)?.name ?? id}
            fill
            sizes={sizes}
            loading="eager"
            className="object-cover"
            style={{ objectPosition: position }}
          />
          <span className="absolute inset-0 bg-gradient-to-r from-black/70 via-transparent to-black/70" />
        </Link>
      ))}
    </div>
  );
}

// Signed-in visitors see their real balance and VIP state; everyone else is a guest.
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
  const creators = GNOMES.filter(
    (g) => `${g.name} ${g.tagline}`.toLowerCase().includes(query) && (!hair || HAIR[g.id] === hair),
  );
  if (sort === "name") creators.sort((a, b) => a.name.localeCompare(b.name));

  const displayName = session
    ? session.owner
      ? "Owner"
      : `${session.wallet.slice(0, 6)}...${session.wallet.slice(-4)}`
    : "Guest";
  const dailyFree = vip
    ? PRICING.vipFreeMessages
    : session
      ? PRICING.walletFreeMessages
      : PRICING.guestFreeMessages;
  const [, weekender, highRoller] = PRICING.packs;

  const sideLinks = [
    { label: "Discover Creators", href: "#creators", icon: "search", active: true },
    { label: "My Messages", href: "/messages", icon: "chat" },
    { label: "Marketplace", href: "/marketplace", icon: "bag" },
    { label: "Subscriptions", href: "/credits", icon: "crown" },
    { label: "Creator Profile", href: "/creator", icon: "user" },
    { label: "Security", href: "/security", icon: "shield" },
  ] as const;

  const stats = [
    { icon: "chat", value: dailyFree, label: "Free messages a day" },
    { icon: "wallet", value: credits ?? "—", label: "Your credits" },
    { icon: "crown", value: vip ? "Active" : "Off", label: "VIP Pass" },
    { icon: "user", value: GNOMES.length, label: "Girls to chat with" },
  ] as const;

  const plans = [
    {
      name: "Free",
      icon: "chat",
      price: "$0",
      unit: "/ day",
      perks: [
        `${PRICING.guestFreeMessages} free messages, no wallet`,
        `${PRICING.walletFreeMessages} a day with a wallet`,
        "18+ teasers",
      ],
      cta: "Chat Free",
      href: CHAT_HREF,
    },
    {
      name: "VIP",
      icon: "crown",
      price: fmt(PRICING.vipPriceCredits),
      unit: `/ ${PRICING.vipDays} days`,
      perks: [
        `${PRICING.vipFreeMessages} free messages a day`,
        "Every premium photo & clip",
        "VIP badge",
        `Or ${PRICING.vipPriceNohoes} $HO (manual)`,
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
        `${packPerks(weekender.usd).messages} extra messages`,
        `or ${packPerks(weekender.usd).pics} custom 18+ pics`,
        `${highRoller.name}: ${fmt(highRoller.usd)}`,
        "Credits never expire",
      ],
      cta: "Buy Credits",
      href: "/credits",
    },
  ] as const;

  const content = [
    { icon: "user", label: "Portraits", count: GNOMES.length, href: "/gnomes" },
    { icon: "image", label: "Teasers", count: GNOMES.length * 2, href: CHAT_HREF },
    { icon: "lock", label: "Gallery", count: GNOMES.length * 3, href: CHAT_HREF },
    { icon: "bag", label: "Marketplace", count: null, href: "/marketplace" },
  ] as const;

  const actions = [
    { icon: "chat", label: "Messages", href: "/messages" },
    { icon: "wallet", label: "Top Up", href: "/credits" },
    { icon: "image", label: "Add Content", href: "/creator" },
    { icon: "gift", label: "Advertise", href: "/advertise" },
  ] as const;

  return (
    <div className="flex flex-1 flex-col bg-[#080808] text-white">
      {/* Top nav */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-black/95 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3 sm:px-6 xl:px-8">
          <Link href="/">
            <Wordmark className="text-2xl sm:text-3xl" />
          </Link>
          <nav className="order-last flex w-full items-center justify-center divide-x divide-white/10 text-sm font-semibold md:order-none md:w-auto">
            {[
              { label: "The Girls", href: "/gnomes" },
              { label: "Meet the Girls", href: "/gnomes" },
              { label: "Private Chat", href: CHAT_HREF },
              { label: "VIP", href: "/credits" },
              { label: "$HO", href: "/token" },
            ].map((l) => (
              <Link key={l.label} href={l.href} className="px-2 py-1 hover:text-[#f7dfa6] sm:px-7">
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-3">
            <div className="flex items-center rounded-lg border border-[#d8ab5f]/70 text-xs sm:text-sm">
              <span className="flex items-center gap-2 px-3 py-1.5">
                <Icon name="wallet" className="h-4 w-4 text-[#f7dfa6]" />
                Credits{credits === null ? "" : ": "}
                {credits !== null && <b>{credits}</b>}
              </span>
              <Link href="/credits" className={`rounded-md px-3 py-1.5 sm:px-4 ${GOLD_BUTTON}`}>
                Top Up
              </Link>
            </div>
            <Link
              href="/messages"
              aria-label="Your account"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#d8ab5f]/70"
            >
              <Icon name="user" />
            </Link>
          </div>
        </div>
      </header>

      <main className="flex flex-1 flex-col">
        {/* 1. Wide banner: desktop hero */}
        <section className="hidden border-b border-white/10 lg:block">
          <div className="mx-auto grid w-full max-w-[1600px] grid-cols-[1.45fr_1fr] items-stretch">
            <div className="relative min-h-[26rem]">
              <Trio
                sizes="20vw"
                ids={[
                  { id: "aliyah", position: "45% 50%" },
                  { id: "emily", position: "50% 50%" },
                  { id: "mia", position: "68% 50%" },
                ]}
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-transparent to-transparent" />
              <div className="pointer-events-none absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-black to-transparent" />
            </div>
            <div className="flex flex-col items-center justify-center gap-6 px-6 py-8">
              <h1>
                <Wordmark className="text-6xl xl:text-7xl" />
              </h1>
              <p className="flex gap-3 text-sm font-medium uppercase tracking-[0.25em] text-[#f7dfa6] xl:gap-4">
                <span>Chat</span>
                <span>·</span>
                <span>Flirt</span>
                <span>·</span>
                <span>Private</span>
                <span>·</span>
                <span>Credits</span>
              </p>
              <ul className="grid w-full grid-cols-4 gap-3">
                {FEATURES.map((f) => (
                  <li
                    key={f.title}
                    className="flex flex-col items-center gap-2 rounded-xl border border-[#d8ab5f]/30 bg-neutral-950 px-1 py-4 text-center"
                  >
                    <Icon name={f.icon} className="h-9 w-9 text-[#f7dfa6]" />
                    <span className="text-xs leading-tight">
                      <b className="block">{f.title}</b>
                      {f.detail}
                    </span>
                  </li>
                ))}
              </ul>
              <Link
                href={CHAT_HREF}
                className={`flex w-full items-center justify-center gap-3 rounded-2xl px-6 py-4 text-xl uppercase ${GOLD_BUTTON}`}
              >
                <Icon name="chat" className="h-7 w-7" />
                Start Private Chat
                <span aria-hidden="true">›</span>
              </Link>
            </div>
          </div>
        </section>

        {/* 2. Discover */}
        <section
          id="discover"
          className="order-2 mx-auto grid w-full max-w-7xl gap-4 px-4 py-6 sm:px-6 lg:order-none lg:grid-cols-[15rem_minmax(0,1fr)]"
        >
          <aside className={`hidden flex-col gap-4 p-4 lg:flex ${PANEL}`}>
            <div className="flex items-center gap-3">
              <span className="flex h-14 w-14 items-center justify-center rounded-full border border-[#d8ab5f]/70">
                <Icon name="user" className="h-7 w-7" />
              </span>
              <div>
                <p className="font-bold">{displayName}</p>
                <span className="mt-1 inline-block rounded-full border border-[#d8ab5f]/70 px-3 py-0.5 text-xs text-[#f7dfa6]">
                  {vip ? "VIP" : session ? "Member" : "Visitor"}
                </span>
              </div>
            </div>
            <dl className="grid grid-cols-3 divide-x divide-white/10 border-y border-white/10 py-3 text-center">
              {[
                { value: dailyFree, label: "Free / day" },
                { value: GNOMES.length, label: "Girls" },
                { value: credits ?? "—", label: "Credits" },
              ].map((s) => (
                <div key={s.label} className="flex flex-col-reverse">
                  <dt className="text-[11px] text-neutral-400">{s.label}</dt>
                  <dd className="text-lg font-bold">{s.value}</dd>
                </div>
              ))}
            </dl>
            <nav className="flex flex-col gap-1 text-sm">
              {sideLinks.map((l) => (
                <Link
                  key={l.label}
                  href={l.href}
                  className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 ${
                    "active" in l
                      ? "border-[#d8ab5f]/70 bg-[#d8ab5f]/15"
                      : "border-transparent hover:bg-white/5"
                  }`}
                >
                  <Icon name={l.icon} />
                  {l.label}
                </Link>
              ))}
            </nav>
            <Link href="/gnomes" className="mt-auto flex gap-3 rounded-xl border border-[#d8ab5f]/50 bg-[#d8ab5f]/5 p-4">
              <Icon name="gift" className="h-9 w-9 text-[#f7dfa6]" />
              <span>
                <b className="block text-sm">New here? Get {PRICING.guestFreeMessages} FREE messages</b>
                <span className="mt-2 block text-xs text-neutral-400">
                  Start chatting with any girl and discover her content.
                </span>
              </span>
            </Link>
          </aside>

          <div className="flex min-w-0 flex-col gap-4">
            <div className="relative flex min-h-[23rem] items-end justify-center overflow-hidden rounded-2xl border border-[#d8ab5f]/20 bg-neutral-900 shadow-[0_20px_70px_rgba(0,0,0,.4)] sm:min-h-[27rem]">
              <Trio
                sizes="(min-width: 1024px) 22vw, 33vw"
                ids={[
                  { id: "sofia", position: "20% 50%" },
                  { id: "jazz", position: "55% 50%" },
                  { id: "luna", position: "45% 50%" },
                ]}
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent" />
              <div className="relative flex flex-col items-center gap-3 px-4 pb-6 text-center">
                <Wordmark className="text-4xl sm:text-6xl" />
                <p className="text-sm sm:text-lg">Chat • Connect • Get Exclusive Content</p>
                <div className="flex flex-wrap justify-center gap-3">
                  <a href="#creators" className={`flex items-center gap-2 rounded-xl px-6 py-3 text-sm ${GOLD_BUTTON}`}>
                    <Icon name="chat" />
                    Discover Creators
                  </a>
                  <Link
                    href="/gnomes"
                    className="rounded-xl border border-[#d8ab5f]/70 bg-black/70 px-6 py-3 text-sm font-bold hover:bg-black"
                  >
                    Start Chatting →
                  </Link>
                </div>
              </div>
            </div>

            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_16rem]">
              <div id="creators" className="scroll-mt-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-xl font-bold">
                    <span aria-hidden="true" className="text-[#f7dfa6]">
                      ☆
                    </span>
                    Featured Creators
                  </h2>
                  <Link href="/gnomes" className="text-sm hover:text-[#f7dfa6]">
                    View All →
                  </Link>
                </div>
                {creators.length === 0 && (
                  <p className={`p-6 text-center text-sm text-neutral-400 ${PANEL}`}>
                    No one matches those filters.{" "}
                    <Link href="/#creators" className="font-bold text-[#f7dfa6]">
                      Clear filters
                    </Link>
                  </p>
                )}
                <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
                  {creators.map((g) => (
                    <article
                      key={g.id}
                      className="group relative aspect-[3/4] overflow-hidden rounded-2xl border border-white/10 bg-neutral-900 shadow-lg transition hover:-translate-y-1 hover:border-[#d8ab5f]/70 hover:shadow-[0_18px_45px_rgba(216,171,95,.12)]"
                    >
                      <Image
                        src={`/gnomes/${g.id}.webp`}
                        alt={g.name}
                        fill
                        sizes="(min-width: 1280px) 16rem, (min-width: 768px) 25vw, 50vw"
                        className="object-cover transition duration-300 group-hover:scale-105"
                      />
                      <Link href={`/gnomes/${g.id}`} aria-label={`Open ${g.name}`} className="absolute inset-0" />
                      <span className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1 text-[11px]">
                        <span className="h-2 w-2 rounded-full bg-green-400" />
                        Online
                      </span>
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/80 to-transparent p-3 pt-10">
                        <p className="text-lg font-bold">{g.name}</p>
                        <p className="truncate text-xs text-neutral-300">{g.tagline}</p>
                        <div className="pointer-events-auto mt-2 flex gap-2 text-[11px]">
                          {(
                            [
                              { label: "Chat", icon: "chat" },
                              { label: "Private", icon: "lock" },
                            ] as const
                          ).map((b) => (
                            <Link
                              key={b.label}
                              href={`/gnomes/${g.id}`}
                              className="flex flex-1 items-center justify-center gap-1 rounded-full border border-white/30 bg-black/50 py-1.5 hover:border-[#d8ab5f]"
                            >
                              <Icon name={b.icon} className="h-3.5 w-3.5" />
                              {b.label}
                            </Link>
                          ))}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </div>

              <form action="/#creators" className={`flex flex-col gap-3 p-4 ${PANEL}`}>
                <h2 className="font-bold">Find Creators</h2>
                <input
                  type="search"
                  name="q"
                  defaultValue={param("q")}
                  placeholder="Search creators..."
                  aria-label="Search creators"
                  className="rounded-lg border border-white/20 bg-black px-3 py-2.5 text-sm"
                />
                <select
                  name="hair"
                  defaultValue={hair}
                  aria-label="Hair colour"
                  className="rounded-lg border border-white/20 bg-black px-3 py-2.5 text-sm"
                >
                  <option value="">Hair colour</option>
                  {[...new Set(Object.values(HAIR))].map((h) => (
                    <option key={h}>{h}</option>
                  ))}
                </select>
                <select
                  name="sort"
                  defaultValue={sort}
                  aria-label="Sort order"
                  className="rounded-lg border border-white/20 bg-black px-3 py-2.5 text-sm"
                >
                  <option value="">Featured first</option>
                  <option value="name">Name A–Z</option>
                </select>
                <button type="submit" className={`rounded-lg py-2.5 text-sm ${GOLD_BUTTON}`}>
                  Apply Filters
                </button>
              </form>
            </div>
          </div>
        </section>

        {/* 3. Your account */}
        <section
          id="account"
          className="order-3 mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-6 sm:px-6 lg:order-none"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-xl font-bold">
              <Icon name="home" className="h-5 w-5 text-[#f7dfa6]" />
              Your Account
            </h2>
            <WalletConnect compact />
          </div>

          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label} className={`flex items-center gap-3 p-4 ${PANEL}`}>
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/10 text-[#f7dfa6]">
                  <Icon name={s.icon} className="h-6 w-6" />
                </span>
                <div className="flex flex-col-reverse">
                  <dt className="text-xs text-neutral-400">{s.label}</dt>
                  <dd className="text-xl font-bold">{s.value}</dd>
                </div>
              </div>
            ))}
          </dl>

          <div className="grid gap-4 lg:grid-cols-[1.1fr_1.3fr_0.8fr]">
            <div className={`flex flex-col gap-2 p-4 ${PANEL}`}>
              <div className="flex items-center justify-between">
                <h3 className="font-bold">Say Hi</h3>
                <Link href="/messages" className="text-xs font-bold text-[#f7dfa6]">
                  My Messages ›
                </Link>
              </div>
              {GNOMES.map((g) => (
                <Link
                  key={g.id}
                  href={`/gnomes/${g.id}`}
                  className="flex items-center gap-3 rounded-xl border border-white/10 p-2 hover:border-[#d8ab5f]/70"
                >
                  <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-full border border-[#d8ab5f]/50">
                    <Image src={`/gnomes/${g.id}.webp`} alt="" fill sizes="2.75rem" className="object-cover object-top" />
                  </span>
                  <span className="min-w-0">
                    <b className="block text-sm">{g.name}</b>
                    <span className="block truncate text-xs text-neutral-400">{g.tagline}</span>
                  </span>
                </Link>
              ))}
            </div>

            <div className={`p-4 ${PANEL}`}>
              <div className="mb-5 flex items-center justify-between">
                <h3 className="font-bold">Subscriptions</h3>
                <Link href="/credits" className="text-xs font-bold text-[#f7dfa6]">
                  Manage Plans ›
                </Link>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {plans.map((p) => {
                  const featured = "featured" in p;
                  return (
                    <div
                      key={p.name}
                      className={`relative flex flex-col rounded-xl border p-3 ${
                        featured ? "border-[#d8ab5f] bg-[#d8ab5f]/10" : "border-white/15"
                      }`}
                    >
                      {featured && (
                        <span className={`absolute -top-2.5 right-2 rounded-full px-2 py-0.5 text-[10px] ${GOLD_BUTTON}`}>
                          Best Value
                        </span>
                      )}
                      <p className="flex items-center gap-2 font-bold">
                        <Icon name={p.icon} className="h-5 w-5 text-[#f7dfa6]" />
                        {p.name}
                      </p>
                      <p className="mt-3">
                        <b className="text-lg">{p.price}</b> <span className="text-xs text-neutral-400">{p.unit}</span>
                      </p>
                      <ul className="mt-3 flex-1 space-y-2 text-xs text-neutral-300">
                        {p.perks.map((perk) => (
                          <li key={perk} className="flex gap-2">
                            <span className="text-[#f7dfa6]">✓</span>
                            {perk}
                          </li>
                        ))}
                      </ul>
                      <Link
                        href={p.href}
                        className={`mt-4 rounded-lg py-2 text-center text-xs font-bold ${
                          featured ? GOLD_BUTTON : "border border-[#d8ab5f]/70 hover:bg-white/5"
                        }`}
                      >
                        {p.cta}
                      </Link>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className={`flex flex-col gap-2 p-4 ${PANEL}`}>
              <h3 className="mb-2 font-bold">Content</h3>
              {content.map((c) => (
                <Link
                  key={c.label}
                  href={c.href}
                  className="flex items-center gap-3 rounded-xl border border-white/10 px-3 py-3 text-sm hover:border-[#d8ab5f]/70"
                >
                  <Icon name={c.icon} />
                  <span className="flex-1">{c.label}</span>
                  <span className="font-bold">{c.count}</span>
                  <span aria-hidden="true">›</span>
                </Link>
              ))}
            </div>
          </div>

          <div className={`p-4 ${PANEL}`}>
            <h3 className="mb-3 font-bold">Quick Actions</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {actions.map((a) => (
                <Link
                  key={a.label}
                  href={a.href}
                  className="flex flex-col items-center gap-2 rounded-xl border border-white/10 py-4 text-xs font-semibold hover:border-[#d8ab5f]/70"
                >
                  <Icon name={a.icon} className="h-6 w-6 text-[#f7dfa6]" />
                  {a.label}
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* 4. Tall poster: the hero on phones, right-aligned lower down on desktop */}
        <section className="order-1 mx-auto flex w-full max-w-7xl flex-col items-center gap-6 sm:px-6 lg:order-none lg:flex-row lg:items-end lg:justify-between lg:py-8">
          <div className="hidden max-w-xl flex-1 flex-col gap-4 lg:flex">
            <div className={`p-6 ${PANEL}`}>
              <p className="text-xs font-semibold uppercase tracking-widest text-neutral-500">
                HOEZ ($HO) Contract Address
              </p>
              <p className="mt-2 break-all font-mono text-lg font-bold">{HO_CA ?? "Revealed at launch"}</p>
              <p className="mt-3 text-sm text-neutral-400">
                We will never DM you a contract address first. The only real CA is the one above and in our official
                Telegram — anything else is a scam.
              </p>
              <p className="mt-3 text-xs text-neutral-500">
                Pay with credits (USDG)
              </p>
            </div>
          </div>

          <div className="relative aspect-[2/3] w-full max-w-md shrink-0 overflow-hidden border-white/10 lg:rounded-3xl lg:border">
            <Image
              src="/gnomes/gallery/emily-3.webp"
              alt="Emily"
              fill
              loading="eager"
              sizes="(min-width: 448px) 56rem, 200vw"
              className="object-cover"
              style={{ objectPosition: "52% 50%" }}
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/90 via-transparent to-black/90" />
            <div className="absolute inset-x-0 top-0 flex flex-col items-center gap-3 px-3 pt-5">
              <p>
                <Wordmark className="text-5xl sm:text-6xl" dot="font-black text-rose-500" />
              </p>
              <p className="w-full border-b border-[#d8ab5f]/70 pb-2 text-center text-[11px] uppercase tracking-[0.2em] text-[#f7dfa6]">
                Hot girls • Live chat • No limits
              </p>
            </div>
            <p
              className={`${script.className} absolute right-4 top-[22%] -rotate-6 text-right text-4xl leading-none drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]`}
            >
              Chat
              <br />
              Flirt
              <br />
              Get Closer <span className="text-rose-500">♡</span>
            </p>
            <ul className="absolute bottom-24 right-3 flex w-36 flex-col gap-2">
              {FEATURES.map((f) => (
                <li
                  key={f.title}
                  className="flex items-center gap-2 rounded-xl border border-[#d8ab5f]/80 bg-black/70 px-2 py-2"
                >
                  <Icon name={f.icon} className="h-6 w-6 text-[#f7dfa6]" />
                  <span className="text-[11px] leading-tight">
                    <b className="block">{f.title}</b>
                    {f.detail}
                  </span>
                </li>
              ))}
            </ul>
            <Link
              href={CHAT_HREF}
              className={`absolute inset-x-6 bottom-5 flex items-center justify-between rounded-full px-5 py-4 text-base italic uppercase ${GOLD_BUTTON}`}
            >
              <Icon name="chat" className="h-7 w-7" />
              Start Chatting Now
              <span aria-hidden="true">›</span>
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 px-6 py-8">
        <div className="mx-auto flex w-full max-w-7xl flex-col items-center gap-3 text-center text-xs text-neutral-500">
          <nav className="flex flex-wrap justify-center gap-4 font-semibold text-neutral-400">
            <Link href="/gnomes">The Girls</Link>
            <Link href="/marketplace">Marketplace</Link>
            <Link href="/messages">Messages</Link>
            <Link href="/security">Security</Link>
            <Link href="/credits">Credits</Link>
            <Link href="/token">$HO Token</Link>
            <a href={TELEGRAM} target="_blank" rel="noopener noreferrer">
              Telegram
            </a>
          </nav>
          {/* Phones don't get the desktop contract box, so repeat the warning here. */}
          <p className="break-all lg:hidden">
            $HO contract: {HO_CA ?? "revealed at launch"}. We will never DM you an address first.
          </p>
          <p>
            18+ only. Every creator is a fictional AI character — no real people. $HO has no intrinsic value or
            expectation of financial return; nothing on this site is financial advice.
          </p>
          <p>© {new Date().getFullYear()} HOEZ.online. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
