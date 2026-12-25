"use client";

import { useEffect, useRef } from "react";

// A silent looping clip that only plays while it's on screen, and stays on
// its still picture for visitors who ask for reduced motion.
export default function ClubVideo({ id, label }: { id: string; label?: string }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const eye = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) video.play().catch(() => {});
        else video.pause();
      },
      { rootMargin: "80px" },
    );
    eye.observe(video);
    return () => eye.disconnect();
  }, []);

  return (
    <video
      ref={ref}
      src={`/ho-ho-ho/${id}.mp4`}
      poster={`/ho-ho-ho/${id}.jpg`}
      muted
      loop
      playsInline
      preload="metadata"
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
