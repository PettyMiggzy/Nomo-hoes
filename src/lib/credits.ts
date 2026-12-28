import { neon } from "@neondatabase/serverless";
import { createHash } from "node:crypto";
import { PRICING } from "@/lib/pricing";
import { isGuestWallet, normalizeTx, normalizeWallet } from "@/lib/address";

export const GUEST_FREE_MESSAGES = PRICING.guestFreeMessages;
const { messagesPerBatch: MESSAGES_PER_BATCH, creditsPerBatch: CREDITS_PER_BATCH } = PRICING;

function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return neon(url);
}

const addr = normalizeWallet;

// Free allowances are per wallet per day across every girl, so usage is
// tracked under the existing '_all' bucket.
const ALL_GIRLS = "_all";

let chatSchemaReady: Promise<void> | null = null;
async function ensureChatReservations() {
  if (!chatSchemaReady) chatSchemaReady = (async () => {
    await db()`CREATE TABLE IF NOT EXISTS chat_message_reservations (
      id TEXT PRIMARY KEY, wallet TEXT NOT NULL, charged BOOLEAN NOT NULL, refunded BOOLEAN NOT NULL DEFAULT false,
      completed BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
    await db()`ALTER TABLE chat_message_reservations ADD COLUMN IF NOT EXISTS completed BOOLEAN NOT NULL DEFAULT true`;
    await db()`ALTER TABLE chat_message_reservations ALTER COLUMN completed SET DEFAULT false`;
    await db()`CREATE UNIQUE INDEX IF NOT EXISTS chat_one_pending_per_wallet
      ON chat_message_reservations(wallet) WHERE NOT completed AND NOT refunded`;
    await db()`CREATE OR REPLACE FUNCTION reserve_chat_message(p_id TEXT,p_wallet TEXT,p_girl TEXT,p_free INT,p_batch INT,p_price NUMERIC)
      RETURNS BOOLEAN LANGUAGE plpgsql AS $$
      DECLARE used_count INT; should_charge BOOLEAN;
      BEGIN
        PERFORM pg_advisory_xact_lock(hashtext(p_wallet));
        IF EXISTS(SELECT 1 FROM chat_message_reservations WHERE wallet=p_wallet AND NOT completed AND NOT refunded) THEN
          RETURN false;
        END IF;
        SELECT CASE WHEN window_start < now() - interval '24 hours' THEN 0 ELSE messages_used END
          INTO used_count FROM message_usage WHERE wallet=p_wallet AND gnome_id='_all';
        used_count := COALESCE(used_count,0);
        should_charge := used_count >= p_free AND (used_count-p_free) % p_batch = 0;
        IF should_charge THEN
          UPDATE credit_balances SET balance=balance-p_price,updated_at=now() WHERE wallet=p_wallet AND balance>=p_price;
          IF NOT FOUND THEN RETURN false; END IF;
          INSERT INTO credit_ledger(wallet,delta,reason) VALUES(p_wallet,-p_price,'chat:'||p_girl);
        END IF;
        INSERT INTO message_usage(wallet,gnome_id,window_start,messages_used) VALUES(p_wallet,'_all',now(),1)
          ON CONFLICT(wallet,gnome_id) DO UPDATE SET
          messages_used=CASE WHEN message_usage.window_start < now()-interval '24 hours' THEN 1 ELSE message_usage.messages_used+1 END,
          window_start=CASE WHEN message_usage.window_start < now()-interval '24 hours' THEN now() ELSE message_usage.window_start END;
        INSERT INTO chat_message_reservations(id,wallet,charged) VALUES(p_id,p_wallet,should_charge);
        RETURN true;
      END $$`;
    await db()`CREATE OR REPLACE FUNCTION refund_chat_message(p_id TEXT,p_price NUMERIC)
      RETURNS VOID LANGUAGE plpgsql AS $$
      DECLARE r chat_message_reservations%ROWTYPE;
      BEGIN
        SELECT * INTO r FROM chat_message_reservations WHERE id=p_id FOR UPDATE;
        IF NOT FOUND OR r.refunded OR r.completed THEN RETURN; END IF;
        PERFORM pg_advisory_xact_lock(hashtext(r.wallet));
        UPDATE chat_message_reservations SET refunded=true WHERE id=p_id;
        UPDATE message_usage SET messages_used=GREATEST(messages_used-1,0) WHERE wallet=r.wallet AND gnome_id='_all';
        IF r.charged THEN
          INSERT INTO credit_balances(wallet,balance) VALUES(r.wallet,p_price)
            ON CONFLICT(wallet) DO UPDATE SET balance=credit_balances.balance+EXCLUDED.balance,updated_at=now();
          INSERT INTO credit_ledger(wallet,delta,reason) VALUES(r.wallet,p_price,'refund:chat');
        END IF;
      END $$`;
  })().catch((error) => { chatSchemaReady = null; throw error; });
  return chatSchemaReady;
}

export async function reserveChatMessage(wallet: string, girlId: string, free: number, id: string): Promise<boolean> {
  await ensureChatReservations();
  const rows = await db()`SELECT reserve_chat_message(${id},${addr(wallet)},${girlId},${free},${MESSAGES_PER_BATCH},${CREDITS_PER_BATCH}) AS ok`;
  return rows[0]?.ok === true;
}

export async function chatMessageInFlight(wallet: string): Promise<boolean> {
  await ensureChatReservations();
  const rows = await db()`SELECT 1 FROM chat_message_reservations
    WHERE wallet=${addr(wallet)} AND NOT completed AND NOT refunded LIMIT 1`;
  return rows.length > 0;
}

export async function refundChatMessage(id: string): Promise<void> {
  await ensureChatReservations();
  await db()`SELECT refund_chat_message(${id},${CREDITS_PER_BATCH})`;
}

export async function completeChatMessage(id: string): Promise<void> {
  await ensureChatReservations();
  await db()`UPDATE chat_message_reservations SET completed=true WHERE id=${id} AND NOT refunded`;
}

export async function reconcileStaleChatMessages(): Promise<number> {
  await ensureChatReservations();
  const rows = await db()`SELECT id FROM chat_message_reservations WHERE NOT completed AND NOT refunded
    AND created_at<now()-interval '5 minutes' ORDER BY created_at LIMIT 100`;
  for (const row of rows) await refundChatMessage(String(row.id));
  return rows.length;
}

export async function chatFreeLimit(wallet: string): Promise<number> { return freeLimit(wallet); }

export async function creditBalance(wallet: string): Promise<number> {
  const rows = await db()`SELECT balance FROM credit_balances WHERE wallet = ${addr(wallet)}`;
  return rows.length ? Number(rows[0].balance) : 0;
}

// Returns false (and changes nothing) if the balance is too low.
export async function debitCredits(wallet: string, amount: number, reason: string): Promise<boolean> {
  const rows = await db()`
    WITH d AS (
      UPDATE credit_balances
      SET balance = balance - ${amount}, updated_at = now()
      WHERE wallet = ${addr(wallet)} AND balance >= ${amount}
      RETURNING wallet
    )
    INSERT INTO credit_ledger (wallet, delta, reason)
    SELECT wallet, ${-amount}, ${reason} FROM d
    RETURNING id`;
  return rows.length > 0;
}

// Credits an account. When txHash is given it can only ever be applied once;
// returns null if that tx was already redeemed.
export async function grantCredits(
  wallet: string,
  amount: number,
  reason: string,
  txHash?: string,
): Promise<number | null> {
  const rows = await db()`
    WITH l AS (
      INSERT INTO credit_ledger (wallet, delta, reason, tx_hash)
      VALUES (${addr(wallet)}, ${amount}, ${reason}, ${txHash ? normalizeTx(txHash) : null})
      ON CONFLICT (tx_hash) DO NOTHING
      RETURNING wallet, delta
    )
    INSERT INTO credit_balances (wallet, balance)
    SELECT wallet, delta FROM l
    ON CONFLICT (wallet) DO UPDATE
      SET balance = credit_balances.balance + EXCLUDED.balance, updated_at = now()
    RETURNING balance`;
  return rows.length ? Number(rows[0].balance) : null;
}

export async function vipUntil(wallet: string): Promise<Date | null> {
  const rows = await db()`
    SELECT expires_at FROM vip_passes WHERE wallet = ${addr(wallet)} AND expires_at > now()`;
  return rows.length ? new Date(rows[0].expires_at) : null;
}

// Starts or extends a VIP pass paid by txHash. The tx is recorded in the same
// ledger as credit purchases, so one transfer can only ever be redeemed once,
// for either credits or VIP. Returns null if it was already redeemed.
export async function activateVip(wallet: string, reason: string, txHash: string): Promise<Date | null> {
  const days = PRICING.vipDays;
  const rows = await db()`
    WITH l AS (
      INSERT INTO credit_ledger (wallet, delta, reason, tx_hash)
      VALUES (${addr(wallet)}, 0, ${reason}, ${txHash.toLowerCase()})
      ON CONFLICT (tx_hash) DO NOTHING
      RETURNING wallet
    )
    INSERT INTO vip_passes (wallet, expires_at)
    SELECT wallet, now() + make_interval(days => ${days}) FROM l
    ON CONFLICT (wallet) DO UPDATE
      SET expires_at = GREATEST(vip_passes.expires_at, now()) + make_interval(days => ${days}),
          updated_at = now()
    RETURNING expires_at`;
  return rows.length ? new Date(rows[0].expires_at) : null;
}

async function freeLimit(wallet: string): Promise<number> {
  if (isGuestWallet(wallet)) return GUEST_FREE_MESSAGES;
  return (await vipUntil(wallet)) ? PRICING.vipFreeMessages : PRICING.walletFreeMessages;
}

async function messagesUsed(wallet: string): Promise<number> {
  const rows = await db()`
    SELECT messages_used FROM message_usage
    WHERE wallet = ${addr(wallet)} AND gnome_id = ${ALL_GIRLS}
      AND window_start >= now() - interval '24 hours'`;
  return rows.length ? Number(rows[0].messages_used) : 0;
}

export async function canSendMessage(
  wallet: string,
): Promise<{ ok: boolean; reason?: string }> {
  const [used, free] = await Promise.all([messagesUsed(wallet), freeLimit(wallet)]);
  if (used < free) return { ok: true };
  const nextIsNewBatch = (used - free) % MESSAGES_PER_BATCH === 0;
  if (!nextIsNewBatch) return { ok: true };
  if ((await creditBalance(wallet)) >= CREDITS_PER_BATCH) return { ok: true };
  return {
    ok: false,
    reason: `Free messages used up for today. $${CREDITS_PER_BATCH} in credits buys the next ${MESSAGES_PER_BATCH} ${MESSAGES_PER_BATCH === 1 ? "message" : "messages"} — or grab a VIP Pass for ${PRICING.vipFreeMessages} free a day.`,
  };
}

// Counts the message and charges a batch when it starts a new paid block of
// MESSAGES_PER_BATCH. Returns false if that charge couldn't be covered.
export async function recordMessage(wallet: string, girlId: string): Promise<boolean> {
  const free = await freeLimit(wallet);
  const rows = await db()`
    INSERT INTO message_usage (wallet, gnome_id, window_start, messages_used)
    VALUES (${addr(wallet)}, ${ALL_GIRLS}, now(), 1)
    ON CONFLICT (wallet, gnome_id) DO UPDATE SET
      messages_used = CASE WHEN message_usage.window_start < now() - interval '24 hours'
                           THEN 1 ELSE message_usage.messages_used + 1 END,
      window_start  = CASE WHEN message_usage.window_start < now() - interval '24 hours'
                           THEN now() ELSE message_usage.window_start END
    RETURNING messages_used`;
  const used = Number(rows[0].messages_used);
  if (used > free && (used - free - 1) % MESSAGES_PER_BATCH === 0) {
    return debitCredits(wallet, CREDITS_PER_BATCH, `chat:${girlId}`);
  }
  return true;
}

function hashIp(ip: string): string {
  return createHash("sha256").update(`${process.env.JWT_SECRET ?? ""}:${ip}`).digest("hex");
}

// Reserves one guest message for this IP (shared across all girls, 24h
// window). Returns how many remain, or -1 if the limit was already hit.
export async function consumeGuestMessage(ip: string): Promise<number> {
  const rows = await db()`
    INSERT INTO guest_usage (ip_hash, window_start, messages_used)
    VALUES (${hashIp(ip)}, now(), 1)
    ON CONFLICT (ip_hash) DO UPDATE SET
      messages_used = CASE WHEN guest_usage.window_start < now() - interval '24 hours'
                           THEN 1 ELSE guest_usage.messages_used + 1 END,
      window_start  = CASE WHEN guest_usage.window_start < now() - interval '24 hours'
                           THEN now() ELSE guest_usage.window_start END
    RETURNING messages_used`;
  const used = Number(rows[0].messages_used);
  return used > GUEST_FREE_MESSAGES ? -1 : GUEST_FREE_MESSAGES - used;
}

// Gives a reserved message back (e.g. when the AI call failed).
export async function refundGuestMessage(ip: string): Promise<void> {
  await db()`
    UPDATE guest_usage SET messages_used = GREATEST(messages_used - 1, 0)
    WHERE ip_hash = ${hashIp(ip)}`;
}

export async function usageStats(wallet: string) {
  const [used, balance, vip] = await Promise.all([
    messagesUsed(wallet),
    creditBalance(wallet),
    vipUntil(wallet),
  ]);
  const free = isGuestWallet(wallet)
    ? GUEST_FREE_MESSAGES
    : vip ? PRICING.vipFreeMessages : PRICING.walletFreeMessages;
  return {
    messagesUsed: used,
    freeMessagesRemaining: Math.max(0, free - used),
    creditsAvailable: balance,
    vipUntil: isGuestWallet(wallet) ? null : vip?.toISOString() ?? null,
    chargePerBatch: CREDITS_PER_BATCH,
    messagesPerBatch: MESSAGES_PER_BATCH,
  };
}
