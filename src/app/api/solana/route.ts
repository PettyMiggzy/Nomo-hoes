import { NextResponse } from "next/server";
import { paymentConfig } from "@/lib/payments";
import { solanaRpc } from "@/lib/solana";

export const runtime = "nodejs";

// What the browser needs to build a USDG transfer, so it never talks to the
// (keyed) Solana RPC itself.
export async function GET() {
  const { token } = paymentConfig("sol");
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
      tokenProgram: mint.value.owner,
      decimals: mint.value.data.parsed.info.decimals,
    });
  } catch (e) {
    console.error("solana transfer info error", e);
    return NextResponse.json({ error: "Solana RPC unavailable" }, { status: 502 });
  }
}
