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
  title: "HOEZ.online — AI Chat",
  description:
    "HOEZ.online — 18+ AI characters you can chat with. Not real people.",
  openGraph: {
    title: "HOEZ.online — AI Chat",
    description:
      "HOEZ.online — 18+ AI characters you can chat with. Not real people.",
    images: ["/mascot.jpg"],
  },
  twitter: {
    card: "summary_large_image",
    title: "HOEZ.online — AI Chat",
    description:
      "HOEZ.online — 18+ AI characters you can chat with. Not real people.",
    images: ["/mascot.jpg"],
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
