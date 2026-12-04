import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "AegisAgent — Autonomous DeFi Guardrail Command Center",
  description:
    "ENS-governed, Uniswap v4 hook-protected, x402-monetized autonomous risk agent audited on Hedera HCS.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable} dark`}>
      <body className="min-h-screen bg-black text-x-text font-sans selection:bg-x-blue/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
