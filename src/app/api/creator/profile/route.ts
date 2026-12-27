import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isGuestWallet } from "@/lib/address";
import { updateCreatorProfile } from "@/lib/creatorPhase2";

export const runtime = "nodejs";
export async function PATCH(request: Request) {
  const session = await getSession();
  if (!session || session.owner || isGuestWallet(session.wallet)) return NextResponse.json({ error: "Wallet required" }, { status: 401 });
  const data = await request.json().catch(() => null) as { displayName?: string; bio?: string; slug?: string } | null;
  const name = data?.displayName?.trim() ?? "";
  const bio = data?.bio?.trim() ?? "";
  const slug = data?.slug?.trim().toLowerCase() ?? "";
  if (!name || name.length > 40 || bio.length > 500 || !/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) {
    return NextResponse.json({ error: "Check name, bio and URL" }, { status: 400 });
  }
  try {
    const creator = await updateCreatorProfile(session.wallet, name, bio, slug);
    return creator ? NextResponse.json({ creator }) : NextResponse.json({ error: "Creator approval required" }, { status: 403 });
  } catch {
    return NextResponse.json({ error: "That URL is already taken" }, { status: 409 });
  }
}
