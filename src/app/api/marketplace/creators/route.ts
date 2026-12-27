import { NextResponse } from "next/server";
import { featuredCreators } from "@/lib/creatorPhase2";

export const runtime = "nodejs";
export async function GET() {
  return NextResponse.json({ creators: (await featuredCreators()).map((creator) => ({
    wallet: creator.wallet, displayName: creator.displayName, slug: creator.slug,
    avatarUrl: creator.avatarUrl, featured: creator.featured,
  })) });
}
