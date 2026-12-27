import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getSession } from "@/lib/auth";
import { getGirl } from "@/data/girls";
import { allItems, createItem, premiumRevenue, updateItem, type PremiumKind } from "@/lib/premium";
import { PRICING } from "@/lib/pricing";
import { isCategory } from "@/lib/categories";
import { objectStorageReady, putPrivateObject } from "@/lib/objectStorage";
import { MARKETPLACE_ENABLED } from "@/lib/marketplaceAvailability";

export const runtime = "nodejs";
export const maxDuration = 60;

const MEDIA_TYPES: Record<PremiumKind, string[]> = {
  photo: ["image/webp", "image/jpeg", "image/png"],
  clip: ["video/mp4", "video/webm"],
};

async function requireOwner() {
  const session = await getSession();
  return session?.owner ? session : null;
}

export async function GET() {
  if (!(await requireOwner())) return NextResponse.json({ error: "Owner only" }, { status: 403 });
  const [items, revenue] = await Promise.all([allItems(), premiumRevenue()]);
  return NextResponse.json({ items, revenue, defaults: { photo: PRICING.premiumPhotoPrice, clip: PRICING.premiumClipPrice } });
}

// multipart: girlId, kind (photo|clip), title, category, price (optional), media, teaser.
// The teaser is a pre-blurred still made before upload; it's the only thing
// non-buyers ever see.
export async function POST(request: Request) {
  if (!MARKETPLACE_ENABLED) return NextResponse.json({ error: "Marketplace uploads are paused." }, { status: 503 });
  if (!(await requireOwner())) return NextResponse.json({ error: "Owner only" }, { status: 403 });
  if (!objectStorageReady()) return NextResponse.json({ error: "Uploads are unavailable right now." }, { status: 503 });

  const form = await request.formData();
  const girl = getGirl(String(form.get("girlId") ?? ""));
  const kind = String(form.get("kind")) as PremiumKind;
  const title = String(form.get("title") ?? "").trim().slice(0, 80);
  const media = form.get("media");
  const teaser = form.get("teaser");
  if (!girl) return NextResponse.json({ error: "Unknown girl" }, { status: 400 });
  if (kind !== "photo" && kind !== "clip") return NextResponse.json({ error: "kind must be photo or clip" }, { status: 400 });
  if (!title) return NextResponse.json({ error: "Missing title" }, { status: 400 });
  const category = form.get("category");
  if (!isCategory(category)) return NextResponse.json({ error: "Unknown category" }, { status: 400 });
  if (!(media instanceof File) || !MEDIA_TYPES[kind].includes(media.type)) {
    return NextResponse.json({ error: `media must be one of ${MEDIA_TYPES[kind].join(", ")}` }, { status: 400 });
  }
  if (!(teaser instanceof File) || !MEDIA_TYPES.photo.includes(teaser.type)) {
    return NextResponse.json({ error: "teaser must be an image" }, { status: 400 });
  }
  const priceIn = Number(form.get("price"));
  const price = Number.isFinite(priceIn) && priceIn > 0 ? priceIn : kind === "photo" ? PRICING.premiumPhotoPrice : PRICING.premiumClipPrice;

  const ext = (f: File) => f.type.split("/")[1];
  const mediaKey = `premium/${girl.id}-${randomUUID()}.${ext(media)}`;
  const teaserId = randomUUID();
  const teaserKey = `premium-teasers/${teaserId}.${ext(teaser)}`;
  await Promise.all([
    putPrivateObject(mediaKey, Buffer.from(await media.arrayBuffer()), media.type),
    putPrivateObject(teaserKey, Buffer.from(await teaser.arrayBuffer()), teaser.type),
  ]);
  const item = await createItem(girl.id, kind, title, category, `neon:${mediaKey}`, `/api/storage/teaser/premium/${teaserId}.${ext(teaser)}`, price);
  return NextResponse.json({ item });
}

// Body: { id, priceNomo?, active?, category? }
export async function PATCH(request: Request) {
  if (!(await requireOwner())) return NextResponse.json({ error: "Owner only" }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as {
    id?: number;
    priceNomo?: number;
    active?: boolean;
    category?: string;
  };
  const id = Number(body.id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const priceNomo = body.priceNomo !== undefined && Number(body.priceNomo) > 0 ? Number(body.priceNomo) : undefined;
  const active = typeof body.active === "boolean" ? body.active : undefined;
  const category = isCategory(body.category) ? body.category : undefined;
  const ok = await updateItem(id, { priceNomo, active, category });
  return ok ? NextResponse.json({ success: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
