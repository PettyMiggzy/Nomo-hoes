import "server-only";
import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { normalizeWallet } from "@/lib/address";

export type ToolKind = "voice" | "video";
export type ToolJob = {
  id: string; wallet: string; kind: ToolKind; status: "processing" | "ready" | "failed";
  prompt: string; voiceId: string | null; queueId: string | null; mediaKey: string | null;
  error: string | null; approved: boolean; createdAt: string;
};

function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  return neon(process.env.DATABASE_URL);
}

let schemaReady: Promise<void> | null = null;
async function ensureSchema() {
  if (!schemaReady) schemaReady = db()`CREATE TABLE IF NOT EXISTS creator_tool_jobs (
    id UUID PRIMARY KEY, wallet TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('voice','video')),
    status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','ready','failed')),
    prompt TEXT NOT NULL, voice_id TEXT, queue_id TEXT, media_key TEXT,
    price NUMERIC NOT NULL, refunded BOOLEAN NOT NULL DEFAULT false,
    approved BOOLEAN NOT NULL DEFAULT false, error TEXT, poll_started_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`.then(() => undefined).catch((error) => { schemaReady = null; throw error; });
  await schemaReady;
}

function mapJob(row: Record<string, unknown>): ToolJob {
  return {
    id: String(row.id), wallet: String(row.wallet), kind: row.kind as ToolKind,
    status: row.status as ToolJob["status"], prompt: String(row.prompt),
    voiceId: row.voice_id ? String(row.voice_id) : null,
    queueId: row.queue_id ? String(row.queue_id) : null,
    mediaKey: row.media_key ? String(row.media_key) : null,
    error: row.error ? String(row.error) : null, approved: row.approved === true,
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

export async function createToolJob(wallet: string, kind: ToolKind, prompt: string, price: number, voiceId?: string): Promise<ToolJob> {
  await ensureSchema();
  const id = randomUUID();
  const rows = await db()`INSERT INTO creator_tool_jobs(id,wallet,kind,prompt,price,voice_id)
    VALUES(${id},${normalizeWallet(wallet)},${kind},${prompt},${price},${voiceId ?? null}) RETURNING *`;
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
  const rows = await db()`SELECT * FROM creator_tool_jobs WHERE wallet=${normalizeWallet(wallet)} ORDER BY created_at DESC LIMIT 30`;
  return rows.map(mapJob);
}

export async function markVideoQueued(id: string, queueId: string): Promise<void> {
  await ensureSchema();
  await db()`UPDATE creator_tool_jobs SET queue_id=${queueId} WHERE id=${id} AND status='processing'`;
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
  await db()`WITH changed AS (
      UPDATE creator_tool_jobs SET status='failed',refunded=true,error=${error},poll_started_at=NULL
      WHERE id=${id} AND status='processing' AND refunded=false RETURNING wallet,price
    ), ledger AS (
      INSERT INTO credit_ledger(wallet,delta,reason)
      SELECT wallet,price,'refund:creator-tool:'||${id} FROM changed RETURNING wallet,delta
    )
    INSERT INTO credit_balances(wallet,balance) SELECT wallet,delta FROM ledger
    ON CONFLICT(wallet) DO UPDATE SET balance=credit_balances.balance+EXCLUDED.balance,updated_at=now()`;
}
