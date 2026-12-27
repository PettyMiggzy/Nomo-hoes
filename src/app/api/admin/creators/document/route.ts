import { getSession } from "@/lib/auth";
import { isWalletAddress } from "@/lib/address";
import { applicationDocument } from "@/lib/creatorPhase2";

export const runtime = "nodejs";
export async function GET(request: Request) {
  if (!(await getSession())?.owner) return new Response("Forbidden", { status: 403 });
  const wallet = new URL(request.url).searchParams.get("wallet") ?? "";
  if (!isWalletAddress(wallet)) return new Response("Not found", { status: 404 });
  const document = await applicationDocument(wallet);
  if (!document) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(document.bytes), { headers: {
    "Content-Type": document.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
  } });
}
