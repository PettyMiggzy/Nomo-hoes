"use client";

import Link from "next/link";
import { useState } from "react";
import WalletConnect from "@/components/WalletConnect";

export default function CreatorApplyPage() {
  const [wallet, setWallet] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/creator/application", { method: "POST", body: new FormData(event.currentTarget) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Application failed");
      setStatus(data.application.verificationStatus);
      setMessage("Application received. The owner will verify your ID and age before you can sell or request payouts.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Application failed");
    } finally { setBusy(false); }
  }

  return <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 text-amber-50 sm:px-6">
    <Link href="/creator" className="text-sm text-amber-200">← Creator Studio</Link>
    <h1 className="mt-6 text-3xl font-black">Apply to create</h1>
    <p className="mt-3 text-sm leading-6 text-neutral-300">Creators must be at least 18. We review an ID image and your rights to the content before approval. Your ID is visible only to the owner and deleted after a decision.</p>
    <div className="mt-6"><WalletConnect upgradeGuest onConnected={async (session) => {
      setWallet(session.owner ? "" : session.wallet);
      if (!session.owner && !session.wallet.startsWith("guest:")) {
        const response = await fetch("/api/creator/application");
        if (response.ok) setStatus((await response.json()).application?.verificationStatus ?? "");
      }
    }} /></div>
    {wallet.startsWith("guest:") && <p className="mt-5 rounded-xl border border-amber-300/30 p-4 text-sm">Connect a wallet to apply. Guest accounts can buy content, but creator verification and payouts require a wallet.</p>}
    {status === "approved" || status === "suspended" ? <p className="mt-5 text-amber-200">Your creator status: {status}. <Link href="/creator" className="underline">Open your studio</Link>.</p> :
      wallet && !wallet.startsWith("guest:") ? <form onSubmit={submit} className="mt-6 grid gap-4 rounded-2xl border border-amber-200/20 bg-[#11100e] p-5">
        <label className="grid gap-1 text-sm">Display name<input name="displayName" maxLength={40} required className="rounded-lg bg-white/5 p-3" /></label>
        <label className="grid gap-1 text-sm">Unique storefront URL<span className="text-xs text-neutral-500">hoez.online/creators/your-name</span><input name="slug" pattern="[a-z0-9][a-z0-9-]{2,39}" placeholder="your-name" required className="rounded-lg bg-white/5 p-3" /></label>
        <label className="grid gap-1 text-sm">Biography<textarea name="bio" maxLength={500} rows={3} className="rounded-lg bg-white/5 p-3" /></label>
        <label className="grid gap-1 text-sm">Legal name on ID<input name="legalName" maxLength={100} required className="rounded-lg bg-white/5 p-3" /></label>
        <label className="grid gap-1 text-sm">Date of birth<input type="date" name="birthDate" required className="rounded-lg bg-white/5 p-3" /></label>
        <label className="grid gap-1 text-sm">Government ID image (JPG, PNG or WebP, max 5 MB)<input type="file" name="document" accept="image/jpeg,image/png,image/webp" required className="rounded-lg bg-white/5 p-3" /></label>
        <label className="flex gap-2 text-sm"><input type="checkbox" name="terms" value="true" required /><span>I am 18+ and accept the <Link href="/creator/terms" target="_blank" className="text-amber-200 underline">creator terms</Link>: owner review, 80% creator share, $10 minimum cashout, weekly Friday payouts, and removal of prohibited content.</span></label>
        <label className="flex gap-2 text-sm"><input type="checkbox" name="ownership" value="true" required />I own or have licensed every file I submit and can prove these rights.</label>
        <label className="flex gap-2 text-sm"><input type="checkbox" name="consent" value="true" required />All depicted real adults consented to creation and distribution; no minors or nonconsensual material.</label>
        <button disabled={busy} className="rounded-full bg-gradient-to-b from-[#f7dfa6] to-[#d8ab5f] px-5 py-3 font-black text-[#100d08] disabled:opacity-50">{busy ? "Submitting…" : "Submit for verification"}</button>
      </form> : null}
    {message && <p role="status" className="mt-4 text-sm text-amber-200">{message}</p>}
  </main>;
}
