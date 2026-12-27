import { NextResponse } from "next/server";
import sharp from "sharp";
import { getSession } from "@/lib/auth";
import { isCategory } from "@/lib/categories";
import { isGuestWallet } from "@/lib/address";
import { createListing, creatorProfile, listings, purchased, storeAsset, updateListing } from "@/lib/creatorPhase2";
import { makeTeaser } from "@/lib/teaser";
import { getGirl } from "@/data/girls";
import { adultAttested } from "@/lib/ageServer";
import { mp4DurationSeconds } from "@/lib/mediaValidation";

export const runtime = "nodejs";
const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_CLIP = 20 * 1024 * 1024;

export async function GET(request: Request) {
  if (!(await adultAttested())) return NextResponse.json({ error: "Confirm you are 18 or older" }, { status: 403 });
  const session = await getSession();
  const view = new URL(request.url).searchParams.get("view");
  if (view === "mine" && (!session || session.owner || isGuestWallet(session.wallet))) return NextResponse.json({ error: "Creator only" }, { status: 403 });
  if (view === "library" && !session) return NextResponse.json({ error: "Sign in" }, { status: 401 });
  const entries = await listings(view === "mine" ? "mine" : view === "library" ? "library" : "live", session?.owner ? "house" : session?.wallet);
  const mapped = await Promise.all(entries.map(async (entry) => ({
    ...entry,
    previewUrl: entry.previewId ? `/api/marketplace/media/${entry.previewId}` : null,
    unlocked: Boolean(session?.owner) || Boolean(session && entry.sellerWallet === session.wallet) ||
      Boolean(session && await purchased(entry.id, session.wallet)),
  })));
  return NextResponse.json({ listings: mapped });
}

export async function POST(request: Request) {
  if (!(await adultAttested())) return NextResponse.json({ error: "Adults only" }, { status: 403 });
  if (Number(request.headers.get("content-length")) > 25 * 1024 * 1024) return NextResponse.json({ error: "Upload exceeds 25 MB" }, { status: 413 });
  const session = await getSession();
  if (!session || (!session.owner && isGuestWallet(session.wallet))) return NextResponse.json({ error: "Verified creator required" }, { status: 403 });
  const wallet = session.owner ? "house" : session.wallet;
  if (!session.owner && (await creatorProfile(wallet))?.verificationStatus !== "approved") {
    return NextResponse.json({ error: "Creator approval required" }, { status: 403 });
  }
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Invalid form" }, { status: 400 });
  const kind = String(form.get("kind"));
  const title = String(form.get("title") ?? "").trim();
  const description = String(form.get("description") ?? "").trim();
  const category = String(form.get("category") ?? "");
  const price = Number(form.get("priceCredits"));
  const bundleIds = String(form.get("bundleIds") ?? "").split(",").filter(Boolean).map(Number);
  const girlId = String(form.get("girlId") ?? "") || null;
  if (!["photo", "clip", "bundle"].includes(kind) || !title || title.length > 80 || description.length > 1000 ||
      !isCategory(category) || !Number.isFinite(price) || price < 0.5 || price > 10000 || Math.abs(Math.round(price * 100) - price * 100) > 1e-8 ||
      (kind === "bundle" && (bundleIds.length < 2 || bundleIds.length > 10 || new Set(bundleIds).size !== bundleIds.length || bundleIds.some((n) => !Number.isSafeInteger(n))))) {
    return NextResponse.json({ error: "Check title, category, price and bundle items" }, { status: 400 });
  }
  if (girlId && (!session.owner || !getGirl(girlId))) return NextResponse.json({ error: "Unknown official model" }, { status: 400 });
  if (session.owner && !girlId) return NextResponse.json({ error: "Choose an official model" }, { status: 400 });
  if (form.get("ownership") !== "true" || form.get("consent") !== "true") {
    return NextResponse.json({ error: "Confirm ownership and consent" }, { status: 400 });
  }
  let assetId: number | null = null;
  let previewId: number | null = null;
  if (kind !== "bundle") {
    const media = form.get("media");
    if (!(media instanceof File) || media.size < 100 || media.size > (kind === "photo" ? MAX_IMAGE : MAX_CLIP)) {
      return NextResponse.json({ error: `Media limit: ${kind === "photo" ? "5 MB" : "20 MB"}` }, { status: 400 });
    }
    const bytes = Buffer.from(await media.arrayBuffer());
    try {
      if (kind === "photo") {
        const meta = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
        if (!["png", "jpeg", "webp"].includes(meta.format ?? "")) throw new Error("type");
        const image = await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().resize(2000, 2000, { fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
        assetId = await storeAsset(wallet, "image/webp", image);
        previewId = await storeAsset(wallet, "image/jpeg", await makeTeaser(image));
      } else {
        const duration = mp4DurationSeconds(bytes);
        if (duration === null || duration <= 0 || duration > 30) throw new Error("duration");
        const preview = form.get("preview");
        if (!(preview instanceof File) || preview.size > MAX_IMAGE) throw new Error("preview");
        const previewBytes = Buffer.from(await preview.arrayBuffer());
        const meta = await sharp(previewBytes).metadata();
        if (!["png", "jpeg", "webp"].includes(meta.format ?? "")) throw new Error("preview");
        assetId = await storeAsset(wallet, "video/mp4", bytes);
        previewId = await storeAsset(wallet, "image/jpeg", await makeTeaser(previewBytes));
      }
    } catch {
      return NextResponse.json({ error: "Use PNG/JPG/WebP or H.264 MP4 up to 30 seconds with an image preview" }, { status: 400 });
    }
  }
  const entry = await createListing(wallet, {
    title, description, category, kind: kind as "photo" | "clip" | "bundle", priceCredits: price,
    assetId, previewId, bundleIds: kind === "bundle" ? bundleIds : [], girlId,
  });
  return entry ? NextResponse.json({ listing: entry }) : NextResponse.json({ error: "Bundle items must be published listings you own" }, { status: 400 });
}

export async function PATCH(request: Request) {
  const session = await getSession();
  if (!session || (!session.owner && (isGuestWallet(session.wallet) || (await creatorProfile(session.wallet))?.verificationStatus !== "approved"))) {
    return NextResponse.json({ error: "Verified creator required" }, { status: 403 });
  }
  const body = await request.json().catch(() => null) as {
    id?: number; title?: string; description?: string; category?: string; priceCredits?: number; published?: boolean;
  } | null;
  if (!body || !Number.isSafeInteger(body.id) || (body.title !== undefined && (!body.title.trim() || body.title.length > 80)) ||
      (body.description !== undefined && body.description.length > 1000) ||
      (body.category !== undefined && !isCategory(body.category)) ||
      (body.priceCredits !== undefined && (!Number.isFinite(body.priceCredits) || body.priceCredits < 0.5 || Math.abs(Math.round(body.priceCredits * 100) - body.priceCredits * 100) > 1e-8)) ||
      (body.published !== undefined && typeof body.published !== "boolean")) {
    return NextResponse.json({ error: "Invalid listing update" }, { status: 400 });
  }
  const updated = await updateListing(body.id!, session.owner ? "house" : session.wallet, body);
  return updated ? NextResponse.json({ listing: updated }) : NextResponse.json({ error: "Listing not found" }, { status: 404 });
}
