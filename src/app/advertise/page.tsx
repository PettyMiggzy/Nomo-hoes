"use client";

import Link from "next/link";
import BrandWordmark from "@/components/BrandWordmark";
import { useCallback, useEffect, useRef, useState } from "react";
import WalletConnect, { type SessionInfo } from "@/components/WalletConnect";
import { usd } from "@/lib/money";

type Ad = {
  id: number;
  status: "pending" | "approved" | "rejected";
  ended: boolean;
  createdAt: string;
  expiresAt: string | null;
};

type Config = {
  pricing: { adPriceCredits: number; adDays: number };
};

const IMAGE_MAX = 5 * 1024 * 1024;
const VIDEO_MAX = 8 * 1024 * 1024;
const ASPECT = 4 / 3;
const MAX_UNPAID_UPLOADS = 3;

function fourByThree(width: number, height: number) {
  return Math.abs(width / height - ASPECT) <= 0.01;
}

function detectFormat(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | "video/mp4" | null {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  if (bytes.length >= 12 && text(4, 8) === "ftyp") return "video/mp4";
  return null;
}

function imageDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That image file can't be opened."));
    };
    image.src = url;
  });
}

function videoDetails(file: File): Promise<{ width: number; height: number; duration: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve({ width: video.videoWidth, height: video.videoHeight, duration: video.duration });
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That MP4 file can't be opened."));
    };
    video.src = url;
    video.load();
  });
}

async function validateFile(file: File): Promise<"image" | "video"> {
  const header = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const format = detectFormat(header);
  if (!format) throw new Error("Use a PNG, JPG, WebP image or an MP4 video file.");

  if (format === "video/mp4") {
    if (file.size > VIDEO_MAX) throw new Error("MP4 clips must be 8 MB or smaller.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sample = new TextDecoder("latin1").decode(bytes);
    if (!/avc1|avc3/.test(sample)) throw new Error("MP4 clips must use H.264 video.");
    const details = await videoDetails(file);
    if (!Number.isFinite(details.duration) || details.duration <= 0 || details.duration > 10) {
      throw new Error("MP4 clips must be 10 seconds or shorter.");
    }
    if (!fourByThree(details.width, details.height)) throw new Error("Video clips must use a 4:3 shape.");
    return "video";
  }

  if (file.size > IMAGE_MAX) throw new Error("Images must be 5 MB or smaller.");
  const { width, height } = await imageDimensions(file);
  if (width < 800 || height < 600) throw new Error("Images must be at least 800 × 600 pixels.");
  if (!fourByThree(width, height)) throw new Error("Images must use a 4:3 shape.");
  return "image";
}

export default function AdvertisePage() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [ads, setAds] = useState<Ad[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [mediaType, setMediaType] = useState<"image" | "video" | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const loadAds = useCallback(async () => {
    const res = await fetch("/api/ads", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setConfig({ pricing: data.pricing });
      setAds(data.ads ?? []);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/ads", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data || cancelled) return;
        setConfig({ pricing: data.pricing });
        setAds(data.ads ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const pickFile = async (picked: File | undefined) => {
    if (!picked) return;
    setStatus("Checking your file...");
    setFile(null);
    setMediaType(null);
    setPreview(null);
    try {
      const type = await validateFile(picked);
      setFile(picked);
      setMediaType(type);
      setPreview(URL.createObjectURL(picked));
      setStatus(null);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "That file could not be checked.");
    }
  };

  const submit = async () => {
    if (!config || !session || !file || !mediaType) return;
    let cleanLink: string | null = null;
    if (linkUrl.trim()) {
      try {
        const url = new URL(linkUrl.trim());
        if (url.protocol !== "https:") throw new Error();
        cleanLink = url.toString();
      } catch {
        setStatus("The link must be a full https:// URL.");
        return;
      }
    }

    setPending(true);
    setStatus("Uploading your media...");
    try {
      const form = new FormData();
      form.set("file", file);
      const uploadRes = await fetch("/api/ads/upload", { method: "POST", body: form });
      const uploadData = await uploadRes.json();
      if (!uploadRes.ok) throw new Error(uploadData.error ?? "Upload failed.");

      setStatus("Submitting for review...");
      const res = await fetch("/api/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mediaId: uploadData.mediaId, linkUrl: cleanLink }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus(
          data.error === "insufficient_credits"
            ? `You need ${usd(Number(data.required))} in credits. Top up on the Credits page and submit again.`
            : (data.error ?? "Something went wrong."),
        );
        return;
      }
      setDone(true);
      setFile(null);
      setMediaType(null);
      setPreview(null);
      setStatus(null);
      await loadAds();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setPending(false);
    }
  };

  const price = config?.pricing.adPriceCredits ?? 99;
  const days = config?.pricing.adDays ?? 7;
  const p = config?.pricing;

  return (
    <div className="flex flex-1 flex-col">
      <nav className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-6">
        <Link href="/" className="text-lg"><BrandWordmark /></Link>
        <Link href="/girls" className="text-sm font-semibold text-neutral-400 hover:text-white">← All Girls</Link>
      </nav>

      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center gap-6 px-6 pb-24 pt-4 text-center">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-4 py-1.5 text-xs font-bold uppercase tracking-widest text-emerald-400">
            Advertise
          </span>
          <h1 className="mt-4 text-3xl font-black tracking-tight sm:text-4xl">Advertise on HOEZ</h1>
          <p className="mx-auto mt-3 max-w-sm text-balance text-sm text-neutral-400">
            {usd(price)} for {days} days. Your ad starts its run after approval.
          </p>
        </div>

        <div className="w-full rounded-2xl border border-white/10 bg-neutral-900/60 p-4 text-left">
          <h2 className="text-xs font-bold uppercase tracking-widest text-emerald-400">Media limits</h2>
          <ul className="mt-2 space-y-1 text-xs leading-relaxed text-neutral-300">
            <li><b>Image:</b> PNG, JPG or WebP; 4:3; at least 800 × 600; max 5 MB.</li>
            <li><b>Clip:</b> MP4 with H.264; 4:3; max 10 seconds and 8 MB; plays muted.</li>
            <li>Up to {MAX_UNPAID_UPLOADS} unpaid uploads per wallet. Unsubmitted uploads are deleted after 24 hours.</li>
          </ul>
        </div>

        {done && (
          <div className="w-full rounded-2xl border border-emerald-400/40 bg-emerald-400/10 p-5 text-left">
            <p className="font-bold text-emerald-300">Submitted for review.</p>
            <p className="mt-1 text-sm text-neutral-300">It&apos;ll go live after approval, usually within a day.</p>
          </div>
        )}

        {!session ? (
          <div className="flex w-full flex-col items-center gap-3 rounded-2xl border border-white/10 bg-neutral-900/60 p-6">
            <p className="text-sm text-neutral-400">Connect your wallet to submit an ad.</p>
            <WalletConnect
              onConnected={(connected) => {
                setSession(connected);
                void loadAds();
              }}
            />
          </div>
        ) : session.owner ? (
          <p className="text-sm text-pink-400">Owner accounts can&apos;t run ads.</p>
        ) : (
          <section className="flex w-full flex-col gap-4 rounded-2xl border border-white/10 bg-neutral-900/60 p-5 text-left">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-400">1. Your media</p>
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp,video/mp4,.png,.jpg,.jpeg,.webp,.mp4"
                className="hidden"
                onChange={(event) => void pickFile(event.target.files?.[0])}
              />
              {preview ? (
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="relative mt-2 aspect-[4/3] w-full overflow-hidden rounded-xl border border-white/10"
                >
                  {mediaType === "video" ? (
                    <video src={preview} className="h-full w-full object-cover" muted autoPlay loop playsInline />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
                    <img src={preview} alt="Ad preview" className="h-full w-full object-cover" />
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="mt-2 flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/15 text-sm text-neutral-400 transition hover:border-emerald-400/40"
                >
                  <span className="font-bold">Tap to upload</span>
                  <span className="text-xs text-neutral-500">PNG, JPG, WebP or H.264 MP4</span>
                </button>
              )}
            </div>

            <label className="flex flex-col gap-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              2. Link (optional)
              <input
                type="url"
                placeholder="https://your-link.com"
                value={linkUrl}
                onChange={(event) => setLinkUrl(event.target.value)}
                className="rounded-lg bg-white/5 px-4 py-2 text-sm font-normal normal-case text-white focus:outline-none focus:ring-1 focus:ring-emerald-400"
              />
            </label>

            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-400">3. Pay &amp; submit</p>
              <button
                disabled={pending || !file}
                onClick={submit}
                className="mt-2 w-full rounded-full bg-emerald-400 px-6 py-3 text-sm font-black text-black transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {pending ? "Processing..." : `Pay ${usd(p?.adPriceCredits ?? price)} in credits — Run for ${p?.adDays ?? days} days`}
              </button>
              <p className="mt-2 text-[11px] text-neutral-500">
                Need credits? <Link href="/credits" className="text-emerald-300 underline">Top up on the Credits page</Link>
              </p>
            </div>
            {status && <p role="status" className="break-words text-xs text-neutral-300">{status}</p>}
          </section>
        )}

        {session && !session.owner && ads.length > 0 && (
          <section className="w-full rounded-2xl border border-white/10 bg-neutral-900/60 p-5 text-left">
            <h2 className="text-xs font-bold uppercase tracking-widest text-emerald-400">Your ads</h2>
            <ul className="mt-3 space-y-3">
              {ads.map((ad) => {
                const label = ad.status === "pending"
                  ? "Pending review"
                  : ad.status === "rejected"
                    ? "Rejected — credits refunded"
                    : !ad.ended
                      ? `Live until ${new Date(ad.expiresAt!).toLocaleDateString()}`
                      : "Ended";
                return (
                  <li key={ad.id} className="flex items-center justify-between gap-3 border-t border-white/10 pt-3 text-sm">
                    <span className="text-neutral-300">Ad #{ad.id}</span>
                    <span className={ad.status === "rejected" ? "text-amber-300" : "text-neutral-400"}>{label}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <p className="max-w-sm text-[11px] text-neutral-500">
          Every ad is reviewed before it goes live. No illegal content, scams, or impersonation. Rejected ads are refunded to your credits.
        </p>
      </main>

      <footer className="border-t border-white/10 px-6 py-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-3 text-center text-xs text-neutral-500">
          <p>18+ only. Ad credits have no cash value. Rejected ads are refunded.</p>
        </div>
      </footer>
    </div>
  );
}
