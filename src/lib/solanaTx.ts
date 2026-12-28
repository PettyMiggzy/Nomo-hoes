import { Buffer } from "buffer";
import { PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { getPhantom } from "@/lib/phantom";

const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

// Sends `amount` of `mint` from the signed-in Phantom wallet to the treasury
// and returns the transaction signature. Works for classic and Token-2022 mints.
export async function sendSolTransfer(
  wallet: string,
  asset: "USDG" | "USDC",
  treasury: string,
  amount: number,
): Promise<string> {
  const phantom = getPhantom();
  if (!phantom) throw new Error("Phantom wallet not found.");
  const { publicKey } = await phantom.connect();
  if (publicKey.toString() !== wallet) {
    throw new Error("Phantom is on a different account than the one you signed in with.");
  }

  const res = await fetch(`/api/solana?asset=${asset}`);
  const info = await res.json();
  if (!res.ok) throw new Error(info.error ?? "Solana is unavailable");

  const owner = new PublicKey(wallet);
  const mintKey = new PublicKey(info.mint as string);
  const to = new PublicKey(treasury);
  const program = new PublicKey(info.tokenProgram);
  const tokenAccount = async (holder: PublicKey) =>
    (await PublicKey.findProgramAddress([holder.toBytes(), program.toBytes(), mintKey.toBytes()], ATA_PROGRAM))[0];
  const [source, destination] = await Promise.all([tokenAccount(owner), tokenAccount(to)]);
  const key = (pubkey: PublicKey, isSigner = false, isWritable = false) => ({ pubkey, isSigner, isWritable });

  // TransferChecked: instruction 12, u64 amount, u8 decimals.
  const data = Buffer.alloc(10);
  data[0] = 12;
  new DataView(data.buffer, data.byteOffset).setBigUint64(1, BigInt(Math.round(amount * 10 ** info.decimals)), true);
  data[9] = info.decimals;

  const instructions = [
    // Creates the treasury's token account if it doesn't exist yet; no-op otherwise.
    new TransactionInstruction({
      programId: ATA_PROGRAM,
      keys: [
        key(owner, true, true),
        key(destination, false, true),
        key(to),
        key(mintKey),
        key(SystemProgram.programId),
        key(program),
      ],
      data: Buffer.from([1]),
    }),
    new TransactionInstruction({
      programId: program,
      keys: [key(source, false, true), key(mintKey), key(destination, false, true), key(owner, true)],
      data,
    }),
  ];
  // Phantom's injected provider serializes the supplied transaction
  // synchronously. web3.js 3.x made legacy Transaction.serialize async, while
  // VersionedTransaction.serialize still returns Uint8Array synchronously.
  const tx = new VersionedTransaction(new TransactionMessage({
    payerKey: owner, recentBlockhash: info.blockhash, instructions,
  }).compileToV0Message());

  return (await phantom.signAndSendTransaction(tx)).signature;
}
