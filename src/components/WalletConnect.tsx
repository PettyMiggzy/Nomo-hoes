"use client";

import { useEffect, useState } from "react";
import type { Chain } from "@/lib/address";
import { getPhantom } from "@/lib/phantom";

type EthProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
};

declare global {
  interface Window {
    ethereum?: EthProvider;
  }
}

export type SessionInfo = { wallet: string; owner: boolean };
type Status = "checking" | "disconnected" | "connecting" | "connected" | "error";

export default function WalletConnect({
  onConnected,
  compact = false,
  knownSession,
}: {
  onConnected?: (session: SessionInfo) => void;
  compact?: boolean;
  knownSession?: SessionInfo | null;
}) {
  const [status, setStatus] = useState<Status>("checking");
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth")
      .then((r) => r.json())
      .then((data: { wallet: string | null; owner: boolean }) => {
        if (cancelled) return;
        if (data.wallet) {
          const s = { wallet: data.wallet, owner: data.owner };
          setSession(s);
          setStatus("connected");
          onConnected?.(s);
        } else {
          setStatus("disconnected");
        }
      })
      .catch(() => !cancelled && setStatus("disconnected"));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signIn = async (address: string, sign: (message: string) => Promise<string>) => {
    const challenge = await fetch("/api/auth/nonce", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address }),
    });
    const { nonce, message, error: challengeError } = await challenge.json();
    if (!challenge.ok) throw new Error(challengeError ?? "Sign-in failed");
    const signature = await sign(message);
    const res = await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address, signature, nonce }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Sign-in failed");

    const s = { wallet: data.wallet as string, owner: false };
    setSession(s);
    setStatus("connected");
    onConnected?.(s);
  };

  const connect = async (chain: Chain) => {
    setError(null);
    const phantom = chain === "sol" ? getPhantom() : null;
    const eth = chain === "evm" ? window.ethereum : undefined;
    if (!phantom && !eth) {
      setError(
        chain === "sol"
          ? "No Solana wallet found. Install Phantom."
          : "No Ethereum wallet found. Install MetaMask or another wallet extension.",
      );
      setStatus("error");
      return;
    }

    setStatus("connecting");
    try {
      if (phantom) {
        const { publicKey } = await phantom.connect();
        await signIn(publicKey.toString(), async (message) => {
          const { signature } = await phantom.signMessage(new TextEncoder().encode(message), "utf8");
          return btoa(String.fromCharCode(...signature));
        });
      } else {
        const accounts = (await eth!.request({ method: "eth_requestAccounts" })) as string[];
        const address = accounts[0];
        if (!address) throw new Error("No account returned");
        await signIn(
          address,
          async (message) => (await eth!.request({ method: "personal_sign", params: [message, address] })) as string,
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Connection failed");
      setStatus("error");
    }
  };

  if (status === "checking") return null;

  const shown = knownSession ?? session;
  if (shown) {
    return (
      <div className="flex items-center gap-2 rounded-full border border-[#d8ab5f]/35 bg-[#d8ab5f]/10 px-3 py-1.5 text-xs font-bold text-[#f7dfa6]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#d8ab5f]" />
        {shown.owner ? "Owner" : `${shown.wallet.slice(0, 6)}...${shown.wallet.slice(-4)}`}
      </div>
    );
  }

  return (
    <div className={`flex flex-col gap-2 ${compact ? "items-end" : "items-center"}`}>
      <div className="flex flex-wrap justify-center gap-2">
        {(
          [
            ["evm", compact ? "EVM" : "Connect EVM Wallet"],
            ["sol", compact ? "Phantom" : "Connect Phantom (Solana)"],
          ] as const
        ).map(([chain, label]) => (
          <button
            key={chain}
            onClick={() => connect(chain)}
            disabled={status === "connecting"}
            className={`rounded-full bg-gradient-to-b from-[#f7dfa6] to-[#d8ab5f] font-bold text-[#100d08] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 ${
              compact ? "px-3 py-1.5 text-xs" : "px-6 py-3 text-sm"
            }`}
          >
            {status === "connecting" ? "Connecting..." : label}
          </button>
        ))}
      </div>
      {error && <p className="max-w-xs text-center text-xs text-red-400">{error}</p>}
    </div>
  );
}
