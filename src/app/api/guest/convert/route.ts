import { NextResponse } from "next/server";
import { getSession, SESSION_COOKIE, sessionCookieOptions, signSession, verifyWalletMessage } from "@/lib/auth";
import { isGuestWallet, isWalletAddress, normalizeWallet } from "@/lib/address";
import { consumeGuestRateLimit, requestClientIp } from "@/lib/guestAuth";
import { conversionMessage, convertGuestWallet } from "@/lib/guestConversion";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || !isGuestWallet(session.wallet)) return NextResponse.json({ error: "Guest sign-in required" }, { status: 401 });
  if (!(await consumeGuestRateLimit("guest-convert-finish", requestClientIp(request), 10, 60))) {
    return NextResponse.json({ error: "Too many attempts" }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as { wallet?: unknown; nonce?: unknown; signature?: unknown } | null;
  if (!body || typeof body.wallet !== "string" || !isWalletAddress(body.wallet) ||
      typeof body.nonce !== "string" || !/^[0-9a-f-]{36}$/i.test(body.nonce) || typeof body.signature !== "string") {
    return NextResponse.json({ error: "Invalid conversion signature" }, { status: 400 });
  }
  const target = normalizeWallet(body.wallet);
  if (!(await verifyWalletMessage(target, body.signature, conversionMessage(session.wallet, target, body.nonce)))) {
    return NextResponse.json({ error: "Wallet signature did not match" }, { status: 403 });
  }
  const moved = await convertGuestWallet(session.wallet, target, body.nonce);
  if (!moved) return NextResponse.json({ error: "Conversion expired or already completed" }, { status: 409 });
  const response = NextResponse.json({ wallet: target, converted: true });
  response.cookies.set(SESSION_COOKIE, signSession(target), sessionCookieOptions);
  return response;
}
