import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  redirects: () => [
    { source: "/marketplace", destination: "/girls", permanent: false },
    {
      source: "/gnomes",
      destination: "/girls",
      permanent: true,
    },
    {
      source: "/gnomes/:path*",
      destination: "/girls/:path*",
      permanent: true,
    },
    {
      source: "/ho-ho-ho",
      destination: "/girls",
      permanent: true,
    },
    {
      source: "/ho-ho-ho/:path*",
      destination: "/girls/:path*",
      permanent: true,
    },
    {
      source: "/:path*",
      has: [{ type: "host", value: "www\\.hoez\\.online" }],
      destination: "https://hoez.online/:path*",
      permanent: false,
    },
  ],
};

export default nextConfig;
