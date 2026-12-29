import "server-only";
import { claimToolPoll, failAndRefundToolJob, finishToolJob, getToolJob, releaseToolPoll, type ToolJob } from "@/lib/creatorTools";
import { objectStorageReady, putPrivateObject } from "@/lib/objectStorage";

export async function pollVideoJob(id: string): Promise<ToolJob | null> {
  const job = await getToolJob(id);
  if (!job || job.kind !== "video" || job.status !== "processing" || !job.queueId) return job;
  if (!objectStorageReady() || !process.env.VENICE_API_KEY) {
    await failAndRefundToolJob(id, "Video service became unavailable. Credits were returned.");
    return getToolJob(id);
  }
  if (!(await claimToolPoll(id))) return job;
  try {
    const response = await fetch("https://api.venice.ai/api/v1/video/retrieve", {
      method: "POST", headers: { Authorization: `Bearer ${process.env.VENICE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: job.model ?? "minimax-h3-max-text-to-video", queue_id: job.queueId }),
      signal: AbortSignal.timeout(45_000), cache: "no-store",
    });
    if (response.ok && (response.headers.get("content-type") ?? "").startsWith("video/")) {
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length < 16 || bytes.toString("ascii", 4, 8) !== "ftyp" || bytes.length > 100 * 1024 * 1024) {
        throw new Error("Invalid MP4 response");
      }
      const key = `creator-tools/${id}.mp4`;
      await putPrivateObject(key, bytes, "video/mp4");
      await finishToolJob(id, key);
      return getToolJob(id);
    }
    const data = (await response.json().catch(() => ({}))) as { status?: string; credits_refunded?: boolean };
    if (response.ok && data.status === "PROCESSING") {
      await releaseToolPoll(id);
      return job;
    }
    if ([400, 404, 422, 500].includes(response.status) || "credits_refunded" in data) {
      await failAndRefundToolJob(id, "Video generation failed. Credits were returned.");
      return getToolJob(id);
    }
    await releaseToolPoll(id);
    return job;
  } catch (error) {
    console.error("Creator video retrieval failed", error);
    await releaseToolPoll(id);
    return job;
  }
}
