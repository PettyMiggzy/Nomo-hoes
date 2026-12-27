import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isGuestWallet } from "@/lib/address";
import { getCreator, upsertCreator, myPosts, creatorEarnings } from "@/lib/marketplace";
import { getDmSettings, dmEarnings } from "@/lib/dm";
import { creatorProfile, isApprovedCreator } from "@/lib/creatorPhase2";

export const runtime = "nodejs";

const MAX_NAME_LEN = 40;
const MAX_BIO_LEN = 300;

export async function GET() {
  const session = await getSession();
  if (!session || session.owner) return NextResponse.json({ error: "Sign in with a wallet" }, { status: 401 });
  if (isGuestWallet(session.wallet)) return NextResponse.json({ error: "Guest accounts can't use creator features" }, { status: 403 });

  const creator = await getCreator(session.wallet);
  if (!creator) return NextResponse.json({ creator: null });

  const [posts, earnings, dm, dmEarned] = await Promise.all([
    myPosts(session.wallet),
    creatorEarnings(session.wallet),
    getDmSettings(session.wallet),
    dmEarnings(session.wallet),
  ]);
  const profile = await creatorProfile(session.wallet);
  return NextResponse.json({ creator: { ...creator, verificationStatus: profile?.verificationStatus ?? "pending", slug: profile?.slug, bannerId: profile?.bannerId }, posts, earnings, dm, dmEarnings: dmEarned });
}

// Existing verified creators may edit their profile. New creators apply at
// /api/creator/application and wait for identity and age review.
export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.owner) return NextResponse.json({ error: "Sign in with a wallet" }, { status: 401 });
  if (isGuestWallet(session.wallet)) return NextResponse.json({ error: "Guest accounts can't use creator features" }, { status: 403 });
  if (!(await isApprovedCreator(session.wallet))) return NextResponse.json({ error: "Apply and complete owner verification first" }, { status: 403 });

  let body: { displayName?: string; bio?: string; agree?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const displayName = body.displayName?.trim().slice(0, MAX_NAME_LEN);
  if (!displayName) return NextResponse.json({ error: "Display name is required" }, { status: 400 });
  const bio = body.bio?.trim().slice(0, MAX_BIO_LEN) || null;
  if (!body.agree && !(await getCreator(session.wallet))) {
    return NextResponse.json({ error: "You must confirm you're 18+ and agree to the creator rules" }, { status: 400 });
  }

  const creator = await upsertCreator(session.wallet, displayName, bio);
  return NextResponse.json({ creator });
}
