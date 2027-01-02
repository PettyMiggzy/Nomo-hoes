import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getToolJob, reconcileStaleToolJobs } from "@/lib/creatorTools";
import { consumeGuestRateLimit } from "@/lib/guestAuth";
import { pollVideoJob } from "@/lib/videoJobPoll";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || session.owner) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid job." }, { status: 400 });
  await reconcileStaleToolJobs(session.wallet);
  const job = await getToolJob(id);
  if (!job || job.kind !== "video" || job.wallet !== session.wallet) return NextResponse.json({ error: "Job not found." }, { status: 404 });
  const result = (status: string, error?: string) => NextResponse.json({ id, status, error, mediaUrl: status === "ready" ? `/api/creator-tools/media/${id}` : undefined });
  if (job.status !== "processing" || !job.queueId) return result(job.status, job.error ?? undefined);
  if (!(await consumeGuestRateLimit("creator-video-poll", session.wallet, 15, 1))) return NextResponse.json({ error: "Check again shortly." }, { status: 429 });
  const updated = await pollVideoJob(id);
  return result(updated?.status ?? "processing", updated?.error ?? undefined);
}
