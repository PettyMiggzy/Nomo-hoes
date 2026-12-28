import { randomInt, randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { parseAbiItem } from "viem";
import { isGuestWallet, normalizeTx, type Chain } from "@/lib/address";
import { publicClient } from "@/lib/auth";
import { creditBalance } from "@/lib/credits";
import { paymentConfig, type PaymentAsset } from "@/lib/payments";
import { PRICING } from "@/lib/pricing";
import { solanaRpc } from "@/lib/solana";

const TOKEN_SCALE = BigInt(1_000_000);
const SCAN_CACHE_MS = 2_000;
const SCAN_BLOCK_SPAN = BigInt(2_000);
const BACKFILL_CHUNKS_PER_SCAN = 4;

function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return neon(url);
}

let schemaReady: Promise<void> | null = null;
async function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const sql = db();
      await sql`CREATE TABLE IF NOT EXISTS guest_credit_orders (
        id TEXT PRIMARY KEY,
        wallet TEXT NOT NULL REFERENCES guest_accounts(wallet),
        pack_name TEXT NOT NULL,
        chain TEXT NOT NULL CHECK (chain IN ('evm','sol')),
        asset TEXT NOT NULL CHECK (asset IN ('USDG','USDC')),
        token TEXT NOT NULL,
        treasury TEXT NOT NULL,
        amount_base NUMERIC(78,0) NOT NULL,
        price_credits NUMERIC(12,2) NOT NULL,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','expired','processing','paid')),
        transaction_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        open_until TIMESTAMPTZ NOT NULL,
        reserve_until TIMESTAMPTZ NOT NULL,
        created_block BIGINT,
        paid_at TIMESTAMPTZ,
        amount_reserved BOOLEAN NOT NULL DEFAULT true
      )`;
      await sql`CREATE UNIQUE INDEX IF NOT EXISTS guest_order_amount_reserved_uq
        ON guest_credit_orders (chain, asset, token, amount_base) WHERE amount_reserved`;
      await sql`CREATE INDEX IF NOT EXISTS guest_order_wallet_created_idx ON guest_credit_orders (wallet, created_at DESC)`;
      await sql`CREATE TABLE IF NOT EXISTS guest_incoming_payments (
        id TEXT PRIMARY KEY,
        chain TEXT NOT NULL CHECK (chain IN ('evm','sol')),
        asset TEXT NOT NULL CHECK (asset IN ('USDG','USDC')),
        token TEXT NOT NULL,
        transaction_id TEXT NOT NULL,
        event_index BIGINT NOT NULL,
        amount_base NUMERIC(78,0) NOT NULL,
        received_at TIMESTAMPTZ NOT NULL,
        block_number BIGINT,
        status TEXT NOT NULL DEFAULT 'unmatched' CHECK (status IN ('unmatched','assigned','already_used')),
        order_id TEXT REFERENCES guest_credit_orders(id),
        discovered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (chain, transaction_id, event_index)
      )`;
      await sql`CREATE INDEX IF NOT EXISTS guest_incoming_unmatched_idx
        ON guest_incoming_payments (status, received_at DESC)`;
      await sql`CREATE TABLE IF NOT EXISTS guest_order_scan_state (
        chain TEXT NOT NULL,
        asset TEXT NOT NULL,
        last_block BIGINT,
        checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (chain, asset)
      )`;
      await sql`ALTER TABLE guest_order_scan_state ADD COLUMN IF NOT EXISTS backfill_block BIGINT`;
      await sql`ALTER TABLE guest_order_scan_state ADD COLUMN IF NOT EXISTS backfill_floor BIGINT`;
      await sql`CREATE TABLE IF NOT EXISTS guest_scanned_signatures (
        chain TEXT NOT NULL,
        asset TEXT NOT NULL,
        signature TEXT NOT NULL,
        scanned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (chain,asset,signature)
      )`;
      await sql`CREATE TABLE IF NOT EXISTS guest_solana_scan_accounts (
        asset TEXT NOT NULL, token_account TEXT NOT NULL, before_signature TEXT,
        complete_floor BIGINT, PRIMARY KEY(asset,token_account))`;
      await sql`ALTER TABLE guest_solana_scan_accounts ADD COLUMN IF NOT EXISTS head_signature TEXT`;
      await sql`CREATE TABLE IF NOT EXISTS guest_solana_scan_segments (
        id BIGSERIAL PRIMARY KEY, asset TEXT NOT NULL, token_account TEXT NOT NULL,
        start_signature TEXT NOT NULL, before_signature TEXT, until_signature TEXT,
        floor_slot BIGINT NOT NULL, UNIQUE(asset,token_account,start_signature))`;
      await sql`CREATE TABLE IF NOT EXISTS guest_solana_retry_signatures (
        asset TEXT NOT NULL, token_account TEXT NOT NULL, signature TEXT NOT NULL,
        slot BIGINT NOT NULL, PRIMARY KEY(asset,token_account,signature))`;
      await sql`CREATE TABLE IF NOT EXISTS guest_order_assignment_log (
        id TEXT PRIMARY KEY,
        payment_id TEXT NOT NULL,
        order_id TEXT NOT NULL,
        transaction_id TEXT NOT NULL,
        owner_wallet TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (payment_id),
        UNIQUE (transaction_id)
      )`;
      await sql`CREATE TABLE IF NOT EXISTS redeemed_txs (
        tx_hash TEXT PRIMARY KEY, purpose TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE OR REPLACE FUNCTION settle_guest_order(p_order TEXT,p_incoming TEXT,p_owner TEXT)
        RETURNS TEXT LANGUAGE plpgsql AS $$
        DECLARE o guest_credit_orders%ROWTYPE; p guest_incoming_payments%ROWTYPE; ledger_id BIGINT; credit_wallet TEXT;
        BEGIN
          SELECT * INTO o FROM guest_credit_orders WHERE id=p_order FOR UPDATE;
          SELECT * INTO p FROM guest_incoming_payments WHERE id=p_incoming FOR UPDATE;
          IF NOT FOUND OR o.id IS NULL OR o.status NOT IN ('open','expired') OR o.transaction_id IS NOT NULL
            OR p.status<>'unmatched' THEN RETURN 'missed'; END IF;
          IF o.chain<>p.chain OR o.asset<>p.asset OR lower(o.token)<>lower(p.token) THEN RETURN 'missed'; END IF;
          IF p_owner IS NULL AND (o.amount_base<>p.amount_base OR p.received_at<o.created_at
            OR p.received_at>o.reserve_until OR p.block_number<=o.created_block) THEN RETURN 'missed'; END IF;
          SELECT COALESCE(converted_to,o.wallet) INTO credit_wallet FROM guest_accounts WHERE wallet=o.wallet FOR UPDATE;
          PERFORM pg_advisory_xact_lock(hashtext(p.transaction_id));
          INSERT INTO redeemed_txs(tx_hash,purpose) VALUES(p.transaction_id,'credits') ON CONFLICT DO NOTHING;
          IF NOT FOUND THEN
            UPDATE guest_incoming_payments SET status='already_used' WHERE id=p.id;
            RETURN 'used';
          END IF;
          INSERT INTO credit_ledger(wallet,delta,reason,tx_hash)
            VALUES(credit_wallet,p.amount_base/1000000.0,CASE WHEN p_owner IS NULL THEN 'guest_order' ELSE 'guest_order:manual' END,p.transaction_id)
            ON CONFLICT(tx_hash) DO NOTHING RETURNING id INTO ledger_id;
          IF ledger_id IS NULL THEN
            DELETE FROM redeemed_txs WHERE tx_hash=p.transaction_id;
            UPDATE guest_incoming_payments SET status='already_used' WHERE id=p.id;
            RETURN 'used';
          END IF;
          INSERT INTO credit_balances(wallet,balance) VALUES(credit_wallet,p.amount_base/1000000.0)
            ON CONFLICT(wallet) DO UPDATE SET balance=credit_balances.balance+EXCLUDED.balance,updated_at=now();
          UPDATE guest_credit_orders SET status='paid',transaction_id=p.transaction_id,paid_at=now(),amount_reserved=false WHERE id=o.id;
          UPDATE guest_incoming_payments SET status='assigned',order_id=o.id WHERE id=p.id;
          IF p_owner IS NOT NULL THEN
            INSERT INTO guest_order_assignment_log(id,payment_id,order_id,transaction_id,owner_wallet)
              VALUES(gen_random_uuid()::text,p.id,o.id,p.transaction_id,p_owner);
          END IF;
          RETURN 'paid';
        END $$`;
      await sql`CREATE OR REPLACE FUNCTION recover_interrupted_guest_order(p_order TEXT)
        RETURNS TEXT LANGUAGE plpgsql AS $$
        DECLARE o guest_credit_orders%ROWTYPE; credited_wallet TEXT; ledger_wallet TEXT;
        BEGIN
          SELECT * INTO o FROM guest_credit_orders WHERE id=p_order AND status='processing' FOR UPDATE;
          IF NOT FOUND OR o.created_at>now()-interval '5 minutes' OR o.transaction_id IS NULL THEN RETURN 'unchanged'; END IF;
          SELECT COALESCE(converted_to,o.wallet) INTO credited_wallet FROM guest_accounts WHERE wallet=o.wallet FOR UPDATE;
          SELECT wallet INTO ledger_wallet FROM credit_ledger WHERE lower(tx_hash)=lower(o.transaction_id) LIMIT 1;
          IF ledger_wallet=credited_wallet THEN
            UPDATE guest_credit_orders SET status='paid',paid_at=COALESCE(paid_at,now()),amount_reserved=false WHERE id=o.id;
            UPDATE guest_incoming_payments SET status='assigned',order_id=o.id
              WHERE transaction_id=o.transaction_id AND chain=o.chain;
            RETURN 'paid';
          END IF;
          IF ledger_wallet IS NULL THEN
            DELETE FROM redeemed_txs WHERE tx_hash=o.transaction_id AND purpose='credits';
          ELSE
            UPDATE guest_incoming_payments SET status='already_used'
              WHERE transaction_id=o.transaction_id AND chain=o.chain AND status='unmatched';
          END IF;
          UPDATE guest_credit_orders SET status=CASE WHEN open_until<=now() THEN 'expired' ELSE 'open' END,
            transaction_id=NULL WHERE id=o.id;
          RETURN 'reset';
        END $$`;
      await sql`UPDATE guest_credit_orders SET amount_reserved = false WHERE reserve_until <= now() AND amount_reserved`;
      await sql`UPDATE guest_credit_orders SET status = 'expired' WHERE status = 'open' AND open_until <= now()`;
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

async function expireOrders(): Promise<void> {
  await ensureSchema();
  const sql = db();
  await sql`UPDATE guest_credit_orders SET amount_reserved=false WHERE reserve_until <= now() AND amount_reserved`;
  await sql`UPDATE guest_credit_orders SET status='expired' WHERE status='open' AND open_until <= now()`;
}

export type GuestOrder = {
  id: string;
  packName: string;
  chain: Chain;
  asset: PaymentAsset;
  token: string;
  treasury: string;
  amountBase: string;
  amount: number;
  priceCredits: number;
  status: "open" | "expired" | "processing" | "paid";
  transactionId: string | null;
  createdAt: string;
  openUntil: string;
  reserveUntil: string;
  paidAt: string | null;
  creditsAvailable: number;
};

function mapOrder(row: Record<string, unknown>, balance: number): GuestOrder {
  const amountBase = String(row.amount_base);
  return {
    id: String(row.id),
    packName: String(row.pack_name),
    chain: String(row.chain) as Chain,
    asset: String(row.asset) as PaymentAsset,
    token: String(row.token),
    treasury: String(row.treasury),
    amountBase,
    amount: Number(BigInt(amountBase)) / Number(TOKEN_SCALE),
    priceCredits: Number(row.price_credits),
    status: String(row.status) as GuestOrder["status"],
    transactionId: row.transaction_id ? String(row.transaction_id) : null,
    createdAt: new Date(String(row.created_at)).toISOString(),
    openUntil: new Date(String(row.open_until)).toISOString(),
    reserveUntil: new Date(String(row.reserve_until)).toISOString(),
    paidAt: row.paid_at ? new Date(String(row.paid_at)).toISOString() : null,
    creditsAvailable: balance,
  };
}

export async function createGuestOrder(wallet: string, packName: string, chain: Chain, asset: PaymentAsset): Promise<GuestOrder> {
  if (!isGuestWallet(wallet)) throw new Error("Guest account required");
  const pack = PRICING.packs.find((item) => item.name === packName);
  if (!pack) throw new Error("Choose an available credit pack");
  if (chain === "evm" && asset !== "USDG") throw new Error("Robinhood Chain accepts USDG only");
  const config = paymentConfig(chain, asset);
  if (!config.token || !config.treasury) throw new Error("Payments are not configured for that network and coin");
  await expireOrders();
  const createdBlock = chain === "evm"
    ? await publicClient().getBlockNumber()
    : BigInt(await solanaRpc<number>("getSlot", [{ commitment: "finalized" }]));
  const sql = db();
  for (let attempt = 0; attempt < 12; attempt++) {
    const id = randomUUID();
    const amountBase = BigInt(Math.round(pack.usd * 1_000_000)) + BigInt(randomInt(100, 9901));
    try {
      const rows = await sql`INSERT INTO guest_credit_orders
        (id,wallet,pack_name,chain,asset,token,treasury,amount_base,price_credits,open_until,reserve_until,created_block)
        VALUES (${id},${wallet},${pack.name},${chain},${asset},${config.token},${config.treasury},${amountBase.toString()},${pack.usd},
          now()+interval '60 minutes',now()+interval '7 days',${createdBlock?.toString() ?? null})
        RETURNING *`;
      return mapOrder(rows[0], await creditBalance(wallet));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.toLowerCase().includes("guest_order_amount_reserved_uq") && !message.toLowerCase().includes("duplicate key")) throw error;
    }
  }
  throw new Error("Could not reserve a unique payment amount. Try again.");
}

async function listOrderRows(wallet: string): Promise<Record<string, unknown>[]> {
  await expireOrders();
  const rows = await db()`SELECT * FROM guest_credit_orders WHERE wallet = ${wallet} ORDER BY created_at DESC LIMIT 20`;
  return rows as Record<string, unknown>[];
}

export async function listGuestOrders(wallet: string): Promise<GuestOrder[]> {
  if (!isGuestWallet(wallet)) return [];
  const rows = await listOrderRows(wallet);
  const balance = await creditBalance(wallet);
  return rows.map((row) => mapOrder(row, balance));
}

export async function getGuestOrder(wallet: string, id: string): Promise<GuestOrder | null> {
  if (!isGuestWallet(wallet)) return null;
  await expireOrders();
  const rows = await db()`SELECT * FROM guest_credit_orders WHERE id = ${id} AND wallet = ${wallet} LIMIT 1`;
  return rows.length ? mapOrder(rows[0], await creditBalance(wallet)) : null;
}

type Incoming = {
  id: string;
  chain: Chain;
  asset: PaymentAsset;
  token: string;
  transactionId: string;
  eventIndex: number;
  amountBase: string;
  receivedAt: Date;
  blockNumber: bigint | null;
};

export function guestOrderMatches(
  order: { chain: Chain; asset: PaymentAsset; token: string; amountBase: string; createdAt: Date; reserveUntil: Date; createdBlock: bigint },
  payment: { chain: Chain; asset: PaymentAsset; token: string; amountBase: string; receivedAt: Date; blockNumber: bigint },
): boolean {
  const tokenMatches = order.chain === "evm"
    ? order.token.toLowerCase() === payment.token.toLowerCase()
    : order.token === payment.token;
  return order.chain === payment.chain && order.asset === payment.asset &&
    tokenMatches && order.amountBase === payment.amountBase &&
    payment.receivedAt >= order.createdAt && payment.receivedAt <= order.reserveUntil &&
    payment.blockNumber > order.createdBlock;
}

async function findScanFloor(chain: Chain, asset: PaymentAsset, recentFloor: bigint): Promise<bigint> {
  const rows = await db()`SELECT MIN(created_block) AS first_block FROM guest_credit_orders
    WHERE chain = ${chain} AND asset = ${asset} AND status IN ('open','expired')
      AND transaction_id IS NULL AND reserve_until>now() AND created_block IS NOT NULL`;
  if (rows[0]?.first_block !== null && rows[0]?.first_block !== undefined) return BigInt(String(rows[0].first_block));
  return recentFloor;
}

type EvmBlockRange = { from: bigint; to: bigint };

export function planForwardEvmScan(finalized: bigint, floor: bigint, lastBlock: bigint | null, span = SCAN_BLOCK_SPAN): EvmBlockRange[] {
  const ranges: EvmBlockRange[] = [];
  let from = lastBlock === null ? floor : lastBlock + BigInt(1) > floor ? lastBlock + BigInt(1) : floor;
  while (from <= finalized) {
    const to = from + span - BigInt(1) < finalized ? from + span - BigInt(1) : finalized;
    ranges.push({ from, to });
    from = to + BigInt(1);
  }
  return ranges;
}

// Always inspect the head, then advance a bounded saved cursor through any
// gap. A long pause never hides a payment in the newest blocks.
export function planReconciledEvmScan(
  finalized: bigint, floor: bigint, lastBlock: bigint | null,
  span = SCAN_BLOCK_SPAN, chunks = BACKFILL_CHUNKS_PER_SCAN,
): { recent: EvmBlockRange; backfill: EvmBlockRange[]; nextBlock: bigint } {
  const recent = { from: finalized >= span ? finalized - span + BigInt(1) : BigInt(0), to: finalized };
  const backfill: EvmBlockRange[] = [];
  let cursor = lastBlock === null || lastBlock < floor ? floor : lastBlock + BigInt(1);
  for (let i = 0; i < chunks && cursor < recent.from; i++) {
    const to = cursor + span - BigInt(1) < recent.from ? cursor + span - BigInt(1) : recent.from - BigInt(1);
    backfill.push({ from: cursor, to });
    cursor = to + BigInt(1);
  }
  return { recent, backfill, nextBlock: cursor >= recent.from ? finalized : cursor - BigInt(1) };
}

export function planEvmScan(
  finalized: bigint,
  floor: bigint,
  savedBackfill: bigint | null,
  previousFloor: bigint | null,
  span = SCAN_BLOCK_SPAN,
  backfillChunks = BACKFILL_CHUNKS_PER_SCAN,
): { floor: bigint; recent: EvmBlockRange; backfill: EvmBlockRange[]; nextBackfillBlock: bigint } {
  const recentFrom = finalized >= span ? finalized - span + BigInt(1) : BigInt(0);
  const recent = { from: recentFrom, to: finalized };
  const newestBackfillBlock = recentFrom - BigInt(1);
  let cursor = previousFloor === floor && savedBackfill !== null
    ? (savedBackfill < newestBackfillBlock ? savedBackfill : newestBackfillBlock)
    : newestBackfillBlock;
  const backfill: EvmBlockRange[] = [];
  for (let chunk = 0; chunk < backfillChunks && cursor >= floor; chunk++) {
    const to = cursor;
    const from = to - floor + BigInt(1) >= span ? to - span + BigInt(1) : floor;
    backfill.push({ from, to });
    cursor = from - BigInt(1);
  }
  return { floor, recent, backfill, nextBackfillBlock: cursor };
}

async function scanEvmRange(
  asset: PaymentAsset,
  token: string,
  treasury: string,
  range: EvmBlockRange,
  blockTimes: Map<string, Date>,
): Promise<Incoming[]> {
  if (range.from > range.to) return [];
  const client = publicClient();
  const logs = await client.getLogs({
    address: token as `0x${string}`,
    event: parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)"),
    args: { to: treasury as `0x${string}` },
    fromBlock: range.from,
    toBlock: range.to,
  });
  const incomingByTx = new Map<string, Incoming>();
  for (const log of logs) {
    if (!log.transactionHash || log.blockNumber === null || log.logIndex === null) continue;
    let when = blockTimes.get(log.blockNumber.toString());
    if (!when) {
      const block = await client.getBlock({ blockNumber: log.blockNumber });
      when = new Date(Number(block.timestamp) * 1000);
      blockTimes.set(log.blockNumber.toString(), when);
    }
    const txHash = normalizeTx(log.transactionHash);
    const current = incomingByTx.get(txHash);
    incomingByTx.set(txHash, {
      id: current?.id ?? randomUUID(), chain: "evm", asset, token, transactionId: txHash,
      eventIndex: 0,
      amountBase: (BigInt(current?.amountBase ?? "0") + (log.args.value ?? BigInt(0))).toString(),
      receivedAt: when,
      blockNumber: log.blockNumber,
    });
  }
  return [...incomingByTx.values()];
}

async function scanEvm(asset: PaymentAsset): Promise<Incoming[]> {
  const config = paymentConfig("evm", asset);
  if (!config.token || !config.treasury) return [];
  const client = publicClient();
  const latest = await client.getBlockNumber();
  const minConfirmations = BigInt(process.env.PAYMENT_MIN_CONFIRMATIONS ?? 2);
  if (latest < minConfirmations) return [];
  const finalized = latest - minConfirmations + BigInt(1);
  const recentFloor = finalized >= SCAN_BLOCK_SPAN ? finalized - SCAN_BLOCK_SPAN + BigInt(1) : BigInt(0);
  const floor = await findScanFloor("evm", asset, recentFloor);
  const state = await db()`SELECT last_block,checked_at FROM guest_order_scan_state WHERE chain='evm' AND asset=${asset} LIMIT 1`;
  if (state.length && Date.now() - new Date(String(state[0].checked_at)).getTime() < SCAN_CACHE_MS) return [];
  const lastBlock = state[0]?.last_block === null || state[0]?.last_block === undefined ? null : BigInt(String(state[0].last_block));
  const plan = planReconciledEvmScan(finalized, floor, lastBlock);
  const blockTimes = new Map<string, Date>();
  const incoming: Incoming[] = [];
  for (const range of [plan.recent, ...plan.backfill]) {
    const found = await scanEvmRange(asset, config.token, config.treasury, range, blockTimes);
    await storeIncoming(found);
    incoming.push(...found);
  }
  await db()`INSERT INTO guest_order_scan_state(chain,asset,last_block,checked_at)
    VALUES('evm',${asset},${plan.nextBlock.toString()},now()) ON CONFLICT(chain,asset) DO UPDATE
    SET last_block=GREATEST(COALESCE(guest_order_scan_state.last_block,0),EXCLUDED.last_block),checked_at=now()`;
  return incoming;
}

type SolanaTokenBalance = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string; decimals: number } };
type SolanaSignature = { signature: string; blockTime: number | null; slot: number; err: unknown };
type SolanaParsed = {
  meta: { err: unknown; preTokenBalances: SolanaTokenBalance[]; postTokenBalances: SolanaTokenBalance[] };
  transaction: { signatures: string[] };
  blockTime?: number | null;
} | null;

// RPC failures are retried per signature, so successful entries on the same
// page can still be saved and the page cursor can advance safely.
export async function classifySolanaSignatures(
  entries: SolanaSignature[], known: Set<string>, asset: PaymentAsset, mint: string, treasury: string,
  getTransaction: (signature: string) => Promise<SolanaParsed>,
): Promise<{ completed: string[]; retry: SolanaSignature[]; payments: Incoming[] }> {
  const completed: string[] = [];
  const retry: SolanaSignature[] = [];
  const payments: Incoming[] = [];
  for (const entry of entries) {
    if (known.has(entry.signature) || entry.err) { completed.push(entry.signature); continue; }
    let tx: SolanaParsed;
    try { tx = await getTransaction(entry.signature); }
    catch { retry.push(entry); continue; }
    const blockTime = entry.blockTime ?? tx?.blockTime;
    if (!tx || blockTime === null || blockTime === undefined) { retry.push(entry); continue; }
    if (!tx.meta || tx.meta.err || tx.transaction.signatures[0] !== entry.signature) {
      completed.push(entry.signature);
      continue;
    }
    const total = (items: SolanaTokenBalance[]) => items
      .filter((item) => item.mint === mint && item.owner === treasury)
      .reduce((sum, item) => sum + BigInt(item.uiTokenAmount.amount), BigInt(0));
    const amount = total(tx.meta.postTokenBalances) - total(tx.meta.preTokenBalances);
    if (amount > BigInt(0)) payments.push({
      id: randomUUID(), chain: "sol", asset, token: mint, transactionId: entry.signature,
      eventIndex: 0, amountBase: amount.toString(), receivedAt: new Date(blockTime * 1000), blockNumber: BigInt(entry.slot),
    });
    completed.push(entry.signature);
  }
  return { completed, retry, payments };
}

async function scanSolana(asset: PaymentAsset): Promise<Incoming[]> {
  const config = paymentConfig("sol", asset);
  if (!config.token || !config.treasury) return [];
  const mint = config.token;
  const treasury = config.treasury;
  await ensureSchema();
  const state = await db()`SELECT checked_at FROM guest_order_scan_state WHERE chain='sol' AND asset=${asset} LIMIT 1`;
  if (state.length && Date.now() - new Date(String(state[0].checked_at)).getTime() < SCAN_CACHE_MS) return [];
  const tokenAccounts = await solanaRpc<{ value: { pubkey: string }[] }>("getTokenAccountsByOwner", [
    treasury,
    { mint },
    { encoding: "jsonParsed", commitment: "finalized" },
  ]);
  const incoming: Incoming[] = [];
  const floorRows = await db()`SELECT MIN(created_block) AS first_slot FROM guest_credit_orders
    WHERE chain='sol' AND asset=${asset} AND status IN ('open','expired') AND transaction_id IS NULL AND reserve_until>now()`;
  const floorSlot = floorRows[0]?.first_slot === null || floorRows[0]?.first_slot === undefined
    ? null : BigInt(String(floorRows[0].first_slot));
  for (const tokenAccount of tokenAccounts.value) {
    const account = tokenAccount.pubkey;
    const processEntries = async (entries: SolanaSignature[]) => {
      const ids = entries.map((entry) => entry.signature);
      const knownRows = ids.length ? await db()`SELECT signature FROM guest_scanned_signatures
        WHERE chain='sol' AND asset=${asset} AND signature=ANY(${ids})` : [];
      const known = new Set(knownRows.map((row) => String(row.signature)));
      const { completed, retry, payments } = await classifySolanaSignatures(entries, known, asset, mint, treasury,
        (signature) => solanaRpc<SolanaParsed>("getTransaction", [signature, {
          encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 1,
        }]));
      await storeIncoming(payments);
      for (const entry of retry) await db()`INSERT INTO guest_solana_retry_signatures(asset,token_account,signature,slot)
        VALUES(${asset},${account},${entry.signature},${entry.slot}) ON CONFLICT DO NOTHING`;
      if (completed.length) {
        await db()`INSERT INTO guest_scanned_signatures(chain,asset,signature)
          SELECT 'sol',${asset},t.signature FROM unnest(${completed}::text[]) AS t(signature) ON CONFLICT DO NOTHING`;
        await db()`DELETE FROM guest_solana_retry_signatures WHERE asset=${asset} AND token_account=${account}
          AND signature=ANY(${completed})`;
      }
      incoming.push(...payments);
    };
    const head = await solanaRpc<SolanaSignature[]>("getSignaturesForAddress", [account, { commitment: "finalized", limit: 1 }]);
    if (head.length) {
      const stateRows = await db()`SELECT head_signature FROM guest_solana_scan_accounts WHERE asset=${asset} AND token_account=${account}`;
      const previousHead = stateRows[0]?.head_signature ? String(stateRows[0].head_signature) : null;
      if (head[0].signature !== previousHead) {
        await db()`INSERT INTO guest_solana_scan_segments(asset,token_account,start_signature,until_signature,floor_slot)
          VALUES(${asset},${account},${head[0].signature},${previousHead},${(floorSlot ?? BigInt(head[0].slot)).toString()})
          ON CONFLICT(asset,token_account,start_signature) DO NOTHING`;
        await db()`INSERT INTO guest_solana_scan_accounts(asset,token_account,head_signature)
          VALUES(${asset},${account},${head[0].signature}) ON CONFLICT(asset,token_account) DO UPDATE
          SET head_signature=EXCLUDED.head_signature`;
      }
    }
    const newestRows = await db()`SELECT * FROM guest_solana_scan_segments WHERE asset=${asset} AND token_account=${account}
      ORDER BY id DESC LIMIT 1`;
    const oldestRows = await db()`SELECT * FROM guest_solana_scan_segments WHERE asset=${asset} AND token_account=${account}
      ORDER BY id ASC LIMIT 1`;
    const segments = [...newestRows, ...oldestRows.filter((row) => row.id !== newestRows[0]?.id)];
    for (const [index, segment] of segments.entries()) {
      const pages = index === 0 && segments.length > 1 ? 1 : 3;
      let before = segment.before_signature ? String(segment.before_signature) : null;
      for (let page = 0; page < pages; page++) {
        const options: { commitment: string; limit: number; before?: string; until?: string } =
          { commitment: "finalized", limit: 50 };
        if (before) options.before = before;
        if (segment.until_signature) options.until = String(segment.until_signature);
        const entries = await solanaRpc<SolanaSignature[]>("getSignaturesForAddress", [account, options]);
        await processEntries(entries);
        const last = entries.at(-1);
        const complete = entries.length < 50 || (!segment.until_signature && last && BigInt(last.slot) <= BigInt(String(segment.floor_slot)));
        if (complete) {
          await db()`DELETE FROM guest_solana_scan_segments WHERE id=${String(segment.id)}`;
          break;
        }
        before = last!.signature;
        await db()`UPDATE guest_solana_scan_segments SET before_signature=${before} WHERE id=${String(segment.id)}`;
      }
    }
    const retryRows = await db()`SELECT signature,slot FROM guest_solana_retry_signatures
      WHERE asset=${asset} AND token_account=${account} ORDER BY slot DESC LIMIT 20`;
    await processEntries(retryRows.map((row) => ({ signature: String(row.signature), slot: Number(row.slot), blockTime: null, err: null })));
  }
  await db()`INSERT INTO guest_order_scan_state(chain,asset,last_block,checked_at)
    VALUES('sol',${asset},NULL,now()) ON CONFLICT(chain,asset) DO UPDATE SET checked_at=now()`;
  return incoming;
}

async function storeIncoming(payments: Incoming[]): Promise<void> {
  if (!payments.length) return;
  const sql = db();
  for (const payment of payments) {
    await sql`INSERT INTO guest_incoming_payments
      (id,chain,asset,token,transaction_id,event_index,amount_base,received_at,block_number)
      VALUES (${payment.id},${payment.chain},${payment.asset},${payment.token},${normalizeTx(payment.transactionId)},
        ${payment.eventIndex},${payment.amountBase},${payment.receivedAt.toISOString()},${payment.blockNumber?.toString() ?? null})
      ON CONFLICT(chain,transaction_id,event_index) DO NOTHING`;
  }
}

async function scan(chain: Chain, asset: PaymentAsset): Promise<void> {
  if (chain === "evm") await scanEvm(asset);
  else await scanSolana(asset);
}

async function creditPayment(orderId: string, incomingId: string, assignedBy?: string): Promise<"paid" | "used" | "missed"> {
  await ensureSchema();
  const sql = db();
  const rows = await sql`SELECT settle_guest_order(${orderId},${incomingId},${assignedBy ?? null}) AS result`;
  return rows[0].result as "paid" | "used" | "missed";
}

async function recoverInterruptedOrder(orderId: string): Promise<void> {
  await db()`SELECT recover_interrupted_guest_order(${orderId})`;
}

async function autoMatch(wallet: string, orderId: string, scanFirst = true): Promise<void> {
  const orderRows = await db()`SELECT * FROM guest_credit_orders WHERE id=${orderId} AND wallet=${wallet} LIMIT 1`;
  const order = orderRows[0] as Record<string, unknown> | undefined;
  if (!order || order.status === "paid" || order.transaction_id) return;
  const chain = String(order.chain) as Chain;
  const asset = String(order.asset) as PaymentAsset;
  if (scanFirst) await scan(chain, asset);
  const payments = await db()`SELECT id FROM guest_incoming_payments WHERE chain=${chain} AND asset=${asset}
    AND token=${String(order.token)} AND amount_base=${String(order.amount_base)} AND status='unmatched'
    AND received_at >= ${new Date(String(order.created_at)).toISOString()}
    AND received_at <= ${new Date(String(order.reserve_until)).toISOString()}
    AND block_number > ${String(order.created_block)} ORDER BY received_at LIMIT 10`;
  for (const payment of payments) {
    const result = await creditPayment(orderId, String(payment.id));
    if (result === "paid" || result === "used") return;
  }
}

export async function checkGuestOrder(wallet: string, id: string): Promise<GuestOrder | null> {
  const order = await getGuestOrder(wallet, id);
  if (!order) return null;
  if (order.status === "processing") await recoverInterruptedOrder(order.id);
  if (order.status !== "paid" && Date.now() <= new Date(order.reserveUntil).getTime()) {
    await autoMatch(wallet, order.id);
  }
  return getGuestOrder(wallet, id);
}

export async function reconcileGuestPayments(): Promise<void> {
  await ensureSchema();
  const scans = await Promise.allSettled(([ ["evm", "USDG"], ["sol", "USDG"], ["sol", "USDC"] ] as const)
    .map(([chain, asset]) => scan(chain, asset)));
  const rows = await db()`SELECT id,wallet,status FROM guest_credit_orders
    WHERE status='processing' OR (status IN ('open','expired') AND transaction_id IS NULL AND reserve_until>now()
      AND EXISTS(SELECT 1 FROM guest_incoming_payments p WHERE p.status='unmatched' AND p.chain=guest_credit_orders.chain
        AND p.asset=guest_credit_orders.asset AND lower(p.token)=lower(guest_credit_orders.token)
        AND p.amount_base=guest_credit_orders.amount_base AND p.received_at>=guest_credit_orders.created_at
        AND p.received_at<=guest_credit_orders.reserve_until AND p.block_number>guest_credit_orders.created_block))
    ORDER BY created_at LIMIT 100`;
  for (const row of rows) {
    if (row.status === "processing") await recoverInterruptedOrder(String(row.id));
    await autoMatch(String(row.wallet), String(row.id), false);
  }
  const failures = scans.filter((result) => result.status === "rejected");
  if (failures.length) throw new AggregateError(failures.map((result) => result.reason), "One or more payment scans failed");
}

export async function ownerGuestOrderData(): Promise<{
  payments: { id: string; chain: Chain; asset: PaymentAsset; transactionId: string; amountBase: string; amount: number; receivedAt: string }[];
  orders: GuestOrder[];
}> {
  await ensureSchema();
  await reconcileGuestPayments();
  const payments = await db()`SELECT id,chain,asset,transaction_id,amount_base,received_at FROM guest_incoming_payments
    WHERE status='unmatched' ORDER BY received_at DESC LIMIT 200`;
  const orderRows = await db()`SELECT * FROM guest_credit_orders WHERE status IN ('open','expired') AND transaction_id IS NULL ORDER BY created_at DESC LIMIT 200`;
  return {
    payments: payments.map((row) => {
      const amountBase = String(row.amount_base);
      return {
        id: String(row.id), chain: String(row.chain) as Chain, asset: String(row.asset) as PaymentAsset,
        transactionId: String(row.transaction_id), amountBase, amount: Number(BigInt(amountBase)) / Number(TOKEN_SCALE),
        receivedAt: new Date(String(row.received_at)).toISOString(),
      };
    }),
    orders: orderRows.map((row) => mapOrder(row as Record<string, unknown>, 0)),
  };
}

export async function assignIncomingPayment(paymentId: string, orderId: string, owner: string): Promise<"paid" | "used" | "missed"> {
  await ensureSchema();
  const rows = await db()`SELECT id FROM guest_incoming_payments WHERE id=${paymentId} AND status='unmatched' LIMIT 1`;
  if (!rows.length) return "missed";
  return creditPayment(orderId, paymentId, owner);
}

