import { neon } from "@neondatabase/serverless";
import sharp from "sharp";
import { normalizeWallet } from "@/lib/address";
import { objectStorageReady, putPrivateObject } from "@/lib/objectStorage";
import { veniceGenerateImage } from "@/lib/venice";

const GENERATED_ITEMS = [
  {
    girl: "nia", title: "Nia - After Hours", file: "nia-after-hours", seed: 93173,
    teaserId: "1a000001-0000-4000-8000-000000000001",
    prompt: "Photorealistic full-body explicit nude photograph of a fictional 26-year-old adult Black woman with deep brown skin, voluminous long black curls, brown eyes, gold hoop earrings, and an athletic curvy build. She is standing front-facing, legs comfortably apart, arms relaxed at her sides, entirely unclothed. Show her bare breasts, nipples, pubic hair, and vulva clearly and unobstructed. Frame from head to mid-thigh so all explicit anatomy is visible. Confident adult expression, luxury bedroom, warm amber lighting, natural skin texture, elegant high-end erotic photography, 85mm lens, crisp focus. No clothing, no covering, no crop over her body.",
  },
  {
    girl: "brielle", title: "Brielle - Uncovered", file: "brielle-uncovered", seed: 93174,
    teaserId: "1a000002-0000-4000-8000-000000000002",
    prompt: "Photorealistic explicit nude photograph of a fictional 27-year-old adult woman with lightly freckled fair skin, tousled shoulder-length blonde hair, brown eyes, gold hoop earrings, and an athletic build. She is seated front-facing on a bed, knees apart, entirely unclothed. Show her bare breasts, nipples, pubic hair, and vulva clearly and unobstructed. Frame from head to upper thighs with explicit anatomy centered and visible. Confident adult expression, warm golden bedside light, natural skin texture, elegant high-end erotic photography, 85mm lens, crisp focus. No clothing, no covering, no crop over her body.",
  },
  {
    girl: "yuna", title: "Yuna - Midnight Reveal", file: "yuna-midnight-reveal", seed: 93175,
    teaserId: "1a000003-0000-4000-8000-000000000003",
    prompt: "Photorealistic full-body explicit nude photograph of a fictional 25-year-old adult East Asian woman with warm light skin, dark eyes, black hair in an elegant updo, gold hoop earrings, and an athletic build. She is standing front-facing with legs apart in a relaxed pose, entirely unclothed. Show her bare breasts, nipples, pubic hair, and vulva clearly and unobstructed. Frame from head to mid-thigh so all explicit anatomy is visible. Poised confident adult expression, modern bedroom at night, soft purple and warm candle lighting, natural skin texture, elegant high-end erotic photography, 85mm lens, crisp focus. No clothing, no covering, no crop over her body.",
  },
] as const;

function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return neon(url);
}

// Lazily creates tables on first use -- see src/lib/ads.ts for why.
let schemaReady: Promise<void> | null = null;
function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const sql = db();
      await sql`
        CREATE TABLE IF NOT EXISTS premium_items (
          id BIGSERIAL PRIMARY KEY,
          gnome_id TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('photo', 'clip')),
          title TEXT NOT NULL,
          media_url TEXT NOT NULL,
          teaser_url TEXT NOT NULL,
          price_nomo NUMERIC NOT NULL,
          active BOOLEAN NOT NULL DEFAULT true,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`;
      await sql`
        CREATE TABLE IF NOT EXISTS premium_purchases (
          id BIGSERIAL PRIMARY KEY,
          item_id BIGINT NOT NULL,
          buyer_wallet TEXT NOT NULL,
          tx_hash TEXT UNIQUE NOT NULL,
          amount_nomo NUMERIC NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (item_id, buyer_wallet)
        )`;
      await sql`ALTER TABLE premium_items ADD COLUMN IF NOT EXISTS category TEXT`;
      await sql`CREATE UNIQUE INDEX IF NOT EXISTS premium_items_media_url_unique ON premium_items(media_url)`;
      if (!objectStorageReady() || !process.env.VENICE_API_KEY) return;
      let generationFailed = false;
      await Promise.all(GENERATED_ITEMS.map(async (item) => {
        const mediaUrl = `neon:premium/${item.file}.webp`;
        const existing = await sql`SELECT id FROM premium_items WHERE media_url=${mediaUrl} LIMIT 1`;
        if (existing.length) return;
        try {
          const full = await veniceGenerateImage(item.prompt, item.seed);
          const teaser = await sharp(full).resize(320, 320, { fit: "cover" }).blur(28).webp({ quality: 72 }).toBuffer();
          await Promise.all([
            putPrivateObject(`premium/${item.file}.webp`, full, "image/webp"),
            putPrivateObject(`premium-teasers/${item.teaserId}.webp`, teaser, "image/webp"),
          ]);
        } catch (error) {
          generationFailed = true;
          console.error(`Could not prepare premium image for ${item.girl}`, error);
          return;
        }
        await sql`INSERT INTO premium_items (gnome_id,kind,title,category,media_url,teaser_url,price_nomo,active)
          VALUES (${item.girl},'photo',${item.title},'nude',${mediaUrl},
            ${`/api/storage/teaser/premium/${item.teaserId}.webp`},1,true)
          ON CONFLICT (media_url) DO NOTHING`;
      }));
      if (generationFailed) schemaReady = null;
    })();
  }
  return schemaReady;
}

const addr = normalizeWallet;

export type PremiumKind = "photo" | "clip";

export type PremiumItem = {
  id: number;
  girlId: string;
  kind: PremiumKind;
  title: string;
  category: string | null;
  mediaUrl: string;
  teaserUrl: string;
  priceNomo: number;
  active: boolean;
  createdAt: string;
};

type ItemRow = {
  id: string | number;
  gnome_id: string;
  kind: PremiumKind;
  title: string;
  category: string | null;
  media_url: string;
  teaser_url: string;
  price_nomo: string | number;
  active: boolean;
  created_at: string;
};

const mapItem = (r: ItemRow): PremiumItem => ({
  id: Number(r.id),
  girlId: r.gnome_id,
  kind: r.kind,
  title: r.title,
  category: r.category,
  mediaUrl: r.media_url,
  teaserUrl: r.teaser_url,
  priceNomo: Number(r.price_nomo),
  active: r.active,
  createdAt: new Date(r.created_at).toISOString(),
});

export async function createItem(
  girlId: string,
  kind: PremiumKind,
  title: string,
  category: string | null,
  mediaUrl: string,
  teaserUrl: string,
  priceNomo: number,
): Promise<PremiumItem> {
  await ensureSchema();
  const rows = await db()`
    INSERT INTO premium_items (gnome_id, kind, title, category, media_url, teaser_url, price_nomo, active)
    VALUES (${girlId}, ${kind}, ${title}, ${category}, ${mediaUrl}, ${teaserUrl}, ${priceNomo}, false)
    RETURNING *`;
  return mapItem(rows[0] as unknown as ItemRow);
}

export async function itemsForGirl(girlId: string): Promise<PremiumItem[]> {
  await ensureSchema();
  const rows = await db()`
    SELECT * FROM premium_items WHERE gnome_id = ${girlId} AND active ORDER BY kind DESC, created_at ASC`;
  return (rows as unknown as ItemRow[]).map(mapItem);
}

export async function activeItems(): Promise<PremiumItem[]> {
  await ensureSchema();
  const rows = await db()`SELECT * FROM premium_items WHERE active ORDER BY created_at DESC`;
  return (rows as unknown as ItemRow[]).map(mapItem);
}

export async function allItems(): Promise<PremiumItem[]> {
  await ensureSchema();
  const rows = await db()`SELECT * FROM premium_items ORDER BY gnome_id, created_at`;
  return (rows as unknown as ItemRow[]).map(mapItem);
}

export async function getItem(id: number): Promise<PremiumItem | null> {
  await ensureSchema();
  const rows = await db()`SELECT * FROM premium_items WHERE id = ${id}`;
  return rows.length ? mapItem(rows[0] as unknown as ItemRow) : null;
}

export async function premiumTeaserStatus(teaserUrl: string): Promise<boolean | null> {
  await ensureSchema();
  const rows = await db()`SELECT active FROM premium_items WHERE teaser_url = ${teaserUrl} LIMIT 1`;
  return rows.length ? Boolean(rows[0].active) : null;
}

export async function updateItem(
  id: number,
  patch: { priceNomo?: number; active?: boolean; category?: string },
): Promise<boolean> {
  await ensureSchema();
  const rows = await db()`
    UPDATE premium_items
    SET price_nomo = coalesce(${patch.priceNomo ?? null}::numeric, price_nomo),
        active = coalesce(${patch.active ?? null}::boolean, active),
        category = coalesce(${patch.category ?? null}::text, category)
    WHERE id = ${id}
    RETURNING id`;
  return rows.length > 0;
}

export async function unlockedIds(buyerWallet: string): Promise<number[]> {
  await ensureSchema();
  const rows = await db()`SELECT item_id FROM premium_purchases WHERE buyer_wallet = ${addr(buyerWallet)}`;
  return (rows as unknown as { item_id: string | number }[]).map((r) => Number(r.item_id));
}

export async function hasUnlocked(itemId: number, buyerWallet: string): Promise<boolean> {
  await ensureSchema();
  const rows = await db()`
    SELECT 1 FROM premium_purchases WHERE item_id = ${itemId} AND buyer_wallet = ${addr(buyerWallet)}`;
  return rows.length > 0;
}

// Idempotent on the tx hash and on (item, buyer).
export async function recordUnlock(itemId: number, buyerWallet: string, txHash: string, amountNomo: number): Promise<boolean> {
  await ensureSchema();
  const rows = await db()`
    INSERT INTO premium_purchases (item_id, buyer_wallet, tx_hash, amount_nomo)
    VALUES (${itemId}, ${addr(buyerWallet)}, ${txHash.toLowerCase()}, ${amountNomo})
    ON CONFLICT DO NOTHING
    RETURNING id`;
  return rows.length > 0;
}

export async function premiumRevenue(): Promise<{ sales: number; nomo: number }> {
  await ensureSchema();
  const rows = await db()`SELECT count(*) AS n, coalesce(sum(amount_nomo), 0) AS total FROM premium_purchases`;
  const r = rows[0] as unknown as { n: string; total: string };
  return { sales: Number(r.n), nomo: Number(r.total) };
}
