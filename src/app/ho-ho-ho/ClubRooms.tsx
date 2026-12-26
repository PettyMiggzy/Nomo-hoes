"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Hostess } from "@/data/hohoho";
import { usd } from "@/lib/money";
import ClubVideo from "./ClubVideo";
import styles from "./club.module.css";

type Message = { role: "user" | "assistant"; content: string; image?: string };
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
  const roomRef = useRef<HTMLElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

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
          gnomeId: id,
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

      update(id, [...next, { role: "assistant", content: data.reply, image: data.image ?? undefined }]);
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
                <span>$1, coming soon</span>
              </li>
              <li>
                <b>100 messages</b>
                <span>$5, coming soon</span>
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
                </p>
              ))}
              {typing === who.id && <p className={styles.typing}>{who.name} is typing…</p>}
              {failed === who.id && <p className={styles.typing}>She didn&apos;t catch that. Try sending it again.</p>}
              {gate?.kind === "guest" && (
                <div className={styles.offer}>
                  Those were your free messages for today. Come back tomorrow, or wait for the packs.
                  <div className={styles.go}>
                    <button type="button" className={styles.btn} disabled>
                      10 for $1, coming soon
                    </button>
                    <button type="button" className={`${styles.btn} ${styles.line}`} disabled>
                      100 for $5, coming soon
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
