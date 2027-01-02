import { neon } from "@neondatabase/serverless";
import { PRICING } from "@/lib/pricing";
import { normalizeWallet } from "@/lib/address";

function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return neon(url);
}

// Ads and uploaded media are initialized lazily so production needs no manual
// migration. Old ad rows keep their media_url while new rows use ad_media.
let schemaReady: Promise<void> | null = null;
function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const sql = db();
      await sql`
        CREATE TABLE IF NOT EXISTS ad_slots (
          id BIGSERIAL PRIMARY KEY,
          wallet TEXT NOT NULL,
          media_url TEXT NOT NULL,
          media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
          link_url TEXT,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
          tx_hash TEXT UNIQUE NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          expires_at TIMESTAMPTZ,
          price_credits NUMERIC NOT NULL DEFAULT 99
        )`;
      await sql`ALTER TABLE ad_slots ALTER COLUMN expires_at DROP NOT NULL`;
      await sql`ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS media_id TEXT`;
      await sql`ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ`;
      await sql`ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS price_credits NUMERIC`;
      await sql`UPDATE ad_slots SET price_credits = ${PRICING.adPriceCredits} WHERE price_credits IS NULL`;
      await sql`ALTER TABLE ad_slots ALTER COLUMN price_credits SET NOT NULL`;
      await sql`
        CREATE TABLE IF NOT EXISTS ad_media (
          id TEXT PRIMARY KEY,
          wallet TEXT NOT NULL,
          media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
          content_type TEXT NOT NULL,
          data BYTEA NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          ad_id BIGINT
        )`;
      await sql`CREATE INDEX IF NOT EXISTS ad_media_wallet_created_idx ON ad_media (wallet, created_at)`;
      await sql`CREATE INDEX IF NOT EXISTS ad_slots_status_expiry_idx ON ad_slots (status, expires_at)`;
    })();
  }
  return schemaReady;
}

export type AdMediaType = "image" | "video";
export type AdStatus = "pending" | "approved" | "rejected";
export const MAX_UNPAID_AD_UPLOADS = 3;

export type AdSlot = {
  id: number;
  wallet: string;
  mediaUrl: string;
  mediaType: AdMediaType;
  linkUrl: string | null;
  status: AdStatus;
  ended: boolean;
  createdAt: string;
  approvedAt: string | null;
  expiresAt: string | null;
};

type AdRow = {
  id: string | number;
  wallet: string;
  media_url: string;
  media_id: string | null;
  media_type: AdMediaType;
  link_url: string | null;
  status: AdStatus;
  ended: boolean;
  created_at: string;
  approved_at: string | null;
  expires_at: string | null;
};

const addr = normalizeWallet;

function mapRow(r: AdRow): AdSlot {
  return {
    id: Number(r.id),
    wallet: r.wallet,
    mediaUrl: r.media_id ? `/api/ads/media/${r.media_id}` : r.media_url,
    mediaType: r.media_type,
    linkUrl: r.link_url,
    status: r.status,
    ended: r.ended,
    createdAt: new Date(r.created_at).toISOString(),
    approvedAt: r.approved_at ? new Date(r.approved_at).toISOString() : null,
    expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
  };
}

export async function cleanupExpiredAdUploads(): Promise<void> {
  await ensureSchema();
  await db()`DELETE FROM ad_media WHERE ad_id IS NULL AND created_at < now() - interval '24 hours'`;
}

// Unclaimed uploads are capped per wallet and expire after 24 hours. The
// advisory lock makes two simultaneous upload requests share the same cap.
export async function storeAdMedia(
  wallet: string,
  id: string,
  mediaType: AdMediaType,
  contentType: string,
  data: Buffer,
): Promise<{ id: string | null; pendingCount: number }> {
  await ensureSchema();
  const w = addr(wallet);
  const rows = await db()`
    WITH wallet_lock AS (
      SELECT pg_advisory_xact_lock(hashtext(${w})) AS locked
    ),
    expired AS (
      DELETE FROM ad_media
      WHERE wallet = ${w} AND ad_id IS NULL AND created_at < now() - interval '24 hours'
        AND EXISTS (SELECT 1 FROM wallet_lock)
    ),
    usage AS (
      SELECT count(*)::int AS total FROM ad_media, wallet_lock
      WHERE wallet = ${w} AND ad_id IS NULL AND created_at >= now() - interval '24 hours'
    ),
    inserted AS (
      INSERT INTO ad_media (id, wallet, media_type, content_type, data)
      SELECT ${id}, ${w}, ${mediaType}, ${contentType}, ${data}
      FROM usage WHERE usage.total < ${MAX_UNPAID_AD_UPLOADS}
      RETURNING id
    )
    SELECT usage.total AS pending_count, (SELECT id FROM inserted) AS id FROM usage`;
  return {
    id: rows[0]?.id ? String(rows[0].id) : null,
    pendingCount: Number(rows[0]?.pending_count ?? MAX_UNPAID_AD_UPLOADS),
  };
}

export async function submitAd(
  wallet: string,
  mediaId: string,
  linkUrl: string | null,
  priceCredits: number,
  txHash: string,
): Promise<boolean> {
  await ensureSchema();
  const w = addr(wallet);
  const rows = await db()`
    WITH media AS (
      SELECT id, media_type FROM ad_media
      WHERE id = ${mediaId} AND wallet = ${w} AND ad_id IS NULL
        AND created_at >= now() - interval '24 hours'
      FOR UPDATE
    ),
    inserted AS (
      INSERT INTO ad_slots (wallet, media_url, media_id, media_type, link_url, price_credits, tx_hash)
      SELECT ${w}, '/api/ads/media/' || media.id, media.id, media.media_type, ${linkUrl}, ${priceCredits}, ${txHash.toLowerCase()}
      FROM media
      ON CONFLICT (tx_hash) DO NOTHING
      RETURNING id, media_id
    ),
    claimed AS (
      UPDATE ad_media m SET ad_id = inserted.id
      FROM inserted WHERE m.id = inserted.media_id
      RETURNING m.id
    )
    SELECT id FROM inserted`;
  return rows.length > 0;
}

export async function activeAds(limit = 12): Promise<AdSlot[]> {
  await ensureSchema();
  const rows = await db()`
    SELECT id, wallet, media_url, media_id, media_type, link_url, status,
      COALESCE(status = 'approved' AND expires_at <= now(), false) AS ended, created_at, approved_at, expires_at
    FROM ad_slots
    WHERE status = 'approved' AND expires_at > now()
    ORDER BY random()
    LIMIT ${limit}`;
  return (rows as unknown as AdRow[]).map(mapRow);
}

export async function pendingAds(): Promise<AdSlot[]> {
  await ensureSchema();
  const rows = await db()`
    SELECT id, wallet, media_url, media_id, media_type, link_url, status,
      COALESCE(status = 'approved' AND expires_at <= now(), false) AS ended, created_at, approved_at, expires_at
    FROM ad_slots
    WHERE status = 'pending'
    ORDER BY created_at ASC`;
  return (rows as unknown as AdRow[]).map(mapRow);
}

export async function myAds(wallet: string): Promise<AdSlot[]> {
  await ensureSchema();
  const rows = await db()`
    SELECT id, wallet, media_url, media_id, media_type, link_url, status,
      COALESCE(status = 'approved' AND expires_at <= now(), false) AS ended, created_at, approved_at, expires_at
    FROM ad_slots
    WHERE wallet = ${addr(wallet)}
    ORDER BY created_at DESC`;
  return (rows as unknown as AdRow[]).map(mapRow);
}

export type StoredAdMedia = {
  wallet: string;
  mediaType: AdMediaType;
  contentType: string;
  data: Buffer;
  status: AdStatus;
  expiresAt: string | null;
};

export async function storedAdMedia(id: string): Promise<StoredAdMedia | null> {
  await ensureSchema();
  const rows = await db()`
    SELECT m.wallet, m.media_type, m.content_type, m.data, a.status, a.expires_at
    FROM ad_media m JOIN ad_slots a ON a.media_id = m.id
    WHERE m.id = ${id}
    LIMIT 1`;
  if (!rows.length) return null;
  const row = rows[0] as {
    wallet: string;
    media_type: AdMediaType;
    content_type: string;
    data: Uint8Array | Buffer;
    status: AdStatus;
    expires_at: string | null;
  };
  return {
    wallet: row.wallet,
    mediaType: row.media_type,
    contentType: row.content_type,
    data: Buffer.from(row.data),
    status: row.status,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
  };
}

// Records a paid ad submission for owner review. The seven-day clock begins
// when the owner approves the ad, not when the advertiser submits it.
export async function reviewAd(id: number, approve: boolean): Promise<boolean> {
  await ensureSchema();
  if (approve) {
    const rows = await db()`
      UPDATE ad_slots
      SET status = 'approved', approved_at = now(), expires_at = now() + make_interval(days => ${PRICING.adDays})
      WHERE id = ${id} AND status = 'pending'
      RETURNING id`;
    return rows.length > 0;
  }

  // The rejection, refund ledger entry, and credit balance change commit as a
  // single statement. A pending-only transition and a unique refund tx hash
  // prevent duplicate refunds if review is submitted twice.
  const rows = await db()`
    WITH rejected AS (
      UPDATE ad_slots SET status = 'rejected'
      WHERE id = ${id} AND status = 'pending'
      RETURNING id, wallet, price_credits
    ),
    refund_ledger AS (
      INSERT INTO credit_ledger (wallet, delta, reason, tx_hash)
      SELECT wallet, price_credits, 'refund:ad-rejected', 'ad-reject:' || id::text
      FROM rejected
      ON CONFLICT (tx_hash) DO NOTHING
      RETURNING wallet, delta
    ),
    balance AS (
      INSERT INTO credit_balances (wallet, balance)
      SELECT wallet, delta FROM refund_ledger
      ON CONFLICT (wallet) DO UPDATE
      SET balance = credit_balances.balance + EXCLUDED.balance, updated_at = now()
      RETURNING wallet
    )
    SELECT id FROM rejected`;
  return rows.length > 0;
}
