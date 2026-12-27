import { NextResponse } from "next/server";
import { GIRLS } from "@/data/girls";
import { creatorPromptError } from "@/lib/creatorSafety";
import { creatorToolWallet } from "@/lib/creatorToolAuth";
import { creditBalance, debitCredits } from "@/lib/credits";
import { createToolJob, deleteToolJob, failAndRefundToolJob, finishToolJob } from "@/lib/creatorTools";
import { objectStorageReady, putPrivateObject } from "@/lib/objectStorage";

export const runtime = "nodejs";
export const maxDuration = 60;
const PRICE = 0.5;
const VOICES = new Set(GIRLS.map((girl) => girl.voiceId));

export async function POST(request: Request) {
  const auth = await creatorToolWallet(request, "voice");
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!objectStorageReady() || !process.env.VENICE_API_KEY) {
    return NextResponse.json({ error: "Voice generation is unavailable right now." }, { status: 503 });
  }
  const body = (await request.json().catch(() => ({}))) as { text?: unknown; voiceId?: unknown };
  if (typeof body.text !== "string" || body.text.length > 500 || typeof body.voiceId !== "string" || !VOICES.has(body.voiceId)) {
    return NextResponse.json({ error: "Choose a preset voice and enter up to 500 characters." }, { status: 400 });
  }
  const error = creatorPromptError(body.text);
  if (error) return NextResponse.json({ error }, { status: 400 });
  const job = await createToolJob(auth.wallet, "voice", body.text.trim(), PRICE, body.voiceId);
  if (!(await debitCredits(auth.wallet, PRICE, `creator-voice:${job.id}`))) {
    await deleteToolJob(job.id);
    return NextResponse.json({ error: "insufficient_credits", required: PRICE, available: await creditBalance(auth.wallet) }, { status: 402 });
  }
  try {
    const response = await fetch("https://api.venice.ai/api/v1/audio/speech", {
      method: "POST", headers: { Authorization: `Bearer ${process.env.VENICE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "tts-kokoro", response_format: "mp3", input: body.text.trim(), voice: body.voiceId }),
      signal: AbortSignal.timeout(45_000), cache: "no-store",
    });
    if (!response.ok || !(response.headers.get("content-type") ?? "").includes("audio/")) throw new Error(`Venice voice ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length) throw new Error("Empty voice response");
    const key = `creator-tools/${job.id}.mp3`;
    await putPrivateObject(key, bytes, "audio/mpeg");
    await finishToolJob(job.id, key);
    return NextResponse.json({ id: job.id, status: "ready", mediaUrl: `/api/creator-tools/media/${job.id}` });
  } catch (cause) {
    console.error("Creator voice generation failed", cause);
    await failAndRefundToolJob(job.id, "Voice generation failed. Credits were returned.");
    return NextResponse.json({ error: "Voice generation failed. Credits were returned." }, { status: 502 });
  }
}
