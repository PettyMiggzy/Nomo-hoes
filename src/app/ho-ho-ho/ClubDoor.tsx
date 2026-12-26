"use client";

import { useEffect, useRef, useState } from "react";
import { useAgeVerified } from "@/lib/ageGate";
import styles from "./club.module.css";

export default function ClubDoor() {
  const { verified, confirm } = useAgeVerified();
  const [refused, setRefused] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!verified && !ref.current?.open) ref.current?.showModal();
  }, [verified]);

  if (verified) return null;

  return (
    <dialog
      ref={ref}
      className={styles.door}
      aria-labelledby="door-title"
      onCancel={(e) => e.preventDefault()}
      // Browsers let a second Escape through, so put the door back.
      onClose={() => ref.current?.showModal()}
    >
      <div>
        <h2 id="door-title">After hours</h2>
        <p>
          {refused
            ? "Then this is goodnight. Come back when you are older."
            : "This club is for adults. You must be 18 or older to come in."}
        </p>
        {!refused && (
          <section className={styles.go}>
            <button type="button" className={styles.btn} onClick={confirm}>
              I&apos;m 18 or older
            </button>
            <button type="button" className={`${styles.btn} ${styles.line}`} onClick={() => setRefused(true)}>
              I&apos;m not
            </button>
          </section>
        )}
      </div>
    </dialog>
  );
}
