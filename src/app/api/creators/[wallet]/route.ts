import { NextResponse } from "next/server";
import { isWalletAddress } from "@/lib/address";
import { getCreator, activeListings } from "@/lib/marketplace";
import { getDmSettings } from "@/lib/dm";
import { getGirl } from "@/data/girls";
import { PRICING } from "@/lib/pricing";
import { creatorProfile } from "@/lib/creatorPhase2";

export const runtime = "nodejs";

// Public creator profile: name, pfp, bio, DM price, and their live listings
// (teasers only -- same rules as /api/marketplace/posts).
export async function GET(_request: Request, { params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  if (!isWalletAddress(wallet) && !/^[a-z0-9][a-z0-9-]{2,39}$/.test(wallet)) return NextResponse.json({ error: "Invalid storefront" }, { status: 400 });

  const profile = await creatorProfile(wallet);
  if (!profile || profile.verificationStatus !== "approved") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const creator = await getCreator(profile.wallet);
  if (!creator) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const [dm, listings] = await Promise.all([getDmSettings(profile.wallet), activeListings(200)]);

  return NextResponse.json({
    creator: { wallet: creator.wallet, displayName: creator.displayName, bio: creator.bio, avatarUrl: creator.avatarUrl,
      slug: profile.slug, bannerUrl: profile.bannerId ? `/api/marketplace/media/${profile.bannerId}` : null },
    dm: dm?.enabled && dm.priceNomo ? { priceNomo: dm.priceNomo, bundles: PRICING.dmBundles } : null,
    posts: listings
      .filter((l) => l.creatorWallet === creator.wallet)
      .map((l) => ({
        id: l.id,
        title: l.title,
        category: l.category,
        girlName: getGirl(l.girlId)?.name ?? l.girlId,
        kind: l.kind,
        teaserUrl: l.teaserUrl,
        priceNomo: l.priceNomo,
      })),
  });
}
