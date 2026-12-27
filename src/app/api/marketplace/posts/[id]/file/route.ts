import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getPost, hasPurchased } from "@/lib/marketplace";
import { vipUntil } from "@/lib/credits";
import { normalizeWallet } from "@/lib/address";
import { objectStorageReady, servePrivateObject } from "@/lib/objectStorage";

export const runtime = "nodejs";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  const postId = Number(id);
  if (!Number.isInteger(postId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const post = await getPost(postId);
  if (!post) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const creator = post.creatorWallet === normalizeWallet(session.wallet);
  if (!session.owner && !creator && (post.status !== "approved" || !((await hasPurchased(postId, session.wallet)) || (await vipUntil(session.wallet))))) {
    return NextResponse.json({ error: "Not available" }, { status: 403 });
  }
  if (!post.imageUrl.startsWith("neon:")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!objectStorageReady()) return NextResponse.json({ error: "Media unavailable" }, { status: 503 });
  try { return await servePrivateObject(post.imageUrl.slice(5), request); }
  catch { return NextResponse.json({ error: "Not found" }, { status: 404 }); }
}
