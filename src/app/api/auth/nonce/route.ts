import { NextResponse } from "next/server";
import { isWalletAddress } from "@/lib/address";
import { issueNonce, loginMessage } from "@/lib/nonce";
import { consumeGuestRateLimit, requestClientIp } from "@/lib/guestAuth";

export const runtime = "nodejs";

// Body: { address } -- returns a fresh challenge for that wallet to sign.
export async function POST(request: Request) {
  if (!(await consumeGuestRateLimit("auth-nonce", requestClientIp(request), 20, 60))) {
    return NextResponse.json({ error: "Too many sign-in requests" }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as { address?: unknown } | null;
  const address = body?.address;
  if (typeof address !== "string" || !isWalletAddress(address)) {
    return NextResponse.json({ error: "Invalid wallet address" }, { status: 400 });
  }
  try {
    const nonce = await issueNonce(address);
    return NextResponse.json({ nonce, message: loginMessage(address, nonce) });
  } catch (e) {
    console.error("issueNonce error", e);
    return NextResponse.json({ error: "Sign-in is unavailable right now" }, { status: 503 });
  }
}
