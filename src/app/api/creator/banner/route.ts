import { NextResponse } from "next/server";
import sharp from "sharp";
import { getSession } from "@/lib/auth";
import { isGuestWallet, normalizeWallet } from "@/lib/address";
import { creatorProfile, storeAsset, ensureCreatorMarketplace } from "@/lib/creatorPhase2";
import { neon } from "@neondatabase/serverless";

export const runtime = "nodejs";
export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.owner || isGuestWallet(session.wallet)) return NextResponse.json({ error: "Wallet required" }, { status: 401 });
  const creator = await creatorProfile(session.wallet);
  if (creator?.verificationStatus !== "approved") return NextResponse.json({ error: "Creator approval required" }, { status: 403 });
  const file = (await request.formData().catch(() => null))?.get("banner");
  if (!(file instanceof File) || file.size > 5 * 1024 * 1024 || file.size < 100) return NextResponse.json({ error: "Upload an image under 5 MB" }, { status: 400 });
  try {
    const original = Buffer.from(await file.arrayBuffer());
    const metadata = await sharp(original).metadata();
    if (!["png", "jpeg", "webp"].includes(metadata.format ?? "")) throw new Error("type");
    const resized = await sharp(original).rotate().resize(1600, 600, { fit: "cover", position: "north" }).webp({ quality: 82 }).toBuffer();
    const assetId = await storeAsset(session.wallet, "image/webp", resized);
    await ensureCreatorMarketplace();
    const sql = neon(process.env.DATABASE_URL!);
    await sql`UPDATE creators SET banner_id=${assetId} WHERE wallet=${normalizeWallet(session.wallet)}`;
    return NextResponse.json({ bannerUrl: `/api/marketplace/media/${assetId}` });
  } catch {
    return NextResponse.json({ error: "Could not read image" }, { status: 400 });
  }
}
