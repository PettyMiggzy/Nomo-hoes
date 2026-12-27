"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CATEGORIES } from "@/lib/categories";
import { GIRLS } from "@/data/girls";
import { usd } from "@/lib/money";

type Creator = { wallet: string; displayName: string; bio: string | null; slug: string | null };
type Entry = { id: number; title: string; description: string; category: string; priceCredits: number; status: string; published: boolean; kind: string; previewUrl: string | null };
type Sale = { id: number; title: string; price: number; creatorCut: number; createdAt: string };

export default function MarketplaceStudio({ creator, owner = false }: { creator?: Creator; owner?: boolean }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState({ name: creator?.displayName ?? "", bio: creator?.bio ?? "", slug: creator?.slug ?? "" });
  const [kind, setKind] = useState("photo");
  const [editTarget, setEditTarget] = useState<Entry | null>(null);

  const load = useCallback(async () => {
    const response = await fetch("/api/marketplace/listings?view=mine");
    if (response.ok) setEntries((await response.json()).listings);
    if (!owner) {
      const earned = await fetch("/api/creator/marketplace-sales");
      if (earned.ok) setSales((await earned.json()).sales);
    }
  }, [owner]);
  useEffect(() => {
    fetch("/api/marketplace/listings?view=mine")
      .then((response) => response.ok ? response.json() : null)
      .then((data) => { if (data) setEntries(data.listings); })
      .catch(() => {});
    if (!owner) fetch("/api/creator/marketplace-sales")
      .then((response) => response.ok ? response.json() : null)
      .then((data) => { if (data) setSales(data.sales); })
      .catch(() => {});
  }, [owner]);

  async function saveProfile() {
    setBusy(true); setMessage("");
    const response = await fetch("/api/creator/profile", { method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: profile.name, bio: profile.bio, slug: profile.slug }) });
    const data = await response.json();
    setMessage(response.ok ? "Storefront saved" : data.error ?? "Could not save profile");
    setBusy(false);
  }

  async function uploadBanner(file?: File) {
    if (!file) return;
    setBusy(true); setMessage("");
    const form = new FormData(); form.append("banner", file);
    const response = await fetch("/api/creator/banner", { method: "POST", body: form });
    const data = await response.json();
    setMessage(response.ok ? "Banner saved" : data.error ?? "Banner failed");
    setBusy(false);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const media = form.get("media");
    if (media instanceof File && media.size > (kind === "photo" ? 5 : 20) * 1024 * 1024) {
      setMessage(`File is too large for a ${kind}.`); setBusy(false); return;
    }
    try {
      const response = await fetch("/api/marketplace/listings", { method: "POST", body: form });
      const data = await response.json();
      setMessage(response.ok ? "Listing sent for owner review" : data.error ?? "Upload failed");
      if (response.ok) { formElement.reset(); await load(); }
    } catch { setMessage("Upload failed. Please retry."); }
    finally { setBusy(false); }
  }

  async function edit(id: number, body: object) {
    setBusy(true); setMessage("");
    const response = await fetch("/api/marketplace/listings", { method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...body }) });
    const data = await response.json();
    setMessage(response.ok ? "Listing updated" : data.error ?? "Update failed");
    await load(); setBusy(false);
  }

  return <section className="w-full space-y-5 text-left">
    <div className="rounded-2xl border border-amber-200/20 bg-[#11100e] p-5">
      <p className="text-xs font-black uppercase tracking-widest text-[#d8ab5f]">{owner ? "Official HOEZ collections" : "Your storefront"}</p>
      {!owner && <>
        <p className="mt-2 text-sm text-neutral-400">Public URL: <Link href={`/creators/${profile.slug || creator?.wallet}`} className="text-amber-200 underline">/creators/{profile.slug || creator?.wallet}</Link></p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs text-neutral-400">Display name<input value={profile.name} maxLength={40} onChange={(e) => setProfile({ ...profile, name: e.target.value })} className="rounded-lg bg-white/5 p-3 text-sm text-white" /></label>
          <label className="grid gap-1 text-xs text-neutral-400">Storefront URL<input value={profile.slug} onChange={(e) => setProfile({ ...profile, slug: e.target.value })} className="rounded-lg bg-white/5 p-3 text-sm text-white" /></label>
          <label className="grid gap-1 text-xs text-neutral-400 sm:col-span-2">Biography<textarea value={profile.bio} maxLength={500} onChange={(e) => setProfile({ ...profile, bio: e.target.value })} className="rounded-lg bg-white/5 p-3 text-sm text-white" /></label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3"><button disabled={busy} onClick={saveProfile} className="rounded-full border border-amber-300/40 px-4 py-2 text-xs font-bold text-amber-100">Save storefront</button>
          <label className="cursor-pointer rounded-full border border-amber-300/40 px-4 py-2 text-xs font-bold text-amber-100">Upload banner<input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => void uploadBanner(e.target.files?.[0])} /></label></div>
      </>}
    </div>

    <form onSubmit={submit} className="grid gap-3 rounded-2xl border border-amber-200/20 bg-[#11100e] p-5">
      <p className="text-xs font-black uppercase tracking-widest text-[#d8ab5f]">New paid listing</p>
      <p className="text-xs text-neutral-400">Photos: PNG/JPG/WebP up to 5 MB. Clips: H.264 MP4 up to 20 MB and 30 seconds with an image preview. Bundles contain 2–10 of your approved published listings. Paid files stay private.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-xs">Type<select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-lg bg-neutral-900 p-3"><option value="photo">Photo</option><option value="clip">Clip</option><option value="bundle">Bundle</option></select></label>
        <label className="grid gap-1 text-xs">Category<select name="category" className="rounded-lg bg-neutral-900 p-3">{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
        {owner && <label className="grid gap-1 text-xs">Official model<select name="girlId" className="rounded-lg bg-neutral-900 p-3">{GIRLS.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
        <label className="grid gap-1 text-xs">Price (USD credits)<input type="number" name="priceCredits" min="0.50" step="0.01" defaultValue="1.00" required className="rounded-lg bg-white/5 p-3" /></label>
      </div>
      <input name="title" maxLength={80} required placeholder="Listing title" className="rounded-lg bg-white/5 p-3 text-sm" />
      <textarea name="description" maxLength={1000} placeholder="Description" className="rounded-lg bg-white/5 p-3 text-sm" />
      {kind === "bundle" ? <label className="grid gap-1 text-xs text-neutral-300">Listing IDs separated by commas<input name="bundleIds" placeholder={entries.filter((e) => e.status === "approved" && e.published).slice(0, 2).map((e) => e.id).join(",")} required className="rounded-lg bg-white/5 p-3" /></label> : <label className="grid gap-1 text-xs text-neutral-300">Paid {kind}<input type="file" name="media" accept={kind === "photo" ? "image/png,image/jpeg,image/webp" : "video/mp4"} required className="rounded-lg bg-white/5 p-3" /></label>}
      {kind === "clip" && <label className="grid gap-1 text-xs text-neutral-300">Preview image<input type="file" name="preview" accept="image/png,image/jpeg,image/webp" required className="rounded-lg bg-white/5 p-3" /></label>}
      <label className="flex gap-2 text-xs text-neutral-300"><input type="checkbox" name="ownership" value="true" required />I own or license this media.</label>
      <label className="flex gap-2 text-xs text-neutral-300"><input type="checkbox" name="consent" value="true" required />All real adults depicted consented; no minors or nonconsensual content.</label>
      <button disabled={busy} className="rounded-full bg-gradient-to-b from-[#f7dfa6] to-[#d8ab5f] px-5 py-3 font-black text-[#100d08] disabled:opacity-50">{busy ? "Working…" : "Submit for review"}</button>
    </form>

    <div className="rounded-2xl border border-amber-200/20 bg-[#11100e] p-5">
      <p className="mb-3 text-xs font-black uppercase tracking-widest text-[#d8ab5f]">Listing management</p>
      {entries.length === 0 && <p className="text-sm text-neutral-500">No listings yet.</p>}
      <div className="space-y-3">{entries.map((entry) => <div key={entry.id} className="flex flex-wrap items-center gap-3 border-t border-white/10 pt-3 text-sm">
        {entry.previewUrl && <img src={entry.previewUrl} alt="" className="h-14 w-14 rounded-lg object-cover" />}
        <div className="min-w-32 flex-1"><p className="font-bold">#{entry.id} {entry.title}</p><p className="text-xs text-neutral-400">{entry.kind} · {usd(entry.priceCredits)} · {entry.status}{entry.published ? " · live" : ""}</p></div>
        {entry.status === "approved" && <button disabled={busy} onClick={() => edit(entry.id, { published: !entry.published })} className="rounded-full border border-amber-200/40 px-3 py-1 text-xs">{entry.published ? "Unpublish" : "Publish"}</button>}
        <button disabled={busy} onClick={() => setEditTarget(entry)} className="rounded-full border border-white/20 px-3 py-1 text-xs">Edit</button>
      </div>)}</div>
      {editTarget && <form onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void edit(editTarget.id, { title: String(form.get("title")), description: String(form.get("description")),
          category: String(form.get("category")), priceCredits: Number(form.get("priceCredits")) });
        setEditTarget(null);
      }} className="mt-5 grid gap-3 rounded-xl border border-amber-200/20 p-4">
        <p className="text-sm font-bold">Edit #{editTarget.id} · owner review required before changes go live</p>
        <label className="grid gap-1 text-xs">Title<input name="title" maxLength={80} required defaultValue={editTarget.title} className="rounded-lg bg-white/5 p-2 text-sm" /></label>
        <label className="grid gap-1 text-xs">Description<textarea name="description" maxLength={1000} defaultValue={editTarget.description} className="rounded-lg bg-white/5 p-2 text-sm" /></label>
        <label className="grid gap-1 text-xs">Category<select name="category" defaultValue={editTarget.category} className="rounded-lg bg-neutral-900 p-2">{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
        <label className="grid gap-1 text-xs">Price (USD credits)<input type="number" name="priceCredits" min="0.50" step="0.01" required defaultValue={editTarget.priceCredits} className="rounded-lg bg-white/5 p-2 text-sm" /></label>
        <div className="flex gap-2"><button disabled={busy} className="rounded-full bg-amber-300 px-4 py-2 text-xs font-bold text-black">Save changes</button><button type="button" onClick={() => setEditTarget(null)} className="rounded-full border border-white/20 px-4 py-2 text-xs">Cancel</button></div>
      </form>}
    </div>
    {!owner && <div className="rounded-2xl border border-amber-200/20 bg-[#11100e] p-5"><p className="text-xs font-black uppercase tracking-widest text-[#d8ab5f]">Sales history</p>
      {sales.length === 0 ? <p className="mt-3 text-sm text-neutral-500">No sales yet.</p> : sales.map((sale) => <p key={sale.id} className="mt-3 border-t border-white/10 pt-3 text-xs text-neutral-300">{sale.title} · sale {usd(sale.price)} · earned {usd(sale.creatorCut)} · {new Date(sale.createdAt).toLocaleDateString()}</p>)}</div>}
    {message && <p role="status" className="text-sm text-amber-200">{message}</p>}
  </section>;
}
