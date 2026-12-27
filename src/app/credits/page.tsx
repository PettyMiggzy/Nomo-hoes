"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState, type FormEvent } from "react";
import QRCode from "qrcode";
import WalletConnect, { type SessionInfo } from "@/components/WalletConnect";
import { connectEthereumWallet, ensureChain, sendTokenTransfer } from "@/lib/walletTx";
import { usd } from "@/lib/money";

type Config = {
  creditsAvailable: number | null;
  vipUntil: string | null;
  owner: boolean;
  guest?: boolean;
  chain: "evm" | "sol" | null;
  treasury: string | null;
  token: string | null;
  chainId: number;
  chainName: string;
  explorerUrl: string;
  pricing: {
    packs: { name: string; usd: number }[];
    vipPriceCredits: number;
    vipPriceNohoes: number;
    vipDays: number;
    vipFreeMessages: number;
    creditsPerBatch: number;
    messagesPerBatch: number;
    creditsPerImage: number;
  };
};

type GuestOrder = {
  id: string;
  packName: string;
  chain: "evm" | "sol";
  asset: "USDG" | "USDC";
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 6 });
const PENDING_TX_KEY = "hoez:credits-pending-tx";
const PAYMENT_NOTICE =
  "Solana: pay with USDC or USDG. EVM: pay with USDG on Robinhood Chain only. You need a little SOL or ETH for the network fee. Buy only with the button on this page. Coins sent straight to a wallet won't add credits.";

export default function CreditsPage() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [amount, setAmount] = useState(5);
  const [solAsset, setSolAsset] = useState<"USDG" | "USDC">("USDG");
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [guestRecoveryCode, setGuestRecoveryCode] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [showRecovery, setShowRecovery] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [guestChain, setGuestChain] = useState<"evm" | "sol">("sol");
  const [guestAsset, setGuestAsset] = useState<"USDG" | "USDC">("USDG");
  const [guestPack, setGuestPack] = useState("");
  const [guestOrder, setGuestOrder] = useState<GuestOrder | null>(null);
  const [guestQr, setGuestQr] = useState("");
  const [clockNow, setClockNow] = useState(0);

  const loadConfig = async () => {
    const res = await fetch("/api/credits");
    if (!res.ok) return;
    const c: Config = await res.json();
    setConfig(c);
    setAmount(c.pricing.packs[0]?.usd ?? 5);
    setGuestPack(c.pricing.packs[0]?.name ?? "");
  };

  useEffect(() => {
    const timer = setInterval(() => setClockNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      const res = await fetch("/api/auth");
      if (!res.ok) return;
      const data = await res.json();
      if (!cancelled && typeof data.wallet === "string") {
        setSession({ wallet: data.wallet, owner: data.owner === true });
        await loadConfig();
      }
    };
    void restore().catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const createGuest = async () => {
    setAuthBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/guest", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not create a guest account.");
      setGuestRecoveryCode(String(data.recoveryCode));
      setSession({ wallet: String(data.wallet), owner: false });
      await loadConfig();
      setStatus("Guest account ready. Save your recovery code now.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not create a guest account.");
    } finally {
      setAuthBusy(false);
    }
  };

  const recoverGuest = async (event: FormEvent) => {
    event.preventDefault();
    setAuthBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/guest/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recoveryCode: recoveryInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not sign in.");
      setRecoveryInput("");
      setShowRecovery(false);
      setSession({ wallet: String(data.wallet), owner: false });
      await loadConfig();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not sign in.");
    } finally {
      setAuthBusy(false);
    }
  };

  const loadGuestOrders = async () => {
    const res = await fetch("/api/guest/orders");
    if (!res.ok) return;
    const data = await res.json();
    const orders = Array.isArray(data.orders) ? data.orders as GuestOrder[] : [];
    const active = orders.find((item) => item.status !== "paid" && Date.now() < new Date(item.reserveUntil).getTime());
    let stored: string | null = null;
    try { stored = localStorage.getItem("hoez:guest-order"); } catch { /* Browser storage may be disabled. */ }
    const selected = active ?? orders.find((item) => item.id === stored) ?? orders[0] ?? null;
    if (selected) setGuestOrder(selected);
  };

  const paymentUri = (order: GuestOrder) => order.chain === "sol"
    ? `solana:${order.treasury}?amount=${order.amount.toFixed(6)}&spl-token=${order.token}&label=HOEZ%20Credits`
    : `ethereum:${order.token}@${config?.chainId ?? 4663}/transfer?address=${order.treasury}&uint256=${order.amountBase}`;
  const guestOrderId = guestOrder?.id;
  const guestOrderStatus = guestOrder?.status;
  const guestOrderReserveUntil = guestOrder?.reserveUntil;
  const guestPaymentUri = guestOrder ? paymentUri(guestOrder) : "";

  const createGuestOrder = async () => {
    if (!guestPack) return;
    setPending(true);
    setStatus(null);
    try {
      const res = await fetch("/api/guest/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packName: guestPack, chain: guestChain, asset: guestChain === "sol" ? guestAsset : "USDG" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not create payment order.");
      const order = data.order as GuestOrder;
      try { localStorage.setItem("hoez:guest-order", order.id); } catch { /* The session still retains this order. */ }
      setGuestOrder(order);
      setGuestQr(await QRCode.toDataURL(paymentUri(order), { width: 240, margin: 1, errorCorrectionLevel: "M" }));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not create payment order.");
    } finally {
      setPending(false);
    }
  };

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setStatus(`${label} copied.`);
    } catch {
      setStatus(`Could not copy ${label.toLowerCase()}.`);
    }
  };

  useEffect(() => {
    if (!session || session.owner || !config) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadGuestOrders();
  }, [session, config]);

  useEffect(() => {
    if (!guestOrderId || !config || guestOrderStatus === "paid" || (guestOrderReserveUntil && Date.now() > new Date(guestOrderReserveUntil).getTime())) return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const res = await fetch(`/api/guest/orders/${guestOrderId}`);
        const data = await res.json();
        if (!cancelled && res.ok && data.order) setGuestOrder(data.order as GuestOrder);
      } catch {
        // The saved order will be checked again by the next poll or visit.
      }
    };
    void refresh();
    const timer = setInterval(refresh, 8_000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [guestOrderId, guestOrderStatus, guestOrderReserveUntil, config]);

  useEffect(() => {
    if (!guestPaymentUri) return;
    void QRCode.toDataURL(guestPaymentUri, { width: 240, margin: 1, errorCorrectionLevel: "M" })
      .then(setGuestQr)
      .catch(() => setGuestQr(""));
  }, [guestPaymentUri]);

  // Sends `tokens` USDG to the treasury on the signed-in wallet's chain, then
  // polls /api/credits with the transaction id until the server confirms it.
  const payAndRedeem = async (tokens: number, asset: "USDG" | "USDC" = "USDG") => {
    if (!config?.treasury || !session || (config.chain === "evm" && !config.token)) return;
    setPending(true);
    setStatus(null);
    try {
      let txHash: string;
      if (config.chain === "sol") {
        setStatus("Confirm the transfer in Phantom...");
        const { sendSolTransfer } = await import("@/lib/solanaTx");
        txHash = await sendSolTransfer(session.wallet, asset, config.treasury, tokens);
      } else {
        const { provider: eth, address } = await connectEthereumWallet(config.chainId);
        if (address.toLowerCase() !== session.wallet.toLowerCase()) {
          throw new Error("Your wallet account changed. Sign in again with the wallet you want to pay from.");
        }
        await ensureChain(eth, config.chainId, config.chainName, config.explorerUrl);
        setStatus("Confirm the transfer in your wallet...");
        txHash = await sendTokenTransfer(
          eth,
          session.wallet as `0x${string}`,
          config.token as `0x${string}`,
          config.treasury as `0x${string}`,
          tokens,
        );
      }

      localStorage.setItem(PENDING_TX_KEY, JSON.stringify({ txHash, asset }));
      setStatus("Waiting for the transfer to confirm on chain...");
      for (let attempt = 0; attempt < 40; attempt++) {
        const res = await fetch("/api/credits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ txHash, asset }),
        });
        const data = await res.json();
        if (res.ok) {
          localStorage.removeItem(PENDING_TX_KEY);
          setStatus(`Added ${usd(Number(data.credited))} in credits. Balance: ${usd(Number(data.creditsAvailable))}.`);
          await loadConfig();
          return;
        }
        if (data.error === "This transaction was already redeemed") localStorage.removeItem(PENDING_TX_KEY);
        if (res.status !== 409 || data.error === "This transaction was already redeemed") {
          setStatus(data.error ?? "Something went wrong");
          return;
        }
        await sleep(3000);
      }
      setStatus(`Still not confirmed. Your transfer is safe — tx ${txHash}. Refresh and try again shortly.`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setPending(false);
    }
  };

  useEffect(() => {
    if (!session || session.owner || !config) return;
    const saved = localStorage.getItem(PENDING_TX_KEY);
    if (!saved) return;
    let pendingTx: { txHash?: unknown; asset?: unknown };
    try {
      pendingTx = JSON.parse(saved) as { txHash?: unknown; asset?: unknown };
    } catch {
      localStorage.removeItem(PENDING_TX_KEY);
      return;
    }
    if (typeof pendingTx.txHash !== "string" || (pendingTx.asset !== "USDG" && pendingTx.asset !== "USDC")) {
      localStorage.removeItem(PENDING_TX_KEY);
      return;
    }
    let cancelled = false;
    const retry = async () => {
      const res = await fetch("/api/credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ txHash: pendingTx.txHash, asset: pendingTx.asset }),
      });
      const data = await res.json();
      if (cancelled) return;
      if (res.ok) {
        localStorage.removeItem(PENDING_TX_KEY);
        setStatus(`Added ${usd(Number(data.credited))} in credits. Balance: ${usd(Number(data.creditsAvailable))}.`);
        await loadConfig();
      } else if (data.error === "This transaction was already redeemed") {
        localStorage.removeItem(PENDING_TX_KEY);
        setStatus(data.error);
      } else {
        setStatus(`Saved ${pendingTx.asset} transfer is not confirmed yet. It will be checked again when you return.`);
      }
    };
    void retry().catch(() => {
      if (!cancelled) setStatus("Couldn't check the saved transfer. It will be retried when you return.");
    });
    return () => {
      cancelled = true;
    };
  }, [session, config]);

  // VIP bought with credits: no wallet transfer, just a server-side spend.
  const buyVipWithCredits = async () => {
    setPending(true);
    setStatus(null);
    try {
      const res = await fetch("/api/vip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: "credits" }),
      });
      const data = await res.json();
      setStatus(
        res.ok
          ? `VIP active until ${new Date(String(data.vipUntil)).toLocaleDateString()}.`
          : data.error === "insufficient_credits"
            ? `You need ${usd(Number(data.required))} in credits — top up below.`
            : (data.error ?? "Something went wrong"),
      );
      if (res.ok) await loadConfig();
    } finally {
      setPending(false);
    }
  };

  const p = config?.pricing;
  const perks = (dollars: number) =>
    p
      ? `${fmt(Math.floor((dollars / p.creditsPerBatch) * p.messagesPerBatch))} msgs or ${fmt(Math.floor(dollars / p.creditsPerImage))} pics`
      : "";
  const vipActive = config?.vipUntil ? new Date(config.vipUntil) : null;

  return (
    <div className="flex flex-1 flex-col bg-[#080808] text-white">
      <nav className="sticky top-0 z-20 mx-auto flex w-full max-w-6xl items-center justify-between border-b border-white/10 bg-black/95 px-4 py-5 backdrop-blur-xl sm:px-6">
        <Link href="/" className="text-lg font-black tracking-tight">
          HOEZ.online
        </Link>
        <Link href="/" className="text-sm font-semibold text-neutral-400 hover:text-white">← Home</Link>
        <Link href="/girls" className="text-sm font-semibold text-neutral-400 hover:text-white">
          ← All Girls
        </Link>
      </nav>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center gap-6 px-4 pb-24 pt-8 text-center sm:px-6">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-[#d8ab5f]/40 bg-[#d8ab5f]/10 px-4 py-1.5 text-xs font-bold uppercase tracking-widest text-[#f7dfa6]">
            Credits &amp; VIP
          </span>
          <h1 className="mt-4 text-3xl font-black tracking-tight sm:text-4xl">Buy Credits</h1>
        </div>

        <p className="w-full rounded-xl border border-white/10 bg-[#111113] px-4 py-3 text-left text-xs leading-relaxed text-neutral-300">
          {PAYMENT_NOTICE}
        </p>

        {!session ? (
          <div className="flex w-full flex-col items-center gap-3 rounded-2xl border border-[#d8ab5f]/20 bg-[#111113] p-6 shadow-[0_18px_60px_rgba(0,0,0,.22)]">
            <p className="text-sm text-neutral-400">Connect your wallet to get VIP or buy credits.</p>
            <WalletConnect
              onConnected={(s) => {
                setSession(s);
                loadConfig();
              }}
            />
            <div className="my-2 h-px w-full bg-white/10" />
            <p className="text-sm text-neutral-300">Or buy credits without connecting a wallet.</p>
            <button
              type="button"
              disabled={authBusy}
              onClick={createGuest}
              className="w-full rounded-full bg-gradient-to-b from-[#f7dfa6] to-[#d8ab5f] px-6 py-3 text-sm font-bold text-black disabled:opacity-50"
            >
              {authBusy ? "Please wait..." : "Pay without connecting a wallet"}
            </button>
            <button type="button" onClick={() => setShowRecovery((value) => !value)} className="text-xs font-semibold text-[#f7dfa6] underline">
              I have a code
            </button>
            {showRecovery && (
              <form onSubmit={recoverGuest} className="flex w-full flex-col gap-2">
                <input
                  value={recoveryInput}
                  onChange={(event) => setRecoveryInput(event.target.value)}
                  placeholder="64-character recovery code"
                  autoComplete="one-time-code"
                  className="w-full rounded-lg bg-white/5 px-4 py-3 text-sm text-white"
                />
                <button disabled={authBusy || !recoveryInput.trim()} className="rounded-full border border-[#d8ab5f]/50 px-5 py-2 text-sm font-bold text-[#f7dfa6] disabled:opacity-40">
                  Sign in with code
                </button>
              </form>
            )}
          </div>
        ) : session.owner ? (
          <p className="text-sm text-[#f7dfa6]">Owner access — you have unlimited use.</p>
        ) : !config || !p ? (
          <p className="text-sm text-neutral-400">Loading...</p>
        ) : config.chain === null ? (
          <>
            {guestRecoveryCode && (
              <section className="w-full rounded-2xl border border-amber-300/50 bg-amber-300/10 p-5 text-left">
                <h2 className="text-sm font-black text-[#f7dfa6]">Save your recovery code</h2>
                <p className="mt-1 text-xs text-neutral-300">Save this. Lose it and you lose your credits.</p>
                <code className="mt-3 block break-all rounded-lg bg-black/40 p-3 text-xs text-white">{guestRecoveryCode}</code>
                <button type="button" onClick={() => void copy(guestRecoveryCode, "Recovery code")} className="mt-3 rounded-full border border-[#d8ab5f]/50 px-4 py-2 text-xs font-bold text-[#f7dfa6]">
                  Copy recovery code
                </button>
              </section>
            )}
            <section className="w-full rounded-2xl border border-[#d8ab5f]/20 bg-[#111113] p-5 text-left">
              <p className="text-xs font-bold uppercase tracking-widest text-[#f7dfa6]">Guest account</p>
              <p className="mt-2 text-sm text-neutral-300">
                Balance: <b className="text-white">{usd(config.creditsAvailable ?? 0)}</b> in credits. Guest accounts get the standard guest free-message limit.
              </p>
              <p className="mt-2 text-xs text-amber-200">Keep your recovery code private. If your session ends and you lose the code, you may permanently lose access to your credits and purchases.</p>
              <div className="mt-4 rounded-xl border border-amber-300/20 p-4">
                <p className="mb-3 text-sm font-bold text-white">Upgrade to a wallet account</p>
                <p className="mb-3 text-xs text-neutral-400">Your credits and purchased content move to the wallet you sign in with. Save the recovery code until the upgrade finishes.</p>
                <WalletConnect upgradeGuest onConnected={(s) => {
                  if (!s.wallet.startsWith("guest:")) {
                    setGuestRecoveryCode("");
                    setSession(s);
                    void loadConfig();
                  }
                }} />
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2">
                {p.packs.map((pack) => (
                  <button key={pack.name} type="button" onClick={() => setGuestPack(pack.name)} className={`rounded-xl border p-3 text-left ${guestPack === pack.name ? "border-[#d8ab5f] bg-[#d8ab5f]/10" : "border-white/10"}`}>
                    <b className="block text-xs text-[#f7dfa6]">{pack.name}</b><span className="text-lg font-black">{usd(pack.usd)}</span>
                  </button>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                  Network
                  <select value={guestChain} onChange={(event) => setGuestChain(event.target.value === "evm" ? "evm" : "sol")} className="rounded-lg bg-neutral-900 px-3 py-3 text-sm text-white">
                    <option value="sol">Solana</option><option value="evm">Robinhood Chain</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                  Coin
                  <select value={guestChain === "evm" ? "USDG" : guestAsset} onChange={(event) => setGuestAsset(event.target.value === "USDC" ? "USDC" : "USDG")} disabled={guestChain === "evm"} className="rounded-lg bg-neutral-900 px-3 py-3 text-sm text-white disabled:opacity-60">
                    <option value="USDG">USDG</option>{guestChain === "sol" && <option value="USDC">USDC</option>}
                  </select>
                </label>
              </div>
              <button type="button" disabled={pending || !guestPack} onClick={createGuestOrder} className="mt-4 w-full rounded-full bg-gradient-to-b from-[#f7dfa6] to-[#d8ab5f] px-5 py-3 text-sm font-black text-black disabled:opacity-40">
                {pending ? "Creating order..." : "Create exact payment order"}
              </button>
            </section>
            {guestOrder && (
              <section className="w-full rounded-2xl border border-[#d8ab5f]/30 bg-[#111113] p-5 text-left">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-black text-[#f7dfa6]">Payment order</h2>
                  <span className={`rounded-full px-3 py-1 text-[10px] font-black uppercase ${guestOrder.status === "paid" ? "bg-emerald-400/15 text-emerald-300" : "bg-amber-300/10 text-amber-200"}`}>
                    {guestOrder.status === "paid" ? "Paid" : guestOrder.status === "processing" ? "Checking" : clockNow > new Date(guestOrder.openUntil).getTime() ? "Expired" : "Open"}
                  </span>
                </div>
                <p className="mt-3 text-center text-2xl font-black text-white">{guestOrder.amount.toFixed(6)} {guestOrder.asset}</p>
                <p className="mt-1 text-center text-xs text-neutral-400">{guestOrder.chain === "sol" ? "Solana" : "Robinhood Chain"} · credits pack {guestOrder.packName}</p>
                <p className="mt-3 rounded-lg border border-amber-300/20 bg-amber-300/5 p-3 text-xs leading-relaxed text-amber-100">
                  Send this exact amount, on this network only. Fees must be paid on top.
                </p>
                <div className="mt-4 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
                  {guestQr && <Image src={guestQr} alt={`QR code to pay ${guestOrder.amount.toFixed(6)} ${guestOrder.asset}`} width={192} height={192} unoptimized className="h-48 w-48 rounded-lg bg-white p-2" />}
                  <div className="min-w-0 flex-1 text-xs text-neutral-400">
                    <p className="font-bold text-neutral-200">Treasury address</p>
                    <p className="mt-1 break-all">{guestOrder.treasury}</p>
                    <button type="button" onClick={() => void copy(guestOrder.treasury, "Treasury address")} className="mt-2 rounded-full border border-white/20 px-3 py-1.5 font-bold text-white">Copy address</button>
                    <p className="mt-4 font-bold text-neutral-200">Exact amount</p>
                    <p className="mt-1 break-all">{guestOrder.amount.toFixed(6)} {guestOrder.asset}</p>
                    <button type="button" onClick={() => void copy(guestOrder.amount.toFixed(6), "Amount")} className="mt-2 rounded-full border border-white/20 px-3 py-1.5 font-bold text-white">Copy amount</button>
                    <p className="mt-4">
                      {clockNow <= new Date(guestOrder.openUntil).getTime()
                        ? `Open for ${Math.floor((new Date(guestOrder.openUntil).getTime() - clockNow) / 60_000)}m ${Math.floor(((new Date(guestOrder.openUntil).getTime() - clockNow) % 60_000) / 1_000)}s.`
                        : "The order window ended."} Amount stays reserved for late payments until {new Date(guestOrder.reserveUntil).toLocaleString()}.
                    </p>
                    {guestOrder.status === "paid" ? <p className="mt-3 font-bold text-emerald-300">Payment found. {usd(guestOrder.creditsAvailable)} credit balance.</p> : <p className="mt-3 animate-pulse text-[#f7dfa6]">Checking for the exact transfer…</p>}
                    {guestOrder.transactionId && <a className="mt-2 block break-all underline" href={`${guestOrder.chain === "sol" ? "https://solscan.io/tx/" : "https://robinhoodchain.blockscout.com/tx/"}${guestOrder.transactionId}`} target="_blank" rel="noreferrer">View transaction</a>}
                  </div>
                </div>
              </section>
            )}
          </>
        ) : (
          <>
            {config.chain === "sol" ? (
              <p className="w-full rounded-xl border border-white/10 bg-[#111113] px-4 py-3 text-left text-xs text-neutral-400">
                Solana payments accept either USDG or USDC at 1 token = 1 credit. Use the same Phantom wallet that is signed in.
              </p>
            ) : (
              <>
                <details className="w-full rounded-xl border border-white/10 bg-neutral-900/60 px-4 py-3 text-left text-sm">
                  <summary className="cursor-pointer font-bold text-white">How do I get USDG?</summary>
                  <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-neutral-400">
                    <li>
                      <span className="text-neutral-200">Robinhood app (US):</span> buy USD Global Dollar (USDG) — it&apos;s a
                      regulated dollar stablecoin, not a stock token, so US customers can buy it (Robinhood lists NY and TX as
                      unavailable).
                    </li>
                    <li>Send it to the wallet you connected here, choosing the Robinhood Chain network.</li>
                    <li>Come back and pay — 1 USDG = 1 credit.</li>
                  </ol>
                  <p className="mt-2 text-xs text-neutral-500">
                    Already have USDG or USDC on another chain? Bridge it to Robinhood Chain with{" "}
                    <a href="https://across.to" target="_blank" rel="noopener noreferrer" className="underline">
                      Across
                    </a>
                    , or swap below.
                  </p>
                </details>

                {config.token && (
                  <a
                    href={`https://app.uniswap.org/swap?chain=robinhood&outputCurrency=${config.token}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-4 py-3 text-sm font-bold text-emerald-300 transition hover:bg-emerald-400/20"
                  >
                    Need USDG? Swap for it on Uniswap →
                  </a>
                )}
              </>
            )}

            <section className="flex w-full flex-col gap-3 rounded-2xl border border-[#d8ab5f]/50 bg-[#d8ab5f]/[0.06] p-5 text-left shadow-[0_18px_60px_rgba(0,0,0,.22)] text-left">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-widest text-[#f7dfa6]">VIP Pass</p>
                {vipActive && (
                  <span className="rounded-full bg-[#d8ab5f]/20 px-2 py-0.5 text-[10px] font-bold text-[#f7dfa6]">
                    Active until {vipActive.toLocaleDateString()}
                  </span>
                )}
              </div>
              <p className="text-sm text-neutral-300">
                {p.vipFreeMessages} free messages a day across every girl, every premium photo &amp; clip and every marketplace post unlocked, plus a VIP badge, for {p.vipDays} days.
                Buying again adds {p.vipDays} more days.
              </p>
              <button
                disabled={pending}
                onClick={buyVipWithCredits}
                className="rounded-xl bg-gradient-to-b from-[#f7dfa6] to-[#d8ab5f] px-3 py-3 text-sm font-black text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {usd(p.vipPriceCredits)} in credits
              </button>
              <p className="text-xs text-neutral-400">
                Or {fmt(p.vipPriceNohoes)} $HO — handled manually, message us on{" "}
                <a href="https://t.me/solhoez" target="_blank" rel="noopener noreferrer" className="underline">
                  Telegram
                </a>
                .
              </p>
            </section>

            <section className="flex w-full flex-col gap-3 rounded-2xl border border-[#d8ab5f]/20 bg-[#111113] p-5 shadow-[0_18px_60px_rgba(0,0,0,.22)]">
              <p className="text-left text-xs font-bold uppercase tracking-widest text-pink-400">
                Buy Credits with {config.chain === "sol" ? "USDG or USDC" : "USDG"}
              </p>
              <p className="text-left text-xs text-neutral-500">1 token = 1 credit on the supported network. Credits work everywhere on the site.</p>
              {config.creditsAvailable !== null && (
                <p className="text-left text-sm text-neutral-400">
                  Balance: <span className="font-bold text-white">{usd(config.creditsAvailable)}</span> in credits
                </p>
              )}
              <div className="grid grid-cols-3 gap-2">
                {p.packs.map((pack) => (
                  <button
                    key={pack.name}
                    onClick={() => setAmount(pack.usd)}
                    className={`rounded-xl border p-3 text-left transition ${
                      amount === pack.usd ? "border-[#d8ab5f] bg-[#d8ab5f]/10" : "border-white/10 hover:bg-white/5"
                    }`}
                  >
                    <p className="text-xs font-bold text-pink-400">{pack.name}</p>
                    <p className="text-lg font-black text-white">{usd(pack.usd)}</p>
                    <p className="text-[11px] text-neutral-500">{perks(pack.usd)}</p>
                  </button>
                ))}
              </div>
              <label className="flex flex-col gap-2 text-left text-xs font-semibold uppercase tracking-wide text-neutral-500">
                Custom amount ({config.chain === "sol" ? solAsset : "USDG"})
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={amount}
                  onChange={(e) => setAmount(Math.max(1, Math.round(Number(e.target.value) * 100) / 100))}
                  className="rounded-lg bg-white/5 px-4 py-2 text-base font-bold text-white focus:outline-none focus:ring-1 focus:ring-[#d8ab5f]"
                />
              </label>
              {config.chain === "sol" && (
                <label className="flex flex-col gap-2 text-left text-xs font-semibold uppercase tracking-wide text-neutral-500">
                  Solana token
                  <select
                    value={solAsset}
                    onChange={(event) => setSolAsset(event.target.value === "USDC" ? "USDC" : "USDG")}
                    className="rounded-lg bg-white/5 px-4 py-3 text-sm font-bold text-white focus:outline-none focus:ring-1 focus:ring-[#d8ab5f]"
                  >
                    <option value="USDG">USDG</option>
                    <option value="USDC">USDC</option>
                  </select>
                </label>
              )}
              <button
                disabled={pending || !config.treasury || (config.chain === "evm" && !config.token)}
                onClick={() => payAndRedeem(amount, config.chain === "sol" ? solAsset : "USDG")}
                className="w-full rounded-full bg-gradient-to-b from-[#f7dfa6] to-[#d8ab5f] px-6 py-3 text-sm font-bold text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {pending ? "Processing..." : `Pay ${fmt(amount)} ${config.chain === "sol" ? solAsset : "USDG"}`}
              </button>
              {!config.treasury && (
                <p className="text-[11px] text-neutral-500">Payments open soon.</p>
              )}
            </section>

            {status && <p className="break-all text-xs text-neutral-300">{status}</p>}
          </>
        )}
        {session && !session.owner && config && !config.guest && guestOrder && (
          <div className="w-full rounded-xl border border-amber-300/30 bg-[#111113] p-4 text-left text-xs text-neutral-300">
            <p className="font-bold text-amber-200">Earlier guest payment order</p>
            <p className="mt-1">{guestOrder.packName} · {guestOrder.status} · {guestOrder.amount.toFixed(6)} {guestOrder.asset}</p>
            <p className="mt-1">Any confirmed payment for this order credits your upgraded wallet account. We check while this page is open.</p>
          </div>
        )}
      </main>

      <footer className="border-t border-white/10 px-6 py-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-3 text-center text-xs text-neutral-500">
          <p>
            18+ only. Credits you buy are for spending on the site: they&apos;re non-refundable and can&apos;t be cashed
            out (only creators cash out what they earn).
          </p>
        </div>
      </footer>
    </div>
  );
}
