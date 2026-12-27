import { NextResponse } from "next/server";
import { getGirl } from "@/data/girls";
import { getSession } from "@/lib/auth";
import { debitCredits, grantCredits, creditBalance } from "@/lib/credits";
import { veniceGenerateImage, IMAGE_COST_USD } from "@/lib/venice";
import { PRICING } from "@/lib/pricing";
import { logUsage } from "@/lib/usage";
import { creatorPromptError } from "@/lib/creatorSafety";

export const runtime = "nodejs";
export const maxDuration = 60;

const CREDITS_PER_IMAGE = PRICING.creditsPerImage;
const MAX_SCENE_LEN = 300;

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  let body: { girlId?: string; scene?: string; variant?: number };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const girl = body.girlId ? getGirl(body.girlId) : undefined;
  if (!girl || !body.scene) {
    return NextResponse.json({ error: "Missing girlId or scene" }, { status: 400 });
  }
  if (typeof body.scene !== "string" || body.scene.length > MAX_SCENE_LEN) {
    return NextResponse.json({ error: `Scene must be ${MAX_SCENE_LEN} characters or fewer.` }, { status: 400 });
  }
  const safetyError = creatorPromptError(body.scene);
  if (safetyError) return NextResponse.json({ error: safetyError }, { status: 400 });

  // Charge up front so concurrent requests can't overspend; refund on failure.
  if (!session.owner) {
    const paid = await debitCredits(session.wallet, CREDITS_PER_IMAGE, `image:${girl.id}`);
    if (!paid) {
      return NextResponse.json(
        {
          error: "insufficient_credits",
          required: CREDITS_PER_IMAGE,
          available: await creditBalance(session.wallet),
        },
        { status: 403 },
      );
    }
  }

  const scene = body.scene.trim();
  const variant = Number.isFinite(body.variant) ? Number(body.variant) : 0;
  const prompt = `masterpiece, highly detailed, ${girl.scenePrompt}, mature adult woman proportions, ${scene}, explicit, nsfw, soft lighting, fantasy illustration`;

  try {
    const image = await veniceGenerateImage(prompt, girl.seed + variant);
    await logUsage(session.wallet, "image", !session.owner, IMAGE_COST_USD);
    return new NextResponse(new Blob([Uint8Array.from(image)]), {
      headers: { "Content-Type": "image/webp" },
    });
  } catch (e) {
    console.error("Venice image error", e);
    if (!session.owner) {
      await grantCredits(session.wallet, CREDITS_PER_IMAGE, `refund:image:${girl.id}`);
    }
    return NextResponse.json({ error: "Image generation failed" }, { status: 502 });
  }
}
