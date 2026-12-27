"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Hostess } from "@/data/hohoho";
import { usd } from "@/lib/money";
import ClubVideo from "./ClubVideo";
import styles from "./club.module.css";
import { voiceDuration, voiceText } from "@/lib/voiceText";
import { disposeVoiceAudio, finishVoiceAudio, pauseVoiceAudio, playVoiceAudio } from "@/lib/voicePlayback";

type Message = { role: "user" | "assistant"; content: string; image?: string; voiceSignature?: string };
type Talks = Record<string, Message[]>;
type Stats = { freeMessagesRemaining: number; creditsAvailable: number };
type Gate = { kind: "guest" } | { kind: "credits"; detail: string };

const MAX_LEN = 500; // /api/chat cuts messages at this length
const MAX_SAVED = 40; // ...and reads this many back
const STORAGE_KEY = "hohoho-talks";

function loadTalks(): Talks {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

function saveTalks(talks: Talks) {
  try {
    // Pictures are too big to keep here, so only the words are remembered.
    localStorage.setItem(STORAGE_KEY, JSON.stringify(talks, (key, value) => (key === "image" ? undefined : value)));
  } catch {
    // Storage is blocked or full: the chat still works, it just isn't remembered.
  }
}

// The cast and the private room share who's been picked; `children` is the
// section that sits between them.
export default function ClubRooms({
  hostesses,
  guestFree,
  picPrice,
  children,
}: {
  hostesses: Hostess[];
  guestFree: number;
  picPrice: number;
  children: ReactNode;
}) {
  const [who, setWho] = useState(hostesses[0]);
  // What each girl and the visitor have said, kept in this browser only.
  const [talks, setTalks] = useState<Talks>({});
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [gate, setGate] = useState<Gate | null>(null);
  const [status, setStatus] = useState(`${guestFree} free a day`);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [voiceDurations, setVoiceDurations] = useState<Record<string, number>>({});
  const [speechError, setSpeechError] = useState<string | null>(null);
  const roomRef = useRef<HTMLElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const voiceAudio = useRef(new Map<string, HTMLAudioElement>());
  const voiceUrls = useRef(new Map<string, string>());

  const talk = talks[who.id] ?? [];

  useEffect(() => {
    // Syncing one-time from localStorage, which isn't readable during SSR.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTalks(loadTalks());
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [talks, who, typing, failed, gate]);

  const update = (id: string, messages: Message[]) =>
    setTalks((cur) => {
      const next = { ...cur, [id]: messages.slice(-MAX_SAVED) };
      saveTalks(next);
      return next;
    });

  const pick = (hostess: Hostess) => {
    setWho(hostess);
    setFailed(null);
    roomRef.current?.scrollIntoView();
  };

  const send = async () => {
    const text = input.trim();
    if (!text || typing) return;
    const { id, opener } = who;
    const next: Message[] = [...talk, { role: "user", content: text }];
    // Nothing was said back, so give the visitor their words to try again.
    const undo = () => {
      update(id, talk);
      setInput(text);
    };

    update(id, next);
    setInput("");
    setTyping(id);
    setFailed(null);
    setGate(null);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          girlId: id,
          venue: "ho-ho-ho",
          messages: [{ role: "assistant", content: opener }, ...next]
            .slice(-MAX_SAVED)
            .map(({ role, content }) => ({ role, content })),
        }),
      });
      const data = await res.json();

      if (res.status === 403 && data.error === "guest_limit") {
        undo();
        setStatus("0 free left today");
        setGate({ kind: "guest" });
        return;
      }
      if (res.status === 403 && data.error === "insufficient_credits") {
        undo();
        setGate({ kind: "credits", detail: data.details });
        return;
      }
      if (!res.ok || !data.reply) throw new Error();

      update(id, [...next, {
        role: "assistant",
        content: data.reply,
        image: data.image ?? undefined,
        voiceSignature: typeof data.voiceSignature === "string" ? data.voiceSignature : undefined,
      }]);
      if (typeof data.guestRemaining === "number") setStatus(`${data.guestRemaining} free left today`);
      const stats: Stats | undefined = data.stats;
      if (stats) {
        setStatus(
          stats.freeMessagesRemaining > 0
            ? `${stats.freeMessagesRemaining} free left today`
            : `${usd(stats.creditsAvailable)} in credits`,
        );
      }
    } catch {
      undo();
      setFailed(id);
    } finally {
      setTyping(null);
    }
  };

  const toggleReplyAudio = async (text: string, id: string, signature: string) => {
    if (!voiceText(text)) return;
    const key = `${id}:${signature}`;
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
        body: JSON.stringify({ girlId: id, text, signature }),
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

  return (
    <>
      <section className={styles.band} id="cast">
        <div className={styles.in}>
          <h2>Who&apos;s keeping you up tonight?</h2>
          <p className={styles.lead}>Six hostesses, one long night, and nobody here is on the nice list.</p>
          <div className={styles.cast}>
            {hostesses.map((h) => (
              <button key={h.id} type="button" className={styles.card} onClick={() => pick(h)}>
                <ClubVideo id={h.id} />
                <span>
                  <strong>{h.name}</strong>
                  <em>{h.line}</em>
                  <i>Chat with her</i>
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {children}

      <section className={styles.band} id="chat" ref={roomRef}>
        <div className={`${styles.in} ${styles.two}`}>
          <div>
            <h2>Close the door behind you</h2>
            <p className={styles.lead}>
              Your room, your girl, nobody else reading. She flirts, she teases, she remembers what you told her
              last time. She&apos;s an AI, and she&apos;ll never pretend otherwise.
            </p>
            <p className={styles.lead}>Ask her for a pic and it costs {usd(picPrice)} in credits.</p>
            <ul className={styles.packs}>
              <li>
                <b>First {guestFree} a day</b>
                <span>On the house</span>
              </li>
              <li>
                <b>10 messages</b>
                <span>$5, coming soon</span>
              </li>
              <li>
                <b>100 messages</b>
                <span>$50, coming soon</span>
              </li>
            </ul>
          </div>

          <div className={styles.room}>
            <div className={styles.live}>
              <ClubVideo key={who.id} id={who.id} />
              <header>
                <div>
                  <b>{who.name}</b>
                  <span>AI hostess</span>
                </div>
                <span className={styles.left} aria-live="polite">
                  {status}
                </span>
              </header>
            </div>

            <div className={styles.log} ref={logRef} aria-live="polite">
              <p>{who.opener}</p>
              {talk.map((m, i) => (
                <p key={i} className={m.role === "user" ? styles.me : undefined}>
                  {m.content}
                  {m.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.image} alt={`Private pic from ${who.name}`} />
                  )}
                  {!m.image && m.voiceSignature && voiceText(m.content) && (
                    <span className="mt-1 flex items-center gap-2 text-[10px] text-neutral-400">
                      <button
                        type="button"
                        onClick={() => void toggleReplyAudio(m.content, who.id, m.voiceSignature!)}
                        disabled={loadingKey === `${who.id}:${m.voiceSignature}`}
                        aria-label={loadingKey === `${who.id}:${m.voiceSignature}` ? "Loading voice" : speakingKey === `${who.id}:${m.voiceSignature}` ? "Pause reply" : "Play reply"}
                        aria-pressed={speakingKey === `${who.id}:${m.voiceSignature}`}
                        className="rounded px-1.5 py-0.5 font-bold text-[#f7dfa6] hover:bg-amber-300/10 disabled:opacity-50"
                      >
                        {loadingKey === `${who.id}:${m.voiceSignature}` ? "loading…" : speakingKey === `${who.id}:${m.voiceSignature}` ? "pause" : "play"}
                      </button>
                      <span className="tabular-nums">{voiceDuration(voiceDurations[`${who.id}:${m.voiceSignature}`])}</span>
                    </span>
                  )}
                </p>
              ))}
              {speechError && <p className={styles.typing} role="status">{speechError}</p>}
              {typing === who.id && <p className={styles.typing}>{who.name} is typing…</p>}
              {failed === who.id && <p className={styles.typing}>She didn&apos;t catch that. Try sending it again.</p>}
              {gate?.kind === "guest" && (
                <div className={styles.offer}>
                  Those were your free messages for today. Come back tomorrow, or wait for the packs.
                  <div className={styles.go}>
                    <button type="button" className={styles.btn} disabled>
                      10 for $5, coming soon
                    </button>
                    <button type="button" className={`${styles.btn} ${styles.line}`} disabled>
                      100 for $50, coming soon
                    </button>
                  </div>
                </div>
              )}
              {gate?.kind === "credits" && (
                <div className={styles.offer}>
                  {gate.detail}
                  <div className={styles.go}>
                    <Link href="/credits" className={styles.btn}>
                      Get credits
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                maxLength={MAX_LEN}
                placeholder="Tell her something"
                aria-label="Your message"
                autoComplete="off"
              />
              <button className={styles.btn} disabled={typing !== null}>
                Send
              </button>
            </form>
            {talk.length > 0 && (
              <button
                type="button"
                className={styles.forget}
                disabled={typing !== null}
                onClick={() => update(who.id, [])}
              >
                Make her forget this chat
              </button>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
