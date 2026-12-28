"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function AgeGate({ verified }: { verified: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (verified) return null;

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/age", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adult: true }) });
      if (!response.ok) throw new Error("Could not confirm your age. Try again.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Try again.");
      setBusy(false);
    }
  };

  const leave = () => {
    window.location.href = "https://www.google.com";
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-4">
      <div className="relative w-full max-w-sm overflow-hidden rounded-2xl border border-white/10 bg-neutral-950 text-center shadow-2xl">
        <div className="relative h-40 w-full">
          <Image
            src="/girls/emily.webp"
            alt=""
            fill
            sizes="24rem"
            className="object-cover opacity-40 blur-[2px]"
            priority
          />
          <div className="absolute inset-0 bg-gradient-to-t from-neutral-950 via-neutral-950/40 to-transparent" />
        </div>
        <div className="-mt-10 space-y-4 px-6 pb-8">
          <span className="inline-block rounded-full bg-yellow-400/20 px-3 py-1 text-xs font-bold uppercase tracking-widest text-yellow-400">
            Age Verification
          </span>
          <h2 className="text-xl font-black text-white">
            You must be 18+ to enter
          </h2>
          <p className="text-sm text-neutral-400">
            HOEZ.online features fictional AI companions and 18+ content, plus
            a meme token with no intrinsic value. By entering you confirm you
            are at least 18 years old and understand this is not financial
            advice.
          </p>
          <div className="flex flex-col gap-2 pt-2">
            <button
              onClick={() => void confirm()}
              disabled={busy}
              className="w-full rounded-full bg-yellow-400 px-5 py-3 text-sm font-bold text-black transition hover:bg-yellow-300"
            >
              I&apos;m 18+ — Let Me In
            </button>
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <button
              onClick={leave}
              className="w-full rounded-full border border-white/10 px-5 py-3 text-sm font-semibold text-neutral-400 transition hover:bg-white/5"
            >
              I&apos;m under 18 — Exit
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
