import { NextResponse } from "next/server";
import { chainOf, isTxId } from "@/lib/address";
import { getSession, CHAIN_ID } from "@/lib/auth";
import { creditBalance, grantCredits, vipUntil } from "@/lib/credits";
import { paymentConfig, verifyPayment, PaymentError } from "@/lib/payments";
import { PRICING } from "@/lib/pricing";
import { claimTxs, releaseTxs } from "@/lib/txGuard";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const cfg = paymentConfig(chainOf(session.wallet) ?? "evm");
  const [balance, vip] = session.owner
    ? [null, null]
    : await Promise.all([creditBalance(session.wallet), vipUntil(session.wallet)]);
  return NextResponse.json({
    creditsAvailable: balance,
    vipUntil: vip?.toISOString() ?? null,
    owner: session.owner,
    chain: cfg.chain,
    treasury: cfg.treasury,
    token: cfg.token,
    chainId: CHAIN_ID,
    chainName: cfg.chain === "sol" ? "Solana" : "Robinhood Chain",
    explorerUrl: cfg.chain === "sol" ? "https://solscan.io" : "https://robinhoodchain.blockscout.com",
    pricing: {
      packs: PRICING.packs,
      vipPriceCredits: PRICING.vipPriceCredits,
      vipPriceNohoes: PRICING.vipPriceNohoes,
      vipDays: PRICING.vipDays,
      vipFreeMessages: PRICING.vipFreeMessages,
      creditsPerBatch: PRICING.creditsPerBatch,
      messagesPerBatch: PRICING.messagesPerBatch,
      creditsPerImage: PRICING.creditsPerImage,
      adPriceCredits: PRICING.adPriceCredits,
      adDays: PRICING.adDays,
      platformCutBps: PRICING.platformCutBps,
      creatorMinPrice: PRICING.creatorMinPrice,
      dmMinPrice: PRICING.dmMinPrice,
      minCashout: PRICING.minCashout,
    },
  });
}

// Body: { txHash } — a USDG transfer the signed-in wallet already sent to the
// treasury pool. Credits exactly the amount transferred (1 credit = 1 USDG),
// once per transaction.
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (session.owner) {
    return NextResponse.json({ error: "Owner account doesn't need credits" }, { status: 400 });
  }

  let body: { txHash?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const chain = chainOf(session.wallet) ?? "evm";
  if (!body.txHash || !isTxId(chain, body.txHash)) {
    return NextResponse.json({ error: "Missing or invalid txHash" }, { status: 400 });
  }

  const { treasury, token } = paymentConfig(chain);
  if (!treasury || !token) {
    return NextResponse.json({ error: "Payments are not configured yet" }, { status: 503 });
  }

  let amount: number;
  try {
    amount = await verifyPayment(body.txHash, session.wallet, treasury);
  } catch (e) {
    if (e instanceof PaymentError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("verifyPayment error", e);
    return NextResponse.json({ error: "Could not verify payment" }, { status: 502 });
  }

  if (!(await claimTxs("credits", body.txHash))) {
    return NextResponse.json({ error: "This transaction was already redeemed" }, { status: 409 });
  }
  let balance: number | null;
  try {
    balance = await grantCredits(session.wallet, amount, "purchase", body.txHash);
  } catch (e) {
    await releaseTxs(body.txHash);
    throw e;
  }
  if (balance === null) {
    return NextResponse.json({ error: "This transaction was already redeemed" }, { status: 409 });
  }
  return NextResponse.json({ success: true, credited: amount, creditsAvailable: balance });
}
