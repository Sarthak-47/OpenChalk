import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { TimeZone } from "@/components/TimeZone";
import { FocusBar } from "@/components/FocusBar";
import { Lettering } from "@/components/Lettering";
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

export const viewport: Viewport = { themeColor: "#17382f" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${hand.variable}`}>
      <body>
        <TimeZone />
        <Lettering />
        <FocusBar />
        {children}
      </body>
    </html>
  );
}
