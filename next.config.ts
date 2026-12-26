import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  redirects: () => [
    {
      source: "/:path*",
      has: [{ type: "host", value: "www\\.hoez\\.online" }],
      destination: "https://hoez.online/:path*",
      permanent: false,
    },
  ],
};

export default nextConfig;
