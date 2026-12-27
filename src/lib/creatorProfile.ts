import "server-only";
import { neon } from "@neondatabase/serverless";
import { normalizeWallet } from "@/lib/address";

function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  return neon(process.env.DATABASE_URL);
}

let schemaReady: Promise<void> | null = null;
async function ensureSchema() {
  if (!schemaReady) schemaReady = (async () => {
    await db()`CREATE TABLE IF NOT EXISTS creators (
      wallet TEXT PRIMARY KEY, display_name TEXT NOT NULL, bio TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
    await db()`ALTER TABLE creators ADD COLUMN IF NOT EXISTS avatar_url TEXT`;
  })().catch((error) => { schemaReady = null; throw error; });
  await schemaReady;
}

export type Creator = { wallet: string; displayName: string; bio: string | null; avatarUrl: string | null; createdAt: string };
function mapCreator(row: Record<string, unknown>): Creator {
  return { wallet: String(row.wallet), displayName: String(row.display_name),
    bio: row.bio ? String(row.bio) : null, avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    createdAt: new Date(String(row.created_at)).toISOString() };
}

export async function getCreator(wallet: string): Promise<Creator | null> {
  await ensureSchema();
  const rows = await db()`SELECT wallet,display_name,bio,avatar_url,created_at FROM creators WHERE wallet=${normalizeWallet(wallet)}`;
  return rows[0] ? mapCreator(rows[0]) : null;
}

export async function upsertCreator(wallet: string, displayName: string, bio: string | null): Promise<Creator> {
  await ensureSchema();
  const rows = await db()`INSERT INTO creators(wallet,display_name,bio) VALUES(${normalizeWallet(wallet)},${displayName},${bio})
    ON CONFLICT(wallet) DO UPDATE SET display_name=EXCLUDED.display_name,bio=EXCLUDED.bio
    RETURNING wallet,display_name,bio,avatar_url,created_at`;
  return mapCreator(rows[0]);
}

export async function setCreatorAvatar(wallet: string, avatarUrl: string): Promise<boolean> {
  await ensureSchema();
  const rows = await db()`UPDATE creators SET avatar_url=${avatarUrl} WHERE wallet=${normalizeWallet(wallet)} RETURNING wallet`;
  return rows.length > 0;
}
