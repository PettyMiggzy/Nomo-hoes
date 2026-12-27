import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { activeItems, itemsForGirl, unlockedIds } from "@/lib/premium";
import { MARKETPLACE_ENABLED } from "@/lib/marketplaceAvailability";
import { vipUntil } from "@/lib/credits";
import { getGirl } from "@/data/girls";

export const runtime = "nodejs";

// Public list of premium items -- one girl's (?girl=id) or the whole
// catalog for the marketplace. Only ever exposes the blurred teaser -- the
// real media URL comes from /api/premium/:id, and only to whoever unlocked
// it, active VIPs, or the owner.
export async function GET(request: Request) {
  const girl = new URL(request.url).searchParams.get("girl");

  const [items, session] = await Promise.all([girl ? itemsForGirl(girl) : activeItems(), getSession()]);
  const owned = session && !session.owner ? new Set(await unlockedIds(session.wallet)) : new Set<number>();
  const vip = session && !session.owner ? Boolean(await vipUntil(session.wallet)) : false;

  return NextResponse.json({
    vip,
    items: items.filter((i) => MARKETPLACE_ENABLED || Boolean(session?.owner) || vip || owned.has(i.id)).map((i) => ({
      id: i.id,
      girlId: i.girlId,
      girlName: getGirl(i.girlId)?.name ?? i.girlId,
      kind: i.kind,
      title: i.title,
      category: i.category,
      teaserUrl: i.teaserUrl,
      priceNomo: i.priceNomo,
      createdAt: i.createdAt,
      unlocked: Boolean(session?.owner) || vip || owned.has(i.id),
    })),
  });
}
