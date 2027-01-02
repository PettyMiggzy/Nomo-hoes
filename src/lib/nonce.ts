import { neon } from "@neondatabase/serverless";
import { randomBytes } from "node:crypto";
import { normalizeWallet } from "@/lib/address";

// One-time sign-in challenges. The server issues each one, ties it to a
// wallet, and deletes it when used, so a captured signature can't log in again.
const TTL_MINUTES = 5;

function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return neon(url);
}

let schemaReady: Promise<void> | null = null;
function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      await db()`
        CREATE TABLE IF NOT EXISTS auth_nonces (
          nonce TEXT PRIMARY KEY,
          wallet TEXT NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL
        )`;
    })().catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}

// The exact text the wallet signs, on either chain.
export const loginMessage = (wallet: string, nonce: string) =>
  `Sign in to HOEZ.online\nWallet: ${normalizeWallet(wallet)}\nNonce: ${nonce}`;

export async function issueNonce(wallet: string): Promise<string> {
  await ensureSchema();
  const sql = db();
  const nonce = randomBytes(16).toString("hex");
  await sql`DELETE FROM auth_nonces WHERE expires_at <= now()`;
  await sql`
    INSERT INTO auth_nonces (nonce, wallet, expires_at)
    VALUES (${nonce}, ${normalizeWallet(wallet)}, now() + make_interval(mins => ${TTL_MINUTES}))`;
  return nonce;
}

// Deletes the challenge and says whether it was still good. A single statement,
// so two requests racing with one signature can't both get in.
export async function consumeNonce(wallet: string, nonce: string): Promise<boolean> {
  await ensureSchema();
  const rows = await db()`
    DELETE FROM auth_nonces
    WHERE nonce = ${nonce} AND wallet = ${normalizeWallet(wallet)} AND expires_at > now()
    RETURNING nonce`;
  return rows.length > 0;
}
