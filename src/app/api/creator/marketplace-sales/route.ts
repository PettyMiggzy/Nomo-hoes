import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isApprovedCreator, salesFor } from "@/lib/creatorPhase2";

export const runtime = "nodejs";
export async function GET() {
  const session = await getSession();
  if (!session || session.owner || !(await isApprovedCreator(session.wallet))) return NextResponse.json({ error: "Creator approval required" }, { status: 403 });
  return NextResponse.json({ sales: await salesFor(session.wallet) });
}
