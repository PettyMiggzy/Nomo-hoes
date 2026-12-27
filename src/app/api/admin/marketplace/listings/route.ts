import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listings, marketplaceTotals, recentMarketplaceAudit, recentMarketplaceTransactions, reviewListing } from "@/lib/creatorPhase2";

export const runtime = "nodejs";
export async function GET() {
  if (!(await getSession())?.owner) return NextResponse.json({ error: "Owner only" }, { status: 403 });
  const [pending, live, totals, transactions, audit] = await Promise.all([listings("pending"), listings("live"), marketplaceTotals(), recentMarketplaceTransactions(), recentMarketplaceAudit()]);
  return NextResponse.json({ pending, live, totals, transactions, audit });
}
export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.owner) return NextResponse.json({ error: "Owner only" }, { status: 403 });
  const body = await request.json().catch(() => null) as { id?: number; action?: "approve" | "reject" | "remove" | "feature" } | null;
  if (!Number.isSafeInteger(body?.id) || !body?.action || !["approve", "reject", "remove", "feature"].includes(body.action)) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }
  return (await reviewListing(body.id!, body.action, session.wallet)) ? NextResponse.json({ success: true }) :
    NextResponse.json({ error: "Listing not found or already reviewed" }, { status: 409 });
}
