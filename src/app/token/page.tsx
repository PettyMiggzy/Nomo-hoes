import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import CopyButton from "@/components/CopyButton";
import { chainOf, type Chain } from "@/lib/address";
import { PRICING, fmt } from "@/lib/pricing";

export const metadata: Metadata = {
  title: "$HO Token — HOEZ.online",
  description: "What $HO is, its official contract addresses, and how to pay on HOEZ.online. No intrinsic value.",
};

const TELEGRAM = "https://t.me/solhoez";
const GOLD_BUTTON = "bg-gradient-to-b from-[#f7dfa6] to-[#d8ab5f] font-bold text-black transition hover:brightness-110";
const PANEL = "rounded-2xl border border-white/10 bg-neutral-950 p-6";
const HEADING = "text-xs font-bold uppercase tracking-[0.25em] text-[#f7dfa6]";

// Only an address of the right kind is shown, so a mistyped or misplaced
// setting can't be presented as the official contract.
const contract = (chain: Chain, ...values: (string | undefined)[]) =>
  values.find((v) => v && chainOf(v) === chain) ?? null;

export default async function TokenPage() {
  // Read the addresses when the page is requested, not when it's built.
  await connection();
  const addresses = [
    { label: "Solana", value: contract("sol", process.env.HOEZ_SOL_CONTRACT, process.env.HOEZ_CONTRACT) },
    { label: "EVM (Robinhood Chain)", value: contract("evm", process.env.HOEZ_CONTRACT) },
  ];
  const published = addresses.some((a) => a.value);

  return (
    <div className="flex flex-1 flex-col bg-black text-white">
      <header className="border-b border-white/15">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 py-3 sm:px-6">
          <Link href="/" className="text-2xl leading-none tracking-tight">
            <span className="font-black">HOEZ</span>
            <span className="font-light">.online</span>
          </Link>
          <nav className="flex gap-5 text-sm font-semibold">
            <Link href="/gnomes" className="hover:text-[#f7dfa6]">
              The Girls
            </Link>
            <Link href="/credits" className="hover:text-[#f7dfa6]">
              Credits
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 py-10 sm:px-6">
        <div className="mb-4 text-center">
          <h1 className="text-5xl font-black tracking-tight sm:text-6xl">$HO</h1>
          <p className="mt-3 text-sm uppercase tracking-[0.25em] text-[#f7dfa6]">The HOEZ token</p>
        </div>

        <section className={PANEL}>
          <h2 className={HEADING}>What it is</h2>
          <p className="mt-3 text-sm text-neutral-300">
            HOEZ (ticker HO) is a meme token tied to HOEZ.online. You don&apos;t need it to use the site: there&apos;s no
            holding requirement, and chat and credits work without it. Its one planned use here is as another way to get
            a VIP Pass, for {PRICING.vipPriceNohoes} $HO, arranged by hand on{" "}
            <a href={TELEGRAM} target="_blank" rel="noopener noreferrer" className="underline">
              Telegram
            </a>
            . It is not a share, a loan or an investment, and it gives no ownership or income.
          </p>
        </section>

        <section className={PANEL}>
          <h2 className={HEADING}>Supply &amp; allocation</h2>
          <dl className="mt-3 divide-y divide-white/10 text-sm">
            {["Total supply", "Liquidity", "Team", "Community & marketing"].map((label) => (
              <div key={label} className="flex justify-between gap-4 py-2">
                <dt className="text-neutral-400">{label}</dt>
                <dd className="font-bold">To be announced</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={PANEL}>
          <h2 className={HEADING}>Official addresses</h2>
          <div className="mt-3 flex flex-col gap-4">
            {addresses.map((a) => (
              <div key={a.label}>
                <p className="mb-1 text-xs text-neutral-400">{a.label}</p>
                {a.value ? (
                  <CopyButton value={a.value} label={a.label} />
                ) : (
                  <p className="rounded-xl border border-dashed border-white/15 p-3 text-sm text-neutral-500">
                    Not published
                  </p>
                )}
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-neutral-400">
            {published
              ? "Only the addresses shown here are official."
              : "No address has been published yet, so treat any token claiming to be $HO as fake."}{" "}
            We will never DM you an address first.
          </p>
        </section>

        <section className={PANEL}>
          <h2 className={HEADING}>Paying on the site</h2>
          <p className="mt-3 text-sm text-neutral-300">
            The site runs on credits (1 credit = {fmt(1)}). You buy them with the USDG stablecoin, from either a Solana
            or an EVM wallet. SOL, ETH and $HO are not accepted for credits.
          </p>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-neutral-300">
            <li>
              <b>Solana:</b> connect Phantom and pay with USDG on Solana. Keep a little SOL for the network fee.
            </li>
            <li>
              <b>EVM:</b> connect MetaMask or similar and pay with USDG on Robinhood Chain. Keep a little ETH there for
              gas.
            </li>
            <li>Your credits are added once the transfer confirms. They&apos;re non-refundable.</li>
          </ol>
          <Link href="/credits" className={`mt-4 inline-block rounded-xl px-6 py-3 text-sm ${GOLD_BUTTON}`}>
            Buy Credits
          </Link>
        </section>

        <section className={`${PANEL} text-center`}>
          <h2 className={HEADING}>Buy on a DEX</h2>
          <button
            type="button"
            disabled
            className="mt-3 w-full cursor-not-allowed rounded-xl border border-dashed border-[#d8ab5f]/50 py-4 text-sm font-bold text-neutral-500"
          >
            DEX link coming soon
          </button>
        </section>

        <section className="rounded-2xl border border-[#d8ab5f]/50 bg-[#d8ab5f]/5 p-6">
          <h2 className={HEADING}>Disclaimer</h2>
          <p className="mt-3 text-sm text-neutral-300">
            $HO has no intrinsic value and there is no expectation of financial return. Its price can fall to zero and
            you could lose everything you spend on it. Nothing on this site is financial advice. 18+ only.
          </p>
        </section>
      </main>

      <footer className="border-t border-white/10 px-6 py-8 text-center text-xs text-neutral-500">
        <Link href="/" className="font-semibold text-neutral-400">
          ← Back to HOEZ.online
        </Link>
      </footer>
    </div>
  );
}
