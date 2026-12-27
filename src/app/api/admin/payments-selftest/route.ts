import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { getSession } from "@/lib/auth";
import { claimTxs, releaseTxs, txAlreadyRedeemed } from "@/lib/txGuard";
import { paymentConfig } from "@/lib/payments";
import { PRICING, splitSale } from "@/lib/pricing";
import { neon } from "@neondatabase/serverless";
import { creditBalance, grantCredits } from "@/lib/credits";
import { chargeCreatorSale, earningsBalance, getPayout, rejectPayout, requestPayout } from "@/lib/earnings";
import { guestOrderMatches, planEvmScan, planForwardEvmScan } from "@/lib/guestOrders";

export const runtime = "nodejs";

// Owner-only health check for the payment plumbing that can't be exercised
// without spending real tokens: config, the 80/20 split, the shared replay
// ledger, and the credits economy (a sale, creator earnings, cash-out holds
// and refunds) -- all with throwaway wallets/hashes cleaned up afterwards.
export async function GET() {
  const session = await getSession();
  if (!session?.owner) return NextResponse.json({ error: "Owner only" }, { status: 403 });

  const results: { check: string; ok: boolean; detail?: string }[] = [];
  const add = (check: string, ok: boolean, detail?: string) => results.push({ check, ok, detail });

  for (const chain of ["evm", "sol"] as const) {
    const cfg = paymentConfig(chain);
    const name = chain.toUpperCase();
    add(`${name} treasury wallet configured`, Boolean(cfg.treasury), cfg.treasury ?? `missing ${name}_TREASURY_ADDRESS`);
    add(`${name} USDG token configured`, Boolean(cfg.token), cfg.token ?? `missing ${name === "SOL" ? "SOL_" : ""}USDG_CONTRACT`);
  }
  add("platform cut is 20%", PRICING.platformCutBps === 2000, `${PRICING.platformCutBps / 100}%`);
  const s = splitSale(1);
  add("$1 sale splits $0.80 creator / $0.20 platform", s.creatorCut === 0.8 && s.platformCut === 0.2, JSON.stringify(s));

  const fake = () => `0x${randomBytes(32).toString("hex")}`;
  const [a, b, c] = [fake(), fake(), fake()];
  const raced = fake();
  const walletFlowTx = fake();
  try {
    add("fresh payment can be claimed", await claimTxs("selftest", a));
    add("same payment can't be claimed twice", !(await claimTxs("selftest", a)));
    add("claimed payment shows as redeemed everywhere", await txAlreadyRedeemed(a));
    add("two-transfer purchase can't reuse a spent transfer", !(await claimTxs("selftest", b, a)));
    add("…and leaves its other transfer unclaimed", !(await txAlreadyRedeemed(b)));
    add("two fresh transfers claim together", await claimTxs("selftest", b, c));
  const order = {
    chain: "evm" as const, asset: "USDG" as const, token: "0xabc", amountBase: "5000123",
    createdAt: new Date("2026-01-01T00:00:00.000Z"), reserveUntil: new Date("2026-01-08T00:00:00.000Z"), createdBlock: BigInt(100),
  };
  const matchingPayment = {
    chain: "evm" as const, asset: "USDG" as const, token: "0xabc", amountBase: "5000123",
    receivedAt: new Date("2026-01-01T00:01:00.000Z"), blockNumber: BigInt(101),
  };
  add("guest order exact amount, official token and later block match", guestOrderMatches(order, matchingPayment));
  add("wrong guest payment amount does not match", !guestOrderMatches(order, { ...matchingPayment, amountBase: "5000000" }));
  add("wrong guest payment token does not match", !guestOrderMatches(order, { ...matchingPayment, token: "0xdef" }));
  add("guest payment before order does not match", !guestOrderMatches(order, { ...matchingPayment, receivedAt: new Date("2025-12-31T23:59:59.000Z") }));
  add("late guest payment stays matchable during the seven-day reserve", guestOrderMatches(order, { ...matchingPayment, receivedAt: new Date("2026-01-02T02:00:00.000Z"), blockNumber: BigInt(200) }));
  add("guest payment from before the order block does not match", !guestOrderMatches(order, { ...matchingPayment, blockNumber: BigInt(100) }));
  const firstScan = planEvmScan(BigInt(10000), BigInt(1000), null, null, BigInt(2000), 4);
  const paymentAfterPreviousScan = BigInt(10001);
  const nextScan = planEvmScan(BigInt(10005), BigInt(1000), firstScan.nextBackfillBlock, firstScan.floor, BigInt(2000), 4);
  add("EVM payment made just after an earlier scan is in the next newest-block scan",
    paymentAfterPreviousScan > firstScan.recent.to && paymentAfterPreviousScan >= nextScan.recent.from && paymentAfterPreviousScan <= nextScan.recent.to);
  add("EVM older blocks backfill in four separate chunks", firstScan.backfill.length === 4 && firstScan.backfill.every((range, index) => index === 0 || range.to < firstScan.backfill[index - 1].from));
  const initialRanges = planForwardEvmScan(BigInt(10000), BigInt(9000), null, BigInt(2000));
  const afterLongPause = planForwardEvmScan(BigInt(18000), BigInt(9000), initialRanges.at(-1)?.to ?? null, BigInt(2000));
  add("EVM order, scan, payment, long pause, scan covers the payment block",
    initialRanges.at(-1)?.to === BigInt(10000) && afterLongPause.some(({ from, to }) => from <= BigInt(12000) && to >= BigInt(12000)) &&
    afterLongPause.at(-1)?.to === BigInt(18000));
  const race = await Promise.all([claimTxs("credits", raced), claimTxs("guest_order", raced)]);
  add("two simultaneous checks credit one transaction at most once", race.filter(Boolean).length === 1);
  const walletFlowClaimed = await claimTxs("credits", walletFlowTx);
  const guestFlowClaimed = await claimTxs("guest_order", walletFlowTx);
  add("guest order rejects a transaction already claimed by wallet credits", walletFlowClaimed && !guestFlowClaimed);
    await releaseTxs(a, b, c, raced, walletFlowTx);
    add("released payments are free again", !(await txAlreadyRedeemed(a, b, c)));
  } catch (e) {
    add("replay ledger reachable", false, e instanceof Error ? e.message : String(e));
    await releaseTxs(a, b, c, raced, walletFlowTx).catch(() => {});
  }

  // Credits economy with two throwaway wallets.
  const buyer = `0x${randomBytes(20).toString("hex")}`;
  const creator = `0x${randomBytes(20).toString("hex")}`;
  try {
    await grantCredits(buyer, 5, "selftest");
    add("top-up credits land in the buyer's balance", (await creditBalance(buyer)) === 5);
    const sale = await chargeCreatorSale(buyer, creator, 2, "selftest:sale", async () => true);
    add("$2 creator sale charges the buyer $2", sale === "ok" && (await creditBalance(buyer)) === 3);
    add("…and pays the creator $1.60 (80%)", (await earningsBalance(creator)).balance === 1.6);
    const dup = await chargeCreatorSale(buyer, creator, 2, "selftest:dup", async () => false);
    add("a duplicate purchase is refunded", dup === "duplicate" && (await creditBalance(buyer)) === 3);
    const broke = await chargeCreatorSale(buyer, creator, 50, "selftest:broke", async () => true);
    add("can't buy with too few credits", broke === "insufficient" && (await creditBalance(buyer)) === 3);
    const p1 = await requestPayout(creator, 1, creator);
    add("cash-out takes the credits off right away", p1 !== null && (await earningsBalance(creator)).balance === 0.6);
    add("can't cash out more than is left", (await requestPayout(creator, 1, creator)) === null);
    add("rejecting a cash-out returns the credits", Boolean(p1) && (await rejectPayout(p1!.id, "selftest")) && (await earningsBalance(creator)).balance === 1.6);
    add("…and the payout can't be resolved again", Boolean(p1) && (await getPayout(p1!.id))?.status === "rejected" && !(await rejectPayout(p1!.id, "x")));
  } catch (e) {
    add("credits economy reachable", false, e instanceof Error ? e.message : String(e));
  } finally {
    const sql = neon(process.env.DATABASE_URL!);
    await Promise.all([
      sql`DELETE FROM credit_ledger WHERE wallet = ${buyer}`,
      sql`DELETE FROM credit_balances WHERE wallet = ${buyer}`,
      sql`DELETE FROM creator_ledger WHERE wallet = ${creator}`,
      sql`DELETE FROM creator_balances WHERE wallet = ${creator}`,
      sql`DELETE FROM payouts WHERE wallet = ${creator}`,
    ]).catch(() => {});
  }

  return NextResponse.json({ allPassed: results.every((r) => r.ok), results });
}
