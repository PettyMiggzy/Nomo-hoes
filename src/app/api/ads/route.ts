import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { cleanupExpiredAdUploads, myAds, submitAd } from "@/lib/ads";
import { chargeHouseSale, creditRef } from "@/lib/earnings";
import { PRICING } from "@/lib/pricing";

export const runtime = "nodejs";

export async function GET() {
  await cleanupExpiredAdUploads();
  const session = await getSession();
  const ads = session && !session.owner ? await myAds(session.wallet) : [];
  return NextResponse.json({
    ads,
    pricing: { adPriceCredits: PRICING.adPriceCredits, adDays: PRICING.adDays },
  });
}

// Body: { mediaId, linkUrl? } where mediaId is an upload owned by this wallet.
// Spends AD_PRICE_CREDITS credits and submits the ad for owner review.
export async function POST(request: Request) {
  if (!process.env.OWNER_PASSWORD || process.env.OWNER_PASSWORD.length < 16) return NextResponse.json({ error: "Ad submissions are unavailable." }, { status: 503 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (session.owner) {
    return NextResponse.json({ error: "Owner account can't run ads" }, { status: 400 });
  }

  let body: { mediaId?: string; linkUrl?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (typeof body.mediaId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.mediaId)) {
    return NextResponse.json({ error: "Missing uploaded media" }, { status: 400 });
  }
  let linkUrl: string | null = null;
  if (body.linkUrl) {
    try {
      const u = new URL(body.linkUrl);
      if (u.protocol !== "https:") throw new Error();
      linkUrl = u.toString();
    } catch {
      return NextResponse.json({ error: "Link must be a valid https URL" }, { status: 400 });
    }
  }

  const result = await chargeHouseSale(session.wallet, PRICING.adPriceCredits, "ad", async () =>
    submitAd(session.wallet, body.mediaId!, linkUrl, PRICING.adPriceCredits, creditRef()),
  );
  if (result === "insufficient") {
    return NextResponse.json({ error: "insufficient_credits", required: PRICING.adPriceCredits }, { status: 402 });
  }
  if (result !== "ok") {
    return NextResponse.json({ error: "That upload is missing, expired, or already submitted." }, { status: 400 });
  }
  return NextResponse.json({ success: true, reviewDays: "usually within a day" });
}
