import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import "katex/dist/katex.min.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "OpenChalk",
  description: "Free, open-source AI tutor that talks and draws. Built for engineering students first.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="topbar">
          <Link href="/" className="brand">
            <span className="brand-mark" aria-hidden /> OpenChalk
          </Link>
          <nav>
            <Link href="/">Study sets</Link>
            <Link href="/settings">Settings</Link>
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
