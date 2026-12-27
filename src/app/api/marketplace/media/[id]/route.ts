import { getSession } from "@/lib/auth";
import { asset, canViewAsset, publicBannerOwner, assetReferences } from "@/lib/creatorPhase2";
import { adultAttested } from "@/lib/ageServer";

export const runtime = "nodejs";

function rangeOf(value: string, length: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match || (!match[1] && !match[2]) || length === 0) return null;
  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix < 1) return null;
    start = Math.max(0, length - suffix); end = length - 1;
  } else {
    start = Number(match[1]); end = match[2] ? Number(match[2]) : length - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= length || end < start) return null;
    end = Math.min(end, length - 1);
  }
  return { start, end };
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await adultAttested())) return new Response("Adults only", { status: 403 });
  const { id } = await context.params;
  const assetId = Number(id);
  if (!Number.isSafeInteger(assetId) || assetId < 1) return new Response("Not found", { status: 404 });
  const refs = await assetReferences(assetId);
  const bannerOwner = await publicBannerOwner(assetId);
  const publicPreview = Boolean(bannerOwner) || refs.some((ref) => ref.preview && ref.live);
  const session = publicPreview ? null : await getSession();
  if (!(await canViewAsset(assetId, session?.wallet ?? null, session?.owner === true))) return new Response("Not found", { status: 404 });
  const media = await asset(assetId);
  if (!media) return new Response("Not found", { status: 404 });
  const headers = new Headers({
    "Content-Type": media.type, "Content-Length": String(media.bytes.length),
    "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes",
    "Cache-Control": publicPreview ? "public, max-age=300" : "private, no-store",
  });
  const requested = request.headers.get("range");
  if (requested !== null) {
    const range = rangeOf(requested, media.bytes.length);
    if (!range) {
      headers.set("Content-Range", `bytes */${media.bytes.length}`);
      headers.delete("Content-Length");
      return new Response(null, { status: 416, headers });
    }
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${media.bytes.length}`);
    headers.set("Content-Length", String(range.end - range.start + 1));
    return new Response(new Uint8Array(media.bytes.subarray(range.start, range.end + 1)), { status: 206, headers });
  }
  return new Response(new Uint8Array(media.bytes), { status: 200, headers });
}
