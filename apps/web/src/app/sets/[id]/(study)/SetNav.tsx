"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Brand } from "@/components/Brand";
import { Icon, type IconName } from "@/components/Icon";

const GROUPS: [string, [string, IconName, string][]][] = [
  ["Material", [["/sources", "sources", "Sources"], ["/notes", "notes", "Notes"], ["/mindmap", "mindmap", "Mind map"], ["/formulas", "formula", "Formula sheet"]]],
  ["Learn", [["/live", "live", "Live tutor"], ["/tutor", "chat", "Ask the tutor"], ["/teach", "teach", "Teach it back"], ["/podcast", "podcast", "Podcast"]]],
  ["Practise", [["/cards", "cards", "Flashcards"], ["/quiz", "quiz", "Quiz"], ["/solve", "solve", "Solve"], ["/test", "test", "Written test"]]],
  ["Exam", [["/exam", "exam", "Exam plan"], ["/map", "map", "Exam map"], ["/progress", "progress", "Progress"]]],
];

export function SetNav({ id, title }: { id: string; title: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const base = `/sets/${id}`;
  const link = (href: string, icon: IconName, label: string) => (
    <Link key={href} href={base + href} aria-current={path === base + href ? "page" : undefined} onClick={() => setOpen(false)}>
      <Icon name={icon} /> {label}
    </Link>
  );
  return (
    <aside className="side">
      <div className="side-top">
        <Brand />
        <button className="ghost side-toggle" aria-expanded={open} aria-controls="set-nav" onClick={() => setOpen(!open)}>
          <Icon name={open ? "cross" : "menu"} /> {open ? "Close" : "Menu"}
        </button>
      </div>
      <nav id="set-nav" className={open ? "open" : ""} aria-label={title}>
        <p className="side-set">{title}</p>
        {link("", "today", "Today")}
        {GROUPS.map(([group, items]) => (
          <div key={group} className="nav-group">
            <h2>{group}</h2>
            {items.map(([href, icon, label]) => link(href, icon, label))}
          </div>
        ))}
        <div className="nav-group">
          {link("/share", "share", "Share")}
          <Link href="/settings"><Icon name="gear" /> Settings</Link>
        </div>
      </nav>
    </aside>
  );
}
