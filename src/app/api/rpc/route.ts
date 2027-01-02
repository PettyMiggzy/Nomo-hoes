import { NextResponse } from "next/server";
import { consumeGuestRateLimit, requestClientIp } from "@/lib/guestAuth";
import { USDG_MAINNET } from "@/lib/payments";

export const runtime = "nodejs";

const PUBLIC_RPC = "https://rpc.mainnet.chain.robinhood.com";
const METHODS = new Set(["eth_chainId", "net_version", "eth_blockNumber", "eth_call", "eth_getBalance", "eth_getCode", "eth_getTransactionCount", "eth_estimateGas", "eth_gasPrice", "eth_feeHistory", "eth_maxPriorityFeePerGas", "eth_sendRawTransaction", "eth_getTransactionReceipt", "eth_getTransactionByHash", "eth_getLogs"]);

async function forward(url: string, body: string): Promise<NextResponse | null> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    if (Number(res.headers.get("content-length")) > 512_000) return null;
    const response = await res.text();
    if (response.length > 512_000) return null;
    return new NextResponse(response, { status: 200, headers: { "Content-Type": "application/json" } });
  } catch {
    return null;
  }
}

type RpcCall = { method: string; params?: unknown };
function allowedCall(call: RpcCall): boolean {
  if (!METHODS.has(call.method)) return false;
  const params = Array.isArray(call.params) ? call.params : [];
  if (call.method === "eth_call") {
    const transaction = params[0];
    if (!transaction || typeof transaction !== "object") return false;
    const tx = transaction as { to?: unknown; data?: unknown };
    return typeof tx.to === "string" && tx.to.toLowerCase() === USDG_MAINNET.toLowerCase() &&
      typeof tx.data === "string" && /^(0x313ce567|0x70a08231[0-9a-f]{64})$/i.test(tx.data);
  }
  if (call.method === "eth_getLogs") {
    const filter = params[0];
    if (!filter || typeof filter !== "object") return false;
    const value = filter as { address?: unknown; fromBlock?: unknown; toBlock?: unknown };
    if (typeof value.address !== "string" || value.address.toLowerCase() !== USDG_MAINNET.toLowerCase()) return false;
    if (typeof value.fromBlock !== "string" || typeof value.toBlock !== "string" ||
      !/^0x[0-9a-f]+$/i.test(value.fromBlock) || !/^0x[0-9a-f]+$/i.test(value.toBlock)) return false;
    return BigInt(value.toBlock) >= BigInt(value.fromBlock) && BigInt(value.toBlock) - BigInt(value.fromBlock) < BigInt(2_000);
  }
  if (call.method === "eth_feeHistory") {
    return typeof params[0] === "string" && /^0x[0-9a-f]+$/i.test(params[0]) && BigInt(params[0]) <= BigInt(20);
  }
  return true;
}

// Wallets configured with this endpoint (via wallet_addEthereumChain) call it
// directly, so it stands in for Robinhood Chain's public RPC and only falls
// back to our paid, keyed provider server-side -- the key never reaches the
// browser or shows up in dev tools.
export async function POST(request: Request) {
  if (!(await consumeGuestRateLimit("rpc", requestClientIp(request), 60, 1))) return NextResponse.json({ error: "Too many RPC requests" }, { status: 429 });
  const body = await request.text();
  if (body.length > 64_000) return NextResponse.json({ error: "RPC request too large" }, { status: 413 });
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch { return NextResponse.json({ error: "Invalid RPC request" }, { status: 400 }); }
  const calls = Array.isArray(parsed) ? parsed : [parsed];
  if (!calls.length || calls.length > 5 || calls.some((call) => !call || typeof call !== "object" || !("method" in call) || typeof call.method !== "string" || !allowedCall(call as RpcCall))) {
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
