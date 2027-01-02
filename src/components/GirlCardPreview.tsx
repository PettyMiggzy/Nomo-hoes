"use client";

import Image from "next/image";
import { useRef, useState } from "react";

const VIDEO_PREVIEWS = new Set<string>(["aliyah","brielle","emily","jazz","luna","mia","nia","sofia","yuna"]);

export default function GirlCardPreview({
  girlId,
  girlName,
  sizes,
  fit = "cover",
  priority = false,
}: {
  girlId: string;
  girlName: string;
  sizes: string;
  fit?: "cover" | "contain";
  priority?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const hasVideo = VIDEO_PREVIEWS.has(girlId);
  const isContain = fit === "contain";

  const startPreview = () => {
    if (!hasVideo || !videoRef.current) return;
    setPlaying(true);
    videoRef.current.currentTime = 0;
    void videoRef.current.play().catch(() => setPlaying(false));
  };

  const stopPreview = () => {
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }
    setPlaying(false);
  };

  return (
    <span
      className="absolute inset-0 block overflow-hidden"
      onMouseEnter={startPreview}
      onMouseLeave={stopPreview}
      onFocus={startPreview}
      onBlur={stopPreview}
    >
      {isContain ? (
        <Image
          src={`/girls/banners/${girlId}.webp`}
          alt=""
          fill
          sizes={sizes}
          aria-hidden="true"
          className="scale-110 object-cover opacity-70 blur-xl"
        />
      ) : null}
      <Image
        src={`/girls/banners/${girlId}.webp`}
        alt={girlName}
        fill
        sizes={sizes}
        priority={priority}
        className={`transition duration-700 motion-reduce:transition-none ${isContain ? "object-contain" : "object-cover group-hover:scale-[1.08] group-focus-visible:scale-[1.08]"} ${!hasVideo && !isContain ? "kenburns" : ""} ${playing ? "opacity-0" : "opacity-100"}`}
      />
      {hasVideo ? (
        <video
          ref={videoRef}
          src={`/girls/${girlId}-anim.mp4`}
          poster={`/girls/banners/${girlId}.webp`}
          muted
          playsInline
          loop
          preload="none"
          aria-hidden="true"
          className={`absolute inset-0 h-full w-full transition-opacity duration-300 motion-reduce:transition-none ${isContain ? "object-contain" : "object-cover"} ${playing ? "opacity-100" : "opacity-0"}`}
          onError={stopPreview}
        />
      ) : (
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#6b1744]/25 to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100 group-focus-visible:opacity-100" />
      )}
    </span>
  );
}
