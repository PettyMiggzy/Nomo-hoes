import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { buyListing } from "@/lib/creatorPhase2";
import { adultAttested } from "@/lib/ageServer";

export const runtime = "nodejs";
export async function POST(request: Request) {
  if (!(await adultAttested())) return NextResponse.json({ error: "Confirm you are 18 or older" }, { status: 403 });
  const session = await getSession();
  if (!session || session.owner) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const body = await request.json().catch(() => null) as { id?: number } | null;
  if (!Number.isSafeInteger(body?.id) || Number(body?.id) <= 0) return NextResponse.json({ error: "Invalid listing" }, { status: 400 });
  const result = await buyListing(body!.id!, session.wallet);
  if (result === "ok" || result === "duplicate") return NextResponse.json({ success: true });
  if (result === "insufficient") return NextResponse.json({ error: "insufficient_credits" }, { status: 402 });
  return NextResponse.json({ error: result === "own" ? "Cannot buy your own listing" : "Listing unavailable" }, { status: 404 });
}
