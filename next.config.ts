import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  headers: async () => [{ source: "/:path*", headers: [
    { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    { key: "Content-Security-Policy", value: "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: data:; font-src 'self'; connect-src 'self' https: wss:; frame-src https:; upgrade-insecure-requests" },
  ] }],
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
