import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { TimeZone } from "@/components/TimeZone";
import { FocusBar } from "@/components/FocusBar";
import { Theme } from "@/components/Theme";
import "katex/dist/katex.min.css";
import "./globals.css";

const sans = localFont({ src: "./fonts/schibsted-grotesk-latin-wght-normal.woff2", weight: "400 900", variable: "--font-sans" });
const hand = localFont({
  src: [
    { path: "./fonts/kalam-latin-400-normal.woff2", weight: "400" },
    { path: "./fonts/kalam-latin-700-normal.woff2", weight: "700" },
  ],
  variable: "--font-hand",
});

export const metadata: Metadata = {
  title: { default: "OpenChalk", template: "%s · OpenChalk" },
  description: "Free, open-source AI tutor that talks and draws. Built for engineering students first.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#151918" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${hand.variable}`} suppressHydrationWarning>
      <head>
        {/* eslint-disable-next-line @next/next/no-sync-scripts -- it must run before the first paint */}
        <script src="/theme.js" />
      </head>
      <body>
        <TimeZone />
        <Theme />
        <FocusBar />
        {children}
      </body>
    </html>
  );
}
