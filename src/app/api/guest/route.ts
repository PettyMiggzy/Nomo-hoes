import { NextResponse } from "next/server";
import { getSession, SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/auth";
import { createGuestAccount, requestClientIp } from "@/lib/guestAuth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const current = await getSession();
  if (current) return NextResponse.json({ error: "Already signed in" }, { status: 409 });
  try {
    const created = await createGuestAccount(requestClientIp(request));
    if (!created) return NextResponse.json({ error: "Too many guest accounts created. Try again later." }, { status: 429 });
    const response = NextResponse.json({ wallet: created.wallet, recoveryCode: created.recoveryCode });
    response.cookies.set(SESSION_COOKIE, signSession(created.wallet), sessionCookieOptions);
    return response;
  } catch (error) {
    console.error("Guest account creation failed", error);
    return NextResponse.json({ error: "Guest accounts are unavailable right now." }, { status: 503 });
  }
}
