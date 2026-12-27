import { randomInt, randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { parseAbiItem } from "viem";
import { isGuestWallet, normalizeTx, type Chain } from "@/lib/address";
import { publicClient } from "@/lib/auth";
import { creditBalance, grantCredits } from "@/lib/credits";
import { paymentConfig, type PaymentAsset } from "@/lib/payments";
import { PRICING } from "@/lib/pricing";
import { claimTxs, releaseTxs } from "@/lib/txGuard";
import { solanaRpc } from "@/lib/solana";
import { guestIdForAccount } from "@/lib/guestAuth";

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
  const guest = isGuestWallet(wallet) ? wallet : await guestIdForAccount(wallet);
  if (!guest) return [];
  const rows = await listOrderRows(guest);
  const balance = await creditBalance(wallet);
  return rows.map((row) => mapOrder(row, balance));
}

export async function getGuestOrder(wallet: string, id: string): Promise<GuestOrder | null> {
  const guest = isGuestWallet(wallet) ? wallet : await guestIdForAccount(wallet);
  if (!guest) return null;
  await expireOrders();
  const rows = await db()`SELECT * FROM guest_credit_orders WHERE id = ${id} AND wallet = ${guest} LIMIT 1`;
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
      AND transaction_id IS NULL AND created_block IS NOT NULL`;
  if (rows[0]?.first_block !== null && rows[0]?.first_block !== undefined) return BigInt(String(rows[0].first_block));
  return recentFloor;
}

type EvmBlockRange = { from: bigint; to: bigint };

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
  const state = await db()`SELECT backfill_block,backfill_floor,checked_at FROM guest_order_scan_state WHERE chain='evm' AND asset=${asset} LIMIT 1`;
  if (state.length && Date.now() - new Date(String(state[0].checked_at)).getTime() < SCAN_CACHE_MS) return [];
  const savedBackfill = state[0]?.backfill_block === null || state[0]?.backfill_block === undefined
    ? null
    : BigInt(String(state[0].backfill_block));
  const previousFloor = state[0]?.backfill_floor === null || state[0]?.backfill_floor === undefined
    ? null
    : BigInt(String(state[0].backfill_floor));
  const plan = planEvmScan(finalized, floor, savedBackfill, previousFloor);
  const blockTimes = new Map<string, Date>();
  const newest = await scanEvmRange(asset, config.token, config.treasury, plan.recent, blockTimes);
  const backfilled: Incoming[] = [];
  for (const range of plan.backfill) {
    backfilled.push(...await scanEvmRange(asset, config.token, config.treasury, range, blockTimes));
  }
  const incoming = [...new Map([...newest, ...backfilled].map((payment) => [payment.transactionId, payment])).values()];
  await storeIncoming(incoming);
  await db()`INSERT INTO guest_order_scan_state(chain,asset,last_block,checked_at,backfill_block,backfill_floor)
    VALUES('evm',${asset},NULL,now(),${plan.nextBackfillBlock.toString()},${floor.toString()}) ON CONFLICT(chain,asset) DO UPDATE
    SET last_block=NULL,checked_at=now(),backfill_block=EXCLUDED.backfill_block,backfill_floor=EXCLUDED.backfill_floor`;
  return incoming;
}

type SolanaTokenBalance = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string; decimals: number } };
type SolanaSignature = { signature: string; blockTime: number | null; slot: number; err: unknown };
type SolanaParsed = {
  meta: { err: unknown; preTokenBalances: SolanaTokenBalance[]; postTokenBalances: SolanaTokenBalance[] };
  transaction: { signatures: string[] };
} | null;

async function scanSolana(asset: PaymentAsset): Promise<Incoming[]> {
  const config = paymentConfig("sol", asset);
  if (!config.token || !config.treasury) return [];
  await ensureSchema();
  const state = await db()`SELECT checked_at FROM guest_order_scan_state WHERE chain='sol' AND asset=${asset} LIMIT 1`;
  if (state.length && Date.now() - new Date(String(state[0].checked_at)).getTime() < SCAN_CACHE_MS) return [];
  const tokenAccounts = await solanaRpc<{ value: { pubkey: string }[] }>("getTokenAccountsByOwner", [
    config.treasury,
    { mint: config.token },
    { encoding: "jsonParsed", commitment: "finalized" },
  ]);
  const incoming: Incoming[] = [];
  const scannedSignatures: string[] = [];
  for (const tokenAccount of tokenAccounts.value) {
    const signatures = await solanaRpc<SolanaSignature[]>("getSignaturesForAddress", [
      tokenAccount.pubkey,
      { commitment: "finalized", limit: 1000 },
    ]);
    const signatureList = signatures.map((entry) => entry.signature);
    const knownRows = signatureList.length
      ? await db()`SELECT signature FROM guest_scanned_signatures WHERE chain='sol' AND asset=${asset} AND signature=ANY(${signatureList})`
      : [];
    const known = new Set(knownRows.map((row) => String(row.signature)));
    const todo = signatures.filter((entry) => !known.has(entry.signature)).slice(0, 20);
    for (const signature of todo) {
      if (signature.err || signature.blockTime === null) {
        scannedSignatures.push(signature.signature);
        continue;
      }
      const tx = await solanaRpc<SolanaParsed>("getTransaction", [signature.signature, {
        encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 1,
      }]);
      if (!tx || tx.meta.err || tx.transaction.signatures[0] !== signature.signature) {
        scannedSignatures.push(signature.signature);
        continue;
      }
      const total = (items: SolanaTokenBalance[]) => items
        .filter((item) => item.mint === config.token && item.owner === config.treasury)
        .reduce((sum, item) => sum + BigInt(item.uiTokenAmount.amount), BigInt(0));
      const amount = total(tx.meta.postTokenBalances) - total(tx.meta.preTokenBalances);
      scannedSignatures.push(signature.signature);
      if (amount <= BigInt(0)) continue;
      incoming.push({
        id: randomUUID(), chain: "sol", asset, token: config.token, transactionId: signature.signature,
        eventIndex: 0, amountBase: amount.toString(), receivedAt: new Date(signature.blockTime * 1000), blockNumber: BigInt(signature.slot),
      });
    }
  }
  await storeIncoming(incoming);
  for (const signature of scannedSignatures) await markSolanaSignature(asset, signature);
  await db()`INSERT INTO guest_order_scan_state(chain,asset,last_block,checked_at)
    VALUES('sol',${asset},NULL,now()) ON CONFLICT(chain,asset) DO UPDATE SET checked_at=now()`;
  return incoming;
}

async function markSolanaSignature(asset: PaymentAsset, signature: string): Promise<void> {
  await db()`INSERT INTO guest_scanned_signatures(chain,asset,signature) VALUES('sol',${asset},${signature}) ON CONFLICT DO NOTHING`;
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
  const rows = await sql`SELECT o.*, p.id AS payment_id, p.transaction_id AS payment_tx,
    p.amount_base AS payment_amount, p.received_at AS payment_time, p.status AS payment_status,
    p.token AS payment_token, p.chain AS payment_chain, p.asset AS payment_asset
    FROM guest_credit_orders o JOIN guest_incoming_payments p ON p.id=${incomingId}
    WHERE o.id=${orderId} LIMIT 1`;
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row || row.payment_status !== "unmatched" || row.transaction_id || row.status === "paid") return "missed";
  const txHash = normalizeTx(String(row.payment_tx));
  const paymentTime = new Date(String(row.payment_time));
  const createdAt = new Date(String(row.created_at));
  const reserveUntil = new Date(String(row.reserve_until));
  const paidAmountBase = String(row.payment_amount);
  if (!assignedBy && !guestOrderMatches(
    {
      chain: String(row.chain) as Chain,
      asset: String(row.asset) as PaymentAsset,
      token: String(row.token),
      amountBase: String(row.amount_base),
      createdAt,
      reserveUntil,
      createdBlock: BigInt(String(row.created_block)),
    },
    {
      chain: String(row.payment_chain) as Chain,
      asset: String(row.payment_asset) as PaymentAsset,
      token: String(row.payment_token),
      amountBase: paidAmountBase,
      receivedAt: paymentTime,
      blockNumber: BigInt(String(row.block_number)),
    },
  )) return "missed";
  const reserved = await sql`UPDATE guest_credit_orders SET status='processing',transaction_id=${txHash}
    WHERE id=${orderId} AND transaction_id IS NULL AND status IN ('open','expired') RETURNING wallet`;
  if (!reserved.length) return "missed";
  if (!(await claimTxs("credits", txHash))) {
    await sql`UPDATE guest_credit_orders SET status=CASE WHEN open_until <= now() THEN 'expired' ELSE 'open' END,transaction_id=NULL WHERE id=${orderId} AND status='processing' AND transaction_id=${txHash}`;
    await sql`UPDATE guest_incoming_payments SET status='already_used' WHERE id=${incomingId} AND status='unmatched'`;
    return "used";
  }
  const amount = Number(BigInt(paidAmountBase)) / Number(TOKEN_SCALE);
  try {
    const balance = await grantCredits(String(row.wallet), amount, assignedBy ? "guest_order:manual" : "guest_order", txHash);
    if (balance === null) {
      await releaseTxs(txHash);
      await sql`UPDATE guest_credit_orders SET status=CASE WHEN open_until <= now() THEN 'expired' ELSE 'open' END,transaction_id=NULL WHERE id=${orderId} AND status='processing' AND transaction_id=${txHash}`;
      await sql`UPDATE guest_incoming_payments SET status='already_used' WHERE id=${incomingId} AND status='unmatched'`;
      return "used";
    }
    const done = await sql`UPDATE guest_credit_orders SET status='paid',paid_at=now(),amount_reserved=false
      WHERE id=${orderId} AND status='processing' AND transaction_id=${txHash} RETURNING id`;
    if (!done.length) throw new Error("Could not finalize credit order");
    const payment = await sql`UPDATE guest_incoming_payments SET status='assigned',order_id=${orderId}
      WHERE id=${incomingId} AND status IN ('unmatched','already_used') RETURNING id`;
    if (!payment.length) throw new Error("Incoming payment was already assigned");
    if (assignedBy) {
      try {
        await sql`INSERT INTO guest_order_assignment_log(id,payment_id,order_id,transaction_id,owner_wallet)
          VALUES (${randomUUID()},${incomingId},${orderId},${txHash},${assignedBy})`;
      } catch (error) {
        console.error("Could not log manual guest order assignment", error);
      }
    }
    return "paid";
  } catch (error) {
    const ledger = await sql`SELECT 1 FROM credit_ledger WHERE lower(tx_hash)=${txHash.toLowerCase()} LIMIT 1`.catch(() => []);
    if (ledger.length) {
      await sql`UPDATE guest_credit_orders SET status='paid',paid_at=COALESCE(paid_at,now()),amount_reserved=false
        WHERE id=${orderId} AND status='processing' AND transaction_id=${txHash}`;
      await sql`UPDATE guest_incoming_payments SET status='assigned',order_id=${orderId} WHERE id=${incomingId} AND status IN ('unmatched','already_used')`;
      return "paid";
    }
    await releaseTxs(txHash);
    await sql`UPDATE guest_credit_orders SET status=CASE WHEN open_until <= now() THEN 'expired' ELSE 'open' END,transaction_id=NULL WHERE id=${orderId} AND status='processing' AND transaction_id=${txHash}`;
    throw error;
  }
}

async function autoMatch(wallet: string, orderId: string): Promise<void> {
  const orderRows = await db()`SELECT * FROM guest_credit_orders WHERE id=${orderId} AND wallet=${wallet} LIMIT 1`;
  const order = orderRows[0] as Record<string, unknown> | undefined;
  if (!order || order.status === "paid" || order.transaction_id) return;
  const chain = String(order.chain) as Chain;
  const asset = String(order.asset) as PaymentAsset;
  await scan(chain, asset);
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
  if (order.status !== "paid" && order.status !== "processing" && Date.now() <= new Date(order.reserveUntil).getTime()) {
    await autoMatch(isGuestWallet(wallet) ? wallet : (await guestIdForAccount(wallet))!, order.id);
  }
  return getGuestOrder(wallet, id);
}

export async function ownerGuestOrderData(): Promise<{
  payments: { id: string; chain: Chain; asset: PaymentAsset; transactionId: string; amountBase: string; amount: number; receivedAt: string }[];
  orders: GuestOrder[];
}> {
  await ensureSchema();
  await Promise.all(([["evm", "USDG"], ["sol", "USDG"], ["sol", "USDC"]] as const).map(([chain, asset]) => scan(chain, asset)));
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

