import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isGuestWallet } from "@/lib/address";
import { activateVip } from "@/lib/credits";
import { PRICING } from "@/lib/pricing";
import { chargeHouseSale, creditRef } from "@/lib/earnings";

export const runtime = "nodejs";

// Body: { method: "credits" } -- spends VIP_PRICE_CREDITS credits. Paying for
// VIP in $HO is arranged by hand, so there is no on-chain path here.
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (isGuestWallet(session.wallet)) return NextResponse.json({ error: "Guest accounts use the standard guest message limit" }, { status: 403 });
  if (session.owner) {
    return NextResponse.json({ error: "Owner account already has full access" }, { status: 400 });
  }

  let body: { method?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (body.method !== "credits") return NextResponse.json({ error: "method must be credits" }, { status: 400 });

  let until: Date | null = null;
  const result = await chargeHouseSale(session.wallet, PRICING.vipPriceCredits, "vip:credits", async () => {
    until = await activateVip(session.wallet, "vip:credits", creditRef());
    return until !== null;
  });
  if (result === "insufficient") {
    return NextResponse.json({ error: "insufficient_credits", required: PRICING.vipPriceCredits }, { status: 402 });
  }
  if (!until) return NextResponse.json({ error: "Couldn't activate VIP" }, { status: 500 });
  return NextResponse.json({ success: true, vipUntil: (until as Date).toISOString() });
}
