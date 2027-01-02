import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isGuestWallet } from "@/lib/address";
import { listToolJobs } from "@/lib/creatorTools";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  if (!session || session.owner || isGuestWallet(session.wallet)) return NextResponse.json({ error: "Creator sign-in required." }, { status: 401 });
  const jobs = await listToolJobs(session.wallet);
  return NextResponse.json({ jobs: jobs.map((job) => ({
    id: job.id, kind: job.kind, status: job.status, prompt: job.prompt,
    voiceId: job.voiceId, error: job.error, approved: job.approved, createdAt: job.createdAt,
  })) });
}
