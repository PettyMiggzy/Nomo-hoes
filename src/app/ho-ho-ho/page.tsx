import type { Metadata } from "next";
import { Bodoni_Moda, Jost } from "next/font/google";
import { connection } from "next/server";
import { clubHostesses } from "@/data/hohoho";
import { PRICING } from "@/lib/pricing";
import ClubDoor from "./ClubDoor";
import ClubRooms from "./ClubRooms";
import ClubVideo from "./ClubVideo";
import NaughtyTest from "./NaughtyTest";
import styles from "./club.module.css";

const bodoni = Bodoni_Moda({
  variable: "--font-bodoni",
  subsets: ["latin"],
  style: "italic",
  axes: ["opsz"],
});

const jost = Jost({ variable: "--font-jost", subsets: ["latin"] });

const DESCRIPTION = "After hours, the girls are in. A members' club for adults, 18+ only.";

export const metadata: Metadata = {
  metadataBase: new URL("https://hoez.online"),
  title: "The Club",
  description: DESCRIPTION,
  openGraph: {
    title: "The Club",
    description: DESCRIPTION,
    url: "https://hoez.online/ho-ho-ho",
    siteName: "HOEZ.online",
    type: "website",
    images: [{ url: "/hoez/og.png", width: 1200, height: 630, alt: "HOEZ.online — 18+ AI Companions" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "The Club",
    description: DESCRIPTION,
    images: [{ url: "/hoez/og.png", width: 1200, height: 630, alt: "HOEZ.online — 18+ AI Companions" }],
  },
};

export default async function HoHoHoPage() {
  await connection();
  return (
    <div className={`${bodoni.variable} ${jost.variable} ${styles.club}`}>
      <ClubDoor />

      <nav className={styles.nav}>
        <b>The Club</b>
        <a href="#cast">The girls</a>
        <a href="#sin">Confess</a>
        <a href="#chat">Private room</a>
        <a className={styles.btn} href="#coin">
          $HO
        </a>
      </nav>

      <main>
        <section className={styles.hero}>
          <div className={styles.trio}>
            <ClubVideo id="jazz" label="Jazz in leather" />
            <ClubVideo id="luna" label="Luna in lace" />
            <ClubVideo id="emily" label="Emily at the bar" />
          </div>
          <div className={styles.front}>
            <h1>After Hours</h1>
            <p className={styles.lead}>Before hours is for sleeping. The girls are in.</p>
            <div className={styles.go}>
              <a className={styles.btn} href="#chat">
                Get a private room
              </a>
              <a className={`${styles.btn} ${styles.line}`} href="#cast">
                See who&apos;s working
              </a>
            </div>
          </div>
        </section>

        <ClubRooms hostesses={clubHostesses()} guestFree={PRICING.guestFreeMessages} picPrice={PRICING.creditsPerImage}>
          <NaughtyTest />
        </ClubRooms>

        <section className={`${styles.band} ${styles.wine}`} id="coin">
          <div className={`${styles.in} ${styles.two}`}>
            <div>
              <h2>$HO</h2>
              <p className={styles.lead}>
                The club&apos;s own coin, on Solana. The real contract address will only ever be posted here and on our own
                X and Telegram.
              </p>
            </div>
            <div>
              <dl>
                <dt>Name</dt>
                <dd>$HO</dd>
                <dt>Chain</dt>
                <dd>Solana</dd>
                <dt>Contract</dt>
                <dd>Posted here at launch</dd>
              </dl>
              <button type="button" className={`${styles.btn} ${styles.line}`} disabled>
                Coming soon
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={styles.in}>
          <p>
            18+ only. Every character is a fictional adult and an AI. $HO is a memecoin made for fun: it has
            no value of its own, nobody is promising you a profit, and nothing here is financial advice.
          </p>
        </div>
      </footer>
    </div>
  );
}
