import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { reconcileGuestPayments } from "@/lib/guestOrders";
import { queuedVideoJobIds, reconcileStaleToolJobs } from "@/lib/creatorTools";
import { pollVideoJob } from "@/lib/videoJobPoll";
import { reconcileStaleImageJobs } from "@/lib/imageJobs";
import { reconcileStaleChatMessages } from "@/lib/credits";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const secret = process.env.SECURITY_RECONCILE_SECRET;
  if (!secret || secret.length < 32) return NextResponse.json({ error: "Reconciliation unavailable" }, { status: 503 });
  const supplied = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const a = Buffer.from(supplied);
  const b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    await reconcileGuestPayments();
    const refundedJobs = await reconcileStaleToolJobs();
    const refundedImages = await reconcileStaleImageJobs();
    const refundedChats = await reconcileStaleChatMessages();
    const queued = await queuedVideoJobIds(2);
    await Promise.all(queued.map((id) => pollVideoJob(id)));
    return NextResponse.json({ ok: true, refundedJobs, refundedImages, refundedChats, videoJobsChecked: queued.length });
  } catch (error) {
    console.error("Scheduled reconciliation failed", error);
    return NextResponse.json({ error: "Reconciliation failed" }, { status: 503 });
  }
}
