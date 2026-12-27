import { NextResponse } from "next/server";
import { paymentConfig, type PaymentAsset } from "@/lib/payments";
import { solanaRpc } from "@/lib/solana";

export const runtime = "nodejs";

// What the browser needs to build a USDG transfer, so it never talks to the
// (keyed) Solana RPC itself.
export async function GET(request: Request) {
  const requested = new URL(request.url).searchParams.get("asset") ?? "USDG";
  if (requested !== "USDG" && requested !== "USDC") {
    return NextResponse.json({ error: "Choose USDG or USDC" }, { status: 400 });
  }
  const asset = requested as PaymentAsset;
  const { token } = paymentConfig("sol", asset);
  if (!token) return NextResponse.json({ error: "Solana payments are not configured yet" }, { status: 503 });
  try {
    const [latest, mint] = await Promise.all([
      solanaRpc<{ value: { blockhash: string } }>("getLatestBlockhash", [{ commitment: "confirmed" }]),
      solanaRpc<{ value: { owner: string; data: { parsed: { info: { decimals: number } } } } | null }>(
        "getAccountInfo",
        [token, { encoding: "jsonParsed" }],
      ),
    ]);
    if (!mint.value) throw new Error(`No mint at ${token}`);
    return NextResponse.json({
      blockhash: latest.value.blockhash,
      mint: token,
      asset,
      tokenProgram: mint.value.owner,
      decimals: mint.value.data.parsed.info.decimals,
    });
  } catch (e) {
    console.error("solana transfer info error", e);
    return NextResponse.json({ error: "Solana RPC unavailable" }, { status: 502 });
  }
}
