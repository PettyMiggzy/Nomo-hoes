import { createHash, createHmac, randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";

export const GUEST_RECOVERY_ATTEMPTS_PER_HOUR = 10;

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
      await sql`
        CREATE TABLE IF NOT EXISTS guest_auth_limits (
          scope TEXT NOT NULL,
          key_hash TEXT NOT NULL,
          bucket BIGINT NOT NULL,
          request_count INTEGER NOT NULL,
          PRIMARY KEY (scope, key_hash, bucket)
        )`;
      await sql`ALTER TABLE guest_accounts ADD COLUMN IF NOT EXISTS upgraded_to TEXT`;
      await sql`ALTER TABLE guest_accounts ADD COLUMN IF NOT EXISTS upgraded_at TIMESTAMPTZ`;
      await sql`CREATE UNIQUE INDEX IF NOT EXISTS guest_accounts_upgraded_to_uq ON guest_accounts(upgraded_to) WHERE upgraded_to IS NOT NULL`;
      await sql`CREATE OR REPLACE FUNCTION upgrade_guest_account(p_guest TEXT,p_wallet TEXT)
        RETURNS TEXT LANGUAGE plpgsql AS $$
        BEGIN
          PERFORM 1 FROM guest_accounts WHERE wallet=p_guest AND upgraded_to IS NULL FOR UPDATE;
          IF NOT FOUND THEN RETURN 'unavailable'; END IF;
          IF EXISTS (SELECT 1 FROM guest_accounts WHERE upgraded_to=p_wallet) THEN RETURN 'already_linked'; END IF;
          INSERT INTO credit_balances(wallet,balance)
            SELECT p_wallet,balance FROM credit_balances WHERE wallet=p_guest
            ON CONFLICT(wallet) DO UPDATE SET balance=credit_balances.balance+EXCLUDED.balance,updated_at=now();
          DELETE FROM credit_balances WHERE wallet=p_guest;
          UPDATE credit_ledger SET wallet=p_wallet WHERE wallet=p_guest;
          IF to_regclass('premium_purchases') IS NOT NULL THEN
            DELETE FROM premium_purchases g WHERE g.buyer_wallet=p_guest AND EXISTS
              (SELECT 1 FROM premium_purchases w WHERE w.buyer_wallet=p_wallet AND w.item_id=g.item_id);
            UPDATE premium_purchases SET buyer_wallet=p_wallet WHERE buyer_wallet=p_guest;
          END IF;
          IF to_regclass('creator_purchases') IS NOT NULL THEN
            DELETE FROM creator_purchases g WHERE g.buyer_wallet=p_guest AND EXISTS
              (SELECT 1 FROM creator_purchases w WHERE w.buyer_wallet=p_wallet AND w.post_id=g.post_id);
            UPDATE creator_purchases SET buyer_wallet=p_wallet WHERE buyer_wallet=p_guest;
          END IF;
          IF to_regclass('marketplace_purchases') IS NOT NULL THEN
            DELETE FROM marketplace_purchases g WHERE g.buyer_wallet=p_guest AND EXISTS
              (SELECT 1 FROM marketplace_purchases w WHERE w.buyer_wallet=p_wallet AND w.listing_id=g.listing_id);
            UPDATE marketplace_purchases SET buyer_wallet=p_wallet WHERE buyer_wallet=p_guest;
          END IF;
          IF to_regclass('dm_threads') IS NOT NULL THEN
            INSERT INTO dm_threads(creator_wallet,fan_wallet,messages_left,last_message_at)
              SELECT creator_wallet,p_wallet,messages_left,last_message_at FROM dm_threads WHERE fan_wallet=p_guest
              ON CONFLICT(creator_wallet,fan_wallet) DO UPDATE SET
                messages_left=dm_threads.messages_left+EXCLUDED.messages_left,
                last_message_at=GREATEST(dm_threads.last_message_at,EXCLUDED.last_message_at);
            DELETE FROM dm_threads WHERE fan_wallet=p_guest;
            UPDATE dm_messages SET fan_wallet=p_wallet WHERE fan_wallet=p_guest;
          END IF;
          IF to_regclass('dm_purchases') IS NOT NULL THEN
            UPDATE dm_purchases SET fan_wallet=p_wallet WHERE fan_wallet=p_guest;
          END IF;
          UPDATE guest_accounts SET upgraded_to=p_wallet,upgraded_at=now() WHERE wallet=p_guest;
          RETURN 'ok';
        END $$`;
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}
export const ensureGuestSchema = ensureSchema;

export function requestClientIp(request: Request): string {
  return (
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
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
  await sql`DELETE FROM guest_auth_limits WHERE bucket < ${bucket - Math.ceil(24 * 60 * 60 / windowSeconds)}`;
  const rows = await sql`
    INSERT INTO guest_auth_limits (scope, key_hash, bucket, request_count)
    VALUES (${scope}, ${keyHash}, ${bucket}, 1)
    ON CONFLICT (scope, key_hash, bucket) DO UPDATE
      SET request_count = guest_auth_limits.request_count + 1
    RETURNING request_count`;
  return Number(rows[0]?.request_count ?? limit + 1) <= limit;
}

export type CreatedGuestAccount = { wallet: string; recoveryCode: string };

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
  if (!(await consumeGuestRateLimit("recover", ip, GUEST_RECOVERY_ATTEMPTS_PER_HOUR, 60))) return { wallet: null, limited: true };
  if (!/^[0-9a-f]{64}$/i.test(code)) return { wallet: null, limited: false };
  await ensureSchema();
  const recoveryHash = createHash("sha256").update(code.toLowerCase()).digest("hex");
  const rows = await db()`SELECT wallet FROM guest_accounts WHERE recovery_hash = ${recoveryHash} AND upgraded_to IS NULL LIMIT 1`;
  return { wallet: rows.length ? String(rows[0].wallet) : null, limited: false };
}

export async function guestUpgradeTarget(wallet: string): Promise<string | null> {
  await ensureSchema();
  const rows = await db()`SELECT upgraded_to FROM guest_accounts WHERE wallet=${wallet}`;
  return rows.length ? (rows[0].upgraded_to as string | null) : null;
}

export async function upgradeGuestAccount(guest: string, wallet: string): Promise<string> {
  await ensureSchema();
  const rows = await db()`SELECT upgrade_guest_account(${guest},${wallet}) AS result`;
  return String(rows[0].result);
}

export async function guestIdForAccount(wallet: string): Promise<string | null> {
  await ensureSchema();
  const rows = await db()`SELECT wallet FROM guest_accounts WHERE upgraded_to=${wallet} LIMIT 1`;
  return rows.length ? String(rows[0].wallet) : null;
}
