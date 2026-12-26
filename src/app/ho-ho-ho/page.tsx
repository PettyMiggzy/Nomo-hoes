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

const DESCRIPTION = "Santa's asleep. The girls aren't. An after-hours Christmas club, 18+ only.";

export const metadata: Metadata = {
  metadataBase: new URL("https://hoez.online"), // makes share-card pictures load
  title: "Ho Ho Ho",
  description: DESCRIPTION,
  openGraph: { title: "Ho Ho Ho", description: DESCRIPTION, images: ["/ho-ho-ho/velvetmoth.jpg"] },
  twitter: {
    card: "summary_large_image",
    title: "Ho Ho Ho",
    description: DESCRIPTION,
    images: ["/ho-ho-ho/velvetmoth.jpg"],
  },
};

export default async function HoHoHoPage() {
  await connection(); // prices come from the server's settings, not the build's
  return (
    <div className={`${bodoni.variable} ${jost.variable} ${styles.club}`}>
      <ClubDoor />

      <nav className={styles.nav}>
        <b>Ho Ho Ho</b>
        <a href="#cast">The girls</a>
        <a href="#sin">Confess</a>
        <a href="#chat">Private room</a>
        <a className={styles.btn} href="#coin">
          $HOHOHO
        </a>
      </nav>

      <main>
        <section className={styles.hero}>
          <div className={styles.trio}>
            <ClubVideo id="crystalwhip" label="Crystalwhip in a Santa hat and armour" />
            <ClubVideo id="velvetmoth" label="Velvetmoth in a Santa hat, glasses and black velvet" />
            <ClubVideo id="shadowveil" label="Shadowveil in a Santa hat and black leather" />
          </div>
          <div className={styles.front}>
            <h1>Ho Ho Ho</h1>
            <p className={styles.lead}>Santa&apos;s asleep. The girls aren&apos;t.</p>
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

        <ClubRooms hostesses={clubHostesses()} guestFree={PRICING.guestFreeMessages}>
          <NaughtyTest />
        </ClubRooms>

        <section className={`${styles.band} ${styles.wine}`} id="coin">
          <div className={`${styles.in} ${styles.two}`}>
            <div>
              <h2>$HOHOHO</h2>
              <p className={styles.lead}>
                The club&apos;s own coin. The real contract address will only ever be posted here and on our own
                X and Telegram.
              </p>
            </div>
            <div>
              <dl>
                <dt>Name</dt>
                <dd>Ho Ho Ho</dd>
                <dt>Chain</dt>
                <dd>Announced at launch</dd>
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
            18+ only. Every character is a fictional adult and an AI. $HOHOHO is a memecoin made for fun: it has
            no value of its own, nobody is promising you a profit, and nothing here is financial advice.
          </p>
        </div>
      </footer>
    </div>
  );
}
