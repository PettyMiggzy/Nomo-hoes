import type { Metadata } from "next";
import { Geist, Geist_Mono, Orbitron } from "next/font/google";
import AgeGate from "@/components/AgeGate";
import { ageAttested } from "@/lib/ageVerification";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const orbitron = Orbitron({
  variable: "--font-hoez",
  subsets: ["latin"],
  weight: "900",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://hoez.online"),
  icons: {
    icon: [{ url: "/hoez/favicon.png", type: "image/png", sizes: "1254x1254" }],
    shortcut: "/hoez/favicon.png",
    apple: [{ url: "/hoez/favicon.png", type: "image/png", sizes: "1254x1254" }],
  },
  title: "HOEZ.online — 18+ AI Companions",
  description:
    "Meet your favorite fictional AI companions. Private 18+ chats, creator galleries, and credit-powered conversations.",
  openGraph: {
    title: "HOEZ.online — 18+ AI Companions",
    description: "Meet your favorite fictional AI companions. Private 18+ chats, creator galleries, and credit-powered conversations.",
    url: "https://hoez.online",
    siteName: "HOEZ.online",
    type: "website",
    images: [{ url: "/hoez/og-v2.png", width: 1200, height: 630, alt: "HOEZ.online 18+ AI Companions" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "HOEZ.online — 18+ AI Companions",
    description: "Fictional AI companions. Chat free, then keep going with credits.",
    images: [{ url: "/hoez/og-v2.png", width: 1200, height: 630, alt: "HOEZ.online 18+ AI Companions" }],
  },
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const verified = await ageAttested();
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${orbitron.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-neutral-950 text-white">
        <AgeGate verified={verified} />
        {verified ? children : null}
      </body>
    </html>
  );
}
