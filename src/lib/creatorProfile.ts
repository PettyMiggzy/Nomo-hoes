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
    await db()`ALTER TABLE creators ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'pending'
      CHECK (verification_status IN ('pending','verified','suspended'))`;
    await db()`ALTER TABLE creators ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ`;
    await db()`ALTER TABLE creators ADD COLUMN IF NOT EXISTS verified_by TEXT`;
  })().catch((error) => { schemaReady = null; throw error; });
  await schemaReady;
}

export type Creator = { wallet: string; displayName: string; bio: string | null; avatarUrl: string | null;
  status: "pending" | "verified" | "suspended"; createdAt: string };
function mapCreator(row: Record<string, unknown>): Creator {
  return { wallet: String(row.wallet), displayName: String(row.display_name),
    bio: row.bio ? String(row.bio) : null, avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    status: row.verification_status as Creator["status"],
    createdAt: new Date(String(row.created_at)).toISOString() };
}

export async function getCreator(wallet: string): Promise<Creator | null> {
  await ensureSchema();
  const rows = await db()`SELECT wallet,display_name,bio,avatar_url,verification_status,created_at FROM creators WHERE wallet=${normalizeWallet(wallet)}`;
  return rows[0] ? mapCreator(rows[0]) : null;
}

export async function upsertCreator(wallet: string, displayName: string, bio: string | null): Promise<Creator> {
  await ensureSchema();
  const rows = await db()`INSERT INTO creators(wallet,display_name,bio) VALUES(${normalizeWallet(wallet)},${displayName},${bio})
    ON CONFLICT(wallet) DO UPDATE SET display_name=EXCLUDED.display_name,bio=EXCLUDED.bio
    RETURNING wallet,display_name,bio,avatar_url,verification_status,created_at`;
  return mapCreator(rows[0]);
}

export async function pendingCreators(): Promise<Creator[]> {
  await ensureSchema();
  const rows = await db()`SELECT wallet,display_name,bio,avatar_url,verification_status,created_at
    FROM creators ORDER BY created_at DESC LIMIT 200`;
  return rows.map(mapCreator);
}

export async function reviewCreator(wallet: string, status: "verified" | "suspended", owner: string): Promise<boolean> {
  await ensureSchema();
  const rows = await db()`UPDATE creators SET verification_status=${status},
    verified_at=CASE WHEN ${status}='verified' THEN now() ELSE NULL END,
    verified_by=${owner} WHERE wallet=${normalizeWallet(wallet)} RETURNING wallet`;
  return rows.length > 0;
}

export async function setCreatorAvatar(wallet: string, avatarUrl: string): Promise<boolean> {
  await ensureSchema();
  const rows = await db()`UPDATE creators SET avatar_url=${avatarUrl} WHERE wallet=${normalizeWallet(wallet)} RETURNING wallet`;
  return rows.length > 0;
}
