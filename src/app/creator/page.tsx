"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MARKETPLACE_ENABLED } from "@/lib/marketplaceAvailability";
import WalletConnect, { type SessionInfo } from "@/components/WalletConnect";
import { GIRLS } from "@/data/girls";
import { CATEGORIES } from "@/lib/categories";
import CreatorDmSettings from "@/components/CreatorDmSettings";
import CreatorEarnings from "@/components/CreatorEarnings";
import { usd } from "@/lib/money";

type Pricing = { platformCutBps: number; creatorMinPrice: number; creditsPerImage: number };
type Creator = { wallet: string; displayName: string; bio: string | null; avatarUrl: string | null };
type Post = {
  id: number;
  girlId: string;
  title: string;
  scene: string;
  priceNomo: number;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
};

const fmt = usd;

export default function CreatorPage() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [pricing, setPricing] = useState<Pricing | null>(null);
  const [creator, setCreator] = useState<Creator | null | undefined>(undefined);
  const [posts, setPosts] = useState<Post[]>([]);
  const [earnings, setEarnings] = useState<{ sales: number; earnedNomo: number } | null>(null);
  const [dm, setDm] = useState<{ enabled: boolean; priceNomo: number | null } | null>(null);
  const [dmEarned, setDmEarned] = useState<{ bundles: number; earnedNomo: number } | null>(null);

  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [agree, setAgree] = useState(false);

  const [girlId, setGirlId] = useState(GIRLS[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<string>(CATEGORIES[0].id);
  const [scene, setScene] = useState("");
  const [price, setPrice] = useState(0);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<number, string>>({});

  const load = async () => {
    const [creatorRes, configRes] = await Promise.all([fetch("/api/creator"), fetch("/api/credits")]);
    if (creatorRes.ok) {
      const data = await creatorRes.json();
      setCreator(data.creator ?? null);
      setPosts(data.posts ?? []);
      setEarnings(data.earnings ?? null);
      setDm(data.dm ?? null);
      setDmEarned(data.dmEarnings ?? null);
    }
    if (configRes.ok) {
      const data = await configRes.json();
      setPricing(data.pricing);
      setPrice((p) => (p === 0 ? data.pricing.creatorMinPrice : p));
    }
  };

  const signUp = async () => {
    setStatus(null);
    const res = await fetch("/api/creator", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName, bio, agree }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatus(data.error ?? "Something went wrong");
      return;
    }
    await load();
  };

  const submitPost = async () => {
    setPending(true);
    setStatus(null);
    try {
      const res = await fetch("/api/creator/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ girlId, title, scene, category, priceNomo: price }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus(
          data.error === "insufficient_credits"
            ? `You need ${fmt(data.required)} in credits to generate (have ${fmt(data.available)}). Top up on the /credits page.`
            : (data.error ?? "Something went wrong"),
        );
        return;
      }
      setTitle("");
      setScene("");
      await load();
    } finally {
      setPending(false);
    }
  };

  const uploadAvatar = async (file: File | undefined) => {
    if (!file) return;
    setStatus(null);
    const form = new FormData();
    form.append("avatar", file);
    const res = await fetch("/api/creator/avatar", { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setStatus(data.error ?? "Upload failed");
      return;
    }
    setCreator((c) => (c ? { ...c, avatarUrl: data.avatarUrl } : c));
  };

  const viewPreview = async (postId: number) => {
    const res = await fetch(`/api/marketplace/posts/${postId}/image`);
    if (res.ok) {
      const data = await res.json();
      setPreviews((p) => ({ ...p, [postId]: data.imageUrl }));
    }
  };

  useEffect(() => {
    if (session && !session.owner) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      load();
    }
  }, [session]);

  return (
    <div className="flex flex-1 flex-col">
      <nav className="mx-auto flex w-full max-w-5xl items-center justify-between border-b border-amber-200/10 px-6 py-5">
        <Link href="/" className="text-lg font-black tracking-tight">
          HOEZ.online
        </Link>
        <Link href="/girls" className="text-sm font-semibold text-neutral-400 hover:text-white">
          ← The Girls
        </Link>
      </nav>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center gap-6 px-6 pb-24 pt-4 text-center">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-300/30 bg-amber-300/10 px-4 py-1.5 text-xs font-bold uppercase tracking-widest text-amber-300">
            Creator Studio
          </span>
          <h1 className="mt-4 text-3xl font-black tracking-tight sm:text-4xl">Your Content, Your Business</h1>
          <p className="mx-auto mt-3 max-w-md text-balance text-sm text-neutral-400">
            Set up your profile and paid DMs — you keep {pricing ? 100 - pricing.platformCutBps / 100 : "most"}% of
            every sale, cashed out 1:1 in USDG.
          </p>
        </div>

        {!session ? (
          <WalletConnect onConnected={setSession} />
        ) : session.owner ? (
          <p className="text-sm text-amber-300">Owner accounts can&apos;t sell content.</p>
        ) : creator === undefined ? (
          <p className="text-sm text-neutral-400">Loading...</p>
        ) : creator === null ? (
          <div className="flex w-full max-w-sm flex-col gap-3 rounded-2xl border border-amber-300/10 bg-[#11100e] p-6 text-left">
            <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Display name
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="rounded-lg bg-white/5 px-4 py-2 text-sm font-normal normal-case text-white focus:outline-none focus:ring-1 focus:ring-amber-300"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Bio (optional)
              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                rows={2}
                className="rounded-lg bg-white/5 px-4 py-2 text-sm font-normal normal-case text-white focus:outline-none focus:ring-1 focus:ring-amber-300"
              />
            </label>
            <label className="flex items-start gap-2 text-xs text-neutral-300">
              <input
                type="checkbox"
                checked={agree}
                onChange={(e) => setAgree(e.target.checked)}
                className="mt-0.5 accent-emerald-400"
              />
              <span>
                I&apos;m 18 or older. I&apos;ll only post AI-generated content of the site&apos;s fictional adult characters
                — never real people, never anyone who looks underage — and I understand every post is reviewed and can be
                removed.
              </span>
            </label>
            <button
              disabled={!displayName.trim() || !agree}
              onClick={signUp}
              className="rounded-full bg-amber-300 px-6 py-3 text-sm font-black text-black transition hover:bg-amber-200 disabled:opacity-40"
            >
              Become a Creator
            </button>
            {status && <p className="text-xs text-red-400">{status}</p>}
          </div>
        ) : (
          <>
            <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-amber-300/10 bg-[#11100e] px-4 py-3">
              {creator.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={creator.avatarUrl} alt="" className="h-12 w-12 rounded-full object-cover" />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-300/15 text-lg font-black text-amber-100">
                  {creator.displayName.slice(0, 1).toUpperCase()}
                </span>
              )}
              <span className="text-left text-sm">
                <span className="block font-bold text-white">{creator.displayName}</span>
                <span className="text-xs text-amber-300">{creator.avatarUrl ? "Change" : "Add"} profile pic</span>
              </span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => uploadAvatar(e.target.files?.[0])} />
            </label>

            {earnings && (
              <div className="flex w-full max-w-sm justify-center gap-6 rounded-2xl border border-amber-300/10 bg-[#11100e] p-4">
                <div>
                  <p className="text-xl font-black text-amber-300">{earnings.sales}</p>
                  <p className="text-[11px] text-neutral-500">Sales</p>
                </div>
                <div>
                  <p className="text-xl font-black text-amber-300">{fmt(earnings.earnedNomo)}</p>
                  <p className="text-[11px] text-neutral-500">Earned from posts</p>
                </div>
              </div>
            )}

            <CreatorEarnings />

            {pricing && (
              <CreatorDmSettings
                key={creator.wallet}
                wallet={creator.wallet}
                initial={dm}
                earnings={dmEarned}
                cutPercent={pricing.platformCutBps / 100}
              />
            )}

            {MARKETPLACE_ENABLED && <>
            <section className="flex w-full flex-col gap-3 rounded-2xl border border-amber-300/10 bg-[#11100e] p-5 text-left">
              <p className="text-xs font-bold uppercase tracking-widest text-amber-300">New post</p>
              <select
                value={girlId}
                onChange={(e) => setGirlId(e.target.value)}
                className="rounded-lg bg-white/5 px-4 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-amber-300"
              >
                {GIRLS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="rounded-lg bg-white/5 px-4 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-amber-300"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Title"
                className="rounded-lg bg-white/5 px-4 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-amber-300"
              />
              <textarea
                value={scene}
                onChange={(e) => setScene(e.target.value)}
                placeholder="Describe the scene..."
                rows={3}
                className="rounded-lg bg-white/5 px-4 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-amber-300"
              />
              <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                Price ($)
                <input
                  type="number"
                  min={pricing?.creatorMinPrice ?? 0}
                  step={0.01}
                  value={price}
                  onChange={(e) => setPrice(Math.max(pricing?.creatorMinPrice ?? 0, Number(e.target.value)))}
                  className="rounded-lg bg-white/5 px-4 py-2 text-sm font-normal normal-case text-white focus:outline-none focus:ring-1 focus:ring-amber-300"
                />
              </label>
              <button
                disabled={pending || !title.trim() || !scene.trim() || !pricing}
                onClick={submitPost}
                className="rounded-full bg-amber-300 px-6 py-3 text-sm font-black text-black transition hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {pending ? "Generating..." : `Generate & Submit (${pricing ? fmt(pricing.creditsPerImage) : "..."})`}
              </button>
              {status && <p className="text-xs text-red-400">{status}</p>}
            </section>

            <section className="flex w-full flex-col gap-3">
              <p className="text-left text-xs font-bold uppercase tracking-widest text-neutral-400">Your posts</p>
              {posts.map((p) => (
                <div key={p.id} className="flex items-center gap-3 rounded-xl border border-amber-300/10 bg-[#11100e] p-3 text-left">
                  {previews[p.id] ? (
                    // eslint-disable-next-line @next/next/no-img-element -- private blob URL, arbitrary content
                    <img src={previews[p.id]} alt={p.title} className="h-16 w-16 rounded-lg object-cover" />
                  ) : (
                    <button
                      onClick={() => viewPreview(p.id)}
                      className="h-16 w-16 shrink-0 rounded-lg border border-dashed border-white/20 text-[10px] text-neutral-500"
                    >
                      View
                    </button>
                  )}
                  <div className="flex-1">
                    <p className="text-sm font-bold text-white">{p.title}</p>
                    <p className="text-xs text-neutral-500">{fmt(p.priceNomo)}</p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${
                      p.status === "approved"
                        ? "bg-amber-300/20 text-amber-200"
                        : p.status === "rejected"
                          ? "bg-red-500/20 text-red-300"
                          : "bg-amber-400/20 text-amber-300"
                    }`}
                  >
                    {p.status}
                  </span>
                </div>
              ))}
              {posts.length === 0 && <p className="text-sm text-neutral-500">No posts yet.</p>}
            </section>
            </>}
          </>
        )}
      </main>
    </div>
  );
}
