import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { TimeZone } from "@/components/TimeZone";
import { FocusBar } from "@/components/FocusBar";
import { Sidebar } from "@/components/Sidebar";
import { Theme } from "@/components/Theme";
import { Toasts } from "@/components/Toast";
import "katex/dist/katex.min.css";
import "./globals.css";

const sans = localFont({ src: "./fonts/figtree-latin-wght-normal.woff2", weight: "300 900", variable: "--font-sans" });
const name = localFont({ src: "./fonts/caveat-brush-latin-400-normal.woff2", weight: "400", variable: "--font-name" });
const working = localFont({ src: "./fonts/architects-daughter-latin-400-normal.woff2", weight: "400", variable: "--font-working", preload: false });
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
    { media: "(prefers-color-scheme: dark)", color: "#181b19" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${hand.variable} ${name.variable} ${working.variable}`} suppressHydrationWarning>
      <head>
        {/* eslint-disable-next-line @next/next/no-sync-scripts -- it must run before the first paint */}
        <script src="/theme.js" />
      </head>
      <body>
        <TimeZone />
        <Theme />
        <FocusBar />
        <div className="app">
          <Sidebar />
          <div className="stage">{children}</div>
        </div>
        <Toasts />
      </body>
    </html>
  );
}
