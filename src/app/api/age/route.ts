import { NextResponse } from "next/server";
import { cookies } from "next/headers";

const AGE_COOKIE = "hoez_age_18";
export async function GET() {
  return NextResponse.json({ verified: (await cookies()).get(AGE_COOKIE)?.value === "yes" });
}
export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { adult?: boolean } | null;
  if (body?.adult !== true) return NextResponse.json({ error: "Adults only" }, { status: 403 });
  const response = NextResponse.json({ verified: true });
  response.cookies.set(AGE_COOKIE, "yes", {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24,
  });
  return response;
}
