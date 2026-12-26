"use client";

import { useEffect, useRef } from "react";

// A silent looping clip that only plays while it's on screen, and stays on
// her portrait for visitors who ask for reduced motion or if she has no clip yet.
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
      poster={`/gnomes/${id}.webp`}
      muted
      loop
      playsInline
      preload="metadata"
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
