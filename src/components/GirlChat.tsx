"use client";

import Link from "next/link";
import Image from "next/image";
import { usd } from "@/lib/money";
import { useEffect, useRef, useState } from "react";
import WalletConnect, { type SessionInfo } from "./WalletConnect";
import type { Girl } from "@/data/girls";
import { voiceDuration, voiceText } from "@/lib/voiceText";
import { disposeVoiceAudio, finishVoiceAudio, pauseVoiceAudio, playVoiceAudio } from "@/lib/voicePlayback";

type Message = { role: "user" | "assistant"; content: string; image?: string; voiceSignature?: string };
type Stats = {
  freeMessagesRemaining: number;
  creditsAvailable: number;
  vipUntil: string | null;
};

const MAX_LEN = 500;
export default function GirlChat({
  girl,
  guestFree,
  picPrice,
}: {
  girl: Girl;
  guestFree: number;
  picPrice: number;
}) {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content: `*looks you over with a grin* Well hello there... I am ${girl.name}. ${girl.tagline}. What brings you my way?`,
    },
  ]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [guestRemaining, setGuestRemaining] = useState(guestFree);
  const [gate, setGate] = useState<"guest" | "pic" | "credits" | null>(null);
  const [gateDetail, setGateDetail] = useState<string | null>(null);
  const [scene, setScene] = useState("");
  const [picPending, setPicPending] = useState(false);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [voiceDurations, setVoiceDurations] = useState<Record<string, number>>({});
  const [speechError, setSpeechError] = useState<string | null>(null);
  const voiceAudio = useRef(new Map<string, HTMLAudioElement>());
  const voiceUrls = useRef(new Map<string, string>());
  const listRef = useRef<HTMLDivElement>(null);

  const scrollDown = () =>
    requestAnimationFrame(() => {
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
    });

  const requestPic = async () => {
    const text = scene.trim().slice(0, 300);
    if (!text || picPending) return;
    if (!session) {
      setGate("pic");
      scrollDown();
      return;
    }
    setPicPending(true);
    setGate(null);
    setMessages((cur) => [...cur, { role: "user", content: `Send me a pic: ${text}` }]);
    setScene("");
    scrollDown();
    try {
      const res = await fetch("/api/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ girlId: girl.id, scene: text, variant: Math.floor(Math.random() * 1000) }),
      });
      if (res.status === 403) {
        const data = await res.json();
        setGate("credits");
        setGateDetail(`Private pics cost ${usd(Number(data.required))} in credits, you have ${usd(Number(data.available))}.`);
        return;
      }
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      setMessages((cur) => [...cur, { role: "assistant", content: "*sends you a private pic*", image: url }]);
    } catch {
      setMessages((cur) => [...cur, { role: "assistant", content: "*camera jams* Ugh, try asking again." }]);
    } finally {
      setPicPending(false);
      scrollDown();
    }
  };

  const send = async () => {
    const text = input.trim().slice(0, MAX_LEN);
    if (!text || pending) return;

    const next = [...messages, { role: "user" as const, content: text }];
    setMessages(next);
    setInput("");
    setPending(true);
    setGate(null);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          girlId: girl.id,
          messages: next
            .slice(-40)
            .map(({ role, content }) => ({ role, content })),
        }),
      });
      const data = await res.json();

      if (res.status === 403 && data.error === "guest_limit") {
        setGuestRemaining(0);
        setGate("guest");
        return;
      }
      if (res.status === 403 && data.error === "insufficient_credits") {
        setGate("credits");
        setGateDetail(data.details);
        setStats(data.stats);
        return;
      }

      setMessages((cur) => [...cur, {
        role: "assistant",
        content: data.reply ?? "...",
        image: data.image ?? undefined,
        voiceSignature: typeof data.voiceSignature === "string" ? data.voiceSignature : undefined,
      }]);
      if (data.stats) setStats(data.stats);
      if (typeof data.guestRemaining === "number") setGuestRemaining(data.guestRemaining);
    } catch {
      setMessages((cur) => [...cur, { role: "assistant", content: "*the connection fizzles out* Try again?" }]);
    } finally {
      setPending(false);
      requestAnimationFrame(() => {
        listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
      });
    }
  };

  const toggleReplyAudio = async (text: string, signature: string) => {
    const speech = voiceText(text);
    if (!speech) return;
    const key = `${girl.id}:${signature}`;
    setSpeechError(null);
    const existing = voiceAudio.current.get(key);
    if (existing && speakingKey === key && !existing.paused) {
      pauseVoiceAudio(existing);
      setSpeakingKey(null);
      return;
    }
    if (existing) {
      if (existing.ended) existing.currentTime = 0;
      setSpeakingKey(key);
      try {
        await playVoiceAudio(existing, () => setSpeakingKey((current) => current === key ? null : current));
      } catch {
        setSpeakingKey(null);
        setSpeechError("Tap play again to start this reply.");
      }
      return;
    }
    setLoadingKey(key);
    try {
      const res = await fetch("/api/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ girlId: girl.id, text, signature }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(typeof data.error === "string" ? data.error : "This reply could not be played. Try again.");
      }
      const url = URL.createObjectURL(await res.blob());
      const audio = new Audio(url);
      audio.preload = "auto";
      audio.setAttribute("playsinline", "");
      audio.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(audio.duration)) setVoiceDurations((current) => ({ ...current, [key]: audio.duration }));
      }, { once: true });
      audio.addEventListener("ended", () => {
        finishVoiceAudio(audio);
        setSpeakingKey((current) => current === key ? null : current);
      });
      audio.addEventListener("error", () => {
        finishVoiceAudio(audio);
        setSpeakingKey((current) => current === key ? null : current);
        setSpeechError("This reply could not be played. Try again.");
      });
      voiceAudio.current.set(key, audio);
      voiceUrls.current.set(key, url);
      setSpeakingKey(key);
      await playVoiceAudio(audio, () => setSpeakingKey((current) => current === key ? null : current));
    } catch (error) {
      setSpeakingKey(null);
      setSpeechError(error instanceof Error ? error.message : "This reply could not be played. Try again.");
    } finally {
      setLoadingKey((current) => current === key ? null : current);
    }
  };

  useEffect(() => () => {
    for (const audio of voiceAudio.current.values()) disposeVoiceAudio(audio);
    for (const url of voiceUrls.current.values()) URL.revokeObjectURL(url);
  }, []);

  const freeLeft = session ? stats?.freeMessagesRemaining ?? null : guestRemaining;
  const freeMax = session ? null : guestFree;
  const meterPct = freeMax ? Math.max(0, Math.min(100, ((freeLeft ?? 0) / freeMax) * 100)) : null;

  const statusText = session?.owner
    ? "Owner - unlimited"
    : session
      ? stats
        ? `${stats.vipUntil ? "VIP - " : ""}${
            stats.freeMessagesRemaining > 0
              ? `${stats.freeMessagesRemaining} free msgs left today`
              : `${usd(stats.creditsAvailable)} in credits`
          }`
        : "Free daily msgs with your wallet"
      : `${guestRemaining} free msgs left - no wallet needed`;

  const bubble = (m: Message, i: number) =>
    m.role === "user" ? (
      <div
        key={i}
        className="max-w-[80%] self-end whitespace-pre-wrap rounded-2xl rounded-br-md bg-[#d8ab5f] px-4 py-2 text-left text-sm text-black"
      >
        {m.content}
        {m.image && (
          <img src={m.image} alt={`Private pic from ${girl.name}`} className="mt-2 w-full rounded-xl" />
        )}
      </div>
    ) : (
      <div key={i} className="flex max-w-[85%] items-end gap-2 self-start">
        <div className="relative h-7 w-7 shrink-0 overflow-hidden rounded-full ring-1 ring-[#d8ab5f]/40">
          <Image src={`/girls/${girl.id}.webp`} alt="" fill sizes="1.75rem" className="object-cover" />
        </div>
        <div className="rounded-2xl rounded-bl-md bg-white/10 px-4 py-2 text-left">
          <p className="whitespace-pre-wrap text-sm text-white">{m.content}</p>
          {m.image && (
            <img src={m.image} alt={`Private pic from ${girl.name}`} className="mt-2 w-full rounded-xl" />
          )}
          {!m.image && m.voiceSignature && voiceText(m.content) && (
            <div className="mt-2 flex items-center gap-1.5 text-neutral-400">
              <button
                type="button"
                onClick={() => void toggleReplyAudio(m.content, m.voiceSignature!)}
                aria-label={loadingKey === `${girl.id}:${m.voiceSignature}` ? "Loading voice" : speakingKey === `${girl.id}:${m.voiceSignature}` ? "Pause reply" : "Play reply"}
                aria-pressed={speakingKey === `${girl.id}:${m.voiceSignature}`}
                disabled={loadingKey === `${girl.id}:${m.voiceSignature}`}
                className="rounded px-1 py-0.5 text-[10px] font-semibold text-[#f7dfa6] transition hover:bg-[#d8ab5f]/10"
              >
                {loadingKey === `${girl.id}:${m.voiceSignature}` ? "loading…" : speakingKey === `${girl.id}:${m.voiceSignature}` ? "pause" : "play"}
              </button>
              <span className="text-[10px] tabular-nums text-neutral-500">{voiceDuration(voiceDurations[`${girl.id}:${m.voiceSignature}`])}</span>
            </div>
          )}
        </div>
      </div>
    );

  return (
    <div className="flex w-full flex-col overflow-hidden rounded-2xl border border-[#d8ab5f]/20 bg-[#101012] shadow-[0_24px_80px_rgba(0,0,0,.35)]">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-[#171719] px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="relative h-10 w-10 overflow-hidden rounded-full ring-2 ring-[#d8ab5f]/50">
            <Image src={`/girls/${girl.id}.webp`} alt={girl.name} fill sizes="2.5rem" className="object-cover" />
            <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-neutral-900 bg-green-400" />
          </div>
          <div className="text-left">
            <p className="text-sm font-bold text-white">{girl.name}</p>
            <p className="text-[11px] text-green-400">Online - {statusText}</p>
          </div>
        </div>
        <WalletConnect onConnected={(s) => setSession(s)} knownSession={session} compact />
      </div>

      <div className="border-b border-white/10 bg-black/40 px-4 py-2">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-widest text-neutral-500">
          <span>Free messages</span>
          <span className="text-[#d8ab5f]">
            {freeLeft === null ? "-" : freeMax ? `${freeLeft} / ${freeMax}` : `${freeLeft} left`}
          </span>
        </div>
        <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-[#d8ab5f] transition-all"
            style={{ width: `${session && !freeMax ? Math.min(100, freeLeft ?? 0) : meterPct ?? 0}%` }}
          />
        </div>
      </div>

      <div
        ref={listRef}
        className="flex h-[28rem] flex-col gap-4 overflow-y-auto bg-[radial-gradient(ellipse_at_top,rgba(216,171,95,.06),transparent_55%)] px-4 py-5 sm:h-[32rem]"
      >
        {messages.map(bubble)}
        {speechError && <p role="status" className="self-start text-xs text-amber-200">{speechError}</p>}
        {picPending && (
          <div className="self-start rounded-2xl bg-white/10 px-4 py-2 text-sm text-neutral-400">
            {girl.name} is taking a pic for you... (up to 30s)
          </div>
        )}
        {gate === "pic" && (
          <div className="flex flex-col items-center gap-3 self-center rounded-2xl border border-[#d8ab5f]/30 bg-[#d8ab5f]/10 px-4 py-4 text-center text-xs text-[#f7dfa6]">
            <p>*{girl.name} winks* Private pics need a connected wallet. Connect to unlock them.</p>
            <WalletConnect onConnected={(s) => { setSession(s); setGate(null); }} />
          </div>
        )}
        {pending && (
          <div className="flex items-center gap-2 self-start rounded-2xl bg-white/10 px-4 py-2 text-sm text-neutral-400">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#d8ab5f]" />
            {girl.name} is typing...
          </div>
        )}
        {gate === "guest" && (
          <div className="flex flex-col items-center gap-3 self-center rounded-2xl border border-[#d8ab5f]/30 bg-[#d8ab5f]/10 px-4 py-4 text-center text-xs text-[#f7dfa6]">
            <p>*{girl.name} pouts* That is all your free messages for today. Connect a wallet to keep going, more free messages daily, and VIP gets the most.</p>
            <WalletConnect onConnected={(s) => { setSession(s); setGate(null); }} />
          </div>
        )}
        {gate === "credits" && (
          <div className="self-center rounded-2xl border border-[#d8ab5f]/30 bg-[#d8ab5f]/10 px-4 py-3 text-center text-xs text-[#f7dfa6]">
            {gateDetail}
            <div className="mt-2">
              <Link href="/credits" className="font-bold text-[#d8ab5f] underline">
                Buy more credits
              </Link>
            </div>
          </div>
        )}
      </div>

      {session && !session.owner && (
        <p className="px-5 pb-2 text-[11px] text-neutral-500">
          Asking {girl.name} for a pic in chat costs {usd(picPrice)} in credits.
        </p>
      )}

      <form
        onSubmit={(e) => { e.preventDefault(); send(); }}
        className="flex items-center gap-2 border-t border-white/10 p-3"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value.slice(0, MAX_LEN))}
          placeholder={`Message ${girl.name}...`}
          className="flex-1 rounded-full bg-white/5 px-4 py-2 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-[#d8ab5f]"
        />
        <button
          type="submit"
          disabled={pending || !input.trim()}
          className="rounded-full bg-[#d8ab5f] px-5 py-2 text-sm font-bold text-black transition hover:bg-[#f1d79d] disabled:cursor-not-allowed disabled:opacity-30"
        >
          Continue Chat
        </button>
      </form>

      <form
        onSubmit={(e) => { e.preventDefault(); requestPic(); }}
        className="flex items-center gap-2 border-t border-white/10 bg-black/40 p-3"
      >
        <input
          value={scene}
          onChange={(e) => setScene(e.target.value.slice(0, 300))}
          placeholder="Describe a private pic..."
          className="min-w-0 flex-1 rounded-full bg-white/5 px-4 py-2 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-[#d8ab5f]"
        />
        <button
          type="submit"
          disabled={picPending || !scene.trim()}
          className="whitespace-nowrap rounded-full border border-[#d8ab5f]/50 px-4 py-2 text-xs font-bold text-[#d8ab5f] transition hover:bg-[#d8ab5f]/10 disabled:cursor-not-allowed disabled:opacity-30"
        >
          Get pic{!session?.owner && <span className="hidden sm:inline"> - {usd(picPrice)}</span>}
        </button>
      </form>
    </div>
  );
}
