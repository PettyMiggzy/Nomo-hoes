"use client";

import { useEffect, useRef, useState } from "react";
import { disposeVoiceAudio, pauseVoiceAudio, playVoiceAudio } from "@/lib/voicePlayback";

export default function VoicePreview({ girlId, profile }: { girlId: string; profile: string }) {
  const [status, setStatus] = useState<"idle" | "loading" | "playing">("idle");
  const [error, setError] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(() => () => {
    if (audioRef.current) disposeVoiceAudio(audioRef.current);
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  const toggle = async () => {
    setError("");
    if (audioRef.current && !audioRef.current.paused) {
      pauseVoiceAudio(audioRef.current);
      setStatus("idle");
      return;
    }
    setStatus("loading");
    try {
      let audio = audioRef.current;
      if (!audio) {
        const response = await fetch("/api/voice/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ girlId }),
        });
        if (!response.ok) throw new Error("Preview could not load. Try again.");
        const url = URL.createObjectURL(await response.blob());
        urlRef.current = url;
        audio = new Audio(url);
        audio.preload = "auto";
        audio.setAttribute("playsinline", "");
        audio.addEventListener("ended", () => setStatus("idle"));
        audio.addEventListener("error", () => {
          setStatus("idle");
          setError("Preview could not play on this device.");
        });
        audioRef.current = audio;
      }
      setStatus("playing");
      await playVoiceAudio(audio, () => setStatus("idle"));
    } catch (cause) {
      setStatus("idle");
      setError(cause instanceof Error ? cause.message : "Preview is unavailable.");
    }
  };

  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <button type="button" onClick={() => void toggle()} disabled={status === "loading"} aria-label={`${status === "playing" ? "Pause" : "Play"} ${girlId} voice preview`} className="rounded-full border border-amber-300/40 bg-amber-300/10 px-4 py-2 text-sm font-semibold text-amber-100 hover:bg-amber-300/20 disabled:opacity-60">
        {status === "loading" ? "Loading preview…" : status === "playing" ? "Pause voice" : "Hear her voice"}
      </button>
      <span className="text-xs text-neutral-400">{profile}</span>
      {error && <span role="status" className="w-full text-xs text-amber-200">{error}</span>}
    </div>
  );
}
