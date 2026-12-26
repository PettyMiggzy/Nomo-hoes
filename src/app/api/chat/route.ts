import { NextResponse } from "next/server";
import { getGnome } from "@/data/gnomes";
import { clubPersona } from "@/data/hohoho";
import { getSession } from "@/lib/auth";
import {
  canSendMessage,
  recordMessage,
  usageStats,
  consumeGuestMessage,
  refundGuestMessage,
  debitCredits,
} from "@/lib/credits";
import { veniceChat, veniceGenerateImage } from "@/lib/venice";
import { PRICING } from "@/lib/pricing";
import { logUsage } from "@/lib/usage";

export const runtime = "nodejs";

const MAX_HISTORY = 40;
const MAX_MESSAGE_LEN = 500;

type ChatMessage = { role: "user" | "assistant"; content: string };

// The last x-forwarded-for entry is the one our own proxy added.
function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",").pop()?.trim() || "unknown";
}

// Does this turn want a picture? Explicit asks, or club turns once he has paid.
function wantsPicture(userText: string, venue: string | undefined, paid: boolean): boolean {
  const t = userText.toLowerCase();
  const asked =
    /\b(pic|pics|picture|photo|selfie|image|show me|send me|let me see)\b/.test(t) ||
    /\b(nude|naked|nudes|tits|body|undress|strip)\b/.test(t);
  if (asked) return true;
  // In the club, a paid turn now and then gets a pic unprompted to keep him hooked.
  return venue === "ho-ho-ho" && paid && Math.random() < 0.34;
}

async function tryImage(gnomeId: string): Promise<string | null> {
  const gnome = getGnome(gnomeId);
  if (!gnome) return null;
  try {
    const buf = await veniceGenerateImage(gnome.scenePrompt, Math.floor(Math.random() * 1e9));
    if (!buf) return null;
    return `data:image/jpeg;base64,${Buffer.from(buf).toString("base64")}`;
  } catch (e) {
    console.error("Venice image error", e);
    return null;
  }
}

export async function POST(request: Request) {
  const session = await getSession();

  let body: { gnomeId?: string; messages?: ChatMessage[]; venue?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const gnome = body.gnomeId ? getGnome(body.gnomeId) : undefined;
  if (!gnome) {
    return NextResponse.json({ error: "Unknown gnome" }, { status: 400 });
  }

  // The Ho Ho Ho page promises its hostesses never hide being an AI.
  const persona = body.venue === "ho-ho-ho" ? clubPersona(gnome) : gnome.persona;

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

  if (!session) {
    const ip = clientIp(request);
    const remaining = await consumeGuestMessage(ip);
    if (remaining < 0) {
      return NextResponse.json({ error: "guest_limit" }, { status: 403 });
    }
    try {
      const { reply, costUsd } = await veniceChat(persona, trimmed);
      await logUsage(null, "chat", false, costUsd);
      // Guests get one teaser pic to bait sign-up; no wallet to charge.
      const image = wantsPicture(lastUser, body.venue, true) ? await tryImage(gnome.id) : null;
      return NextResponse.json({ reply, image, guestRemaining: remaining });
    } catch (e) {
      console.error("Venice chat error", e);
      await refundGuestMessage(ip);
      return NextResponse.json({ reply: `${gnome.name} got distracted. Try again in a sec.` });
    }
  }

  let wasFree = true;
  if (!session.owner) {
    const gate = await canSendMessage(session.wallet);
    if (!gate.ok) {
      return NextResponse.json(
        {
          error: "insufficient_credits",
          details: gate.reason,
          stats: await usageStats(session.wallet),
        },
        { status: 403 },
      );
    }
    wasFree = (await usageStats(session.wallet)).freeMessagesRemaining > 0;
  }

  let reply: string, costUsd: number;
  try {
    ({ reply, costUsd } = await veniceChat(persona, trimmed));
  } catch (e) {
    console.error("Venice chat error", e);
    return NextResponse.json({ reply: `${gnome.name} got distracted. Try again in a sec.` });
  }

  await logUsage(session.wallet, "chat", !wasFree && !session.owner, costUsd);

  if (session.owner) return NextResponse.json({ reply });

  await recordMessage(session.wallet, gnome.id);

  // Paid, non-guest and turned on by this turn: sell a pic, charging an image credit.
  let image: string | null = null;
  if (wantsPicture(lastUser, body.venue, !wasFree)) {
    if (await debitCredits(session.wallet, PRICING.creditsPerImage, `image:${gnome.id}`)) {
      image = await tryImage(gnome.id);
    }
  }

  return NextResponse.json({ reply, image, stats: await usageStats(session.wallet) });
}