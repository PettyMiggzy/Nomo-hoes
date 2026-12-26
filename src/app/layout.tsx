import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import AgeGate from "@/components/AgeGate";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://hoez.online"),
  title: "HOEZ.online — 18+ AI Companions",
  description:
    "Meet your favorite fictional AI companions. Private 18+ chats, creator galleries, and credit-powered conversations.",
  openGraph: {
    title: "HOEZ.online — 18+ AI Companions",
    description: "Meet your favorite fictional AI companions. Private 18+ chats, creator galleries, and credit-powered conversations.",
    images: ["/nomo/launch/nohoes-banner.png"],
  },
  twitter: {
    card: "summary_large_image",
    title: "HOEZ.online — 18+ AI Companions",
    description: "Fictional AI companions. Chat free, then keep going with credits.",
    images: ["/nomo/launch/nohoes-banner.png"],
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-neutral-950 text-white">
        <AgeGate />
        {children}
      </body>
    </html>
  );
}