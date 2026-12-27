import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { getSession } from "@/lib/auth";
import { getGirl } from "@/data/girls";
import { getCreator, createPendingPost } from "@/lib/marketplace";
import { debitCredits, grantCredits, creditBalance } from "@/lib/credits";
import { veniceGenerateImage, IMAGE_COST_USD } from "@/lib/venice";
import { PRICING } from "@/lib/pricing";
import { logUsage } from "@/lib/usage";
import { makeTeaser } from "@/lib/teaser";
import { isCategory } from "@/lib/categories";
import { isGuestWallet } from "@/lib/address";
import { isApprovedCreator } from "@/lib/creatorPhase2";
import { storeAsset } from "@/lib/creatorPhase2";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_SCENE_LEN = 300;
const MAX_TITLE_LEN = 60;
const GENERATE_COST = PRICING.creditsPerImage;

// Body: { girlId, title, scene, priceNomo } -- generates one image (the
// creator pays the same per-image cost as any private generation), stores it
// in private database media, and submits it for owner review. Only the teaser
// is public -- /api/marketplace/posts/:id/file checks buyer authorization.
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (session.owner) return NextResponse.json({ error: "Owner accounts can't sell content" }, { status: 400 });
  if (isGuestWallet(session.wallet)) return NextResponse.json({ error: "Guest accounts can't use creator features" }, { status: 403 });

  const creator = await getCreator(session.wallet);
  if (!creator || !(await isApprovedCreator(session.wallet))) return NextResponse.json({ error: "Creator verification and approval required" }, { status: 403 });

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

    const assetId = await storeAsset(session.wallet, "image/webp", image);

    const teaser = await put(`creator-teasers/${girl.id}.jpg`, await makeTeaser(image), {
      access: "public",
      addRandomSuffix: true,
      contentType: "image/jpeg",
    });

    const post = await createPendingPost(session.wallet, girl.id, title, category, scene, `private:${assetId}`, teaser.url, price, assetId);
    return NextResponse.json({ post: { ...post, imageUrl: undefined } });
  } catch (e) {
    console.error("creator post generation error", e);
    await grantCredits(session.wallet, GENERATE_COST, `refund:creator-post:${girl.id}`);
    return NextResponse.json({ error: "Image generation failed" }, { status: 502 });
  }
}
