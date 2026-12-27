import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import jwt from "jsonwebtoken";
import { PGlite } from "@electric-sql/pglite";
import { isFridayUtc } from "../src/lib/payoutPolicy.ts";
import { mp4DurationSeconds } from "../src/lib/mediaValidation.ts";
import { SESSION_MAX_AGE_SECONDS } from "../src/lib/sessionPolicy.ts";
import { GUEST_RECOVERY_ATTEMPTS_PER_HOUR } from "../src/lib/guestAuth.ts";

function statements(file, endMarker) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8").split(endMarker)[0];
  return [...source.matchAll(/await sql`([\s\S]*?)`;/g)].map((match) => match[1]);
}

async function fixture() {
  const db = new PGlite();
  await db.exec(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
  for (const statement of statements("../src/lib/creatorPhase2.ts", "export type VerificationStatus")) await db.exec(statement);
  for (const statement of statements("../src/lib/earnings.ts", "const addr =")) {
    if (statement.includes("${")) continue;
    await db.exec(statement);
  }
  for (const statement of statements("../src/lib/guestAuth.ts", "export const ensureGuestSchema")) await db.exec(statement);
  await db.exec(`CREATE TABLE premium_purchases(id BIGSERIAL PRIMARY KEY,item_id BIGINT,buyer_wallet TEXT,tx_hash TEXT UNIQUE,amount_nomo NUMERIC,UNIQUE(item_id,buyer_wallet));
    CREATE TABLE creator_purchases(id BIGSERIAL PRIMARY KEY,post_id BIGINT,buyer_wallet TEXT,creator_wallet TEXT,creator_tx_hash TEXT UNIQUE,treasury_tx_hash TEXT UNIQUE,amount_nomo NUMERIC,UNIQUE(post_id,buyer_wallet));
    CREATE TABLE dm_threads(creator_wallet TEXT,fan_wallet TEXT,messages_left INT,last_message_at TIMESTAMPTZ,PRIMARY KEY(creator_wallet,fan_wallet));
    CREATE TABLE dm_messages(id BIGSERIAL PRIMARY KEY,creator_wallet TEXT,fan_wallet TEXT,body TEXT);
    CREATE TABLE dm_purchases(id BIGSERIAL PRIMARY KEY,creator_wallet TEXT,fan_wallet TEXT);`);
  return db;
}

const scalar = async (db, query, params = []) => (await db.query(query, params)).rows[0];

test("marketplace purchases charge once and split creator and house revenue", async () => {
  const db = await fixture();
  try {
    await db.exec(`INSERT INTO creators(wallet,display_name,verification_status) VALUES('seller','Seller','approved');
      INSERT INTO credit_balances(wallet,balance) VALUES('guest:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',30);
      INSERT INTO marketplace_listings(seller_wallet,title,category,kind,price_credits,status,published)
        VALUES('seller','Original','glamour','photo',12.34,'approved',true),
              ('house','Official','glamour','photo',3.00,'approved',true);`);
    const guest = "guest:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    assert.equal((await scalar(db, "SELECT buy_marketplace_listing(1,$1) AS result", [guest])).result, "ok");
    assert.equal((await scalar(db, "SELECT buy_marketplace_listing(1,$1) AS result", [guest])).result, "duplicate");
    assert.equal(Number((await scalar(db, "SELECT balance FROM credit_balances WHERE wallet=$1", [guest])).balance), 17.66);
    const sale = await scalar(db, "SELECT price_credits,creator_cut,platform_cut FROM marketplace_purchases WHERE listing_id=1");
    assert.equal(Number(sale.creator_cut), 9.872);
    assert.equal(Number(sale.platform_cut), 2.468);
    assert.equal(Number(sale.creator_cut) + Number(sale.platform_cut), Number(sale.price_credits));
    assert.equal((await scalar(db, "SELECT buy_marketplace_listing(2,$1) AS result", [guest])).result, "ok");
    const house = await scalar(db, "SELECT creator_cut,platform_cut FROM marketplace_purchases WHERE listing_id=2");
    assert.equal(Number(house.creator_cut), 0);
    assert.equal(Number(house.platform_cut), 3);
    assert.equal(Number((await scalar(db, "SELECT count(*) AS n FROM marketplace_purchases WHERE listing_id=1")).n), 1);
    assert.equal(Number((await scalar(db, "SELECT count(*) AS n FROM creator_ledger WHERE reason='marketplace:1'")).n), 1);
  } finally { await db.close(); }
});

test("insufficient balance and parallel repeats cannot double charge", async () => {
  const db = await fixture();
  try {
    await db.exec(`INSERT INTO creators(wallet,display_name,verification_status) VALUES('seller','Seller','approved');
      INSERT INTO credit_balances(wallet,balance) VALUES('buyer',5);
      INSERT INTO marketplace_listings(seller_wallet,title,category,kind,price_credits,status,published)
        VALUES('seller','Too much','glamour','photo',6,'approved',true),
              ('seller','Enough','glamour','photo',4,'approved',true);`);
    assert.equal((await scalar(db, "SELECT buy_marketplace_listing(1,'buyer') AS result")).result, "insufficient");
    const results = await Promise.all([1, 2].map(() => scalar(db, "SELECT buy_marketplace_listing(2,'buyer') AS result")));
    assert.deepEqual(results.map((r) => r.result).sort(), ["duplicate", "ok"]);
    assert.equal(Number((await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='buyer'")).balance), 1);
    assert.equal(Number((await scalar(db, "SELECT count(*) AS n FROM marketplace_purchases")).n), 1);
  } finally { await db.close(); }
});

test("weekly payout holds earnings once and enforces $10 minimum", async () => {
  const db = await fixture();
  try {
    await db.exec(`INSERT INTO creators(wallet,display_name,verification_status) VALUES('seller','Seller','approved');
      INSERT INTO creator_balances(wallet,balance,lifetime) VALUES('seller',50,50);`);
    assert.equal((await scalar(db, "SELECT request_weekly_creator_payout('seller',9.99,'wallet') AS id")).id, null);
    const first = await scalar(db, "SELECT request_weekly_creator_payout('seller',20,'wallet') AS id");
    assert.ok(Number(first.id) > 0);
    assert.equal((await scalar(db, "SELECT request_weekly_creator_payout('seller',20,'wallet') AS id")).id, null);
    assert.equal(Number((await scalar(db, "SELECT balance FROM creator_balances WHERE wallet='seller'")).balance), 30);
    assert.equal(Number((await scalar(db, "SELECT count(*) AS n FROM payouts WHERE wallet='seller' AND status='pending'")).n), 1);
    assert.equal(Number((await scalar(db, "SELECT count(*) AS n FROM creator_ledger WHERE reason='cashout:requested'")).n), 1);
  } finally { await db.close(); }
});

test("guest recovery stays hashed; conversion moves credits and purchases once", async () => {
  const db = await fixture();
  try {
    const guest = "guest:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const code = randomBytes(32).toString("hex");
    const hash = createHash("sha256").update(code).digest("hex");
    await db.query("INSERT INTO guest_accounts(wallet,recovery_hash) VALUES($1,$2)", [guest, hash]);
    await db.query("INSERT INTO credit_balances(wallet,balance) VALUES($1,15),('wallet',2)", [guest]);
    await db.query("INSERT INTO credit_ledger(wallet,delta,reason) VALUES($1,15,'topup')", [guest]);
    await db.query("INSERT INTO premium_purchases(item_id,buyer_wallet,tx_hash,amount_nomo) VALUES(1,$1,'premium-tx',1)", [guest]);
    await db.exec("INSERT INTO creators(wallet,display_name,verification_status) VALUES('seller','Seller','approved');");
    await db.exec("INSERT INTO marketplace_listings(seller_wallet,title,category,kind,price_credits,status,published) VALUES('seller','Item','glamour','photo',2,'approved',true);");
    await db.query("INSERT INTO marketplace_purchases(listing_id,buyer_wallet,seller_wallet,price_credits,creator_cut,platform_cut) VALUES(1,$1,'seller',2,1.6,0.4)", [guest]);
    assert.equal((await scalar(db, "SELECT recovery_hash FROM guest_accounts WHERE wallet=$1", [guest])).recovery_hash, hash);
    assert.notEqual(hash, code);
    assert.equal((await scalar(db, "SELECT wallet FROM guest_accounts WHERE recovery_hash=$1 AND upgraded_to IS NULL", [createHash("sha256").update(code).digest("hex")])).wallet, guest);
    assert.equal((await db.query("SELECT wallet FROM guest_accounts WHERE recovery_hash=$1", [createHash("sha256").update("wrong code").digest("hex")])).rows.length, 0);
    for (let attempt = 1; attempt <= GUEST_RECOVERY_ATTEMPTS_PER_HOUR + 1; attempt++) {
      const count = await scalar(db, `INSERT INTO guest_auth_limits(scope,key_hash,bucket,request_count)
        VALUES('recover','same-client',1,1) ON CONFLICT(scope,key_hash,bucket)
        DO UPDATE SET request_count=guest_auth_limits.request_count+1 RETURNING request_count`);
      assert.equal(Number(count.request_count) <= GUEST_RECOVERY_ATTEMPTS_PER_HOUR, attempt <= GUEST_RECOVERY_ATTEMPTS_PER_HOUR);
    }
    assert.equal((await scalar(db, "SELECT upgrade_guest_account($1,'wallet') AS result", [guest])).result, "ok");
    assert.equal((await scalar(db, "SELECT upgrade_guest_account($1,'wallet') AS result", [guest])).result, "unavailable");
    assert.equal(Number((await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='wallet'")).balance), 17);
    assert.equal(Number((await scalar(db, "SELECT count(*) AS n FROM premium_purchases WHERE buyer_wallet='wallet'")).n), 1);
    assert.equal(Number((await scalar(db, "SELECT count(*) AS n FROM marketplace_purchases WHERE buyer_wallet='wallet'")).n), 1);
    assert.equal(Number((await scalar(db, "SELECT count(*) AS n FROM credit_ledger WHERE wallet='wallet' AND reason='topup'")).n), 1);
    assert.equal(Number((await scalar(db, "SELECT count(*) AS n FROM guest_accounts WHERE recovery_hash=$1 AND upgraded_to IS NULL", [hash])).n), 0);
    const late = await scalar(db, `WITH guest AS MATERIALIZED (
      SELECT upgraded_to FROM guest_accounts WHERE wallet=$1 FOR UPDATE
    ), destination AS (
      SELECT coalesce((SELECT upgraded_to FROM guest),$1) AS wallet
    ), l AS (
      INSERT INTO credit_ledger(wallet,delta,reason,tx_hash)
      SELECT wallet,5,'guest_order','late-tx' FROM destination
      ON CONFLICT(tx_hash) DO NOTHING RETURNING wallet,delta
    ) INSERT INTO credit_balances(wallet,balance) SELECT wallet,delta FROM l
      ON CONFLICT(wallet) DO UPDATE SET balance=credit_balances.balance+EXCLUDED.balance
      RETURNING balance`, [guest]);
    assert.equal(Number(late.balance), 22);
    assert.equal(Number((await scalar(db, "SELECT count(*) AS n FROM credit_balances WHERE wallet=$1", [guest])).n), 0);
  } finally { await db.close(); }
});

test("private file authorization follows purchase and moderation state", async () => {
  const db = await fixture();
  try {
    await db.exec(`INSERT INTO creators(wallet,display_name,verification_status) VALUES('seller','Seller','approved');
      INSERT INTO marketplace_assets(owner_wallet,content_type,bytes) VALUES
        ('seller','image/webp','\\x00'),('seller','image/jpeg','\\x00');
      INSERT INTO marketplace_listings(seller_wallet,title,category,kind,price_credits,asset_id,preview_id,status,published)
        VALUES('seller','Private','glamour','photo',2,1,2,'approved',true);
      INSERT INTO credit_balances(wallet,balance) VALUES('buyer',3);`);
    const may = async (asset, wallet = null, owner = false) => (await scalar(db,
      "SELECT can_view_marketplace_asset($1,$2,$3) AS allowed", [asset, wallet, owner])).allowed;
    assert.equal(await may(1), false);
    assert.equal(await may(2), true);
    assert.equal(await may(1, "seller"), true);
    assert.equal(await may(1, "buyer"), false);
    assert.equal(await may(1, null, true), true);
    assert.equal((await scalar(db, "SELECT buy_marketplace_listing(1,'buyer') AS result")).result, "ok");
    assert.equal(await may(1, "buyer"), true);
    await db.exec("UPDATE marketplace_listings SET published=false WHERE id=1;");
    assert.equal(await may(2), false);
    assert.equal(await may(1, "buyer"), true);
    await db.exec("UPDATE marketplace_listings SET status='removed' WHERE id=1;");
    assert.equal(await may(1, "buyer"), false);
  } finally { await db.close(); }
});

test("suspended creators cannot sell", async () => {
  const db = await fixture();
  try {
    await db.exec(`INSERT INTO creators(wallet,display_name,verification_status) VALUES('seller','Seller','suspended');
      INSERT INTO credit_balances(wallet,balance) VALUES('buyer',10);
      INSERT INTO marketplace_listings(seller_wallet,title,category,kind,price_credits,status,published)
        VALUES('seller','Hidden','glamour','photo',2,'approved',true);`);
    assert.equal((await scalar(db, "SELECT buy_marketplace_listing(1,'buyer') AS result")).result, "unavailable");
    assert.equal(Number((await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='buyer'")).balance), 10);
  } finally { await db.close(); }
});

test("owner cannot approve without adult ID review; decision purges ID", async () => {
  const db = await fixture();
  try {
    await db.exec("INSERT INTO creators(wallet,display_name) VALUES('applicant','Applicant');");
    assert.equal((await scalar(db, "SELECT review_creator_application('applicant','approved','','owner') AS ok")).ok, false);
    await db.exec(`INSERT INTO creator_applications(wallet,legal_name,birth_date,document_type,document_data,
      terms_accepted_at,ownership_accepted_at,consent_accepted_at,terms_version)
      VALUES('applicant','Legal Name',(current_date - interval '17 years')::date,'image/jpeg','\\x00',now(),now(),now(),'2026-12-27');`);
    assert.equal((await scalar(db, "SELECT review_creator_application('applicant','approved','','owner') AS ok")).ok, false);
    await db.exec("DELETE FROM creator_applications WHERE wallet='applicant';");
    await db.exec(`INSERT INTO creator_applications(wallet,legal_name,birth_date,document_type,document_data,
      terms_accepted_at,ownership_accepted_at,consent_accepted_at,terms_version)
      VALUES('applicant','Legal Name','2000-01-01','image/jpeg','\\x00',now(),now(),now(),'2026-12-27');`);
    assert.equal((await scalar(db, "SELECT review_creator_application('applicant','approved','','owner') AS ok")).ok, true);
    assert.equal((await scalar(db, "SELECT document_data IS NULL AS purged FROM creator_applications WHERE wallet='applicant'")).purged, true);
    assert.equal((await scalar(db, "SELECT review_creator_application('applicant','suspended','report','owner') AS ok")).ok, true);
    assert.equal((await scalar(db, "SELECT review_creator_application('applicant','approved','reinstated','owner') AS ok")).ok, true);
    assert.equal(Number((await scalar(db, "SELECT count(*) AS n FROM marketplace_audit WHERE subject='applicant'")).n), 3);
  } finally { await db.close(); }
});

test("bundle purchase unlocks its component files without exposing them publicly", async () => {
  const db = await fixture();
  try {
    await db.exec(`INSERT INTO creators(wallet,display_name,verification_status) VALUES('seller','Seller','approved');
      INSERT INTO marketplace_assets(owner_wallet,content_type,bytes) VALUES('seller','image/webp','\\x00'),('seller','image/webp','\\x00');
      INSERT INTO marketplace_listings(seller_wallet,title,category,kind,price_credits,asset_id,status,published)
        VALUES('seller','One','glamour','photo',2,1,'approved',true),('seller','Two','glamour','photo',2,2,'approved',true);
      INSERT INTO marketplace_listings(seller_wallet,title,category,kind,price_credits,bundle_ids,status,published)
        VALUES('seller','Pair','glamour','bundle',3,ARRAY[1,2]::bigint[],'approved',true);
      INSERT INTO credit_balances(wallet,balance) VALUES('buyer',3);`);
    assert.equal((await scalar(db, "SELECT can_view_marketplace_asset(1,'buyer',false) AS allowed")).allowed, false);
    assert.equal((await scalar(db, "SELECT buy_marketplace_listing(3,'buyer') AS result")).result, "ok");
    assert.equal((await scalar(db, "SELECT can_view_marketplace_asset(1,'buyer',false) AS allowed")).allowed, true);
    assert.equal((await scalar(db, "SELECT can_view_marketplace_asset(2,'buyer',false) AS allowed")).allowed, true);
    assert.equal((await scalar(db, "SELECT can_view_marketplace_asset(1,NULL,false) AS allowed")).allowed, false);
  } finally { await db.close(); }
});

test("session tokens expire after 24 hours", () => {
  const secret = randomBytes(32).toString("hex");
  const issued = 1_700_000_000;
  const token = jwt.sign({ wallet: "guest:cccccccccccccccccccccccccccccccc", iat: issued }, secret, { expiresIn: SESSION_MAX_AGE_SECONDS });
  assert.equal(jwt.verify(token, secret, { clockTimestamp: issued + SESSION_MAX_AGE_SECONDS - 1 }).wallet.startsWith("guest:"), true);
  assert.throws(() => jwt.verify(token, secret, { clockTimestamp: issued + SESSION_MAX_AGE_SECONDS }), jwt.TokenExpiredError);
});

test("Friday processing and MP4 duration use server-side rules", () => {
  assert.equal(isFridayUtc(new Date("2026-12-25T12:00:00Z")), true);
  assert.equal(isFridayUtc(new Date("2026-12-24T23:59:59Z")), false);
  const box = (kind, data) => {
    const boxBytes = Buffer.alloc(8 + data.length);
    boxBytes.writeUInt32BE(boxBytes.length, 0);
    boxBytes.write(kind, 4, "ascii");
    data.copy(boxBytes, 8);
    return boxBytes;
  };
  const movie = (seconds) => {
    const mvhd = Buffer.alloc(20);
    mvhd.writeUInt32BE(1000, 12);
    mvhd.writeUInt32BE(seconds * 1000, 16);
    return Buffer.concat([box("ftyp", Buffer.from("isomavc1")), box("moov", box("mvhd", mvhd))]);
  };
  assert.equal(mp4DurationSeconds(movie(5)), 5);
  assert.equal(mp4DurationSeconds(movie(31)), 31);
  assert.equal(mp4DurationSeconds(Buffer.from("not a movie")), null);
});
