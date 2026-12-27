import { NextResponse } from "next/server";
import { getSession, SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/auth";
import { recoverGuestAccount, requestClientIp } from "@/lib/guestAuth";
import { cookies } from "next/headers";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if ((await cookies()).get("hoez_age_18")?.value !== "yes") {
    return NextResponse.json({ error: "Confirm that you are 18 or older before continuing" }, { status: 403 });
  }
  const current = await getSession();
  if (current) return NextResponse.json({ error: "Already signed in" }, { status: 409 });
  let body: { recoveryCode?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (typeof body.recoveryCode !== "string") return NextResponse.json({ error: "Enter your recovery code." }, { status: 400 });
  try {
    const result = await recoverGuestAccount(requestClientIp(request), body.recoveryCode.trim());
    if (result.limited) return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
    if (!result.wallet) return NextResponse.json({ error: "That recovery code was not found." }, { status: 401 });
    const response = NextResponse.json({ wallet: result.wallet });
    response.cookies.set(SESSION_COOKIE, signSession(result.wallet), sessionCookieOptions);
    return response;
  } catch (error) {
    console.error("Guest account recovery failed", error);
    return NextResponse.json({ error: "Guest sign-in is unavailable right now." }, { status: 503 });
  }
}
