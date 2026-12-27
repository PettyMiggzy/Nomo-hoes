import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { claimToolPoll, failAndRefundToolJob, finishToolJob, getToolJob, releaseToolPoll } from "@/lib/creatorTools";
import { consumeGuestRateLimit } from "@/lib/guestAuth";
import { putPrivateObject } from "@/lib/objectStorage";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || session.owner) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid job." }, { status: 400 });
  const job = await getToolJob(id);
  if (!job || job.kind !== "video" || job.wallet !== session.wallet) return NextResponse.json({ error: "Job not found." }, { status: 404 });
  const result = (status: string, error?: string) => NextResponse.json({ id, status, error, mediaUrl: status === "ready" ? `/api/creator-tools/media/${id}` : undefined });
  if (job.status !== "processing" || !job.queueId) return result(job.status, job.error ?? undefined);
  if (!(await consumeGuestRateLimit("creator-video-poll", session.wallet, 15, 1))) return NextResponse.json({ error: "Check again shortly." }, { status: 429 });
  if (!(await claimToolPoll(id))) return result("processing");
  try {
    const response = await fetch("https://api.venice.ai/api/v1/video/retrieve", {
      method: "POST", headers: { Authorization: `Bearer ${process.env.VENICE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "minimax-h3-max-text-to-video", queue_id: job.queueId }),
      signal: AbortSignal.timeout(45_000), cache: "no-store",
    });
    if (response.ok && (response.headers.get("content-type") ?? "").startsWith("video/")) {
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length < 16 || bytes.toString("ascii", 4, 8) !== "ftyp" || bytes.length > 100 * 1024 * 1024) throw new Error("Invalid MP4 response");
      const key = `creator-tools/${id}.mp4`;
      await putPrivateObject(key, bytes, "video/mp4");
      await finishToolJob(id, key);
      return result("ready");
    }
    const data = (await response.json().catch(() => ({}))) as { status?: string; credits_refunded?: boolean; error?: string };
    if (response.ok && data.status === "PROCESSING") {
      await releaseToolPoll(id);
      return result("processing");
    }
    const terminal = [400, 404, 422, 500].includes(response.status) || "credits_refunded" in data;
    if (terminal) {
      await failAndRefundToolJob(id, "Video generation failed. Credits were returned.");
      return result("failed", "Video generation failed. Credits were returned.");
    }
    await releaseToolPoll(id);
    return result("processing");
  } catch (error) {
    console.error("Creator video retrieval failed", error);
    await releaseToolPoll(id);
    return result("processing");
  }
}
