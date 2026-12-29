import { NextResponse } from "next/server";
import { resolveGirl } from "@/data/girls";
import { getSession } from "@/lib/auth";
import { creditBalance } from "@/lib/credits";
import { chargeImageJob, finishImageJob, refundImageJob } from "@/lib/imageJobs";
import { veniceGenerateImage, IMAGE_COST_USD } from "@/lib/venice";
import { PRICING } from "@/lib/pricing";
import { logUsage } from "@/lib/usage";
import { creatorPromptError } from "@/lib/creatorSafety";
import { consumeGuestRateLimit, requestClientIp } from "@/lib/guestAuth";

export const runtime = "nodejs";
export const maxDuration = 60;

const CREDITS_PER_IMAGE = PRICING.creditsPerImage;
const MAX_SCENE_LEN = 800;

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

  const girl = body.girlId ? await resolveGirl(body.girlId) : undefined;
  if (!girl || !body.scene) {
    return NextResponse.json({ error: "Missing girlId or scene" }, { status: 400 });
  }
  if (typeof body.scene !== "string" || body.scene.length > MAX_SCENE_LEN) {
    return NextResponse.json({ error: `Scene must be ${MAX_SCENE_LEN} characters or fewer.` }, { status: 400 });
  }
  const safetyError = creatorPromptError(body.scene);
  if (safetyError) return NextResponse.json({ error: safetyError }, { status: 400 });
  if (!process.env.VENICE_API_KEY) return NextResponse.json({ error: "Image generation is unavailable right now." }, { status: 503 });
  if (!(await consumeGuestRateLimit("image-generation", session.wallet, 30, 60)) ||
      !(await consumeGuestRateLimit("image-generation-ip", requestClientIp(request), 60, 60))) {
    return NextResponse.json({ error: "Too many image requests. Try again later." }, { status: 429 });
  }

  // Charge up front so concurrent requests can't overspend; refund on failure.
  let jobId: string | null = null;
  if (!session.owner) {
    jobId = await chargeImageJob(session.wallet, girl.id, CREDITS_PER_IMAGE);
    if (!jobId) {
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
  const prompt = `photorealistic, ${scene}, ${girl.scenePrompt}, mature adult woman proportions, explicit, nsfw, highly detailed, natural skin texture, soft lighting`;

  try {
    const image = await veniceGenerateImage(prompt, girl.seed + variant);
    await logUsage(session.wallet, "image", !session.owner, IMAGE_COST_USD);
    if (jobId) await finishImageJob(jobId);
    return new NextResponse(new Blob([Uint8Array.from(image)]), {
      headers: { "Content-Type": "image/webp" },
    });
  } catch (e) {
    console.error("Venice image error", e);
    if (jobId) await refundImageJob(jobId);
    return NextResponse.json({ error: "Image generation failed" }, { status: 502 });
  }
}
