import { isAddress, isHash } from "viem";

// Which chain a wallet belongs to is read from the address itself, so it
// never has to be stored or trusted from the client. Safe to import anywhere.
export type Chain = "evm" | "sol";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

// Returns null for anything that isn't base58.
export function base58Decode(s: string): Uint8Array | null {
  const bytes: number[] = [];
  for (const char of s) {
    let carry = ALPHABET.indexOf(char);
    if (carry < 0) return null;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let i = 0; i < s.length && s[i] === "1"; i++) bytes.push(0);
  return Uint8Array.from(bytes.reverse());
}

const decodesTo = (s: string, length: number) => s.length <= 90 && base58Decode(s)?.length === length;

export function chainOf(address: string): Chain | null {
  if (isAddress(address)) return "evm";
  return decodesTo(address, 32) ? "sol" : null;
}

export const isWalletAddress = (address: string) => chainOf(address) !== null;

export const isGuestWallet = (address: string) => /^guest:[0-9a-f]{32}$/.test(address);

// EVM addresses are case-insensitive; Solana (base58) ones are not, so they
// must be kept exactly as given. Use this wherever a wallet is stored or compared.
export function normalizeWallet(wallet: string): string {
  return chainOf(wallet) === "sol" ? wallet : wallet.toLowerCase();
}

export function isTxId(chain: Chain, id: string): boolean {
  return chain === "evm" ? isHash(id) : decodesTo(id, 64);
}

export const normalizeTx = (id: string) => (id.startsWith("0x") ? id.toLowerCase() : id);

export function explorerTx(id: string): string {
  return id.startsWith("0x") ? `https://robinhoodchain.blockscout.com/tx/${id}` : `https://solscan.io/tx/${id}`;
}

export function explorerAddress(address: string): string {
  return chainOf(address) === "sol"
    ? `https://solscan.io/account/${address}`
    : `https://robinhoodchain.blockscout.com/address/${address}`;
}
