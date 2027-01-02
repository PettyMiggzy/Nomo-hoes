import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isGuestWallet, isWalletAddress } from "@/lib/address";
import { recoverGuestAccount, requestClientIp, consumeGuestRateLimit } from "@/lib/guestAuth";
import { issueConversionChallenge } from "@/lib/guestConversion";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || !isGuestWallet(session.wallet)) return NextResponse.json({ error: "Guest sign-in required" }, { status: 401 });
  if (!(await consumeGuestRateLimit("guest-convert", requestClientIp(request), 5, 60))) {
    return NextResponse.json({ error: "Too many attempts" }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as { wallet?: unknown; recoveryCode?: unknown } | null;
  if (!body || typeof body.wallet !== "string" || !isWalletAddress(body.wallet) || typeof body.recoveryCode !== "string") {
    return NextResponse.json({ error: "Wallet and recovery code required" }, { status: 400 });
  }
  const recovered = await recoverGuestAccount(requestClientIp(request), body.recoveryCode.trim());
  if (recovered.limited) return NextResponse.json({ error: "Too many recovery attempts" }, { status: 429 });
  if (recovered.wallet !== session.wallet) return NextResponse.json({ error: "Recovery code does not match this guest account" }, { status: 403 });
  return NextResponse.json(await issueConversionChallenge(session.wallet, body.wallet));
}
