import { decodeEventLog, erc20Abi, formatUnits, type Hash } from "viem";
import { chainOf, isTxId, type Chain } from "@/lib/address";
import { PaymentError } from "@/lib/paymentError";
import { verifySolTransfer } from "@/lib/solana";
import { publicClient } from "@/lib/auth";

const MIN_CONFIRMATIONS = BigInt(process.env.PAYMENT_MIN_CONFIRMATIONS ?? 2);

export { PaymentError };

// USDG (Global Dollar, 6 decimals) on Robinhood Chain -- per Paxos and
// Robinhood Chain docs, confirmed on chain. Top-ups are paid in it and
// creator cash-outs are sent in it.
export const USDG_MAINNET = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";

const valid = (chain: Chain, v: string | undefined) => (v && chainOf(v) === chain ? v : null);

export type PaymentAsset = "USDG" | "USDC";
export const SOL_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

// USDC uses its official Solana mint. USDG's Solana mint stays in the server
// environment. The browser selects an asset name, never a mint address.
export function paymentConfig(chain: Chain, asset: PaymentAsset = "USDG") {
  return chain === "sol"
    ? {
        chain,
        treasury: valid("sol", process.env.SOL_TREASURY_ADDRESS),
        token: asset === "USDC" ? SOL_USDC_MINT : valid("sol", process.env.SOL_USDG_CONTRACT),
        asset,
      }
    : {
        chain,
        treasury: valid("evm", process.env.EVM_TREASURY_ADDRESS),
        token: asset === "USDG" ? USDG_MAINNET : null,
        asset,
      };
}

// Verifies a USDG transfer to `to` on whichever chain that address belongs to.
export async function verifyPayment(
  txId: string,
  wallet: string | null,
  to: string,
  asset: PaymentAsset = "USDG",
): Promise<number> {
  const chain = chainOf(to);
  if (!chain) throw new PaymentError("Invalid destination wallet", 400);
  const { token } = paymentConfig(chain, asset);
  if (!token) throw new PaymentError("Payments are not configured yet", 503);
  if (!isTxId(chain, txId)) throw new PaymentError("Missing or invalid transaction id", 400);
  return chain === "sol"
    ? verifySolTransfer(txId, wallet, token, to)
    : verifyTokenTransfer(txId as Hash, wallet, token, to);
}

// Confirms `txHash` is a successful, confirmed transfer of `token` from
// `wallet` (or from anyone, when `wallet` is null -- e.g. a payout the owner
// sent from whichever wallet) to `to`, and returns the total amount moved in
// whole tokens.
async function verifyTokenTransfer(
  txHash: Hash,
  wallet: string | null,
  token: string,
  to: string,
): Promise<number> {
  const client = publicClient();
  let receipt;
  try {
    receipt = await client.getTransactionReceipt({ hash: txHash });
  } catch {
    throw new PaymentError("Transaction not found or not mined yet", 409);
  }

  if (receipt.status !== "success") throw new PaymentError("Transaction failed on chain", 400);

  const latest = await client.getBlockNumber();
  if (latest - receipt.blockNumber + BigInt(1) < MIN_CONFIRMATIONS) {
    throw new PaymentError("Waiting for confirmations", 409);
  }

  let total = BigInt(0);
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== token.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: erc20Abi, data: log.data, topics: log.topics });
      if (
        ev.eventName === "Transfer" &&
        (wallet === null || ev.args.from.toLowerCase() === wallet.toLowerCase()) &&
        ev.args.to.toLowerCase() === to.toLowerCase()
      ) {
        total += ev.args.value;
      }
    } catch {
      // not a Transfer event
    }
  }

  if (total === BigInt(0)) {
    throw new PaymentError("No matching transfer from your wallet in that transaction", 400);
  }

  const decimals = await client.readContract({
    address: token as `0x${string}`,
    abi: erc20Abi,
    functionName: "decimals",
  });
  return Number(formatUnits(total, decimals));
}
