import { NextResponse } from "next/server";
import { consumeGuestRateLimit, requestClientIp } from "@/lib/guestAuth";

export const runtime = "nodejs";

const PUBLIC_RPC = "https://rpc.mainnet.chain.robinhood.com";
const METHODS = new Set(["eth_chainId", "net_version", "eth_blockNumber", "eth_call", "eth_getBalance", "eth_getCode", "eth_getTransactionCount", "eth_estimateGas", "eth_gasPrice", "eth_feeHistory", "eth_maxPriorityFeePerGas", "eth_sendRawTransaction", "eth_getTransactionReceipt", "eth_getTransactionByHash", "eth_getLogs"]);

async function forward(url: string, body: string): Promise<NextResponse | null> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    if (!res.ok) return null;
    return new NextResponse(await res.text(), { status: 200, headers: { "Content-Type": "application/json" } });
  } catch {
    return null;
  }
}

// Wallets configured with this endpoint (via wallet_addEthereumChain) call it
// directly, so it stands in for Robinhood Chain's public RPC and only falls
// back to our paid, keyed provider server-side -- the key never reaches the
// browser or shows up in dev tools.
export async function POST(request: Request) {
  if (!(await consumeGuestRateLimit("rpc", requestClientIp(request), 120, 1))) return NextResponse.json({ error: "Too many RPC requests" }, { status: 429 });
  const body = await request.text();
  if (body.length > 64_000) return NextResponse.json({ error: "RPC request too large" }, { status: 413 });
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch { return NextResponse.json({ error: "Invalid RPC request" }, { status: 400 }); }
  const calls = Array.isArray(parsed) ? parsed : [parsed];
  if (!calls.length || calls.length > 10 || calls.some((call) => !call || typeof call !== "object" || !("method" in call) || typeof call.method !== "string" || !METHODS.has(call.method))) {
    return NextResponse.json({ error: "RPC method unavailable" }, { status: 400 });
  }
  const primary = await forward(PUBLIC_RPC, body);
  if (primary) return primary;

  const fallback = process.env.ROBINHOOD_RPC;
  if (fallback) {
    const secondary = await forward(fallback, body);
    if (secondary) return secondary;
  }
  return NextResponse.json({ error: "RPC unavailable" }, { status: 502 });
}
