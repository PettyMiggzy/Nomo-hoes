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
    await db()`CREATE TABLE IF NOT EXISTS image_generation_jobs (
      id UUID PRIMARY KEY, wallet TEXT NOT NULL, girl_id TEXT NOT NULL,
      price NUMERIC NOT NULL, status TEXT NOT NULL DEFAULT 'processing'
        CHECK(status IN ('processing','ready','failed')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), finished_at TIMESTAMPTZ)`;
    await db()`CREATE OR REPLACE FUNCTION charge_image_job(p_id UUID,p_wallet TEXT,p_girl TEXT,p_price NUMERIC)
      RETURNS BOOLEAN LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM pg_advisory_xact_lock(hashtext(p_wallet));
        UPDATE credit_balances SET balance=balance-p_price,updated_at=now()
          WHERE wallet=p_wallet AND balance>=p_price;
        IF NOT FOUND THEN RETURN false; END IF;
        INSERT INTO credit_ledger(wallet,delta,reason) VALUES(p_wallet,-p_price,'image:'||p_girl||':'||p_id);
        INSERT INTO image_generation_jobs(id,wallet,girl_id,price) VALUES(p_id,p_wallet,p_girl,p_price);
        RETURN true;
      END $$`;
    await db()`CREATE OR REPLACE FUNCTION refund_image_job(p_id UUID)
      RETURNS BOOLEAN LANGUAGE plpgsql AS $$
      DECLARE charged_wallet TEXT; charged_price NUMERIC;
      BEGIN
        UPDATE image_generation_jobs SET status='failed',finished_at=now()
          WHERE id=p_id AND status='processing' RETURNING wallet,price INTO charged_wallet,charged_price;
        IF NOT FOUND THEN RETURN false; END IF;
        INSERT INTO credit_ledger(wallet,delta,reason)
          VALUES(charged_wallet,charged_price,'refund:image:'||p_id);
        INSERT INTO credit_balances(wallet,balance) VALUES(charged_wallet,charged_price)
          ON CONFLICT(wallet) DO UPDATE SET balance=credit_balances.balance+EXCLUDED.balance,updated_at=now();
        RETURN true;
      END $$`;
  })().catch((error) => { ready = null; throw error; });
  return ready;
}

export async function chargeImageJob(wallet: string, girlId: string, price: number): Promise<string | null> {
  await ensureSchema();
  const id = randomUUID();
  const rows = await db()`SELECT charge_image_job(${id}::uuid,${normalizeWallet(wallet)},${girlId},${price}) AS ok`;
  return rows[0]?.ok === true ? id : null;
}

export async function finishImageJob(id: string): Promise<void> {
  await ensureSchema();
  await db()`UPDATE image_generation_jobs SET status='ready',finished_at=now() WHERE id=${id}::uuid AND status='processing'`;
}

export async function refundImageJob(id: string): Promise<void> {
  await ensureSchema();
  await db()`SELECT refund_image_job(${id}::uuid)`;
}

export async function reconcileStaleImageJobs(): Promise<number> {
  await ensureSchema();
  const rows = await db()`SELECT id FROM image_generation_jobs WHERE status='processing'
    AND created_at<now()-interval '5 minutes' ORDER BY created_at LIMIT 100`;
  for (const row of rows) await refundImageJob(String(row.id));
  return rows.length;
}
