import { NextResponse } from "next/server";
import { isWalletAddress, normalizeWallet } from "@/lib/address";
import { objectStorageReady, servePrivateObject } from "@/lib/objectStorage";

export const runtime = "nodejs";
export async function GET(request: Request, { params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  if (!isWalletAddress(wallet)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!objectStorageReady()) return NextResponse.json({ error: "Media unavailable" }, { status: 503 });
  try { return await servePrivateObject(`creator-avatars/${normalizeWallet(wallet)}.webp`, request); }
  catch { return NextResponse.json({ error: "Not found" }, { status: 404 }); }
}
