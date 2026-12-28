import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

function functionSql(file, name) {
  const source = readFileSync(new URL(`../src/lib/${file}`, import.meta.url), "utf8");
  const match = source.match(new RegExp(`CREATE OR REPLACE FUNCTION ${name}\\([\\s\\S]*?END \\$\\$`));
  assert.ok(match, `${name} exists in ${file}`);
  return match[0];
}

async function database() {
  const db = new PGlite();
  await db.exec(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
  await db.exec(`
    CREATE TABLE premium_items(id BIGINT PRIMARY KEY,price_nomo NUMERIC NOT NULL,active BOOLEAN NOT NULL);
    CREATE TABLE premium_purchases(item_id BIGINT,buyer_wallet TEXT,tx_hash TEXT UNIQUE,amount_nomo NUMERIC,UNIQUE(item_id,buyer_wallet));
    CREATE TABLE vip_credit_purchases(wallet TEXT,request_id UUID,expires_at TIMESTAMPTZ,PRIMARY KEY(wallet,request_id));
    CREATE TABLE ad_media(id TEXT PRIMARY KEY,wallet TEXT,media_type TEXT,ad_id BIGINT,created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE ad_slots(id BIGSERIAL PRIMARY KEY,wallet TEXT,media_url TEXT,media_id TEXT,media_type TEXT,link_url TEXT,price_credits NUMERIC,tx_hash TEXT UNIQUE);
    CREATE TABLE guest_accounts(wallet TEXT PRIMARY KEY,converted_to TEXT,converted_at TIMESTAMPTZ);
    CREATE TABLE guest_credit_orders(id TEXT PRIMARY KEY,wallet TEXT,chain TEXT,asset TEXT,token TEXT,amount_base NUMERIC,
      status TEXT,transaction_id TEXT,created_at TIMESTAMPTZ,open_until TIMESTAMPTZ,reserve_until TIMESTAMPTZ,
      created_block BIGINT,paid_at TIMESTAMPTZ,amount_reserved BOOLEAN DEFAULT true);
    CREATE TABLE guest_incoming_payments(id TEXT PRIMARY KEY,chain TEXT,asset TEXT,token TEXT,transaction_id TEXT,
      amount_base NUMERIC,received_at TIMESTAMPTZ,block_number BIGINT,status TEXT,order_id TEXT);
    CREATE TABLE guest_order_assignment_log(id TEXT PRIMARY KEY,payment_id TEXT,order_id TEXT,transaction_id TEXT,owner_wallet TEXT);
    CREATE TABLE redeemed_txs(tx_hash TEXT PRIMARY KEY,purpose TEXT,created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE guest_conversion_nonces(id UUID PRIMARY KEY,guest_wallet TEXT,target_wallet TEXT,expires_at TIMESTAMPTZ);
    CREATE TABLE guest_conversion_log(guest_wallet TEXT PRIMARY KEY,target_wallet TEXT,credits_moved NUMERIC,created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE dm_threads(creator_wallet TEXT,fan_wallet TEXT,messages_left INT,last_message_at TIMESTAMPTZ,
      creator_read_at TIMESTAMPTZ DEFAULT 'epoch',fan_read_at TIMESTAMPTZ DEFAULT 'epoch',PRIMARY KEY(creator_wallet,fan_wallet));
    CREATE TABLE dm_messages(id BIGSERIAL PRIMARY KEY,creator_wallet TEXT,fan_wallet TEXT,from_creator BOOLEAN,body TEXT);
    CREATE TABLE dm_purchases(id BIGSERIAL PRIMARY KEY,creator_wallet TEXT,fan_wallet TEXT,messages INT,
      creator_amount_nomo NUMERIC,creator_tx_hash TEXT UNIQUE,treasury_tx_hash TEXT UNIQUE);
    CREATE TABLE creator_tool_jobs(id UUID PRIMARY KEY,wallet TEXT,kind TEXT,prompt TEXT,price NUMERIC,voice_id TEXT,
      charged BOOLEAN,status TEXT DEFAULT 'processing',refunded BOOLEAN DEFAULT false,error TEXT,poll_started_at TIMESTAMPTZ,
      queue_id TEXT,created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE image_generation_jobs(id UUID PRIMARY KEY,wallet TEXT,girl_id TEXT,price NUMERIC,
      status TEXT DEFAULT 'processing',created_at TIMESTAMPTZ DEFAULT now(),finished_at TIMESTAMPTZ);
    CREATE TABLE chat_message_reservations(id TEXT PRIMARY KEY,wallet TEXT,charged BOOLEAN,refunded BOOLEAN DEFAULT false,
      completed BOOLEAN DEFAULT false,created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE payouts(id BIGINT PRIMARY KEY,wallet TEXT,amount NUMERIC,payout_wallet TEXT,status TEXT,
      tx_hash TEXT UNIQUE,resolved_at TIMESTAMPTZ);
  `);
  for (const [file, names] of [
    ["creditPurchases.ts", ["purchase_premium_credit", "purchase_vip_credit", "submit_ad_credit"]],
    ["txGuard.ts", ["redeem_verified_credits"]],
    ["guestOrders.ts", ["settle_guest_order", "recover_interrupted_guest_order"]],
    ["creatorTools.ts", ["create_charged_tool_job", "refund_tool_job"]],
    ["imageJobs.ts", ["charge_image_job", "refund_image_job"]],
    ["credits.ts", ["reserve_chat_message", "refund_chat_message"]],
    ["earnings.ts", ["mark_verified_payout_paid"]],
    ["guestConversion.ts", ["convert_guest_wallet"]],
  ]) for (const name of names) await db.exec(functionSql(file, name));
  return db;
}

const scalar = async (db, sql, params = []) => Object.values((await db.query(sql, params)).rows[0])[0];

test("payment, refund, and conversion transactions", async (t) => {
  const db = await database();
  try {
    await t.test("premium purchase is idempotent under concurrent requests", async () => {
      await db.exec("INSERT INTO credit_balances(wallet,balance) VALUES('buyer',100); INSERT INTO premium_items VALUES(1,5,true)");
      const results = await Promise.all(Array.from({ length: 5 }, (_, n) => scalar(db,
        "SELECT purchase_premium_credit('buyer',1,$1)", [`credits:${n}`])));
      assert.deepEqual(results.sort(), ["already", "already", "already", "already", "ok"]);
      assert.equal(Number(await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='buyer'")), 95);
      assert.equal(Number(await scalar(db, "SELECT count(*) FROM premium_purchases")), 1);
    });
    await t.test("an exception after debit rolls the entire purchase back", async () => {
      await db.exec(`INSERT INTO premium_items VALUES(2,7,true);
        CREATE FUNCTION reject_purchase() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$;
        CREATE TRIGGER reject_purchase BEFORE INSERT ON premium_purchases FOR EACH ROW EXECUTE FUNCTION reject_purchase()`);
      await assert.rejects(scalar(db, "SELECT purchase_premium_credit('buyer',2,'credits:fail')"));
      assert.equal(Number(await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='buyer'")), 95);
      await db.exec("DROP TRIGGER reject_purchase ON premium_purchases; DROP FUNCTION reject_purchase()");
    });
    await t.test("VIP retry and duplicate ad submission charge once", async () => {
      const id = "11111111-1111-4111-8111-111111111111";
      const first = await scalar(db, "SELECT purchase_vip_credit('buyer',$1,9.99,30)", [id]);
      const again = await scalar(db, "SELECT purchase_vip_credit('buyer',$1,9.99,30)", [id]);
      assert.equal(new Date(first).getTime(), new Date(again).getTime());
      await db.exec("INSERT INTO ad_media(id,wallet,media_type) VALUES('ad1','buyer','image')");
      assert.equal(await scalar(db, "SELECT submit_ad_credit('buyer','ad1',NULL,10,'credits:ad1')"), "ok");
      assert.equal(await scalar(db, "SELECT submit_ad_credit('buyer','ad1',NULL,10,'credits:ad2')"), "invalid");
      assert.equal(Number(await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='buyer'")), 75.01);
    });
    await t.test("verified transfer cannot credit twice", async () => {
      assert.equal(Number(await scalar(db, "SELECT redeem_verified_credits('buyer',3,'0xpaid')")), 78.01);
      assert.equal(await scalar(db, "SELECT redeem_verified_credits('buyer',3,'0xpaid')"), null);
    });
    await t.test("guest settlement checks exact token, amount, time and blocks", async () => {
      await db.exec(`INSERT INTO guest_accounts(wallet) VALUES('guest:one');
        INSERT INTO guest_credit_orders(id,wallet,chain,asset,token,amount_base,status,created_at,open_until,reserve_until,created_block)
          VALUES('o1','guest:one','sol','USDC','mint',5001000,'open',now()-interval '2 hours',now()-interval '1 hour',now()+interval '6 days',100);
        INSERT INTO guest_incoming_payments(id,chain,asset,token,transaction_id,amount_base,received_at,block_number,status)
          VALUES('wrongamount','sol','USDC','mint','tx-wrongamount',5002000,now(),101,'unmatched'),
          ('wrongtoken','sol','USDC','other','tx-wrongtoken',5001000,now(),101,'unmatched'),
          ('before','sol','USDC','mint','tx-before',5001000,now()-interval '3 hours',99,'unmatched'),
          ('late','sol','USDC','mint','tx-late',5001000,now(),101,'unmatched')`);
      for (const id of ["wrongamount", "wrongtoken", "before"]) {
        assert.equal(await scalar(db, "SELECT settle_guest_order('o1',$1,NULL)", [id]), "missed");
      }
      const results = await Promise.all([scalar(db, "SELECT settle_guest_order('o1','late',NULL)"), scalar(db, "SELECT settle_guest_order('o1','late',NULL)")]);
      assert.deepEqual(results.sort(), ["missed", "paid"]);
      assert.equal(Number(await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='guest:one'")), 5.001);
      assert.equal(await scalar(db, "SELECT status FROM guest_credit_orders WHERE id='o1'"), "paid");
      assert.equal(await scalar(db, "SELECT settle_guest_order('o1','late',NULL)"), "missed");
    });
    await t.test("a transfer already used by the connected flow stays unavailable", async () => {
      await db.exec(`INSERT INTO guest_credit_orders(id,wallet,chain,asset,token,amount_base,status,created_at,open_until,reserve_until,created_block)
        VALUES('o2','guest:one','sol','USDC','mint',5001000,'open',now()-interval '1 hour',now()+interval '1 hour',now()+interval '7 days',100);
        INSERT INTO guest_incoming_payments(id,chain,asset,token,transaction_id,amount_base,received_at,block_number,status)
        VALUES('used','sol','USDC','mint','0xpaid',5001000,now(),101,'unmatched')`);
      assert.equal(await scalar(db, "SELECT settle_guest_order('o2','used',NULL)"), "used");
      assert.equal(Number(await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='guest:one'")), 5.001);
    });
    await t.test("interrupted processing recovers credited and uncredited orders", async () => {
      await db.exec(`INSERT INTO guest_credit_orders(id,wallet,chain,asset,token,amount_base,status,transaction_id,created_at,open_until,reserve_until,created_block)
        VALUES('o3','guest:one','sol','USDC','mint',5001000,'processing','tx-abandoned',now()-interval '1 hour',now()+interval '1 hour',now()+interval '7 days',100),
              ('o4','guest:one','sol','USDC','mint',5001000,'processing','tx-late',now()-interval '1 hour',now()+interval '1 hour',now()+interval '7 days',100)`);
      assert.equal(await scalar(db, "SELECT recover_interrupted_guest_order('o3')"), "reset");
      assert.equal(await scalar(db, "SELECT recover_interrupted_guest_order('o4')"), "paid");
    });
    await t.test("creator jobs debit atomically and conversion moves purchases once", async () => {
      const jobId = "22222222-2222-4222-8222-222222222222";
      assert.equal(await scalar(db, "SELECT create_charged_tool_job($1,'buyer','video','fictional adult',5,NULL)", [jobId]), true);
      const afterCharge = Number(await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='buyer'"));
      assert.equal(await scalar(db, "SELECT refund_tool_job($1,'timeout')", [jobId]), true);
      assert.equal(await scalar(db, "SELECT refund_tool_job($1,'timeout')", [jobId]), false);
      assert.equal(Number(await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='buyer'")), afterCharge + 5);
      await db.exec("INSERT INTO premium_purchases(item_id,buyer_wallet,tx_hash,amount_nomo) VALUES(2,'guest:one','credits:old',7)");
      await db.exec(`INSERT INTO dm_threads(creator_wallet,fan_wallet,messages_left,last_message_at)
        VALUES('creator','guest:one',4,now()),('creator','buyer',2,now());
        INSERT INTO dm_messages(creator_wallet,fan_wallet,from_creator,body)
        VALUES('creator','guest:one',false,'hello');
        INSERT INTO dm_purchases(creator_wallet,fan_wallet,messages,creator_amount_nomo,creator_tx_hash,treasury_tx_hash)
        VALUES('creator','guest:one',4,1,'dm-creator','dm-treasury')`);
      const nonce = "33333333-3333-4333-8333-333333333333";
      await db.query("INSERT INTO guest_conversion_nonces VALUES($1,'guest:one','buyer',now()+interval '5 minutes')", [nonce]);
      assert.equal(await scalar(db, "SELECT convert_guest_wallet('guest:one','buyer',$1)", [nonce]), true);
      assert.equal(await scalar(db, "SELECT convert_guest_wallet('guest:one','buyer',$1)", [nonce]), false);
      assert.equal(Number(await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='guest:one'")), 0);
      assert.equal(Number(await scalar(db, "SELECT count(*) FROM premium_purchases WHERE buyer_wallet='buyer'")), 2);
      assert.equal(Number(await scalar(db, "SELECT messages_left FROM dm_threads WHERE fan_wallet='buyer'")), 6);
      assert.equal(await scalar(db, "SELECT fan_wallet FROM dm_messages WHERE body='hello'"), "buyer");
      assert.equal(await scalar(db, "SELECT fan_wallet FROM dm_purchases WHERE creator_tx_hash='dm-creator'"), "buyer");
      await db.exec(`INSERT INTO guest_credit_orders(id,wallet,chain,asset,token,amount_base,status,created_at,open_until,reserve_until,created_block)
        VALUES('after-conversion','guest:one','sol','USDC','mint',3001000,'expired',now()-interval '2 hours',now()-interval '1 hour',now()+interval '6 days',100);
        INSERT INTO guest_incoming_payments(id,chain,asset,token,transaction_id,amount_base,received_at,block_number,status)
        VALUES('late-after-conversion','sol','USDC','mint','tx-after-conversion',3001000,now(),101,'unmatched')`);
      assert.equal(await scalar(db, "SELECT settle_guest_order('after-conversion','late-after-conversion',NULL)"), "paid");
      assert.equal(Number(await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='guest:one'")), 0);
      assert.equal(Number(await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='buyer'")).toFixed(3),
        (afterCharge + 5 + 5.001 + 3.001).toFixed(3));
    });
    await t.test("interrupted image and chat jobs refund once, completed chat stays charged", async () => {
      const first = "44444444-4444-4444-8444-444444444444";
      const second = "55555555-5555-4555-8555-555555555555";
      const before = Number(await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='buyer'"));
      assert.equal(await scalar(db, "SELECT charge_image_job($1,'buyer','sofia',0.5)", [first]), true);
      assert.equal(await scalar(db, "SELECT charge_image_job($1,'buyer','sofia',0.5)", [second]), true);
      await db.query("UPDATE image_generation_jobs SET status='ready' WHERE id=$1", [second]);
      assert.equal(await scalar(db, "SELECT refund_image_job($1)", [first]), true);
      assert.equal(await scalar(db, "SELECT refund_image_job($1)", [first]), false);
      assert.equal(await scalar(db, "SELECT refund_image_job($1)", [second]), false);
      assert.equal(Number(await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='buyer'")), before - 0.5);
      assert.equal(await scalar(db, "SELECT reserve_chat_message('chat-fail','buyer','sofia',0,10,2)"), true);
      assert.equal(await scalar(db, "SELECT reserve_chat_message('chat-race','buyer','sofia',0,10,2)"), false);
      await db.exec("SELECT refund_chat_message('chat-fail',2); SELECT refund_chat_message('chat-fail',2)");
      assert.equal(await scalar(db, "SELECT refunded FROM chat_message_reservations WHERE id='chat-fail'"), true);
      assert.equal(await scalar(db, "SELECT reserve_chat_message('chat-done','buyer','sofia',0,10,2)"), true);
      await db.exec("UPDATE chat_message_reservations SET completed=true WHERE id='chat-done'; SELECT refund_chat_message('chat-done',2)");
      assert.equal(await scalar(db, "SELECT refunded FROM chat_message_reservations WHERE id='chat-done'"), false);
      assert.equal(Number(await scalar(db, "SELECT balance FROM credit_balances WHERE wallet='buyer'")), before - 2.5);
    });
    await t.test("payout transaction claim and paid state commit together", async () => {
      await db.exec("INSERT INTO payouts(id,wallet,amount,payout_wallet,status) VALUES(1,'creator',10,'creator','pending'),(2,'creator',10,'creator','pending')");
      const results = await Promise.all([
        scalar(db, "SELECT mark_verified_payout_paid(1,'0xpayout')"),
        scalar(db, "SELECT mark_verified_payout_paid(1,'0xpayout')"),
      ]);
      assert.deepEqual(results.sort(), [false, true]);
      assert.equal(await scalar(db, "SELECT status FROM payouts WHERE id=1"), "paid");
      assert.equal(await scalar(db, "SELECT count(*) FROM redeemed_txs WHERE tx_hash='0xpayout'"), 1);
      await db.exec(`CREATE FUNCTION reject_payout_update() RETURNS TRIGGER LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'injected failure'; END $$;
        CREATE TRIGGER reject_payout_update BEFORE UPDATE ON payouts FOR EACH ROW EXECUTE FUNCTION reject_payout_update()`);
      await assert.rejects(scalar(db, "SELECT mark_verified_payout_paid(2,'0xfailed-payout')"));
      assert.equal(await scalar(db, "SELECT count(*) FROM redeemed_txs WHERE tx_hash='0xfailed-payout'"), 0);
      assert.equal(await scalar(db, "SELECT status FROM payouts WHERE id=2"), "pending");
    });
  } finally { await db.close(); }
});
