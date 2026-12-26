import { NextResponse } from "next/server";
import {
  verifyWalletSignature,
  tokenBalance,
  signSession,
  getSession,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/auth";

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

  const { address, signature, nonce } = body;
  if (!address || !signature || !nonce) {
    return NextResponse.json({ error: "Missing address, signature, or nonce" }, { status: 400 });
  }

  const addr = address as `0x${string}`;
  const validSig = await verifyWalletSignature(addr, signature as `0x${string}`, nonce);
  if (!validSig) {
    return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  }

  // Optional holding gate; 0 (the default) lets any wallet sign in without an RPC call.
  const minHold = Number(process.env.MIN_HO ?? 0);
  if (minHold > 0) {
    let balance: number;
    try {
      balance = await tokenBalance(addr);
    } catch (e) {
      console.error("tokenBalance error", e);
      return NextResponse.json({ error: "Could not read $HO balance" }, { status: 502 });
    }
    if (balance < minHold) {
      return NextResponse.json({ error: "Insufficient HO", balance, required: minHold }, { status: 403 });
    }
  }

  const res = NextResponse.json({ wallet: addr.toLowerCase() });
  res.cookies.set(SESSION_COOKIE, signSession(addr), sessionCookieOptions);
  return res;
}
