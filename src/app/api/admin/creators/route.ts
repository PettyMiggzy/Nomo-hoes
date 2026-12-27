import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { applications, featureCreator, reviewApplication, type VerificationStatus } from "@/lib/creatorPhase2";
import { isWalletAddress } from "@/lib/address";

export const runtime = "nodejs";

export async function GET() {
  if (!(await getSession())?.owner) return NextResponse.json({ error: "Owner only" }, { status: 403 });
  return NextResponse.json({ applications: await applications() });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.owner) return NextResponse.json({ error: "Owner only" }, { status: 403 });
  const body = await request.json().catch(() => null) as { wallet?: string; status?: VerificationStatus | "feature"; note?: string } | null;
  if (!body?.wallet || !isWalletAddress(body.wallet) || !body.status ||
      !["approved", "rejected", "suspended", "feature"].includes(body.status) || (body.note ?? "").length > 500) {
    return NextResponse.json({ error: "Invalid decision" }, { status: 400 });
  }
  const ok = body.status === "feature" ? await featureCreator(body.wallet, session.wallet) :
    await reviewApplication(body.wallet, body.status, body.note ?? "", session.wallet);
  return ok ? NextResponse.json({ success: true }) : NextResponse.json({ error: "Applicant not found" }, { status: 404 });
}
