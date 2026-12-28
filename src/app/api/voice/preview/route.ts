import { NextResponse } from "next/server";
import { getGirl } from "@/data/girls";
import { claimVoiceCache, finishVoiceCache, releaseVoiceCache, signVoiceReply } from "@/lib/voice";
import { voiceText } from "@/lib/voiceText";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  let body: { girlId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const girl = typeof body.girlId === "string" ? getGirl(body.girlId) : undefined;
  if (!girl) return NextResponse.json({ error: "Unknown character" }, { status: 404 });

  const text = girl.voicePreview;
  const signature = signVoiceReply(girl.id, `preview-v2:${text}`);
  const cached = await claimVoiceCache(signature, girl.id);
  if (cached.kind === "ready") return new Response(new Uint8Array(cached.audio), { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "public, max-age=604800, immutable", "X-Content-Type-Options": "nosniff" } });
  if (cached.kind === "pending") return NextResponse.json({ error: "Preview is preparing. Try again shortly." }, { status: 409 });

  const key = process.env.VENICE_API_KEY;
  if (!key) {
    await releaseVoiceCache(signature);
    return NextResponse.json({ error: "Voice preview is unavailable." }, { status: 503 });
  }
  try {
    const response = await fetch("https://api.venice.ai/api/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "tts-qwen3-0-6b", response_format: "mp3", input: voiceText(text), voice: girl.voiceId, speed: girl.voiceSpeed, prompt: girl.voiceProfile }),
      signal: AbortSignal.timeout(45_000),
      cache: "no-store",
    });
    if (!response.ok) {
      await releaseVoiceCache(signature);
      return NextResponse.json({ error: "Voice preview is unavailable." }, { status: 502 });
    }
    const audio = new Uint8Array(await response.arrayBuffer());
    if (!audio.length) {
      await releaseVoiceCache(signature);
      return NextResponse.json({ error: "Voice preview is unavailable." }, { status: 502 });
    }
    await finishVoiceCache(signature, audio);
    return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "public, max-age=604800, immutable", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    await releaseVoiceCache(signature);
    console.error("Venice voice preview failed", error);
    return NextResponse.json({ error: "Voice preview is unavailable." }, { status: 502 });
  }
}
