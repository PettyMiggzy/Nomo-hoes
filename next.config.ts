import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // hoez.online is the Ho Ho Ho club's own address, so its front page is the
  // club rather than the NOMO HOES home page.
  redirects: () => [
    {
      source: "/",
      has: [{ type: "host", value: "(?:www\\.)?hoez\\.online" }],
      destination: "https://hoez.online/ho-ho-ho",
      permanent: false,
    },
    {
      source: "/:path+",
      has: [{ type: "host", value: "www\\.hoez\\.online" }],
      destination: "https://hoez.online/:path+",
      permanent: false,
    },
  ],
};

export default nextConfig;
