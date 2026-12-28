import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { pendingCreators, reviewCreator } from "@/lib/creatorProfile";
import { isWalletAddress } from "@/lib/address";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  if (!session?.owner) return NextResponse.json({ error: "Owner only" }, { status: 403 });
  return NextResponse.json({ creators: await pendingCreators() });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.owner) return NextResponse.json({ error: "Owner only" }, { status: 403 });
  const body = (await request.json().catch(() => null)) as {
    wallet?: unknown; status?: unknown; identityChecked?: unknown; ageChecked?: unknown;
  } | null;
  if (!body || typeof body.wallet !== "string" || !isWalletAddress(body.wallet) ||
      (body.status !== "verified" && body.status !== "suspended")) {
    return NextResponse.json({ error: "Invalid creator review" }, { status: 400 });
  }
  if (body.status === "verified" && (body.identityChecked !== true || body.ageChecked !== true)) {
    return NextResponse.json({ error: "Confirm the creator's identity and age checks before approval" }, { status: 400 });
  }
  const ok = await reviewCreator(body.wallet, body.status, session.wallet);
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Creator not found" }, { status: 404 });
}
