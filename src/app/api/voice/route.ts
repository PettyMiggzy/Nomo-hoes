import { NextResponse } from "next/server";
import { getGirl } from "@/data/girls";
import { claimVoiceCache, finishVoiceCache, releaseVoiceCache, signVoiceReply, verifyVoiceReply } from "@/lib/voice";
import { voiceText } from "@/lib/voiceText";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  let body: { girlId?: unknown; text?: unknown; signature?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (typeof body.girlId !== "string" || typeof body.text !== "string" || typeof body.signature !== "string") {
    return NextResponse.json({ error: "Missing signed reply" }, { status: 400 });
  }
  const girl = getGirl(body.girlId);
  const text = body.text;
  if (!girl || !text || text.length > 4096 || !verifyVoiceReply(girl.id, text, body.signature)) {
    return NextResponse.json({ error: "This reply is not approved for voice." }, { status: 403 });
  }
  if (!voiceText(text)) return NextResponse.json({ error: "Nothing to speak in this reply." }, { status: 400 });
  const signature = signVoiceReply(girl.id, `speech-v3:${text}`);
  const cached = await claimVoiceCache(signature, girl.id);
  if (cached.kind === "ready") return new Response(new Uint8Array(cached.audio), { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
  if (cached.kind === "pending") return NextResponse.json({ error: "Audio is still being prepared. Tap play again in a moment." }, { status: 409 });

  const key = process.env.VENICE_API_KEY;
  if (!key) {
    await releaseVoiceCache(signature);
    return NextResponse.json({ error: "Voice is unavailable right now." }, { status: 503 });
  }
  try {
    const res = await fetch("https://api.venice.ai/api/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "tts-qwen3-0-6b", response_format: "mp3", input: voiceText(text), voice: girl.voiceId, speed: girl.voiceSpeed, prompt: girl.voiceProfile }),
      signal: AbortSignal.timeout(45_000),
      cache: "no-store",
    });
    if (!res.ok) {
      await releaseVoiceCache(signature);
      console.error("Venice speech request failed", res.status);
      return NextResponse.json({ error: "Voice is unavailable right now." }, { status: 502 });
    }
    const audio = new Uint8Array(await res.arrayBuffer());
    if (!audio.length) {
      await releaseVoiceCache(signature);
      return NextResponse.json({ error: "Voice is unavailable right now." }, { status: 502 });
    }
    await finishVoiceCache(signature, audio);
    return new Response(new Uint8Array(audio), { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    await releaseVoiceCache(signature);
    console.error("Venice speech request error", error);
    return NextResponse.json({ error: "Voice is unavailable right now." }, { status: 502 });
  }
}
