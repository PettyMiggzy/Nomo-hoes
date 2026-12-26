"use client";

import { useState } from "react";

// Shows an address in full and copies it on click.
export default function CopyButton({ value, label }: { value: string; label: string }) {
  const [status, setStatus] = useState("Click to copy");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("Copied");
    } catch {
      setStatus("Couldn't copy — select the address and copy it by hand");
    }
    setTimeout(() => setStatus("Click to copy"), 2500);
  };

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`Copy ${label} address`}
      className="w-full rounded-xl border border-[#d8ab5f]/50 bg-black p-3 text-left transition hover:border-[#f7dfa6]"
    >
      <span className="block select-all break-all font-mono text-sm font-bold text-white">{value}</span>
      <span aria-live="polite" className="mt-1 block text-[11px] text-[#f7dfa6]">
        {status}
      </span>
    </button>
  );
}
