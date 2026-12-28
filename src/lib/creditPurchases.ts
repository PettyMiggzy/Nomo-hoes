import "server-only";
import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { normalizeWallet } from "@/lib/address";

function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  return neon(process.env.DATABASE_URL);
}

let ready: Promise<void> | null = null;
function ensurePurchases(): Promise<void> {
  if (!ready) ready = (async () => {
    const sql = db();
    await sql`CREATE TABLE IF NOT EXISTS vip_credit_purchases (
      wallet TEXT NOT NULL, request_id UUID NOT NULL, expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(wallet,request_id))`;
    await sql`CREATE OR REPLACE FUNCTION purchase_premium_credit(p_wallet TEXT,p_item BIGINT,p_ref TEXT)
      RETURNS TEXT LANGUAGE plpgsql AS $$
      DECLARE item_price NUMERIC;
      BEGIN
        PERFORM pg_advisory_xact_lock(hashtext(p_wallet));
        SELECT price_nomo INTO item_price FROM premium_items WHERE id=p_item AND active FOR SHARE;
        IF NOT FOUND THEN RETURN 'unavailable'; END IF;
        IF EXISTS(SELECT 1 FROM premium_purchases WHERE item_id=p_item AND buyer_wallet=p_wallet) THEN RETURN 'already'; END IF;
        UPDATE credit_balances SET balance=balance-item_price,updated_at=now()
          WHERE wallet=p_wallet AND balance>=item_price;
        IF NOT FOUND THEN RETURN 'insufficient'; END IF;
        INSERT INTO premium_purchases(item_id,buyer_wallet,tx_hash,amount_nomo)
          VALUES(p_item,p_wallet,p_ref,item_price);
        INSERT INTO credit_ledger(wallet,delta,reason) VALUES(p_wallet,-item_price,'premium:'||p_item);
        RETURN 'ok';
      END $$`;
    await sql`CREATE OR REPLACE FUNCTION purchase_vip_credit(p_wallet TEXT,p_request UUID,p_price NUMERIC,p_days INT)
      RETURNS TIMESTAMPTZ LANGUAGE plpgsql AS $$
      DECLARE result TIMESTAMPTZ;
      BEGIN
        PERFORM pg_advisory_xact_lock(hashtext(p_wallet));
        SELECT expires_at INTO result FROM vip_credit_purchases WHERE wallet=p_wallet AND request_id=p_request;
        IF FOUND THEN RETURN result; END IF;
        UPDATE credit_balances SET balance=balance-p_price,updated_at=now()
          WHERE wallet=p_wallet AND balance>=p_price;
        IF NOT FOUND THEN RETURN NULL; END IF;
        INSERT INTO credit_ledger(wallet,delta,reason) VALUES(p_wallet,-p_price,'vip:credits');
        INSERT INTO vip_passes(wallet,expires_at) VALUES(p_wallet,now()+make_interval(days=>p_days))
          ON CONFLICT(wallet) DO UPDATE SET
            expires_at=GREATEST(vip_passes.expires_at,now())+make_interval(days=>p_days),updated_at=now()
          RETURNING expires_at INTO result;
        INSERT INTO vip_credit_purchases(wallet,request_id,expires_at) VALUES(p_wallet,p_request,result);
        RETURN result;
      END $$`;
    await sql`CREATE OR REPLACE FUNCTION submit_ad_credit(p_wallet TEXT,p_media TEXT,p_link TEXT,p_price NUMERIC,p_ref TEXT)
      RETURNS TEXT LANGUAGE plpgsql AS $$
      DECLARE media_kind TEXT; new_id BIGINT;
      BEGIN
        PERFORM pg_advisory_xact_lock(hashtext(p_wallet));
        SELECT media_type INTO media_kind FROM ad_media
          WHERE id=p_media AND wallet=p_wallet AND ad_id IS NULL AND created_at>=now()-interval '24 hours' FOR UPDATE;
        IF NOT FOUND THEN RETURN 'invalid'; END IF;
        UPDATE credit_balances SET balance=balance-p_price,updated_at=now()
          WHERE wallet=p_wallet AND balance>=p_price;
        IF NOT FOUND THEN RETURN 'insufficient'; END IF;
        INSERT INTO ad_slots(wallet,media_url,media_id,media_type,link_url,price_credits,tx_hash)
          VALUES(p_wallet,'/api/ads/media/'||p_media,p_media,media_kind,p_link,p_price,p_ref) RETURNING id INTO new_id;
        UPDATE ad_media SET ad_id=new_id WHERE id=p_media;
        INSERT INTO credit_ledger(wallet,delta,reason) VALUES(p_wallet,-p_price,'ad');
        RETURN 'ok';
      END $$`;
  })().catch((error) => { ready = null; throw error; });
  return ready;
}

export async function purchasePremiumCredit(wallet: string, itemId: number): Promise<"ok" | "already" | "insufficient" | "unavailable"> {
  await ensurePurchases();
  const rows = await db()`SELECT purchase_premium_credit(${normalizeWallet(wallet)},${itemId},${`credits:${randomUUID()}`}) AS result`;
  return rows[0].result as "ok" | "already" | "insufficient" | "unavailable";
}

export async function purchaseVipCredit(wallet: string, requestId: string, price: number, days: number): Promise<Date | null> {
  await ensurePurchases();
  const rows = await db()`SELECT purchase_vip_credit(${normalizeWallet(wallet)},${requestId}::uuid,${price},${days}) AS expires_at`;
  return rows[0].expires_at ? new Date(String(rows[0].expires_at)) : null;
}

export async function submitAdCredit(wallet: string, mediaId: string, link: string | null, price: number): Promise<"ok" | "invalid" | "insufficient"> {
  await ensurePurchases();
  const rows = await db()`SELECT submit_ad_credit(${normalizeWallet(wallet)},${mediaId},${link},${price},${`credits:${randomUUID()}`}) AS result`;
  return rows[0].result as "ok" | "invalid" | "insufficient";
}
