import { createHash, createHmac, randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { grantCredits } from "@/lib/credits";

function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return neon(url);
}
let schemaReady: Promise<void> | null = null;
function ensureSchema(): Promise<void> {
  if (!schemaReady) {

    schemaReady = (async () => {
      const sql = db();
      await sql`
        CREATE TABLE IF NOT EXISTS guest_accounts (
          wallet TEXT PRIMARY KEY CHECK (wallet ~ '^guest:[0-9a-f]{32}$'),
          recovery_hash TEXT UNIQUE NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;
      await sql`ALTER TABLE guest_accounts ADD COLUMN IF NOT EXISTS converted_to TEXT`;
      await sql`ALTER TABLE guest_accounts ADD COLUMN IF NOT EXISTS converted_at TIMESTAMPTZ`;
      await sql`
        CREATE TABLE IF NOT EXISTS guest_auth_limits (
          scope TEXT NOT NULL,
          key_hash TEXT NOT NULL,
          bucket BIGINT NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL,
          request_count INTEGER NOT NULL,
          PRIMARY KEY (scope, key_hash, bucket)
        )`;
      await sql`ALTER TABLE guest_auth_limits ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ`;
      await sql`UPDATE guest_auth_limits SET expires_at = to_timestamp(bucket * 3600) WHERE expires_at IS NULL`;
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

export function requestClientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",").pop()?.trim() ||
    "unknown"
  );
}

function keyedHash(value: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured");
  return createHmac("sha256", secret).update(value).digest("hex");
}

export async function consumeGuestRateLimit(
  scope: string,
  identity: string,
  limit: number,
  windowMinutes: number,
): Promise<boolean> {
  await ensureSchema();
  const windowSeconds = Math.max(60, Math.floor(windowMinutes * 60));
  const bucket = Math.floor(Date.now() / (windowSeconds * 1000));
  const keyHash = keyedHash(identity);
  const sql = db();
  await sql`DELETE FROM guest_auth_limits WHERE expires_at < now()`;
  const expiresAt = new Date(Date.now() + windowSeconds * 1000).toISOString();
  const rows = await sql`
    INSERT INTO guest_auth_limits (scope, key_hash, bucket, request_count, expires_at)
    VALUES (${scope}, ${keyHash}, ${bucket}, 1, ${expiresAt})
    ON CONFLICT (scope, key_hash, bucket) DO UPDATE
      SET request_count = guest_auth_limits.request_count + 1
    RETURNING request_count`;
  return Number(rows[0]?.request_count ?? limit + 1) <= limit;
}

export type CreatedGuestAccount = { wallet: string; recoveryCode: string };

export async function guestAccountActive(wallet: string): Promise<boolean> {
  await ensureSchema();
  const rows = await db()`SELECT 1 FROM guest_accounts WHERE wallet=${wallet} AND converted_to IS NULL`;
  return rows.length > 0;
}

export async function createGuestAccount(ip: string): Promise<CreatedGuestAccount | null> {
  if (!(await consumeGuestRateLimit("create", ip, 5, 60))) return null;
  await ensureSchema();
  for (let attempt = 0; attempt < 3; attempt++) {
    const wallet = `guest:${randomBytes(16).toString("hex")}`;
    const recoveryCode = randomBytes(32).toString("hex");
    const recoveryHash = createHash("sha256").update(recoveryCode).digest("hex");
    const rows = await db()`
      INSERT INTO guest_accounts (wallet, recovery_hash)
      VALUES (${wallet}, ${recoveryHash})
      ON CONFLICT DO NOTHING
      RETURNING wallet`;
    if (rows.length) return { wallet, recoveryCode };
  }
  throw new Error("Could not create a guest account");
}

export async function recoverGuestAccount(ip: string, code: string): Promise<{ wallet: string | null; limited: boolean }> {
  if (!(await consumeGuestRateLimit("recover", ip, 10, 60))) return { wallet: null, limited: true };
  if (!/^[0-9a-f]{64}$/i.test(code)) return { wallet: null, limited: false };
  await ensureSchema();
  const recoveryHash = createHash("sha256").update(code.toLowerCase()).digest("hex");
  const rows = await db()`SELECT wallet FROM guest_accounts WHERE recovery_hash = ${recoveryHash} AND converted_to IS NULL LIMIT 1`;
  return { wallet: rows.length ? String(rows[0].wallet) : null, limited: false };
}
