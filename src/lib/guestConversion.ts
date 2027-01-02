import "server-only";
import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { normalizeWallet } from "@/lib/address";

function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  return neon(process.env.DATABASE_URL);
}

let ready: Promise<void> | null = null;
function ensureSchema(): Promise<void> {
  if (!ready) ready = (async () => {
    const sql = db();
    await sql`CREATE TABLE IF NOT EXISTS guest_conversion_nonces (
      id UUID PRIMARY KEY, guest_wallet TEXT NOT NULL, target_wallet TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL)`;
    await sql`CREATE TABLE IF NOT EXISTS guest_conversion_log (
      guest_wallet TEXT PRIMARY KEY, target_wallet TEXT NOT NULL, credits_moved NUMERIC NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
    await sql`CREATE OR REPLACE FUNCTION convert_guest_wallet(p_guest TEXT,p_target TEXT,p_nonce UUID)
      RETURNS BOOLEAN LANGUAGE plpgsql AS $$
      DECLARE moved NUMERIC := 0;
      BEGIN
        PERFORM 1 FROM guest_accounts WHERE wallet=p_guest AND converted_to IS NULL FOR UPDATE;
        IF NOT FOUND THEN RETURN false; END IF;
        DELETE FROM guest_conversion_nonces WHERE id=p_nonce AND guest_wallet=p_guest
          AND target_wallet=p_target AND expires_at>now();
        IF NOT FOUND THEN RETURN false; END IF;
        PERFORM pg_advisory_xact_lock(hashtext(LEAST(p_guest,p_target)));
        PERFORM pg_advisory_xact_lock(hashtext(GREATEST(p_guest,p_target)));
        SELECT balance INTO moved FROM credit_balances WHERE wallet=p_guest FOR UPDATE;
        moved := COALESCE(moved,0);
        IF moved>0 THEN
          INSERT INTO credit_balances(wallet,balance) VALUES(p_target,moved)
            ON CONFLICT(wallet) DO UPDATE SET balance=credit_balances.balance+EXCLUDED.balance,updated_at=now();
          UPDATE credit_balances SET balance=0,updated_at=now() WHERE wallet=p_guest;
          INSERT INTO credit_ledger(wallet,delta,reason) VALUES(p_guest,-moved,'guest-conversion-out');
          INSERT INTO credit_ledger(wallet,delta,reason,tx_hash)
            VALUES(p_target,moved,'guest-conversion-in','guest-conversion:'||p_guest);
        END IF;
        IF to_regclass('public.premium_purchases') IS NOT NULL THEN
          DELETE FROM premium_purchases g USING premium_purchases t
            WHERE g.buyer_wallet=p_guest AND t.buyer_wallet=p_target AND g.item_id=t.item_id;
          UPDATE premium_purchases SET buyer_wallet=p_target WHERE buyer_wallet=p_guest;
        END IF;
        IF to_regclass('public.creator_purchases') IS NOT NULL THEN
          DELETE FROM creator_purchases g USING creator_purchases t
            WHERE g.buyer_wallet=p_guest AND t.buyer_wallet=p_target AND g.post_id=t.post_id;
          UPDATE creator_purchases SET buyer_wallet=p_target WHERE buyer_wallet=p_guest;
        END IF;
        IF to_regclass('public.dm_threads') IS NOT NULL THEN
          UPDATE dm_threads t SET messages_left=t.messages_left+g.messages_left,
            last_message_at=GREATEST(t.last_message_at,g.last_message_at)
            FROM dm_threads g WHERE t.creator_wallet=g.creator_wallet
              AND t.fan_wallet=p_target AND g.fan_wallet=p_guest;
          DELETE FROM dm_threads g WHERE g.fan_wallet=p_guest AND EXISTS
            (SELECT 1 FROM dm_threads t WHERE t.creator_wallet=g.creator_wallet AND t.fan_wallet=p_target);
          UPDATE dm_threads SET fan_wallet=p_target WHERE fan_wallet=p_guest;
        END IF;
        IF to_regclass('public.dm_messages') IS NOT NULL THEN
          UPDATE dm_messages SET fan_wallet=p_target WHERE fan_wallet=p_guest;
        END IF;
        IF to_regclass('public.dm_purchases') IS NOT NULL THEN
          UPDATE dm_purchases SET fan_wallet=p_target WHERE fan_wallet=p_guest;
        END IF;
        IF to_regclass('public.ad_slots') IS NOT NULL THEN UPDATE ad_slots SET wallet=p_target WHERE wallet=p_guest; END IF;
        IF to_regclass('public.ad_media') IS NOT NULL THEN UPDATE ad_media SET wallet=p_target WHERE wallet=p_guest; END IF;
        UPDATE guest_accounts SET converted_to=p_target,converted_at=now() WHERE wallet=p_guest;
        INSERT INTO guest_conversion_log(guest_wallet,target_wallet,credits_moved) VALUES(p_guest,p_target,moved);
        RETURN true;
      END $$`;
  })().catch((error) => { ready = null; throw error; });
  return ready;
}

export function conversionMessage(guestWallet: string, targetWallet: string, nonce: string): string {
  return `Upgrade HOEZ.online guest account\nGuest: ${guestWallet}\nWallet: ${normalizeWallet(targetWallet)}\nNonce: ${nonce}\nThis moves the guest account's credits and purchases to this wallet.`;
}

export async function issueConversionChallenge(guestWallet: string, targetWallet: string): Promise<{ nonce: string; message: string }> {
  await ensureSchema();
  const nonce = randomUUID();
  const target = normalizeWallet(targetWallet);
  await db()`DELETE FROM guest_conversion_nonces WHERE expires_at<now()`;
  await db()`INSERT INTO guest_conversion_nonces(id,guest_wallet,target_wallet,expires_at)
    VALUES(${nonce}::uuid,${guestWallet},${target},now()+interval '5 minutes')`;
  return { nonce, message: conversionMessage(guestWallet, target, nonce) };
}

export async function convertGuestWallet(guestWallet: string, targetWallet: string, nonce: string): Promise<boolean> {
  await ensureSchema();
  const rows = await db()`SELECT convert_guest_wallet(${guestWallet},${normalizeWallet(targetWallet)},${nonce}::uuid) AS ok`;
  return rows[0]?.ok === true;
}
