import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { ownerGuestOrderData } from "@/lib/guestOrders";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  if (!session?.owner) return NextResponse.json({ error: "Owner only" }, { status: 403 });
  try {
    return NextResponse.json(await ownerGuestOrderData());
  } catch (error) {
    console.error("Guest incoming payment scan failed", error);
    return NextResponse.json({ error: "Could not scan incoming payments." }, { status: 502 });
  }
}
