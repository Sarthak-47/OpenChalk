"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  ["", "Sources"],
  ["/notes", "Notes"],
  ["/cards", "Flashcards"],
  ["/quiz", "Quiz"],
  ["/tutor", "Tutor"],
  ["/live", "Live tutor"],
  ["/podcast", "Podcast"],
  ["/solve", "Solve"],
  ["/test", "Written test"],
  ["/formulas", "Formula sheet"],
  ["/exam", "Exam prep"],
  ["/progress", "Progress"],
] as const;

export function SetTabs({ id }: { id: string }) {
  const path = usePathname();
  const base = `/sets/${id}`;
  return (
    <nav className="tabs">
      {TABS.map(([href, label]) => {
        const full = base + href;
        const active = href === "" ? path === base : path.startsWith(full);
        return (
          <Link key={href} href={full} className={active ? "active" : ""}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
