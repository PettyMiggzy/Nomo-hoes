import { NextResponse, type NextRequest } from "next/server";
import { AGE_COOKIE, validAgeAttestation } from "@/lib/ageToken";

export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path.startsWith("/api/age") || path.startsWith("/api/cron/") || path === "/api/rpc") return NextResponse.next();
  if (!validAgeAttestation(request.cookies.get(AGE_COOKIE)?.value)) {
    return NextResponse.json({ error: "Confirm you are 18+ before using this service." }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
