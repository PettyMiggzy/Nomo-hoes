"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CATEGORIES } from "@/lib/categories";
import { GIRLS } from "@/data/girls";
import { usd } from "@/lib/money";
import type { SessionInfo } from "@/components/WalletConnect";
import WalletConnect from "@/components/WalletConnect";
import ReportButton from "@/components/ReportButton";

type Entry = {
  id: number; sellerWallet: string; title: string; description: string; category: string;
  kind: "photo" | "clip" | "bundle"; priceCredits: number; assetId: number | null;
  previewUrl: string | null; bundleIds: number[]; status: string; published: boolean; featured: boolean;
  createdAt: string; creatorName?: string; creatorSlug?: string | null; girlId: string | null; unlocked: boolean;
};
type FeaturedCreator = { wallet: string; displayName: string; slug: string | null; avatarUrl: string | null; featured: boolean };

export default function MarketplaceBrowse({ initialSession, seller, initialLibrary = false }: { initialSession?: SessionInfo | null; seller?: string; initialLibrary?: boolean }) {
  const [session, setSession] = useState<SessionInfo | null>(initialSession ?? null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [creators, setCreators] = useState<FeaturedCreator[]>([]);
  const [library, setLibrary] = useState(initialLibrary);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [girl, setGirl] = useState("");
  const [sort, setSort] = useState("featured");
  const [busy, setBusy] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [viewing, setViewing] = useState<Entry | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/api/marketplace/listings${library ? "?view=library" : ""}`);
    if (response.ok) setEntries((await response.json()).listings);
  }, [library]);
  useEffect(() => {
    fetch(`/api/marketplace/listings${library ? "?view=library" : ""}`)
      .then((response) => response.ok ? response.json() : null)
      .then((data) => { if (data) setEntries(data.listings); })
      .catch(() => {});
  }, [library, session]);
  useEffect(() => {
    fetch("/api/marketplace/creators").then((r) => r.ok ? r.json() : { creators: [] })
      .then((data) => setCreators((data.creators as FeaturedCreator[]).filter((creator) => creator.featured)))
      .catch(() => {});
  }, []);

  const shown = useMemo(() => {
    const found = entries.filter((item) =>
      (!seller || item.sellerWallet === seller) && (!category || item.category === category) &&
      (!girl || item.girlId === girl) &&
      (!query || `${item.title} ${item.description} ${item.creatorName ?? ""}`.toLowerCase().includes(query.toLowerCase())));
    return found.sort((a, b) => sort === "price-low" ? a.priceCredits - b.priceCredits :
      sort === "price-high" ? b.priceCredits - a.priceCredits :
      sort === "new" ? b.createdAt.localeCompare(a.createdAt) : Number(b.featured) - Number(a.featured) || b.createdAt.localeCompare(a.createdAt));
  }, [entries, seller, category, girl, query, sort]);

  async function buy(item: Entry) {
    if (!session) return;
    setBusy(item.id); setMessage("");
    try {
      const response = await fetch("/api/marketplace/listings/purchase", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id }) });
      const data = await response.json();
      setMessage(response.ok ? "Added to your library" : data.error === "insufficient_credits" ? "Add credits to unlock this listing" : data.error ?? "Purchase failed");
      if (response.ok) await load();
    } catch { setMessage("Purchase failed. Please retry."); }
    finally { setBusy(null); }
  }

  return <section className="mt-12 w-full text-left">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-black uppercase tracking-[0.2em] text-[#d8ab5f]">Creator marketplace</p><h2 className="mt-1 text-2xl font-black text-amber-50">Original collections</h2></div>
      <Link href="/creator/apply" className="rounded-full border border-amber-200/40 px-4 py-2 text-xs font-bold text-amber-100">Become a creator</Link></div>
    {!seller && creators.length > 0 && <div className="mt-5"><h3 className="mb-3 text-sm font-black text-amber-100">Featured creators</h3>
      <div className="flex gap-3 overflow-x-auto">{creators.map((creator) => <Link key={creator.wallet} href={`/creators/${creator.slug || creator.wallet}`} className="flex min-w-36 items-center gap-2 rounded-xl border border-amber-200/20 bg-[#11100e] p-3">
        {creator.avatarUrl ? <img src={creator.avatarUrl} alt="" className="h-10 w-10 rounded-full object-cover" /> : <span className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-200/20 font-black">{creator.displayName.slice(0,1)}</span>}
        <span className="truncate text-xs font-bold">{creator.displayName}</span></Link>)}</div></div>}
    {!seller && <div className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-6">{GIRLS.map((model) => <button key={model.id} onClick={() => setGirl(girl === model.id ? "" : model.id)} className={`overflow-hidden rounded-xl border text-left ${girl === model.id ? "border-amber-300" : "border-white/10"}`}>
      <img src={`/girls/${model.id}.webp`} alt="" className="aspect-square w-full object-cover object-top" />
      <span className="block bg-[#11100e] p-2 text-xs font-bold">{model.name}</span></button>)}</div>}
    <div className="mt-5 flex flex-wrap gap-2">
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search listings or creators" className="min-w-44 flex-1 rounded-lg border border-white/10 bg-[#11100e] px-3 py-2 text-sm" />
      <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-lg bg-[#11100e] px-3 py-2 text-sm"><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
      <select value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-lg bg-[#11100e] px-3 py-2 text-sm"><option value="featured">Featured</option><option value="new">Newest</option><option value="price-low">Price: low</option><option value="price-high">Price: high</option></select>
      {session && <button onClick={() => setLibrary(!library)} className="rounded-lg border border-amber-300/40 px-3 py-2 text-sm text-amber-100">{library ? "All listings" : "My library"}</button>}
    </div>
    {!session && <div className="mt-4"><WalletConnect onConnected={setSession} /></div>}
    {message && <p role="status" className="mt-3 text-sm text-amber-200">{message} <Link href="/credits" className="underline">Credits</Link></p>}
    <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{shown.map((item) => <article key={item.id} className="overflow-hidden rounded-xl border border-amber-200/15 bg-[#11100e]">
      <button onClick={() => item.unlocked && setViewing(item)} disabled={!item.unlocked} className="relative aspect-square w-full overflow-hidden bg-black/40">
        {item.previewUrl ? <img src={item.previewUrl} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-amber-200">Bundle</div>}
        {!item.unlocked && <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-2xl">🔒</span>}
        {item.featured && <span className="absolute left-2 top-2 rounded-full bg-amber-300 px-2 py-1 text-[10px] font-bold text-black">Featured</span>}
      </button>
      <div className="space-y-2 p-3"><p className="truncate text-sm font-bold">{item.title}</p><p className="text-xs text-neutral-400">{item.kind} · {item.creatorName ?? (item.sellerWallet === "house" ? "HOEZ Official" : "Creator")}</p>
        {item.sellerWallet !== "house" && <Link href={`/creators/${item.creatorSlug || item.sellerWallet}`} className="block truncate text-xs text-amber-200 underline">Visit storefront</Link>}
        {item.kind === "bundle" && <p className="text-xs text-neutral-500">{item.bundleIds.length} items</p>}
        <div className="flex items-center justify-between gap-2"><span className="text-sm font-black text-amber-200">{usd(item.priceCredits)}</span><ReportButton target="listing" targetId={item.id} /></div>
        {item.unlocked ? <button onClick={() => setViewing(item)} className="w-full rounded-full bg-emerald-400 px-3 py-2 text-xs font-bold text-black">Open</button> :
          <button onClick={() => void buy(item)} disabled={!session || busy === item.id} className="w-full rounded-full bg-amber-300 px-3 py-2 text-xs font-bold text-black disabled:opacity-40">{busy === item.id ? "Processing…" : "Unlock"}</button>}
      </div></article>)}</div>
    {shown.length === 0 && <p className="mt-8 text-center text-sm text-neutral-500">{library ? "Your library is empty." : "No listings match yet. Official media will appear after upload and review."}</p>}
    {viewing && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-4" role="dialog" aria-label={viewing.title} onClick={() => setViewing(null)}>
      <div className="max-h-full w-full max-w-4xl overflow-auto" onClick={(e) => e.stopPropagation()}><button onClick={() => setViewing(null)} className="mb-3 rounded-full border border-white/30 px-4 py-2 text-sm">Close</button>
        <h3 className="mb-3 text-xl font-bold">{viewing.title}</h3>
        {viewing.kind === "bundle" ? <div className="grid grid-cols-2 gap-3">{viewing.bundleIds.map((id) => {
          const child = entries.find((entry) => entry.id === id);
          return child ? <button key={id} onClick={() => setViewing(child)} className="rounded-xl border border-amber-200/20 p-3 text-left text-sm">{child.title}</button> : null;
        })}</div> : viewing.assetId && viewing.kind === "clip" ? <video controls playsInline controlsList="nodownload" src={`/api/marketplace/media/${viewing.assetId}`} className="max-h-[75vh] w-full" /> :
          viewing.assetId ? <img src={`/api/marketplace/media/${viewing.assetId}`} alt={viewing.title} className="max-h-[75vh] w-full object-contain" /> : null}
      </div></div>}
  </section>;
}
