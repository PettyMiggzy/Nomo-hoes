import "server-only";
import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { normalizeWallet } from "@/lib/address";

export type ToolKind = "voice" | "video";
export type ToolJob = {
  id: string; wallet: string; kind: ToolKind; status: "processing" | "ready" | "failed";
  prompt: string; voiceId: string | null; queueId: string | null; model: string | null; mediaKey: string | null;
  error: string | null; approved: boolean; createdAt: string;
};

function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  return neon(process.env.DATABASE_URL);
}

let schemaReady: Promise<void> | null = null;
async function ensureSchema() {
  if (!schemaReady) schemaReady = (async () => {
    await db()`CREATE TABLE IF NOT EXISTS creator_tool_jobs (
    id UUID PRIMARY KEY, wallet TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('voice','video')),
    status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','ready','failed')),
    prompt TEXT NOT NULL, voice_id TEXT, queue_id TEXT, model TEXT, media_key TEXT,
    price NUMERIC NOT NULL, refunded BOOLEAN NOT NULL DEFAULT false,
    approved BOOLEAN NOT NULL DEFAULT false, error TEXT, poll_started_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
    await db()`ALTER TABLE creator_tool_jobs ADD COLUMN IF NOT EXISTS charged BOOLEAN NOT NULL DEFAULT false`;
    await db()`ALTER TABLE creator_tool_jobs ADD COLUMN IF NOT EXISTS model TEXT`;
    await db()`UPDATE creator_tool_jobs j SET charged=true WHERE NOT charged AND EXISTS (
      SELECT 1 FROM credit_ledger l WHERE l.wallet=j.wallet AND l.reason='creator-'||j.kind||':'||j.id)`;
    await db()`CREATE OR REPLACE FUNCTION create_charged_tool_job(p_id UUID,p_wallet TEXT,p_kind TEXT,p_prompt TEXT,p_price NUMERIC,p_voice TEXT)
      RETURNS BOOLEAN LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM pg_advisory_xact_lock(hashtext(p_wallet));
        UPDATE credit_balances SET balance=balance-p_price,updated_at=now()
          WHERE wallet=p_wallet AND balance>=p_price;
        IF NOT FOUND THEN RETURN false; END IF;
        INSERT INTO credit_ledger(wallet,delta,reason) VALUES(p_wallet,-p_price,'creator-'||p_kind||':'||p_id);
        INSERT INTO creator_tool_jobs(id,wallet,kind,prompt,price,voice_id,charged)
          VALUES(p_id,p_wallet,p_kind,p_prompt,p_price,p_voice,true);
        RETURN true;
      END $$`;
    await db()`CREATE OR REPLACE FUNCTION refund_tool_job(p_id UUID,p_error TEXT)
      RETURNS BOOLEAN LANGUAGE plpgsql AS $$
      DECLARE charged_wallet TEXT; charged_price NUMERIC;
      BEGIN
        UPDATE creator_tool_jobs SET status='failed',refunded=true,error=p_error,poll_started_at=NULL
          WHERE id=p_id AND status='processing' AND charged AND NOT refunded
          RETURNING wallet,price INTO charged_wallet,charged_price;
        IF NOT FOUND THEN RETURN false; END IF;
        INSERT INTO credit_ledger(wallet,delta,reason)
          VALUES(charged_wallet,charged_price,'refund:creator-tool:'||p_id);
        INSERT INTO credit_balances(wallet,balance) VALUES(charged_wallet,charged_price)
          ON CONFLICT(wallet) DO UPDATE SET balance=credit_balances.balance+EXCLUDED.balance,updated_at=now();
        RETURN true;
      END $$`;
  })().catch((error) => { schemaReady = null; throw error; });
  await schemaReady;
}

function mapJob(row: Record<string, unknown>): ToolJob {
  return {
    id: String(row.id), wallet: String(row.wallet), kind: row.kind as ToolKind,
    status: row.status as ToolJob["status"], prompt: String(row.prompt),
    voiceId: row.voice_id ? String(row.voice_id) : null,
    queueId: row.queue_id ? String(row.queue_id) : null,
    model: row.model ? String(row.model) : null,
    mediaKey: row.media_key ? String(row.media_key) : null,
    error: row.error ? String(row.error) : null, approved: row.approved === true,
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

export async function createToolJob(wallet: string, kind: ToolKind, prompt: string, price: number, voiceId?: string): Promise<ToolJob | null> {
  await ensureSchema();
  const id = randomUUID();
  const charged = await db()`SELECT create_charged_tool_job(${id}::uuid,${normalizeWallet(wallet)},${kind},${prompt},${price},${voiceId ?? null}) AS ok`;
  if (!charged[0]?.ok) return null;
  const rows = await db()`SELECT * FROM creator_tool_jobs WHERE id=${id}`;
  return mapJob(rows[0]);
}

export async function deleteToolJob(id: string): Promise<void> {
  await ensureSchema();
  await db()`DELETE FROM creator_tool_jobs WHERE id=${id} AND status='processing' AND queue_id IS NULL`;
}

export async function getToolJob(id: string): Promise<ToolJob | null> {
  await ensureSchema();
  const rows = await db()`SELECT * FROM creator_tool_jobs WHERE id=${id}`;
  return rows[0] ? mapJob(rows[0]) : null;
}

export async function listToolJobs(wallet: string): Promise<ToolJob[]> {
  await ensureSchema();
  await reconcileStaleToolJobs(wallet);
  const rows = await db()`SELECT * FROM creator_tool_jobs WHERE wallet=${normalizeWallet(wallet)} ORDER BY created_at DESC LIMIT 30`;
  return rows.map(mapJob);
}

export async function queuedVideoJobIds(limit = 2): Promise<string[]> {
  await ensureSchema();
  const rows = await db()`SELECT id FROM creator_tool_jobs WHERE kind='video' AND status='processing'
    AND queue_id IS NOT NULL AND created_at>now()-interval '2 hours'
    ORDER BY created_at ASC LIMIT ${limit}`;
  return rows.map((row) => String(row.id));
}

export async function reconcileStaleToolJobs(wallet?: string): Promise<number> {
  await ensureSchema();
  await db()`UPDATE creator_tool_jobs SET status='failed',error='Generation was interrupted before payment.',poll_started_at=NULL
    WHERE status='processing' AND NOT charged AND created_at<now()-interval '5 minutes'
      AND (${wallet ? normalizeWallet(wallet) : null}::text IS NULL OR wallet=${wallet ? normalizeWallet(wallet) : null})`;
  const rows = await db()`SELECT id FROM creator_tool_jobs WHERE status='processing'
    AND (${wallet ? normalizeWallet(wallet) : null}::text IS NULL OR wallet=${wallet ? normalizeWallet(wallet) : null})
    AND ((queue_id IS NULL AND created_at<now()-interval '5 minutes')
      OR (queue_id IS NOT NULL AND created_at<now()-interval '2 hours')) LIMIT 100`;
  for (const row of rows) await failAndRefundToolJob(String(row.id), "Generation timed out. Credits were returned.");
  return rows.length;
}

export async function markVideoQueued(id: string, queueId: string, model: string): Promise<void> {
  await ensureSchema();
  await db()`UPDATE creator_tool_jobs SET queue_id=${queueId}, model=${model} WHERE id=${id} AND status='processing'`;
}

export async function finishToolJob(id: string, key: string): Promise<void> {
  await ensureSchema();
  await db()`UPDATE creator_tool_jobs SET status='ready',media_key=${key},poll_started_at=NULL
    WHERE id=${id} AND status='processing'`;
}

export async function releaseToolPoll(id: string): Promise<void> {
  await ensureSchema();
  await db()`UPDATE creator_tool_jobs SET poll_started_at=NULL WHERE id=${id} AND status='processing'`;
}

export async function claimToolPoll(id: string): Promise<boolean> {
  await ensureSchema();
  const rows = await db()`UPDATE creator_tool_jobs SET poll_started_at=now()
    WHERE id=${id} AND status='processing' AND queue_id IS NOT NULL
      AND (poll_started_at IS NULL OR poll_started_at < now()-interval '10 seconds') RETURNING id`;
  return rows.length > 0;
}

// The status transition and credit restoration share one SQL statement.
// Concurrent failed polls cannot refund the same job twice.
export async function failAndRefundToolJob(id: string, error: string): Promise<void> {
  await ensureSchema();
  await db()`SELECT refund_tool_job(${id}::uuid,${error})`;
}
