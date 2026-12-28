import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { reconcileGuestPayments } from "@/lib/guestOrders";
import { queuedVideoJobIds, reconcileStaleToolJobs } from "@/lib/creatorTools";
import { pollVideoJob } from "@/lib/videoJobPoll";
import { reconcileStaleImageJobs } from "@/lib/imageJobs";
import { reconcileStaleChatMessages } from "@/lib/credits";
import { runIndependentTasks } from "@/lib/reconcileTasks";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const secret = process.env.SECURITY_RECONCILE_SECRET;
  if (!secret || secret.length < 32) return NextResponse.json({ error: "Reconciliation unavailable" }, { status: 503 });
  const supplied = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const a = Buffer.from(supplied);
  const b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const recovery = await runIndependentTasks([
    { name: "payments", run: reconcileGuestPayments },
    { name: "toolRefunds", run: reconcileStaleToolJobs },
    { name: "imageRefunds", run: reconcileStaleImageJobs },
    { name: "chatRefunds", run: reconcileStaleChatMessages },
  ]);
  const videos = await runIndependentTasks([{ name: "videos", run: async () => {
    const queued = await queuedVideoJobIds(2);
    await Promise.all(queued.map((id) => pollVideoJob(id)));
    return queued.length;
  } }]);
  const failed = [...recovery.failed, ...videos.failed];
  if (failed.length) console.error("Scheduled reconciliation stages failed", failed);
  return NextResponse.json({ ok: failed.length === 0, ...recovery.results,
    videoJobsChecked: videos.results.videos ?? 0, failed }, { status: failed.length ? 503 : 200 });
}
