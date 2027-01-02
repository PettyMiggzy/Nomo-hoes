import { PaymentError } from "@/lib/paymentError";

// Server-side Solana reads over plain JSON-RPC; the RPC key stays here.
function rpcUrl(): string {
  return process.env.SOLANA_RPC ?? process.env.Solana_RPC ?? "https://api.mainnet-beta.solana.com";
}

export async function solanaRpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(rpcUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
  });
  const data = (await res.json()) as { result?: T; error?: { message: string } };
  if (!res.ok || data.error || data.result === undefined) {
    throw new Error(`Solana RPC ${method} failed: ${data.error?.message ?? res.status}`);
  }
  return data.result;
}

type TokenBalance = { owner?: string; mint: string; uiTokenAmount: { amount: string; decimals: number } };

type ParsedTx = {
  meta: { err: unknown; preTokenBalances: TokenBalance[]; postTokenBalances: TokenBalance[] };
  transaction: { signatures: string[]; message: { accountKeys: { pubkey: string; signer: boolean }[] } };
} | null;

// The Solana counterpart of verifyTokenTransfer: confirms `signature` is a
// finalized, successful transaction that moved `mint` into `to`'s token
// accounts -- and, when `wallet` is given, that the wallet signed it and paid.
export async function verifySolTransfer(
  signature: string,
  wallet: string | null,
  mint: string,
  to: string,
): Promise<number> {
  const tx = await solanaRpc<ParsedTx>("getTransaction", [
    signature,
    { encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 1 },
  ]);
  if (!tx) throw new PaymentError("Waiting for confirmations", 409);
  if (tx.meta.err) throw new PaymentError("Transaction failed on chain", 400);
  // One transaction, one id -- so it can only be redeemed once.
  if (tx.transaction.signatures[0] !== signature) throw new PaymentError("Use the transaction's main signature", 400);

  // How much `owner`'s holdings of the mint changed, in base units.
  const change = (owner: string) => {
    const total = (list: TokenBalance[]) =>
      list
        .filter((b) => b.owner === owner && b.mint === mint)
        .reduce((sum, b) => sum + BigInt(b.uiTokenAmount.amount), BigInt(0));
    return total(tx.meta.postTokenBalances) - total(tx.meta.preTokenBalances);
  };

  let amount = change(to);
  if (wallet !== null) {
    const signed = tx.transaction.message.accountKeys.some((k) => k.signer && k.pubkey === wallet);
    const paid = -change(wallet);
    if (!signed || paid <= BigInt(0)) amount = BigInt(0);
    else if (paid < amount) amount = paid;
  }
  if (amount <= BigInt(0)) throw new PaymentError("No matching transfer from your wallet in that transaction", 400);

  const decimals = tx.meta.postTokenBalances.find((b) => b.mint === mint)!.uiTokenAmount.decimals;
  return Number(amount) / 10 ** decimals;
}

export async function solTokenBalance(owner: string, mint: string): Promise<number> {
  const res = await solanaRpc<{
    value: { account: { data: { parsed: { info: { tokenAmount: { uiAmount: number | null } } } } } }[];
  }>("getTokenAccountsByOwner", [owner, { mint }, { encoding: "jsonParsed" }]);
  return res.value.reduce((sum, a) => sum + (a.account.data.parsed.info.tokenAmount.uiAmount ?? 0), 0);
}
