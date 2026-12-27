import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getSession } from "@/lib/auth";
import { getGirl } from "@/data/girls";
import { getCreator, createPendingPost } from "@/lib/marketplace";
import { debitCredits, grantCredits, creditBalance } from "@/lib/credits";
import { veniceGenerateImage, IMAGE_COST_USD } from "@/lib/venice";
import { PRICING } from "@/lib/pricing";
import { logUsage } from "@/lib/usage";
import { makeTeaser } from "@/lib/teaser";
import { isCategory } from "@/lib/categories";
import { isGuestWallet, normalizeWallet } from "@/lib/address";
import { objectStorageReady, putPrivateObject } from "@/lib/objectStorage";
import { MARKETPLACE_ENABLED } from "@/lib/marketplaceAvailability";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_SCENE_LEN = 300;
const MAX_TITLE_LEN = 60;
const GENERATE_COST = PRICING.creditsPerImage;

// Body: { girlId, title, scene, priceNomo } -- generates one image (the
// creator pays the same per-image cost as any private generation), stores it
// privately in Blob storage, and submits it for owner review. Nothing here
// ever returns the blob URL publicly -- only /api/marketplace/posts/:id/image
// does, and only to a verified buyer, the creator, or the owner.
export async function POST(request: Request) {
  if (!MARKETPLACE_ENABLED) return NextResponse.json({ error: "Marketplace submissions are paused." }, { status: 503 });
  if (!process.env.OWNER_PASSWORD || process.env.OWNER_PASSWORD.length < 16) return NextResponse.json({ error: "Creator submissions are unavailable." }, { status: 503 });
  if (!objectStorageReady()) return NextResponse.json({ error: "Uploads are unavailable right now." }, { status: 503 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (session.owner) return NextResponse.json({ error: "Owner accounts can't sell content" }, { status: 400 });
  if (isGuestWallet(session.wallet)) return NextResponse.json({ error: "Guest accounts can't use creator features" }, { status: 403 });

  const creator = await getCreator(session.wallet);
  if (!creator) return NextResponse.json({ error: "Sign up as a creator first" }, { status: 400 });

  let body: { girlId?: string; title?: string; scene?: string; category?: string; priceNomo?: number };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const girl = body.girlId ? getGirl(body.girlId) : undefined;
  const title = body.title?.trim().slice(0, MAX_TITLE_LEN);
  const scene = body.scene?.trim().slice(0, MAX_SCENE_LEN);
  const price = Number(body.priceNomo);
  if (!girl || !title || !scene) {
    return NextResponse.json({ error: "Missing girlId, title, or scene" }, { status: 400 });
  }
  const category = body.category;
  if (!isCategory(category)) return NextResponse.json({ error: "Pick a category" }, { status: 400 });
  if (!Number.isFinite(price) || price < PRICING.creatorMinPrice) {
    return NextResponse.json({ error: `Price must be at least $${PRICING.creatorMinPrice}` }, { status: 400 });
  }

  const paid = await debitCredits(session.wallet, GENERATE_COST, `creator-post:${girl.id}`);
  if (!paid) {
    return NextResponse.json(
      { error: "insufficient_credits", required: GENERATE_COST, available: await creditBalance(session.wallet) },
      { status: 403 },
    );
  }

  try {
    const prompt = `masterpiece, highly detailed, ${girl.scenePrompt}, mature adult woman proportions, ${scene}, explicit, nsfw, soft lighting, fantasy illustration`;
    const image = await veniceGenerateImage(prompt, girl.seed + Math.floor(Math.random() * 100000));
    await logUsage(session.wallet, "image", true, IMAGE_COST_USD);

    const key = `creator-posts/${normalizeWallet(session.wallet)}-${randomUUID()}.webp`;
    const teaserId = randomUUID();
    await putPrivateObject(key, Buffer.from(image), "image/webp");
    await putPrivateObject(`creator-teasers/${teaserId}.jpg`, await makeTeaser(image), "image/jpeg");
    const post = await createPendingPost(session.wallet, girl.id, title, category, scene, `neon:${key}`, `/api/storage/teaser/creator/${teaserId}`, price);
    return NextResponse.json({ post: { ...post, imageUrl: undefined } });
  } catch (e) {
    console.error("creator post generation error", e);
    await grantCredits(session.wallet, GENERATE_COST, `refund:creator-post:${girl.id}`);
    return NextResponse.json({ error: "Image generation failed" }, { status: 502 });
  }
}
