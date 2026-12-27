"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import MarketplaceStudio from "@/components/MarketplaceStudio";
import { usd } from "@/lib/money";

type Listing = { id: number; title: string; sellerWallet: string; kind: string; priceCredits: number; assetId: number | null; previewId: number | null; createdAt: string; featured: boolean };
type Transaction = { id: number; listingId: number; buyer: string; seller: string; price: number; creatorCut: number; platformCut: number; createdAt: string };
type Audit = { id: number; actor: string; action: string; subject: string; createdAt: string };
type Data = { pending: Listing[]; live: Listing[]; totals: { sales: number; gross: number; commissions: number }; transactions: Transaction[]; audit: Audit[] };

export default function OwnerMarketplacePhase2() {
  const [data, setData] = useState<Data | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const response = await fetch("/api/admin/marketplace/listings");
    if (response.ok) setData(await response.json());
  }, []);
  useEffect(() => {
    fetch("/api/admin/marketplace/listings")
      .then((response) => response.ok ? response.json() : null)
      .then((result) => { if (result) setData(result); })
      .catch(() => {});
  }, []);
  async function action(id: number, operation: "approve" | "reject" | "feature" | "remove") {
    setBusy(true); setMessage("");
    const response = await fetch("/api/admin/marketplace/listings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action: operation }) });
    const result = await response.json();
    setMessage(response.ok ? `Listing ${operation}d` : result.error ?? "Review failed");
    await load(); setBusy(false);
  }
  return <div className="mt-12 space-y-6 border-t border-amber-200/20 pt-8">
    <h2 className="text-xl font-black text-amber-50">Phase 2 marketplace</h2>
    {data ? <div className="grid gap-3 sm:grid-cols-3">{[["Sales",String(data.totals.sales)],["Gross",usd(data.totals.gross)],["HOEZ commissions",usd(data.totals.commissions)]].map(([label,value]) =>
      <div key={label} className="rounded-xl border border-amber-200/20 bg-[#11100e] p-4"><p className="text-xs text-neutral-400">{label}</p><p className="mt-1 text-2xl font-black text-amber-200">{value}</p></div>)}</div>
      : <p className="text-sm text-neutral-500">Loading real sales data…</p>}
    <Link href="/owner/creators" className="inline-block rounded-full border border-amber-300/40 px-4 py-2 text-sm text-amber-100">Creator applications and suspensions</Link>
    <section className="rounded-2xl border border-amber-200/20 bg-[#11100e] p-5"><h3 className="font-bold">Listing review queue</h3>
      {data?.pending.length === 0 && <p className="mt-3 text-sm text-neutral-500">Nothing pending.</p>}
      {data?.pending.map((item) => <div key={item.id} className="mt-3 flex flex-wrap items-center gap-3 border-t border-white/10 pt-3 text-sm">
        {item.previewId && <img src={`/api/marketplace/media/${item.previewId}`} alt="" className="h-20 w-20 rounded-lg object-cover" />}
        <div className="flex-1"><p className="font-bold">#{item.id} {item.title}</p><p className="text-xs text-neutral-400">{item.sellerWallet} · {item.kind} · {usd(item.priceCredits)}</p>
          {item.assetId && <a href={`/api/marketplace/media/${item.assetId}`} target="_blank" rel="noreferrer" className="text-xs text-amber-200 underline">Inspect original</a>}</div>
        <button disabled={busy} onClick={() => void action(item.id, "approve")} className="rounded-full bg-amber-300 px-4 py-2 text-xs font-bold text-black">Approve</button>
        <button disabled={busy} onClick={() => void action(item.id, "reject")} className="rounded-full border border-red-400/40 px-4 py-2 text-xs text-red-200">Reject</button>
      </div>)}</section>
    <MarketplaceStudio owner />
    <section className="rounded-2xl border border-amber-200/20 bg-[#11100e] p-5"><h3 className="font-bold">Live listing management</h3>
      {data?.live.length === 0 && <p className="mt-2 text-sm text-neutral-500">No live listings.</p>}
      {data?.live.map((item) => <div key={item.id} className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3 text-xs">
        <span className="min-w-36 flex-1">#{item.id} {item.title} · {item.sellerWallet} · {usd(item.priceCredits)}</span>
        <button disabled={busy} onClick={() => void action(item.id,"feature")} className="rounded-full border border-amber-300/40 px-3 py-1 text-amber-200">{item.featured ? "Unfeature" : "Feature"}</button>
        <button disabled={busy} onClick={() => { if (window.confirm("Remove this listing and revoke access?")) void action(item.id,"remove"); }} className="rounded-full border border-red-400/40 px-3 py-1 text-red-200">Remove</button>
      </div>)}</section>
    <section className="rounded-2xl border border-amber-200/20 bg-[#11100e] p-5"><h3 className="font-bold">Recent transactions</h3>
      {data?.transactions.length === 0 && <p className="mt-2 text-sm text-neutral-500">No sales yet.</p>}
      {data?.transactions.map((tx) => <p key={tx.id} className="mt-2 break-all border-t border-white/10 pt-2 text-xs text-neutral-400">#{tx.id} · listing {tx.listingId} · {tx.buyer} → {tx.seller} · {usd(tx.price)} gross · {usd(tx.creatorCut)} creator · {usd(tx.platformCut)} HOEZ · {new Date(tx.createdAt).toLocaleString()}</p>)}
    </section>
    <section className="rounded-2xl border border-amber-200/20 bg-[#11100e] p-5"><h3 className="font-bold">Audit trail</h3>
      {data?.audit.map((event) => <p key={event.id} className="mt-2 break-all text-xs text-neutral-500">{new Date(event.createdAt).toLocaleString()} · {event.action} · {event.subject} · {event.actor}</p>)}
    </section>
    {message && <p role="status" className="text-sm text-amber-200">{message}</p>}
  </div>;
}
