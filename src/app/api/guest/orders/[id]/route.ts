import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isGuestWallet } from "@/lib/address";
import { consumeGuestRateLimit } from "@/lib/guestAuth";
import { checkGuestOrder } from "@/lib/guestOrders";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || !isGuestWallet(session.wallet)) return NextResponse.json({ error: "Guest sign-in required" }, { status: 401 });
  if (!(await consumeGuestRateLimit("order-check", session.wallet, 20, 1))) {
    return NextResponse.json({ error: "Please wait a moment before checking this order again." }, { status: 429 });
  }
  const { id } = await context.params;
  const order = await checkGuestOrder(session.wallet, id);
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  return NextResponse.json({ order });
}
