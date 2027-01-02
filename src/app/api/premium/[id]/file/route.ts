import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getItem, hasUnlocked } from "@/lib/premium";
import { vipUntil } from "@/lib/credits";
import { objectStorageReady, servePrivateObject } from "@/lib/objectStorage";

export const runtime = "nodejs";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  const itemId = Number(id);
  if (!Number.isInteger(itemId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const item = await getItem(itemId);
  if (!item || (!session.owner && !item.active)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!session.owner && !(await hasUnlocked(itemId, session.wallet)) && !(await vipUntil(session.wallet))) {
    return NextResponse.json({ error: "Unlock this item" }, { status: 403 });
  }
  if (!item.mediaUrl.startsWith("neon:")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!objectStorageReady()) return NextResponse.json({ error: "Media unavailable" }, { status: 503 });
  try { return await servePrivateObject(item.mediaUrl.slice(5), request); }
  catch { return NextResponse.json({ error: "Not found" }, { status: 404 }); }
}
