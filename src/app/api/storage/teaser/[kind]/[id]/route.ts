import { NextResponse } from "next/server";
import { objectStorageReady, servePrivateObject } from "@/lib/objectStorage";
import { getSession } from "@/lib/auth";
import { premiumTeaserStatus } from "@/lib/premium";

export const runtime = "nodejs";
export async function GET(request: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  if (!/^[0-9a-f-]{36}(\.(png|jpeg|jpg|webp))?$/i.test(id) || !["creator", "premium"].includes(kind)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (kind === "premium") {
    const active = await premiumTeaserStatus(`/api/storage/teaser/premium/${id}`);
    if (active === null || (!active && !(await getSession())?.owner)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
  }
  if (!objectStorageReady()) return NextResponse.json({ error: "Media unavailable" }, { status: 503 });
  const key = kind === "creator" ? `creator-teasers/${id}.jpg` : `premium-teasers/${id}`;
  try { return await servePrivateObject(key, request); }
  catch { return NextResponse.json({ error: "Not found" }, { status: 404 }); }
}
