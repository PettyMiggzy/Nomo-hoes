import { NextResponse } from "next/server";
import { creatorPromptError } from "@/lib/creatorSafety";
import { creatorToolWallet } from "@/lib/creatorToolAuth";
import { creditBalance, debitCredits } from "@/lib/credits";
import { createToolJob, deleteToolJob, failAndRefundToolJob, markVideoQueued } from "@/lib/creatorTools";
import { objectStorageReady } from "@/lib/objectStorage";

export const runtime = "nodejs";
export const maxDuration = 60;
const VIDEO_PRICE = 5;
const VIDEO_MODEL = "minimax-h3-max-text-to-video";
const OPTIONS = { model: VIDEO_MODEL, duration: "5s", resolution: "768P", aspect_ratio: "16:9" };

export async function POST(request: Request) {
  const auth = await creatorToolWallet(request, "video");
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!objectStorageReady() || !process.env.VENICE_API_KEY) {
    return NextResponse.json({ error: "Video generation is unavailable right now." }, { status: 503 });
  }
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) {
    return NextResponse.json({ error: "Video accepts text prompts only." }, { status: 415 });
  }
  const body = (await request.json().catch(() => ({}))) as { prompt?: unknown; image?: unknown; image_url?: unknown; photo?: unknown };
  if (body.image !== undefined || body.image_url !== undefined || body.photo !== undefined) {
    return NextResponse.json({ error: "Photo uploads are not supported. Enter a text prompt." }, { status: 400 });
  }
  if (typeof body.prompt !== "string" || body.prompt.length > 1000) {
    return NextResponse.json({ error: "Enter a video prompt of up to 1,000 characters." }, { status: 400 });
  }
  const error = creatorPromptError(body.prompt);
  if (error) return NextResponse.json({ error }, { status: 400 });
  const headers = { Authorization: `Bearer ${process.env.VENICE_API_KEY}`, "Content-Type": "application/json" };
  let quote: number;
  try {
    const response = await fetch("https://api.venice.ai/api/v1/video/quote", {
      method: "POST", headers, body: JSON.stringify(OPTIONS), signal: AbortSignal.timeout(15_000), cache: "no-store",
    });
    if (!response.ok) throw new Error(`Venice quote ${response.status}`);
    quote = Number(((await response.json()) as { quote?: unknown }).quote);
    if (!Number.isFinite(quote) || quote <= 0) throw new Error("Invalid Venice quote");
  } catch (cause) {
    console.error("Creator video quote failed", cause);
    return NextResponse.json({ error: "Video pricing is unavailable. No credits were charged." }, { status: 503 });
  }
  if (VIDEO_PRICE < quote * 3) {
    return NextResponse.json({ error: "Video is temporarily unavailable because the provider cost rose. No credits were charged." }, { status: 503 });
  }
  const job = await createToolJob(auth.wallet, "video", body.prompt.trim(), VIDEO_PRICE);
  if (!(await debitCredits(auth.wallet, VIDEO_PRICE, `creator-video:${job.id}`))) {
    await deleteToolJob(job.id);
    return NextResponse.json({ error: "insufficient_credits", required: VIDEO_PRICE, available: await creditBalance(auth.wallet) }, { status: 402 });
  }
  try {
    const response = await fetch("https://api.venice.ai/api/v1/video/queue", {
      method: "POST", headers, body: JSON.stringify({ ...OPTIONS, prompt: `A scene involving fictional consenting adults only: ${body.prompt.trim()}` }),
      signal: AbortSignal.timeout(45_000), cache: "no-store",
    });
    if (!response.ok) throw new Error(`Venice queue ${response.status}`);
    const queued = (await response.json()) as { queue_id?: unknown };
    if (typeof queued.queue_id !== "string" || !queued.queue_id) throw new Error("Missing video queue ID");
    await markVideoQueued(job.id, queued.queue_id);
    return NextResponse.json({ id: job.id, status: "processing" });
  } catch (cause) {
    console.error("Creator video queue failed", cause);
    await failAndRefundToolJob(job.id, "Video generation failed. Credits were returned.");
    return NextResponse.json({ error: "Video generation failed. Credits were returned." }, { status: 502 });
  }
}
