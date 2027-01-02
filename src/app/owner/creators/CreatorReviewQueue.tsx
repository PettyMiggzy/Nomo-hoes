"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Creator = { wallet: string; displayName: string; bio: string | null;
  status: "pending" | "verified" | "suspended"; createdAt: string };

export default function CreatorReviewQueue() {
  const [creators, setCreators] = useState<Creator[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/creators", { cache: "no-store" });
      if (!response.ok) throw new Error("Owner sign-in is required to review creators.");
      const data = (await response.json()) as { creators: Creator[] };
      setCreators(data.creators.filter((creator) => creator.status === "pending"));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load creator applications.");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admin/creators", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Owner sign-in is required to review creators.");
        return (await response.json()) as { creators: Creator[] };
      })
      .then((data) => setCreators(data.creators.filter((creator) => creator.status === "pending")))
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load creator applications.");
      });
    return () => controller.abort();
  }, []);

  const review = async (creator: Creator, status: "verified" | "suspended") => {
    if (status === "verified" && !window.confirm(
      `Have you independently checked ${creator.displayName}'s identity, adult age, ownership and consent?`,
    )) return;
    setBusy(creator.wallet);
    setError("");
    try {
      const response = await fetch("/api/admin/creators", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet: creator.wallet, status,
          identityChecked: status === "verified", ageChecked: status === "verified" }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error ?? "Review failed.");
      }
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Review failed.");
    } finally { setBusy(""); }
  };

  return <main className="mx-auto w-full max-w-4xl flex-1 space-y-5 px-4 py-8">
    <meta name="robots" content="noindex, nofollow" />
    <div className="flex items-center justify-between gap-4">
      <h1 className="text-2xl font-black text-amber-50">Creator Verification</h1>
      <Link href="/owner" className="text-sm text-amber-200">Owner</Link>
    </div>
    <p className="text-sm text-neutral-400">Approve only after independently checking identity, age, ownership and consent. No identity documents are stored here.</p>
    {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    {!error && creators.length === 0 && <p className="text-sm text-neutral-400">No pending creators.</p>}
    {creators.map((creator) => <section key={creator.wallet} className="rounded-2xl border border-amber-300/20 bg-[#11100e] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><p className="font-bold">{creator.displayName}</p>
          <p className="break-all text-xs text-neutral-400">{creator.wallet}</p>
          <p className="mt-2 text-sm text-neutral-300">{creator.bio}</p></div>
        <div className="flex gap-2">
          <button type="button" disabled={Boolean(busy)} onClick={() => void review(creator, "verified")}
            className="rounded-full bg-amber-300 px-3 py-1.5 text-xs font-bold text-black disabled:opacity-50">Approve</button>
          <button type="button" disabled={Boolean(busy)} onClick={() => void review(creator, "suspended")}
            className="rounded-full border border-red-400 px-3 py-1.5 text-xs font-bold text-red-300 disabled:opacity-50">Suspend</button>
        </div>
      </div>
    </section>)}
  </main>;
}
