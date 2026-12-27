"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Applicant = { wallet: string; displayName: string; slug: string | null; verificationStatus: string; submittedAt: string | null; reviewNote: string | null; featured: boolean; legalName: string | null; birthDate: string | null };

export default function OwnerCreatorsPage() {
  const [applicants, setApplicants] = useState<Applicant[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const response = await fetch("/api/admin/creators");
    if (response.ok) setApplicants((await response.json()).applications);
    else setMessage("Owner sign-in required");
  }, []);
  useEffect(() => {
    fetch("/api/admin/creators").then((response) => response.ok ? response.json() : null)
      .then((data) => data ? setApplicants(data.applications) : setMessage("Owner sign-in required"))
      .catch(() => setMessage("Could not load applications"));
  }, []);

  async function decide(wallet: string, status: "approved" | "rejected" | "suspended" | "feature") {
    if (status === "approved" && !window.confirm("Have you checked the ID, date of birth, content ownership and consent? The ID image will be deleted after approval.")) return;
    setBusy(true); setMessage("");
    const note = status === "rejected" || status === "suspended" ? window.prompt("Reason for decision", "") ?? "" : "";
    const response = await fetch("/api/admin/creators", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wallet, status, note }) });
    const data = await response.json();
    setMessage(response.ok ? "Decision saved" : data.error ?? "Decision failed");
    await load(); setBusy(false);
  }

  return <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 text-amber-50 sm:px-6">
    <meta name="robots" content="noindex,nofollow" />
    <Link href="/owner/marketplace" className="text-sm text-amber-200">← Marketplace review</Link>
    <h1 className="mt-6 text-3xl font-black">Creator verification</h1>
    <p className="mt-2 text-sm text-neutral-400">Verify the applicant is 18+, their ID matches, and their ownership and consent attestations are credible. ID files are private and purged after a decision.</p>
    {message && <p role="status" className="mt-4 text-sm text-amber-200">{message}</p>}
    <div className="mt-6 space-y-3">{applicants.map((person) => <article key={person.wallet} className="rounded-2xl border border-amber-200/20 bg-[#11100e] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-bold">{person.displayName} · {person.verificationStatus}{person.featured ? " · Featured" : ""}</p>
        <p className="mt-1 break-all font-mono text-xs text-neutral-400">{person.wallet}</p><p className="text-xs text-neutral-500">/creators/{person.slug} · {person.submittedAt ? new Date(person.submittedAt).toLocaleString() : "No application"}</p>
        {person.legalName && <p className="mt-1 text-xs text-amber-100">ID name: {person.legalName} · Claimed birth date: {person.birthDate}</p>}</div>
        {person.verificationStatus === "pending" && person.submittedAt && <a href={`/api/admin/creators/document?wallet=${encodeURIComponent(person.wallet)}`} target="_blank" rel="noreferrer" className="rounded-full border border-amber-300/40 px-3 py-2 text-xs text-amber-200">Inspect ID</a>}</div>
      {person.reviewNote && <p className="mt-2 text-xs text-neutral-400">Review note: {person.reviewNote}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {person.verificationStatus === "pending" && <><button disabled={busy} onClick={() => void decide(person.wallet,"approved")} className="rounded-full bg-amber-300 px-4 py-2 text-xs font-bold text-black">Approve</button>
          <button disabled={busy} onClick={() => void decide(person.wallet,"rejected")} className="rounded-full border border-red-400/50 px-4 py-2 text-xs text-red-200">Reject</button></>}
        {person.verificationStatus === "approved" && <><button disabled={busy} onClick={() => void decide(person.wallet,"suspended")} className="rounded-full border border-red-400/50 px-4 py-2 text-xs text-red-200">Suspend</button>
          <button disabled={busy} onClick={() => void decide(person.wallet,"feature")} className="rounded-full border border-amber-300/40 px-4 py-2 text-xs text-amber-200">{person.featured ? "Unfeature" : "Feature"}</button></>}
      </div>
    </article>)}</div>
    {applicants.length === 0 && <p className="mt-6 text-sm text-neutral-500">No creator applications yet.</p>}
  </main>;
}
