"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { CATEGORIES } from "@/lib/categories";
import { GIRLS } from "@/data/girls";

type Item = {
  id: number;
  girlId: string;
  kind: "photo" | "clip";
  title: string;
  category: string | null;
  mediaUrl: string;
  teaserUrl: string;
  priceNomo: number;
  active: boolean;
};

export default function OwnerPremiumPage() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [revenue, setRevenue] = useState<{ sales: number; nomo: number } | null>(null);
  const [prices, setPrices] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [kind, setKind] = useState<"photo" | "clip">("photo");
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const load = async () => {
    const res = await fetch("/api/owner/premium");
    if (res.status === 403) {
      setError("Not signed in as owner.");
      return;
    }
    if (!res.ok) {
      setError("Couldn't load premium items.");
      return;
    }
    const data = await res.json();
    setItems(data.items);
    setRevenue(data.revenue);
    setError(null);
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  const patch = async (id: number, body: { priceNomo?: number; active?: boolean; category?: string }) => {
    setBusy(id);
    try {
      const response = await fetch("/api/owner/premium", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...body }),
      });
      if (!response.ok) {
        const result = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(result?.error ?? "Couldn't update the item.");
      }
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't update the item.");
    } finally {
      setBusy(null);
    }
  };

  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const media = data.get("media");
    const teaser = data.get("teaser");
    const allowedMedia = kind === "photo" ? ["image/png", "image/jpeg", "image/webp"] : ["video/mp4", "video/webm"];
    if (!(media instanceof File) || !allowedMedia.includes(media.type) || media.size > (kind === "photo" ? 10 : 40) * 1024 * 1024) {
      setUploadStatus(`Choose a ${kind === "photo" ? "PNG, JPG or WebP photo up to 10 MB" : "MP4 or WebM clip up to 40 MB"}.`);
      return;
    }
    if (!(teaser instanceof File) || !["image/png", "image/jpeg", "image/webp"].includes(teaser.type) || teaser.size > 5 * 1024 * 1024) {
      setUploadStatus("Choose a PNG, JPG or WebP preview image up to 5 MB.");
      return;
    }
    setUploading(true);
    setUploadStatus(null);
    try {
      const response = await fetch("/api/owner/premium", { method: "POST", body: data });
      const result = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(result?.error ?? "Upload failed.");
      form.reset();
      setKind("photo");
      setUploadStatus("Uploaded as hidden. Review it below, then select Show to publish.");
      await load();
    } catch (cause) {
      setUploadStatus(cause instanceof Error ? cause.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col px-4 py-8 sm:px-6">
      <meta name="robots" content="noindex, nofollow" />
      <div className="mx-auto w-full max-w-5xl">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-black text-amber-50">Premium Content</h1>
          <Link href="/owner" className="text-sm text-neutral-400 hover:text-white">
            ← Owner
          </Link>
        </div>

        {error && <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">{error}</p>}
        {revenue && (
          <p className="mb-6 text-sm text-neutral-400">
            {revenue.sales} unlocks · <span className="font-bold text-amber-300">${revenue.nomo.toFixed(2)}</span> earned
          </p>
        )}
        <form onSubmit={upload} className="mb-8 grid gap-4 rounded-2xl border border-amber-300/20 bg-[#11100e] p-4 text-sm text-white sm:grid-cols-2 sm:p-6">
          <div className="sm:col-span-2">
            <h2 className="text-lg font-bold text-amber-100">Add paid content</h2>
            <p className="mt-1 text-xs text-neutral-400">The original file stays private. Upload a covered preview image; the server blurs it. New items stay hidden until you publish them.</p>
          </div>
          <label className="grid gap-1 text-neutral-300">Companion
            <select name="girlId" required className="rounded-lg border border-white/15 bg-black px-3 py-2 text-white">
              {GIRLS.map((girl) => <option key={girl.id} value={girl.id}>{girl.name}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-neutral-300">Type
            <select name="kind" value={kind} onChange={(event) => setKind(event.target.value as "photo" | "clip")} className="rounded-lg border border-white/15 bg-black px-3 py-2 text-white">
              <option value="photo">Photo</option><option value="clip">Clip</option>
            </select>
          </label>
          <label className="grid gap-1 text-neutral-300">Title
            <input name="title" required maxLength={80} className="rounded-lg border border-white/15 bg-black px-3 py-2 text-white" />
          </label>
          <label className="grid gap-1 text-neutral-300">Category
            <select name="category" required defaultValue="" className="rounded-lg border border-white/15 bg-black px-3 py-2 text-white">
              <option value="" disabled>Choose a category</option>
              {CATEGORIES.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-neutral-300">Price in credits (optional)
            <input name="price" type="number" min="0.01" step="0.01" placeholder={kind === "photo" ? "Default: 1" : "Default: 3"} className="rounded-lg border border-white/15 bg-black px-3 py-2 text-white" />
          </label>
          <label className="grid gap-1 text-neutral-300">Private {kind === "photo" ? "photo" : "clip"}
            <input name="media" type="file" accept={kind === "photo" ? "image/png,image/jpeg,image/webp" : "video/mp4,video/webm"} required className="rounded-lg border border-white/15 bg-black px-3 py-2 text-xs text-white file:mr-3 file:border-0 file:bg-amber-300 file:px-3 file:py-1 file:font-semibold file:text-black" />
            <span className="text-xs text-neutral-500">Maximum {kind === "photo" ? "10" : "40"} MB</span>
          </label>
          <label className="grid gap-1 text-neutral-300">Covered preview image
            <input name="teaser" type="file" accept="image/png,image/jpeg,image/webp" required className="rounded-lg border border-white/15 bg-black px-3 py-2 text-xs text-white file:mr-3 file:border-0 file:bg-amber-300 file:px-3 file:py-1 file:font-semibold file:text-black" />
            <span className="text-xs text-neutral-500">Maximum 5 MB. The server blurs this before visitors see it.</span>
          </label>
          <div className="sm:col-span-2">
            <button type="submit" disabled={uploading} className="rounded-full bg-amber-300 px-5 py-2 font-bold text-black disabled:opacity-50">{uploading ? "Uploading..." : "Upload as hidden"}</button>
            {uploadStatus && <p role="status" className="mt-3 text-sm text-amber-100">{uploadStatus}</p>}
          </div>
        </form>
        {items && items.length === 0 && <p className="text-center text-neutral-500">No premium items yet.</p>}

        <div className="grid gap-3 sm:grid-cols-2">
          {items?.map((i) => (
            <div
              key={i.id}
              className={`flex gap-3 rounded-2xl border border-amber-300/10 bg-[#11100e] p-3 ${i.active ? "" : "opacity-50"}`}
            >
              <a href={`/api/premium/${i.id}/file`} target="_blank" rel="noopener noreferrer" className="shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={i.teaserUrl} alt="" className="h-20 w-20 rounded-lg object-cover" />
              </a>
              <div className="flex min-w-0 flex-1 flex-col gap-1 text-left text-xs">
                <p className="truncate text-sm font-bold text-white">{i.title}</p>
                <p className="text-neutral-500">
                  {i.girlId} · {i.kind}
                </p>
                <select
                  value={i.category ?? ""}
                  disabled={busy === i.id}
                  onChange={(e) => patch(i.id, { category: e.target.value })}
                  className="rounded border border-white/10 bg-black px-2 py-1 text-white"
                >
                  <option value="" disabled>
                    Category...
                  </option>
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-2">
                  <input
                    value={prices[i.id] ?? String(i.priceNomo)}
                    onChange={(e) => setPrices((p) => ({ ...p, [i.id]: e.target.value }))}
                    className="w-20 rounded border border-white/10 bg-black px-2 py-1 text-white"
                    inputMode="decimal"
                  />
                  <span className="text-neutral-500">$</span>
                  <button
                    disabled={busy === i.id || !(Number(prices[i.id]) > 0)}
                    onClick={() => patch(i.id, { priceNomo: Number(prices[i.id]) })}
                    className="rounded-full bg-amber-300 px-3 py-1 font-bold text-black disabled:opacity-40"
                  >
                    Save
                  </button>
                </div>
                <button
                  disabled={busy === i.id}
                  onClick={() => patch(i.id, { active: !i.active })}
                  className="self-start text-neutral-400 underline hover:text-white"
                >
                  {i.active ? "Hide" : "Show"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
