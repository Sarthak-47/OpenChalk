"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "./Icon";

export const MENU_EVENT = "openchalk-menu";

/** Opens the list of chats: always there on a phone, and on a wide screen once the list is put away. */
export function MenuButton() {
  return (
    <button className="ib menu-btn" aria-label="Show chats" onClick={() => window.dispatchEvent(new Event(MENU_EVENT))}>
      <Icon name="menu" />
    </button>
  );
}

/** Where you are: the subject, then the page. */
export function TopBar({ set, up, title, heading = true, children }: { set?: { id: string; title: string }; /** The page above this one, when that is not a subject. */ up?: { href: string; title: string }; title: string; /** False when the page has a heading of its own. */ heading?: boolean; children?: ReactNode }) {
  const Title = heading ? "h1" : "p";
  return (
    <header className="top">
      <MenuButton />
      <div className="crumbs">
        {set && <Link href={`/sets/${set.id}`}>{set.title}</Link>}
        {up && <Link href={up.href}>{up.title}</Link>}
        <Title>{title}</Title>
      </div>
      {children}
    </header>
  );
}
