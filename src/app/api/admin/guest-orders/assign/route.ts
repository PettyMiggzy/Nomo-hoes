import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { assignIncomingPayment } from "@/lib/guestOrders";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.owner) return NextResponse.json({ error: "Owner only" }, { status: 403 });
  let body: { paymentId?: unknown; orderId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (typeof body.paymentId !== "string" || typeof body.orderId !== "string") {
    return NextResponse.json({ error: "Choose an incoming payment and order." }, { status: 400 });
  }
  try {
    const result = await assignIncomingPayment(body.paymentId, body.orderId, session.wallet);
    if (result === "missed") return NextResponse.json({ error: "Payment or order was already assigned." }, { status: 409 });
    if (result === "used") return NextResponse.json({ error: "That transaction was already redeemed." }, { status: 409 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Manual guest payment assignment failed", error);
    return NextResponse.json({ error: "Could not assign this payment." }, { status: 500 });
  }
}
