import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isGuestWallet, type Chain } from "@/lib/address";
import { consumeGuestRateLimit } from "@/lib/guestAuth";
import { createGuestOrder, listGuestOrders } from "@/lib/guestOrders";
import type { PaymentAsset } from "@/lib/payments";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  if (!session || !isGuestWallet(session.wallet)) return NextResponse.json({ error: "Guest sign-in required" }, { status: 401 });
  return NextResponse.json({ orders: await listGuestOrders(session.wallet) });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || !isGuestWallet(session.wallet)) return NextResponse.json({ error: "Guest sign-in required" }, { status: 401 });
  if (!(await consumeGuestRateLimit("order-create", session.wallet, 10, 60))) {
    return NextResponse.json({ error: "Too many orders. Try again later." }, { status: 429 });
  }
  let body: { packName?: unknown; chain?: unknown; asset?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (typeof body.packName !== "string" || (body.chain !== "evm" && body.chain !== "sol") || (body.asset !== "USDG" && body.asset !== "USDC")) {
    return NextResponse.json({ error: "Choose a pack, network and coin." }, { status: 400 });
  }
  try {
    const order = await createGuestOrder(session.wallet, body.packName, body.chain as Chain, body.asset as PaymentAsset);
    return NextResponse.json({ order });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create order";
    return NextResponse.json({ error: message }, { status: message.includes("not configured") ? 503 : 400 });
  }
}
