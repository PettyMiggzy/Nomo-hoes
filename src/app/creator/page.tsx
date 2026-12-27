"use client";

import Link from "next/link";
import BrandWordmark from "@/components/BrandWordmark";
import { useCallback, useEffect, useState } from "react";
import WalletConnect, { type SessionInfo } from "@/components/WalletConnect";
import { GIRLS } from "@/data/girls";

type Creator = { displayName: string; avatarUrl: string | null };
type ToolJob = { id: string; kind: "voice" | "video"; status: "processing" | "ready" | "failed"; prompt: string; error: string | null; createdAt: string };

const inputClass = "w-full rounded-xl border border-[#d8ab5f]/20 bg-black/50 px-4 py-3 text-sm text-white outline-none focus:border-[#d8ab5f]";
const buttonClass = "rounded-full bg-gradient-to-b from-[#f7dfa6] to-[#d8ab5f] px-6 py-3 text-sm font-black text-[#100d08] disabled:cursor-not-allowed disabled:opacity-50";
const panelClass = "scroll-mt-6 rounded-2xl border border-[#d8ab5f]/20 bg-[#17130e] p-5 text-left sm:p-7";

export default function CreatorPage() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [creator, setCreator] = useState<Creator | null | undefined>(undefined);
  const [imagePrice, setImagePrice] = useState<number | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [agree, setAgree] = useState(false);
  const [girlId, setGirlId] = useState(GIRLS[0]?.id ?? "");
  const [imagePrompt, setImagePrompt] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [videoPrompt, setVideoPrompt] = useState("");
  const [voiceText, setVoiceText] = useState("");
  const [voiceId, setVoiceId] = useState(GIRLS[0]?.voiceId ?? "");
  const [jobs, setJobs] = useState<ToolJob[]>([]);
  const [busy, setBusy] = useState<"image" | "video" | "voice" | "signup" | "avatar" | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl); }, [imageUrl]);

  const loadJobs = useCallback(async () => {
    const response = await fetch("/api/creator-tools");
    if (response.ok) setJobs(((await response.json()) as { jobs: ToolJob[] }).jobs);
  }, []);

  const load = useCallback(async () => {
    const [profile, credits] = await Promise.all([fetch("/api/creator"), fetch("/api/credits")]);
    if (profile.ok) setCreator(((await profile.json()) as { creator: Creator | null }).creator);
    if (credits.ok) setImagePrice(((await credits.json()) as { pricing: { creditsPerImage: number } }).pricing.creditsPerImage);
    await loadJobs();
  }, [loadJobs]);

  useEffect(() => {
    if (!session || session.owner) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [session, load]);

  useEffect(() => {
    const pending = jobs.filter((job) => job.kind === "video" && job.status === "processing");
    if (!pending.length) return;
    const timer = setInterval(async () => {
      await Promise.all(pending.map((job) => fetch(`/api/creator-tools/video/${job.id}`).catch(() => null)));
      await loadJobs();
    }, 10_000);
    return () => clearInterval(timer);
  }, [jobs, loadJobs]);

  async function postJson(url: string, body: object) {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error === "insufficient_credits" ? "Not enough credits. Top up on the Credits page." : data.error ?? "Generation failed.");
    }
    return response;
  }

  async function signUp() {
    setBusy("signup"); setMessage("");
    try { await postJson("/api/creator", { displayName, bio, agree }); await load(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Sign-up failed."); }
    finally { setBusy(null); }
  }

  async function uploadAvatar(file?: File) {
    if (!file) return;
    setBusy("avatar"); setMessage("");
    try {
      const form = new FormData(); form.append("avatar", file);
      const response = await fetch("/api/creator/avatar", { method: "POST", body: form });
      if (!response.ok) throw new Error(((await response.json()) as { error?: string }).error ?? "Upload failed.");
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Upload failed."); }
    finally { setBusy(null); }
  }

  async function generateImage() {
    setBusy("image"); setMessage("");
    try {
      const response = await postJson("/api/image", { girlId, scene: imagePrompt, variant: Math.floor(Math.random() * 1_000_000) });
      setImageUrl(URL.createObjectURL(await response.blob()));
    } catch (error) { setMessage(error instanceof Error ? error.message : "Image generation failed."); }
    finally { setBusy(null); }
  }

  async function generateTool(kind: "voice" | "video") {
    setBusy(kind); setMessage("");
    try {
      await postJson(`/api/creator-tools/${kind}`, kind === "voice" ? { text: voiceText, voiceId } : { prompt: videoPrompt });
      await loadJobs();
      setMessage(kind === "video" ? "Video queued. It usually takes a few minutes." : "Voice ready in your private creations below.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Generation failed."); }
    finally { setBusy(null); }
  }

  const available = Boolean(session && !session.owner && creator);
  return (
    <div className="flex flex-1 flex-col bg-[#100d08] text-white">
      <nav className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5">
        <Link href="/" className="text-lg"><BrandWordmark /></Link>
        <div className="flex gap-5 text-sm"><Link href="/girls" className="hover:text-[#f7dfa6]">The Girls</Link><Link href="/credits" className="hover:text-[#f7dfa6]">Credits</Link></div>
      </nav>
      <section className="relative isolate flex min-h-[320px] items-center overflow-hidden border-y border-[#d8ab5f]/20 bg-cover bg-[position:62%_center] sm:min-h-[400px] sm:bg-center" style={{ backgroundImage: "url('/hoez/creator-studio-banner.webp')" }}>
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-black via-black/85 to-black/10 sm:via-black/60" />
        <div className="mx-auto w-full max-w-6xl px-5 py-12 sm:px-8">
          <span className="rounded-full border border-[#d8ab5f]/50 bg-black/50 px-4 py-1.5 text-xs font-bold uppercase tracking-[0.2em] text-[#f7dfa6]">Creator Studio</span>
          <h1 className="mt-6 max-w-xl text-4xl font-black leading-tight text-[#f7dfa6] sm:text-6xl">Create something unforgettable.</h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-neutral-200 sm:text-base">Make original images, short videos and voice clips in your private studio.</p>
        </div>
      </section>
      <section aria-label="Creator tools" className="mx-auto grid w-full max-w-6xl gap-4 px-5 pt-5 lg:grid-cols-3">
        {[
          { id: "image", name: "Image Generator", detail: "Create an original character image" },
          { id: "video", name: "Video Generator", detail: "5-second text-to-video · $5" },
          { id: "voice", name: "Voice Generator", detail: "Adult preset voices · $0.50" },
        ].map((tool) => (
          <a key={tool.id} href={`#${tool.id}-generator`} className="group relative isolate flex min-h-48 items-end overflow-hidden rounded-2xl border border-[#d8ab5f]/40 bg-cover bg-center p-5 hover:border-[#f7dfa6] focus-visible:outline-2 focus-visible:outline-[#f7dfa6]" style={{ backgroundImage: `url('/hoez/creator-tool-${tool.id}.webp')` }}>
            <span className="absolute inset-0 -z-10 bg-gradient-to-t from-black via-black/30 to-transparent" />
            <span><strong className="block text-xl font-black text-[#f7dfa6]">{tool.name}</strong><span className="text-xs text-neutral-200">{tool.detail}</span></span>
          </a>
        ))}
      </section>
      <main className="mx-auto w-full max-w-6xl space-y-5 px-5 pb-24 pt-8">
        {!session ? <div className="mx-auto max-w-sm"><WalletConnect onConnected={setSession} /></div> : session.owner ? (
          <p className="text-center text-sm text-neutral-300">Sign in with a creator wallet to use the studio.</p>
        ) : creator === undefined ? <p className="text-center text-sm text-neutral-300">Loading studio...</p> : creator === null ? (
          <section className={`${panelClass} mx-auto max-w-lg`}>
            <h2 className="mb-4 text-2xl font-black text-[#f7dfa6]">Create a creator profile</h2>
            <div className="space-y-3">
              <input className={inputClass} placeholder="Display name" maxLength={40} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              <textarea className={inputClass} placeholder="Bio (optional)" maxLength={300} value={bio} onChange={(e) => setBio(e.target.value)} />
              <label className="flex items-start gap-2 text-sm text-neutral-300"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1" />I am 18 or older and will create content involving consenting fictional adults only.</label>
              <button className={buttonClass} disabled={busy !== null || !displayName.trim() || !agree} onClick={signUp}>Create profile</button>
            </div>
          </section>
        ) : <div className="flex items-center gap-3 rounded-2xl border border-[#d8ab5f]/20 bg-[#17130e] p-4">
          {creator.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- authenticated avatar URL
            <img src={creator.avatarUrl} alt="" className="h-12 w-12 rounded-full object-cover" />
          ) : <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#d8ab5f]/20 font-black text-[#f7dfa6]">{creator.displayName[0]}</span>}
          <div><p className="font-bold">{creator.displayName}</p><label className="cursor-pointer text-xs text-[#f7dfa6]">{busy === "avatar" ? "Uploading..." : "Change profile photo"}<input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => uploadAvatar(e.target.files?.[0])} /></label></div>
        </div>}
        {message && <p role="status" className="rounded-xl border border-[#d8ab5f]/30 p-3 text-sm text-[#f7dfa6]">{message}</p>}
        <div className="grid gap-5 lg:grid-cols-3">
          <section id="image-generator" className={panelClass}>
            <h2 className="text-xl font-black text-[#f7dfa6]">Image Generator</h2>
            <p className="my-3 text-sm text-neutral-300">{imagePrice === null ? "Pricing loads when you sign in." : `$${imagePrice.toFixed(2)} per image`}</p>
            <div className="space-y-3"><select className={inputClass} value={girlId} onChange={(e) => setGirlId(e.target.value)} disabled={!available}>{GIRLS.map((girl) => <option key={girl.id} value={girl.id}>{girl.name}</option>)}</select>
              <textarea className={inputClass} rows={4} maxLength={300} placeholder="Describe a scene with this fictional adult character..." value={imagePrompt} onChange={(e) => setImagePrompt(e.target.value)} disabled={!available} />
              <button className={buttonClass} disabled={!available || busy !== null || !imagePrompt.trim()} onClick={generateImage}>{busy === "image" ? "Creating..." : "Generate image"}</button>
              {imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- local blob URL
                <img src={imageUrl} alt="Your generated image" className="w-full rounded-xl" />
              )}
            </div>
          </section>
          <section id="video-generator" className={panelClass}>
            <h2 className="text-xl font-black text-[#f7dfa6]">Video Generator</h2>
            <p className="my-3 text-sm text-neutral-300">$5 · 5 seconds · 768p · Text prompts only</p>
            <textarea className={inputClass} rows={5} maxLength={1000} placeholder="Describe a scene with consenting fictional adults..." value={videoPrompt} onChange={(e) => setVideoPrompt(e.target.value)} disabled={!available} />
            <button className={`${buttonClass} mt-3`} disabled={!available || busy !== null || !videoPrompt.trim()} onClick={() => generateTool("video")}>{busy === "video" ? "Queuing..." : "Generate video"}</button>
          </section>
          <section id="voice-generator" className={panelClass}>
            <h2 className="text-xl font-black text-[#f7dfa6]">Voice Generator</h2>
            <p className="my-3 text-sm text-neutral-300">$0.50 · Up to 500 characters · Preset adult voices</p>
            <div className="space-y-3"><select className={inputClass} value={voiceId} onChange={(e) => setVoiceId(e.target.value)} disabled={!available}>{GIRLS.map((girl) => <option key={girl.id} value={girl.voiceId}>{girl.name}</option>)}</select>
              <textarea className={inputClass} rows={4} maxLength={500} placeholder="What should the voice say?" value={voiceText} onChange={(e) => setVoiceText(e.target.value)} disabled={!available} />
              <span className="block text-right text-xs text-neutral-400">{voiceText.length}/500</span>
              <button className={buttonClass} disabled={!available || busy !== null || !voiceText.trim()} onClick={() => generateTool("voice")}>{busy === "voice" ? "Creating..." : "Generate voice"}</button>
            </div>
          </section>
        </div>
        {available && <section className={panelClass}>
          <h2 className="mb-4 text-xl font-black text-[#f7dfa6]">Your private creations</h2>
          <p className="mb-4 text-xs text-neutral-400">Only you can access these files. Public use requires owner approval.</p>
          {jobs.length === 0 ? <p className="text-sm text-neutral-400">Nothing created yet.</p> : <div className="grid gap-4 sm:grid-cols-2">{jobs.map((job) => <div key={job.id} className="rounded-xl border border-[#d8ab5f]/20 bg-black/30 p-4">
            <p className="text-xs font-bold uppercase text-[#f7dfa6]">{job.kind} · {job.status}</p><p className="my-2 line-clamp-2 text-sm text-neutral-300">{job.prompt}</p>
            {job.status === "ready" && job.kind === "voice" && <audio controls preload="none" src={`/api/creator-tools/media/${job.id}`} className="w-full" />}
            {job.status === "ready" && job.kind === "video" && <video controls playsInline preload="metadata" src={`/api/creator-tools/media/${job.id}`} className="w-full rounded-lg" />}
            {job.status === "processing" && <p className="text-xs text-neutral-400">Processing. This page checks every 10 seconds.</p>}
            {job.status === "failed" && <p className="text-xs text-red-300">{job.error ?? "Generation failed. Credits were returned."}</p>}
          </div>)}</div>}
        </section>}
      </main>
    </div>
  );
}
