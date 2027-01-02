// The slice of Phantom's injected provider this site uses. Kept apart from
// solanaTx.ts so sign-in doesn't pull @solana/web3.js into every page.
export type Phantom = {
  isPhantom?: boolean;
  connect: () => Promise<{ publicKey: { toString: () => string } }>;
  signMessage: (message: Uint8Array, encoding: "utf8") => Promise<{ signature: Uint8Array }>;
  signAndSendTransaction: (tx: unknown) => Promise<{ signature: string }>;
};

export function getPhantom(): Phantom | null {
  const w = window as unknown as { phantom?: { solana?: Phantom }; solana?: Phantom };
  const provider = w.phantom?.solana ?? w.solana;
  return provider?.isPhantom ? provider : null;
}
