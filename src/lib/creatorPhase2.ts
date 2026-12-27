import { neon } from "@neondatabase/serverless";
import { normalizeWallet } from "@/lib/address";

function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  return neon(process.env.DATABASE_URL);
}

let ready: Promise<void> | null = null;
export function ensureCreatorMarketplace(): Promise<void> {
  if (!ready) ready = (async () => {
    const sql = db();
    await sql`CREATE TABLE IF NOT EXISTS creators (wallet TEXT PRIMARY KEY, display_name TEXT NOT NULL, bio TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
    await sql`ALTER TABLE creators ADD COLUMN IF NOT EXISTS slug TEXT`;
    await sql`ALTER TABLE creators ADD COLUMN IF NOT EXISTS banner_id BIGINT`;
    await sql`ALTER TABLE creators ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'pending'`;
    await sql`ALTER TABLE creators ADD COLUMN IF NOT EXISTS featured BOOLEAN NOT NULL DEFAULT false`;
    await sql`ALTER TABLE creators ADD COLUMN IF NOT EXISTS avatar_url TEXT`;
    await sql`ALTER TABLE creators ADD COLUMN IF NOT EXISTS dm_enabled BOOLEAN NOT NULL DEFAULT false`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS creators_slug_unique ON creators (lower(slug)) WHERE slug IS NOT NULL`;
    await sql`CREATE TABLE IF NOT EXISTS creator_applications (
      wallet TEXT PRIMARY KEY REFERENCES creators(wallet), legal_name TEXT, birth_date DATE,
      document_type TEXT, document_data BYTEA,
      terms_accepted_at TIMESTAMPTZ NOT NULL, ownership_accepted_at TIMESTAMPTZ NOT NULL,
      consent_accepted_at TIMESTAMPTZ NOT NULL, submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      reviewed_at TIMESTAMPTZ, review_note TEXT
    )`;
    await sql`ALTER TABLE creator_applications ADD COLUMN IF NOT EXISTS terms_version TEXT`;
    await sql`CREATE TABLE IF NOT EXISTS marketplace_assets (
      id BIGSERIAL PRIMARY KEY, owner_wallet TEXT NOT NULL, content_type TEXT NOT NULL,
      bytes BYTEA NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
    await sql`CREATE TABLE IF NOT EXISTS marketplace_listings (
      id BIGSERIAL PRIMARY KEY, seller_wallet TEXT NOT NULL, title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '', category TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('photo','clip','bundle')),
      price_credits NUMERIC(12,2) NOT NULL CHECK (price_credits > 0),
      asset_id BIGINT REFERENCES marketplace_assets(id), preview_id BIGINT REFERENCES marketplace_assets(id),
      bundle_ids BIGINT[] NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected','removed')),
      published BOOLEAN NOT NULL DEFAULT false, featured BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
    await sql`ALTER TABLE marketplace_listings ADD COLUMN IF NOT EXISTS girl_id TEXT`;
    await sql`CREATE INDEX IF NOT EXISTS marketplace_listings_live_idx ON marketplace_listings (published, status, created_at DESC)`;
    await sql`CREATE TABLE IF NOT EXISTS marketplace_purchases (
      id BIGSERIAL PRIMARY KEY, listing_id BIGINT NOT NULL REFERENCES marketplace_listings(id), buyer_wallet TEXT NOT NULL,
      seller_wallet TEXT NOT NULL, price_credits NUMERIC(12,2) NOT NULL,
      creator_cut NUMERIC(18,6) NOT NULL, platform_cut NUMERIC(18,6) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (listing_id, buyer_wallet)
    )`;
    await sql`CREATE TABLE IF NOT EXISTS marketplace_audit (
      id BIGSERIAL PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, subject TEXT NOT NULL,
      detail TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
    await sql`CREATE TABLE IF NOT EXISTS creator_balances (
      wallet TEXT PRIMARY KEY, balance NUMERIC NOT NULL DEFAULT 0 CHECK (balance >= 0),
      lifetime NUMERIC NOT NULL DEFAULT 0, updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
    await sql`CREATE TABLE IF NOT EXISTS creator_ledger (
      id BIGSERIAL PRIMARY KEY, wallet TEXT NOT NULL, delta NUMERIC NOT NULL, reason TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
    await sql`CREATE OR REPLACE FUNCTION buy_marketplace_listing(p_id BIGINT, p_buyer TEXT)
      RETURNS TEXT LANGUAGE plpgsql AS $$
      DECLARE v_listing marketplace_listings%ROWTYPE; v_cut NUMERIC(18,6); v_price NUMERIC(12,2);
      BEGIN
        PERFORM pg_advisory_xact_lock(hashtextextended('market:' || p_id::text || ':' || p_buyer, 0));
        SELECT * INTO v_listing FROM marketplace_listings WHERE id = p_id;
        IF NOT FOUND OR v_listing.status <> 'approved' OR NOT v_listing.published THEN RETURN 'unavailable'; END IF;
        IF v_listing.seller_wallet = p_buyer THEN RETURN 'own'; END IF;
        IF v_listing.seller_wallet <> 'house' AND NOT EXISTS
          (SELECT 1 FROM creators WHERE wallet=v_listing.seller_wallet AND verification_status='approved') THEN RETURN 'unavailable'; END IF;
        IF EXISTS (SELECT 1 FROM marketplace_purchases WHERE listing_id=p_id AND buyer_wallet=p_buyer) THEN RETURN 'duplicate'; END IF;
        v_price := v_listing.price_credits;
        UPDATE credit_balances SET balance=balance-v_price, updated_at=now()
          WHERE wallet=p_buyer AND balance >= v_price;
        IF NOT FOUND THEN RETURN 'insufficient'; END IF;
        v_cut := CASE WHEN v_listing.seller_wallet='house' THEN 0 ELSE round(v_price*0.8,6) END;
        INSERT INTO marketplace_purchases (listing_id,buyer_wallet,seller_wallet,price_credits,creator_cut,platform_cut)
          VALUES (p_id,p_buyer,v_listing.seller_wallet,v_price,v_cut,v_price-v_cut);
        INSERT INTO credit_ledger (wallet,delta,reason) VALUES (p_buyer,-v_price,'marketplace:' || p_id::text);
        IF v_cut > 0 THEN
          INSERT INTO creator_balances (wallet,balance,lifetime) VALUES (v_listing.seller_wallet,v_cut,v_cut)
            ON CONFLICT (wallet) DO UPDATE SET balance=creator_balances.balance+EXCLUDED.balance,
              lifetime=creator_balances.lifetime+EXCLUDED.lifetime,updated_at=now();
          INSERT INTO creator_ledger (wallet,delta,reason) VALUES (v_listing.seller_wallet,v_cut,'marketplace:' || p_id::text);
        END IF;
        INSERT INTO marketplace_audit (actor,action,subject,detail) VALUES (p_buyer,'purchase',p_id::text,v_price::text);
        RETURN 'ok';
      END $$`;
    await sql`CREATE OR REPLACE FUNCTION can_view_marketplace_asset(p_asset BIGINT,p_wallet TEXT,p_owner BOOLEAN)
      RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
      SELECT p_owner OR EXISTS (
        SELECT 1 FROM creators c WHERE c.banner_id=p_asset AND c.verification_status='approved'
      ) OR EXISTS (
        SELECT 1 FROM marketplace_listings l LEFT JOIN creators c ON c.wallet=l.seller_wallet
        WHERE (l.asset_id=p_asset OR l.preview_id=p_asset) AND (
          p_wallet=l.seller_wallet OR
          (l.status='approved' AND (l.seller_wallet='house' OR c.verification_status='approved') AND (
            (l.preview_id=p_asset AND l.published) OR
            (l.asset_id=p_asset AND p_wallet IS NOT NULL AND EXISTS (
              SELECT 1 FROM marketplace_purchases p JOIN marketplace_listings b ON b.id=p.listing_id
              WHERE p.buyer_wallet=p_wallet AND (p.listing_id=l.id OR l.id=ANY(b.bundle_ids))
            ))
          ))
        )
      ) $$`;
    await sql`CREATE OR REPLACE FUNCTION review_creator_application(p_wallet TEXT,p_status TEXT,p_note TEXT,p_actor TEXT)
      RETURNS BOOLEAN LANGUAGE plpgsql AS $$
      DECLARE v_current TEXT;
      BEGIN
        SELECT verification_status INTO v_current FROM creators WHERE wallet=p_wallet FOR UPDATE;
        IF NOT FOUND OR p_status NOT IN ('approved','rejected','suspended') THEN RETURN false; END IF;
        IF p_status='approved' THEN
          IF v_current='suspended' THEN
            IF NOT EXISTS(SELECT 1 FROM marketplace_audit WHERE subject=p_wallet AND action='creator_approved') THEN RETURN false; END IF;
          ELSIF NOT EXISTS(
            SELECT 1 FROM creator_applications a WHERE a.wallet=p_wallet AND a.document_data IS NOT NULL
              AND a.birth_date <= (now() AT TIME ZONE 'UTC')::date - interval '18 years'
              AND a.terms_accepted_at IS NOT NULL AND a.ownership_accepted_at IS NOT NULL AND a.consent_accepted_at IS NOT NULL
          ) THEN RETURN false;
          END IF;
        END IF;
        UPDATE creators SET verification_status=p_status,
          dm_enabled=CASE WHEN p_status='approved' THEN dm_enabled ELSE false END WHERE wallet=p_wallet;
        UPDATE creator_applications SET legal_name=NULL,birth_date=NULL,document_type=NULL,document_data=NULL,
          reviewed_at=now(),review_note=p_note WHERE wallet=p_wallet;
        IF p_status='suspended' THEN UPDATE marketplace_listings SET published=false WHERE seller_wallet=p_wallet; END IF;
        INSERT INTO marketplace_audit(actor,action,subject,detail)
          VALUES(p_actor,'creator_' || p_status,p_wallet,p_note);
        RETURN true;
      END $$`;
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

export type VerificationStatus = "pending" | "approved" | "rejected" | "suspended";
export type CreatorApplication = {
  wallet: string; displayName: string; bio: string | null; slug: string | null;
  avatarUrl: string | null; bannerId: number | null; featured: boolean;
  verificationStatus: VerificationStatus; submittedAt: string | null; reviewNote: string | null;
  legalName: string | null; birthDate: string | null;
};

function application(row: Record<string, unknown>): CreatorApplication {
  return {
    wallet: String(row.wallet), displayName: String(row.display_name), bio: row.bio ? String(row.bio) : null,
    slug: row.slug ? String(row.slug) : null, avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    bannerId: row.banner_id ? Number(row.banner_id) : null, featured: Boolean(row.featured),
    verificationStatus: String(row.verification_status) as VerificationStatus,
    submittedAt: row.submitted_at ? new Date(String(row.submitted_at)).toISOString() : null,
    reviewNote: row.review_note ? String(row.review_note) : null,
    legalName: row.legal_name ? String(row.legal_name) : null,
    birthDate: row.birth_date ? new Date(String(row.birth_date)).toISOString().slice(0, 10) : null,
  };
}

export async function creatorProfile(walletOrSlug: string): Promise<CreatorApplication | null> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT c.*, a.submitted_at, a.review_note FROM creators c
    LEFT JOIN creator_applications a ON a.wallet=c.wallet
    WHERE c.wallet=${normalizeWallet(walletOrSlug)} OR lower(c.slug)=lower(${walletOrSlug}) LIMIT 1`;
  return rows.length ? application(rows[0]) : null;
}

export async function submitApplication(wallet: string, data: {
  displayName: string; bio: string; slug: string; legalName: string; birthDate: string;
  documentType: string; document: Buffer;
}): Promise<CreatorApplication> {
  await ensureCreatorMarketplace();
  const sql = db();
  const w = normalizeWallet(wallet);
  await sql`INSERT INTO creators (wallet,display_name,bio,slug,verification_status)
    VALUES (${w},${data.displayName},${data.bio},${data.slug},'pending')
    ON CONFLICT (wallet) DO UPDATE SET display_name=EXCLUDED.display_name,bio=EXCLUDED.bio,slug=EXCLUDED.slug,
      verification_status='pending' WHERE creators.verification_status IN ('pending','rejected')`;
  await sql`INSERT INTO creator_applications
    (wallet,legal_name,birth_date,document_type,document_data,terms_accepted_at,ownership_accepted_at,consent_accepted_at,submitted_at,terms_version)
    VALUES (${w},${data.legalName},${data.birthDate},${data.documentType},${data.document},now(),now(),now(),now(), '2026-12-27')
    ON CONFLICT (wallet) DO UPDATE SET legal_name=EXCLUDED.legal_name,birth_date=EXCLUDED.birth_date,
      document_type=EXCLUDED.document_type,document_data=EXCLUDED.document_data,submitted_at=now(),review_note=NULL,
      terms_version=EXCLUDED.terms_version,terms_accepted_at=now(),ownership_accepted_at=now(),consent_accepted_at=now()
      WHERE EXISTS (SELECT 1 FROM creators c WHERE c.wallet=${w} AND c.verification_status='pending')`;
  await sql`INSERT INTO marketplace_audit(actor,action,subject) VALUES (${w},'creator_application',${w})`;
  return (await creatorProfile(w))!;
}

export async function applications(): Promise<CreatorApplication[]> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT c.*,a.submitted_at,a.review_note,a.legal_name,a.birth_date FROM creators c
    LEFT JOIN creator_applications a ON a.wallet=c.wallet ORDER BY a.submitted_at DESC NULLS LAST LIMIT 200`;
  return rows.map(application);
}

export async function featuredCreators(): Promise<CreatorApplication[]> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT c.*,a.submitted_at,a.review_note FROM creators c
    LEFT JOIN creator_applications a ON a.wallet=c.wallet
    WHERE c.verification_status='approved' ORDER BY c.featured DESC,c.created_at DESC LIMIT 30`;
  return rows.map(application);
}

export async function featureCreator(wallet: string, actor: string): Promise<boolean> {
  await ensureCreatorMarketplace();
  const rows = await db()`WITH u AS (
    UPDATE creators SET featured=NOT featured WHERE wallet=${normalizeWallet(wallet)} AND verification_status='approved'
    RETURNING wallet
  ) INSERT INTO marketplace_audit(actor,action,subject) SELECT ${actor},'creator_feature',wallet FROM u RETURNING id`;
  return rows.length > 0;
}

export async function applicationDocument(wallet: string): Promise<{ type: string; bytes: Buffer } | null> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT document_type,document_data FROM creator_applications WHERE wallet=${normalizeWallet(wallet)} AND document_data IS NOT NULL`;
  return rows.length ? { type: String(rows[0].document_type), bytes: Buffer.from(rows[0].document_data as Uint8Array) } : null;
}

export async function reviewApplication(wallet: string, status: VerificationStatus, note: string, actor: string): Promise<boolean> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT review_creator_application(${normalizeWallet(wallet)},${status},${note},${actor}) AS ok`;
  return rows[0]?.ok === true;
}

export async function isApprovedCreator(wallet: string): Promise<boolean> {
  return (await creatorProfile(wallet))?.verificationStatus === "approved";
}

export type MarketListing = {
  id: number; sellerWallet: string; title: string; description: string; category: string;
  kind: "photo" | "clip" | "bundle"; priceCredits: number; assetId: number | null;
  previewId: number | null; bundleIds: number[]; status: string; published: boolean; featured: boolean;
  createdAt: string; creatorName?: string; creatorSlug?: string | null; girlId: string | null;
};

function listing(row: Record<string, unknown>): MarketListing {
  return { id: Number(row.id), sellerWallet: String(row.seller_wallet), title: String(row.title),
    description: String(row.description), category: String(row.category),
    kind: String(row.kind) as MarketListing["kind"], priceCredits: Number(row.price_credits),
    assetId: row.asset_id ? Number(row.asset_id) : null, previewId: row.preview_id ? Number(row.preview_id) : null,
    bundleIds: (row.bundle_ids as string[] | number[] | null ?? []).map(Number), status: String(row.status),
    published: Boolean(row.published), featured: Boolean(row.featured),
    createdAt: new Date(String(row.created_at)).toISOString(), girlId: row.girl_id ? String(row.girl_id) : null,
    creatorName: row.creator_name ? String(row.creator_name) : undefined,
    creatorSlug: row.creator_slug ? String(row.creator_slug) : null };
}

export async function storeAsset(wallet: string, type: string, bytes: Buffer): Promise<number> {
  await ensureCreatorMarketplace();
  const rows = await db()`INSERT INTO marketplace_assets(owner_wallet,content_type,bytes)
    VALUES (${normalizeWallet(wallet)},${type},${bytes}) RETURNING id`;
  return Number(rows[0].id);
}

export async function createListing(wallet: string, data: {
  title: string; description: string; category: string; kind: MarketListing["kind"];
  priceCredits: number; assetId: number | null; previewId: number | null; bundleIds: number[]; girlId: string | null;
}): Promise<MarketListing | null> {
  await ensureCreatorMarketplace();
  const w = normalizeWallet(wallet);
  const rows = await db()`INSERT INTO marketplace_listings
    (seller_wallet,title,description,category,kind,price_credits,asset_id,preview_id,bundle_ids,status,girl_id)
    SELECT ${w},${data.title},${data.description},${data.category},${data.kind},${data.priceCredits},
      ${data.assetId},coalesce(${data.previewId},(SELECT preview_id FROM marketplace_listings WHERE id=${data.bundleIds[0] ?? 0})),${data.bundleIds},'pending'
      ,${data.girlId}
    WHERE (${w}='house' OR EXISTS (SELECT 1 FROM creators WHERE wallet=${w} AND verification_status='approved'))
      AND (${data.kind}<>'bundle' OR (cardinality(${data.bundleIds}::bigint[]) BETWEEN 2 AND 10
        AND (SELECT count(*) FROM marketplace_listings WHERE id=ANY(${data.bundleIds}::bigint[])
          AND seller_wallet=${w} AND status='approved' AND published)=cardinality(${data.bundleIds}::bigint[])))
    RETURNING *`;
  return rows.length ? listing(rows[0]) : null;
}

export async function updateCreatorProfile(wallet: string, displayName: string, bio: string, slug: string): Promise<CreatorApplication | null> {
  await ensureCreatorMarketplace();
  const rows = await db()`UPDATE creators SET display_name=${displayName},bio=${bio},slug=${slug}
    WHERE wallet=${normalizeWallet(wallet)} AND verification_status='approved' RETURNING wallet`;
  return rows.length ? creatorProfile(wallet) : null;
}

export async function updateListing(id: number, wallet: string, patch: {
  title?: string; description?: string; category?: string; priceCredits?: number; published?: boolean;
}): Promise<MarketListing | null> {
  await ensureCreatorMarketplace();
  const rows = await db()`UPDATE marketplace_listings SET
    title=coalesce(${patch.title ?? null},title),description=coalesce(${patch.description ?? null},description),
    category=coalesce(${patch.category ?? null},category),price_credits=coalesce(${patch.priceCredits ?? null},price_credits),
    published=CASE WHEN ${patch.published ?? null}::boolean IS NULL THEN published
      WHEN status='approved' THEN ${patch.published ?? null}::boolean ELSE false END,
    status=CASE WHEN ${patch.title !== undefined || patch.description !== undefined || patch.category !== undefined || patch.priceCredits !== undefined}
      THEN 'pending' ELSE status END, updated_at=now()
    WHERE id=${id} AND seller_wallet=${normalizeWallet(wallet)} AND status NOT IN ('removed','rejected') RETURNING *`;
  return rows.length ? listing(rows[0]) : null;
}

export async function reviewListing(id: number, action: "approve" | "reject" | "remove" | "feature", actor: string): Promise<boolean> {
  await ensureCreatorMarketplace();
  const rows = await db()`WITH u AS (
    UPDATE marketplace_listings SET
      status=CASE WHEN ${action}='approve' THEN 'approved' WHEN ${action}='reject' THEN 'rejected'
        WHEN ${action}='remove' THEN 'removed' ELSE status END,
      published=CASE WHEN ${action}='approve' THEN true WHEN ${action} IN ('reject','remove') THEN false ELSE published END,
      featured=CASE WHEN ${action}='feature' THEN NOT featured ELSE featured END, updated_at=now()
    WHERE id=${id} AND (${action} IN ('remove','feature') OR status='pending') RETURNING id
  ) INSERT INTO marketplace_audit(actor,action,subject) SELECT ${actor},${`listing_${action}`},id::text FROM u RETURNING id`;
  return rows.length > 0;
}

export async function listings(filter: "live" | "pending" | "mine" | "library", wallet?: string): Promise<MarketListing[]> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT l.*,c.display_name AS creator_name,c.slug AS creator_slug
    FROM marketplace_listings l LEFT JOIN creators c ON c.wallet=l.seller_wallet
    WHERE (${filter}='live' AND l.status='approved' AND l.published AND (l.seller_wallet='house' OR c.verification_status='approved'))
       OR (${filter}='pending' AND l.status='pending')
       OR (${filter}='mine' AND l.seller_wallet=${wallet ? normalizeWallet(wallet) : ""})
       OR (${filter}='library' AND l.status='approved' AND EXISTS (SELECT 1 FROM marketplace_purchases p
         JOIN marketplace_listings b ON b.id=p.listing_id
         WHERE p.buyer_wallet=${wallet ? normalizeWallet(wallet) : ""}
           AND (p.listing_id=l.id OR l.id=ANY(b.bundle_ids))))
    ORDER BY l.featured DESC,l.created_at DESC LIMIT 200`;
  return rows.map(listing);
}

export async function getListing(id: number): Promise<MarketListing | null> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT * FROM marketplace_listings WHERE id=${id}`;
  return rows.length ? listing(rows[0]) : null;
}

export async function purchased(id: number, buyer: string): Promise<boolean> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT 1 FROM marketplace_purchases WHERE buyer_wallet=${normalizeWallet(buyer)}
    AND (listing_id=${id} OR EXISTS (SELECT 1 FROM marketplace_listings l WHERE l.id=marketplace_purchases.listing_id
      AND l.kind='bundle' AND ${id}=ANY(l.bundle_ids))) LIMIT 1`;
  return rows.length > 0;
}

export async function buyListing(id: number, buyer: string): Promise<string> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT buy_marketplace_listing(${id},${normalizeWallet(buyer)}) AS result`;
  return String(rows[0].result);
}

export async function asset(id: number): Promise<{ ownerWallet: string; type: string; bytes: Buffer } | null> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT owner_wallet,content_type,bytes FROM marketplace_assets WHERE id=${id}`;
  return rows.length ? { ownerWallet: String(rows[0].owner_wallet), type: String(rows[0].content_type),
    bytes: Buffer.from(rows[0].bytes as Uint8Array) } : null;
}

export async function assetReferences(id: number): Promise<{ listingId: number; seller: string; preview: boolean; live: boolean; available: boolean }[]> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT l.id,l.seller_wallet,l.preview_id=${id} AS preview,
    (l.status='approved' AND l.published AND (l.seller_wallet='house' OR c.verification_status='approved')) AS live,
    (l.status='approved' AND (l.seller_wallet='house' OR c.verification_status='approved')) AS available
    FROM marketplace_listings l LEFT JOIN creators c ON c.wallet=l.seller_wallet
    WHERE l.asset_id=${id} OR l.preview_id=${id}`;
  return rows.map((r) => ({ listingId: Number(r.id), seller: String(r.seller_wallet),
    preview: Boolean(r.preview), live: Boolean(r.live), available: Boolean(r.available) }));
}

export async function canViewAsset(id: number, wallet: string | null, owner: boolean): Promise<boolean> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT can_view_marketplace_asset(${id},${wallet ? normalizeWallet(wallet) : null},${owner}) AS allowed`;
  return rows[0]?.allowed === true;
}

export async function publicBannerOwner(id: number): Promise<string | null> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT wallet FROM creators WHERE banner_id=${id} AND verification_status='approved' LIMIT 1`;
  return rows.length ? String(rows[0].wallet) : null;
}

export async function salesFor(wallet: string): Promise<{ id: number; title: string; price: number; creatorCut: number; platformCut: number; createdAt: string }[]> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT p.id,l.title,p.price_credits,p.creator_cut,p.platform_cut,p.created_at
    FROM marketplace_purchases p JOIN marketplace_listings l ON l.id=p.listing_id
    WHERE p.seller_wallet=${normalizeWallet(wallet)} ORDER BY p.created_at DESC LIMIT 100`;
  return rows.map((r) => ({ id: Number(r.id), title: String(r.title), price: Number(r.price_credits),
    creatorCut: Number(r.creator_cut), platformCut: Number(r.platform_cut), createdAt: new Date(String(r.created_at)).toISOString() }));
}

export async function marketplaceTotals(): Promise<{ sales: number; gross: number; commissions: number }> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT count(*) AS sales,coalesce(sum(price_credits),0) AS gross,
    coalesce(sum(platform_cut),0) AS commissions FROM marketplace_purchases`;
  return { sales: Number(rows[0].sales), gross: Number(rows[0].gross), commissions: Number(rows[0].commissions) };
}

export async function recentMarketplaceTransactions(): Promise<{ id: number; listingId: number; buyer: string; seller: string; price: number; creatorCut: number; platformCut: number; createdAt: string }[]> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT * FROM marketplace_purchases ORDER BY created_at DESC LIMIT 100`;
  return rows.map((r) => ({ id: Number(r.id), listingId: Number(r.listing_id), buyer: String(r.buyer_wallet),
    seller: String(r.seller_wallet), price: Number(r.price_credits), creatorCut: Number(r.creator_cut),
    platformCut: Number(r.platform_cut), createdAt: new Date(String(r.created_at)).toISOString() }));
}

export async function recentMarketplaceAudit(): Promise<{ id: number; actor: string; action: string; subject: string; detail: string | null; createdAt: string }[]> {
  await ensureCreatorMarketplace();
  const rows = await db()`SELECT * FROM marketplace_audit ORDER BY created_at DESC LIMIT 100`;
  return rows.map((r) => ({ id: Number(r.id), actor: String(r.actor), action: String(r.action), subject: String(r.subject),
    detail: r.detail ? String(r.detail) : null, createdAt: new Date(String(r.created_at)).toISOString() }));
}
