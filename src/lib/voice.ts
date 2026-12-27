import { createHmac, timingSafeEqual } from "node:crypto";
import { neon } from "@neondatabase/serverless";

function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured");
  return secret;
}

function signedBytes(girlId: string, text: string): Buffer {
  return createHmac("sha256", jwtSecret()).update(`${girlId}\0${text}`).digest();
}

export function signVoiceReply(girlId: string, text: string): string {
  return signedBytes(girlId, text).toString("hex");
}

export function verifyVoiceReply(girlId: string, text: string, signature: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
  const supplied = Buffer.from(signature, "hex");
  const expected = signedBytes(girlId, text);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return neon(url);
}

let schemaReady: Promise<void> | null = null;
async function ensureSchema() {
  if (!schemaReady) {
    schemaReady = db()`CREATE TABLE IF NOT EXISTS voice_audio_cache (
      signature TEXT PRIMARY KEY,
      girl_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending','ready')),
      audio BYTEA,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`.then(() => undefined).catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

export type VoiceCacheResult = { kind: "claimed" } | { kind: "ready"; audio: Uint8Array } | { kind: "pending" };

export async function claimVoiceCache(signature: string, girlId: string): Promise<VoiceCacheResult> {
  await ensureSchema();
  await db()`DELETE FROM voice_audio_cache WHERE created_at < now() - interval '7 days'`;
  const inserted = await db()`INSERT INTO voice_audio_cache(signature,girl_id,status)
    VALUES (${signature},${girlId},'pending') ON CONFLICT(signature) DO NOTHING RETURNING signature`;
  if (inserted.length) return { kind: "claimed" };
  const rows = await db()`SELECT status,audio,created_at FROM voice_audio_cache WHERE signature=${signature} LIMIT 1`;
  if (!rows.length) return claimVoiceCache(signature, girlId);
  if (rows[0].status === "ready" && rows[0].audio) return { kind: "ready", audio: new Uint8Array(rows[0].audio as Uint8Array) };
  const created = new Date(String(rows[0].created_at)).getTime();
  if (Date.now() - created > 2 * 60_000) {
    const retried = await db()`UPDATE voice_audio_cache SET girl_id=${girlId},status='pending',audio=NULL,created_at=now()
      WHERE signature=${signature} AND status='pending' AND created_at < now() - interval '2 minutes' RETURNING signature`;
    if (retried.length) return { kind: "claimed" };
  }
  return { kind: "pending" };
}

export async function finishVoiceCache(signature: string, audio: Uint8Array): Promise<void> {
  await db()`UPDATE voice_audio_cache SET status='ready',audio=${Buffer.from(audio)} WHERE signature=${signature} AND status='pending'`;
}

export async function releaseVoiceCache(signature: string): Promise<void> {
  await db()`DELETE FROM voice_audio_cache WHERE signature=${signature} AND status='pending'`;
}
