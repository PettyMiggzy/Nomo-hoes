"use client";

import { useRef, useState } from "react";
import styles from "./club.module.css";

const REASONS = [
  'Texted "you up?" to a group chat.',
  "Told her you were six foot. She has a tape measure.",
  "Crystalwhip already asked what time you get off work.",
  'Said "one drink" four drinks ago.',
  "Your search history has been sealed by the court.",
  "Winked at the bartender. The bartender winked back.",
  'Calls it "networking".',
];

// Same name, same verdict, every time.
function judge(name: string) {
  let h = 7;
  for (const c of name.toLowerCase()) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return { name, score: 69 + (h % 31), reason: REASONS[(h >>> 5) % REASONS.length] };
}

export default function NaughtyTest() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [verdict, setVerdict] = useState({
    name: "You",
    score: 91,
    reason: `Clicked "I'm 18 or older" a little too fast.`,
  });

  return (
    <section className={`${styles.band} ${styles.wine}`} id="sin">
      <div className={`${styles.in} ${styles.two}`}>
        <div>
          <h2>How naughty are you, really?</h2>
          <p className={styles.lead}>
            Give Velvetmoth your name. She has your file open and a drink in her hand.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = inputRef.current?.value.trim();
              if (name) setVerdict(judge(name));
              else inputRef.current?.focus();
            }}
          >
            <input ref={inputRef} maxLength={18} placeholder="Your name" aria-label="Your name" autoComplete="off" />
            <button className={styles.btn}>Confess</button>
          </form>
        </div>
        <div className={styles.verdict} aria-live="polite">
          <span>{verdict.name}</span>
          <strong>{verdict.score}%</strong>
          <p>{verdict.reason}</p>
        </div>
      </div>
    </section>
  );
}
