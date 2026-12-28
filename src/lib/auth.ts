import { createPublicClient, http, defineChain, verifyMessage } from "viem";
import jwt from "jsonwebtoken";
import { cookies } from "next/headers";
import { createHash, createPublicKey, timingSafeEqual, verify } from "node:crypto";
import { base58Decode, chainOf, normalizeWallet } from "@/lib/address";
import { isGuestWallet } from "@/lib/address";
import { guestAccountActive } from "@/lib/guestAuth";
import { loginMessage } from "@/lib/nonce";

export const SESSION_COOKIE = "nomo_session";
export const OWNER_WALLET = "owner";

export const CHAIN_ID = Number(process.env.CHAIN_ID ?? 4663);

const appChain = defineChain({
  id: CHAIN_ID,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [process.env.ROBINHOOD_RPC ?? ""] } },
});

export function publicClient() {
  if (!process.env.ROBINHOOD_RPC) throw new Error("ROBINHOOD_RPC is not configured");
  return createPublicClient({ chain: appChain, transport: http(process.env.ROBINHOOD_RPC) });
}

// DER header that turns a raw 32-byte Ed25519 key into an SPKI public key.
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

// EVM signatures are 0x hex (personal_sign); Solana ones are base64 of the
// 64 bytes Phantom's signMessage returns. The address decides which applies.
export async function verifyWalletSignature(address: string, signature: string, nonce: string): Promise<boolean> {
  return verifyWalletMessage(address, signature, loginMessage(address, nonce));
}

export async function verifyWalletMessage(address: string, signature: string, message: string): Promise<boolean> {
  try {
    const chain = chainOf(address);
    if (chain === "evm") {
      return await verifyMessage({ address: address as `0x${string}`, message, signature: signature as `0x${string}` });
    }
    if (chain !== "sol") return false;
    const key = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(base58Decode(address)!)]),
      format: "der",
      type: "spki",
    });
    return verify(null, Buffer.from(message), key, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured");
  return secret;
}

export type Session = { wallet: string; owner: boolean };

export function signSession(wallet: string, owner = false): string {
  return jwt.sign({ wallet: normalizeWallet(wallet), owner }, jwtSecret(), { expiresIn: "24h" });
}

export async function getSession(): Promise<Session | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, jwtSecret()) as { wallet: string; owner?: boolean };
    if (isGuestWallet(decoded.wallet) && !(await guestAccountActive(decoded.wallet))) return null;
    return { wallet: decoded.wallet, owner: decoded.owner === true };
  } catch {
    return null;
  }
}

// Constant-time compare against OWNER_PASSWORD. Disabled when it's unset.
export function checkOwnerPassword(input: string): boolean {
  const expected = process.env.OWNER_PASSWORD;
  if (!expected || expected.length < 16) return false;
  const a = createHash("sha256").update(input).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  maxAge: 60 * 60 * 24,
  path: "/",
};
