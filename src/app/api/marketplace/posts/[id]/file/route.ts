import { getSession } from "@/lib/auth";
import { getPost, hasPurchased } from "@/lib/marketplace";
import { asset } from "@/lib/creatorPhase2";
import { vipUntil } from "@/lib/credits";
import { normalizeWallet } from "@/lib/address";
import { adultAttested } from "@/lib/ageServer";

export const runtime = "nodejs";
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await adultAttested())) return new Response("Adults only", { status: 403 });
  const session = await getSession();
  if (!session) return new Response("Not found", { status: 404 });
  const id = Number((await context.params).id);
  if (!Number.isSafeInteger(id) || id < 1) return new Response("Not found", { status: 404 });
  const post = await getPost(id);
  if (!post?.privateAssetId) return new Response("Not found", { status: 404 });
  const ownerOrSeller = session.owner || post.creatorWallet === normalizeWallet(session.wallet);
  if (!ownerOrSeller && (post.status !== "approved" ||
      (!(await hasPurchased(id, session.wallet)) && !(await vipUntil(session.wallet))))) {
    return new Response("Not found", { status: 404 });
  }
  const media = await asset(post.privateAssetId);
  if (!media) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(media.bytes), { headers: {
    "Content-Type": media.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  } });
}
