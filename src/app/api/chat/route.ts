import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { AI_HONESTY, resolveGirl } from "@/data/girls";
import { getSession } from "@/lib/auth";
import {
  chatFreeLimit,
  reserveChatMessage,
  chatMessageInFlight,
  refundChatMessage,
  completeChatMessage,
  usageStats,
  consumeGuestMessage,
  refundGuestMessage,
} from "@/lib/credits";
import { veniceChat, veniceGenerateImage, IMAGE_COST_USD } from "@/lib/venice";
import { PRICING, fmt } from "@/lib/pricing";
import { logUsage } from "@/lib/usage";
import { signVoiceReply } from "@/lib/voice";
import { consumeGuestRateLimit } from "@/lib/guestAuth";
import { chargeImageJob, finishImageJob, refundImageJob } from "@/lib/imageJobs";

export const runtime = "nodejs";

const MAX_HISTORY = 40;
const MAX_MESSAGE_LEN = 500;

type ChatMessage = { role: "user" | "assistant"; content: string };

function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",").pop()?.trim() || "unknown";
}

// Pictures cost credits, so only a message that plainly asks for one counts.
function wantsPicture(userText: string): boolean {
  const t = userText.toLowerCase().replace(/’/g, "'");
  if (/\b(don't|dont|do not|no|not|stop|without|my|send you|show you)\b/.test(t)) return false;
  const picture = "(pics?|pictures?|photos?|selfies?|nudes?)";
  return (
    new RegExp(`^\\W*${picture}\\b.{0,20}$`).test(t) ||
    new RegExp(`\\b(send|show|share|take|snap|give|gimme|want|see|get)\\b.*\\b${picture}\\b`).test(t)
  );
}

async function tryImage(girlId: string): Promise<string | null> {
  const girl = await resolveGirl(girlId);
  if (!girl) return null;
  try {
    const prompt = `masterpiece, highly detailed, ${girl.scenePrompt}, mature adult woman, explicit, NSFW, soft lighting, fantasy illustration`;
    const buf = await veniceGenerateImage(prompt, Math.floor(Math.random() * 1e9));
    return `data:image/webp;base64,${Buffer.from(buf).toString("base64")}`;
  } catch (e) {
    console.error("Venice image error", e);
    return null;
  }
}

export async function POST(request: Request) {
  const session = await getSession();

  let body: { girlId?: string; messages?: ChatMessage[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const girl = body.girlId ? await resolveGirl(body.girlId) : undefined;
  if (!girl) {
    return NextResponse.json({ error: "Unknown girl" }, { status: 400 });
  }

  const persona = `${girl.persona} ${AI_HONESTY}`;

  const trimmed = (Array.isArray(body.messages) ? body.messages : [])
    .filter(
      (m): m is ChatMessage =>
        !!m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string",
    )
    .slice(-MAX_HISTORY)
    .map((m) => ({ ...m, content: m.content.slice(0, MAX_MESSAGE_LEN) }));

  if (trimmed.length === 0) {
    return NextResponse.json({ error: "No message provided" }, { status: 400 });
  }

  const lastUser = [...trimmed].reverse().find((m) => m.role === "user")?.content ?? "";
  const imageRequest = wantsPicture(lastUser);

  if (!session) {
    const ip = clientIp(request);
    if (!(await consumeGuestRateLimit("free-chat", ip, 12, 1))) return NextResponse.json({ error: "Too many messages. Try again shortly." }, { status: 429 });
    const remaining = await consumeGuestMessage(ip);
    if (remaining < 0) {
      return NextResponse.json({ error: "guest_limit" }, { status: 403 });
    }
    try {
      const { reply: generatedReply, costUsd } = await veniceChat(
        `${persona} The guest has five free chat messages per rolling 24 hours; don't imply that chatting is free after those are used. They need an account with credits to continue or request a private image.`,
        trimmed,
      );
      let reply = generatedReply;
      await logUsage(null, "chat", false, costUsd);
      const image = null;
      if (imageRequest) reply += `\n\nPrivate images cost ${fmt(PRICING.creditsPerImage)} credits. Sign in and add credits to request one.`;
      return NextResponse.json({ reply, image, guestRemaining: remaining, voiceSignature: imageRequest ? undefined : signVoiceReply(girl.id, reply) });
    } catch (e) {
      console.error("Venice chat error", e);
      await refundGuestMessage(ip);
      return NextResponse.json({ reply: `${girl.name} got distracted. Try again in a sec.` });
    }
  }

  let wasFree = true;
  const reservationId = randomUUID();
  if (!session.owner) {
    const before = await usageStats(session.wallet);
    wasFree = before.freeMessagesRemaining > 0;
    if (wasFree && !(await consumeGuestRateLimit("free-chat", clientIp(request), 12, 1))) {
      return NextResponse.json({ error: "Too many free messages. Try again shortly." }, { status: 429 });
    }
    if (!(await reserveChatMessage(session.wallet, girl.id, await chatFreeLimit(session.wallet), reservationId))) {
      if (await chatMessageInFlight(session.wallet)) {
        return NextResponse.json({ error: "Your previous message is still processing. Try again shortly." }, { status: 409 });
      }
      return NextResponse.json(
        {
          error: "insufficient_credits",
          details: "Free messages used up. Add credits to continue.",
          stats: await usageStats(session.wallet),
        },
        { status: 403 },
      );
    }
  }

  let reply: string, costUsd: number;
  try {
    const billingGuidance = session.owner
      ? "The current user is the site owner and is not charged."
      : wasFree
        ? `This is one of the account's first five free messages in the rolling 24-hour window. Once those are used, each new chat message costs ${fmt(PRICING.creditsPerBatch)} credits. A private image costs ${fmt(PRICING.creditsPerImage)} credits. Mention an offer only when it fits naturally; never pressure the guest or obscure the price.`
        : `This chat message is charged at ${fmt(PRICING.creditsPerBatch)} credits. A private image costs ${fmt(PRICING.creditsPerImage)} credits. Keep any invitation to continue chatting or request an image playful and occasional; never pressure the guest or obscure the price.`;
    ({ reply, costUsd } = await veniceChat(`${persona} ${billingGuidance}`, trimmed));
  } catch (e) {
    console.error("Venice chat error", e);
    if (!session.owner) await refundChatMessage(reservationId);
    return NextResponse.json({ reply: `${girl.name} got distracted. Try again in a sec.` });
  }

  await logUsage(session.wallet, "chat", !wasFree && !session.owner, costUsd);

  if (session.owner) return NextResponse.json({ reply, voiceSignature: imageRequest ? undefined : signVoiceReply(girl.id, reply) });

  // Charge first so parallel messages can't overspend; refund if no picture came out.
  let image: string | null = null;
  if (imageRequest) {
    const price = PRICING.creditsPerImage;
    const imageJob = await chargeImageJob(session.wallet, girl.id, price);
    if (!imageJob) {
      reply += `\n\n*Private pics cost ${fmt(price)} in credits. Top up to get one.*`;
    } else if ((image = await tryImage(girl.id))) {
      await logUsage(session.wallet, "image", true, IMAGE_COST_USD);
      await finishImageJob(imageJob);
    } else {
      await refundImageJob(imageJob);
      reply += "\n\n*Her camera jammed, so you weren't charged for a pic.*";
    }
  }

  await completeChatMessage(reservationId);

  return NextResponse.json({ reply, image, stats: await usageStats(session.wallet), voiceSignature: imageRequest ? undefined : signVoiceReply(girl.id, reply) });
}
