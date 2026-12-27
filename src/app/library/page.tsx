"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import WalletConnect, { type SessionInfo } from "@/components/WalletConnect";
import MarketplaceBrowse from "@/components/MarketplaceBrowse";

type LegacyItem = { id: number; title: string; kind: "photo" | "clip"; teaserUrl: string | null; girlName: string; purchased: boolean; source: "official" | "creator" };

export default function LibraryPage() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [items, setItems] = useState<LegacyItem[]>([]);
  const [viewing, setViewing] = useState<{ item: LegacyItem; url: string } | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!session) return;
    Promise.all([fetch("/api/premium"), fetch("/api/marketplace/posts")])
      .then(async ([official, creator]) => {
        const a = official.ok ? await official.json() : { items: [] };
        const b = creator.ok ? await creator.json() : { listings: [] };
        setItems([
          ...(a.items as LegacyItem[]).filter((item) => item.purchased).map((item) => ({ ...item, source: "official" as const })),
          ...(b.listings as LegacyItem[]).filter((item) => item.purchased).map((item) => ({ ...item, source: "creator" as const })),
        ]);
      }).catch(() => setMessage("Could not load older purchases"));
  }, [session]);

  async function open(item: LegacyItem) {
    const route = item.source === "official" ? `/api/premium/${item.id}` : `/api/marketplace/posts/${item.id}/image`;
    const response = await fetch(route);
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) { setMessage("Could not open this purchase"); return; }
    const url = data.mediaUrl ?? data.imageUrl;
    if (url) setViewing({ item, url });
  }

  return <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 text-amber-50 sm:px-6">
    <div className="flex items-center justify-between"><Link href="/marketplace" className="text-sm text-amber-200">← Marketplace</Link><Link href="/credits" className="text-sm text-amber-200">Credits</Link></div>
    <h1 className="mt-6 text-3xl font-black">Your purchased library</h1>
    <p className="mt-2 text-sm text-neutral-400">Your purchases stay attached to your account. Guest purchases move with your credits when you upgrade to a wallet.</p>
    {!session && <div className="mt-6"><WalletConnect onConnected={setSession} /></div>}
    {session && <><MarketplaceBrowse initialSession={session} initialLibrary />
      <section className="mt-12"><h2 className="text-xl font-black">Earlier purchases</h2>
        {items.length === 0 && <p className="mt-3 text-sm text-neutral-500">No earlier purchases on this account.</p>}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{items.map((item) => <article key={`${item.source}:${item.id}`} className="overflow-hidden rounded-xl border border-amber-200/15 bg-[#11100e]">
          {item.teaserUrl && <img src={item.teaserUrl} alt="" className="aspect-square w-full object-cover" />}
          <div className="p-3"><p className="truncate text-sm font-bold">{item.title}</p><p className="text-xs text-neutral-400">{item.girlName} · {item.source}</p>
            <button onClick={() => void open(item)} className="mt-3 w-full rounded-full bg-amber-300 px-3 py-2 text-xs font-bold text-black">Open</button></div>
        </article>)}</div>
      </section></>}
    {message && <p role="status" className="mt-4 text-sm text-red-300">{message}</p>}
    {viewing && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-4" role="dialog" aria-label={viewing.item.title} onClick={() => setViewing(null)}>
      <div className="max-h-full max-w-4xl" onClick={(event) => event.stopPropagation()}><button onClick={() => setViewing(null)} className="mb-3 rounded-full border border-white/30 px-4 py-2 text-sm">Close</button>
        {viewing.item.kind === "clip" ? <video src={viewing.url} controls playsInline className="max-h-[75vh] max-w-full" /> : <img src={viewing.url} alt={viewing.item.title} className="max-h-[75vh] max-w-full object-contain" />}</div>
    </div>}
  </main>;
}
