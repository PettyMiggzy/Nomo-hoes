import { NextResponse } from "next/server";
import {
  verifyWalletSignature,
  signSession,
  getSession,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/auth";
import { isGuestWallet, normalizeWallet } from "@/lib/address";
import { consumeNonce } from "@/lib/nonce";
import { upgradeGuestAccount } from "@/lib/guestAuth";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  return NextResponse.json(session ?? { wallet: null, owner: false });
}

export async function POST(request: Request) {
  let body: { address?: string; signature?: string; nonce?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { address, signature, nonce } = body ?? {};
  if (typeof address !== "string" || typeof signature !== "string" || typeof nonce !== "string" || !address || !signature || !nonce) {
    return NextResponse.json({ error: "Missing address, signature, or nonce" }, { status: 400 });
  }

  if (!(await verifyWalletSignature(address, signature, nonce))) {
    return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  }
  // Checked after the signature, so only the wallet's owner can use it up.
  let fresh: boolean;
  try {
    fresh = await consumeNonce(address, nonce);
  } catch (e) {
    console.error("consumeNonce error", e);
    return NextResponse.json({ error: "Sign-in is unavailable right now" }, { status: 503 });
  }
  if (!fresh) {
    return NextResponse.json({ error: "Sign-in request expired or already used. Try again." }, { status: 401 });
  }

  const wallet = normalizeWallet(address);
  const current = await getSession();
  let upgraded = false;
  if (current && isGuestWallet(current.wallet)) {
    try {
      const result = await upgradeGuestAccount(current.wallet, wallet);
      if (result !== "ok") return NextResponse.json({ error: "Guest account could not be upgraded" }, { status: 409 });
      upgraded = true;
    } catch (error) {
      console.error("Guest upgrade failed", error);
      return NextResponse.json({ error: "Guest upgrade failed; your guest session is still active" }, { status: 503 });
    }
  }
  const res = NextResponse.json({ wallet, upgraded });
  res.cookies.set(SESSION_COOKIE, signSession(wallet), sessionCookieOptions);
  return res;
}
