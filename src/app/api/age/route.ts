import { NextResponse } from "next/server";
import { ageAttested } from "@/lib/ageVerification";
import { AGE_COOKIE, ageCookieOptions, signAgeAttestation } from "@/lib/ageToken";
import { consumeGuestRateLimit, requestClientIp } from "@/lib/guestAuth";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ verified: await ageAttested() });
}

export async function POST(request: Request) {
  if (!(await consumeGuestRateLimit("age-attest", requestClientIp(request), 12, 60))) {
    return NextResponse.json({ error: "Try again later." }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as { adult?: unknown } | null;
  if (body?.adult !== true) return NextResponse.json({ error: "18+ confirmation is required." }, { status: 400 });
  const response = NextResponse.json({ verified: true });
  response.cookies.set(AGE_COOKIE, signAgeAttestation(), ageCookieOptions);
  return response;
}
