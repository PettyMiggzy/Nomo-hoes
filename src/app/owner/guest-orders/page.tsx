"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Payment = { id: string; chain: "evm" | "sol"; asset: "USDG" | "USDC"; transactionId: string; amount: number; amountBase: string; receivedAt: string };
type Order = { id: string; packName: string; chain: "evm" | "sol"; asset: "USDG" | "USDC"; amount: number; amountBase: string; status: string; createdAt: string; openUntil: string; reserveUntil: string };
type Data = { payments: Payment[]; orders: Order[] };

const usd = (n: number) => `$${n.toFixed(6)}`;

export default function GuestOrderReview() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    const res = await fetch("/api/admin/guest-orders");
    const result = await res.json();
    if (!res.ok) {
      setError(result.error ?? "Could not load incoming payments.");
      return;
    }
    setData(result as Data);
    setError(null);
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, []);

  const assign = async (payment: Payment, orderId: string) => {
    setBusy(payment.id);
    setError(null);
    try {
      const res = await fetch("/api/admin/guest-orders/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentId: payment.id, orderId }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error ?? "Could not assign payment.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not assign payment.");
    } finally {
      setBusy(null);
    }
  };

  const orderOptions = (payment: Payment) => data?.orders.filter((order) => order.chain === payment.chain && order.asset === payment.asset) ?? [];

  return (
    <main className="flex flex-1 flex-col px-4 py-8 sm:px-6">
      <meta name="robots" content="noindex, nofollow" />
      <div className="mx-auto w-full max-w-5xl">
        <header className="mb-6 flex items-center justify-between gap-3">
          <div><h1 className="text-2xl font-black text-amber-50">Guest Payments</h1><p className="text-xs text-neutral-500">Incoming transfers without an exact open order stay unmatched.</p></div>
          <div className="flex gap-3"><button type="button" onClick={() => void load()} className="rounded-full border border-amber-300/30 px-4 py-2 text-xs font-bold text-amber-200">Scan again</button><Link href="/owner" className="self-center text-sm text-neutral-400 hover:text-white">Owner</Link></div>
        </header>
        {error && <p role="alert" className="mb-4 rounded-lg border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
        {!data ? <p className="text-sm text-neutral-400">Loading...</p> : data.payments.length === 0 ? <p className="rounded-xl border border-white/10 p-5 text-sm text-neutral-400">No unmatched incoming payments.</p> : (
          <div className="space-y-3">
            {data.payments.map((payment) => {
              const candidates = orderOptions(payment);
              return (
                <article key={payment.id} className="rounded-xl border border-amber-300/15 bg-[#11100e] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-bold text-white">{usd(payment.amount)} {payment.asset} · {payment.chain === "sol" ? "Solana" : "Robinhood Chain"}</p>
                      <p className="mt-1 text-xs text-neutral-500">Received {new Date(payment.receivedAt).toLocaleString()}</p>
                      <a href={`${payment.chain === "sol" ? "https://solscan.io/tx/" : "https://robinhoodchain.blockscout.com/tx/"}${payment.transactionId}`} target="_blank" rel="noreferrer" className="mt-2 block max-w-2xl break-all text-xs text-amber-200 underline">{payment.transactionId}</a>
                    </div>
                    <select aria-label="Assign payment to order" defaultValue="" disabled={busy === payment.id || candidates.length === 0} onChange={(event) => { if (event.target.value) void assign(payment, event.target.value); }} className="min-w-56 rounded-lg bg-neutral-900 px-3 py-2 text-xs text-white">
                      <option value="">{candidates.length ? "Assign to an order…" : "No matching chain orders"}</option>
                      {candidates.map((order) => <option key={order.id} value={order.id}>{usd(order.amount)} due · {order.packName} · {new Date(order.createdAt).toLocaleString()}</option>)}
                    </select>
                  </div>
                  <p className="mt-3 text-[11px] text-neutral-500">Manual assignment credits the amount actually received to the selected guest account once and writes an assignment log.</p>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
