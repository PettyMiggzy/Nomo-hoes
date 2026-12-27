import { getSession } from "@/lib/auth";
import { normalizeWallet } from "@/lib/address";
import { storedAdMedia } from "@/lib/ads";

export const runtime = "nodejs";

type RangeResult = { start: number; end: number };

function parseRange(value: string, length: number): RangeResult | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match || (!match[1] && !match[2]) || length <= 0) return null;
  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    start = Math.max(0, length - suffix);
    end = length - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : length - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= length || end < start) return null;
    end = Math.min(end, length - 1);
  }
  return { start, end };
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const media = await storedAdMedia(id);
  if (!media) return new Response("Not found", { status: 404 });

  const isPublic = media.status === "approved" && media.expiresAt !== null && Date.parse(media.expiresAt) > Date.now();
  const session = isPublic ? null : await getSession();
  const canView = isPublic || session?.owner || (session && normalizeWallet(session.wallet) === normalizeWallet(media.wallet));
  if (!canView) return new Response("Not found", { status: 404 });

  const headers = new Headers({
    "Content-Type": media.contentType,
    "Content-Length": String(media.data.length),
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    "Cache-Control": isPublic ? "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400" : "private, no-store",
  });
  const rangeHeader = request.headers.get("range");
  if (rangeHeader !== null) {
    const range = parseRange(rangeHeader, media.data.length);
    if (range === null) {
      headers.set("Content-Range", `bytes */${media.data.length}`);
      headers.delete("Content-Length");
      return new Response(null, { status: 416, headers });
    }
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${media.data.length}`);
    headers.set("Content-Length", String(range.end - range.start + 1));
    return new Response(new Uint8Array(media.data.subarray(range.start, range.end + 1)), { status: 206, headers });
  }
  return new Response(new Uint8Array(media.data), { headers });
}
