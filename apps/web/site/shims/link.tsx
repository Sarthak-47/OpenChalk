"use client";

import type { AnchorHTMLAttributes, MouseEvent } from "react";
import { nav, shown } from "./navigation";

/** next/link for the website build. */
export default function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || rest.target || rest.download !== undefined) return;
    const to = new URL(href, location.origin + nav.href);
    if (to.origin !== location.origin) return;
    e.preventDefault();
    nav.go(to.pathname + to.search + to.hash, "push");
  };
  return <a {...rest} href={shown(href)} onClick={click} />;
}
