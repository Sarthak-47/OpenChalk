"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Brand } from "./Brand";
import { Icon, type IconName } from "./Icon";
import { toast } from "./Toast";
import { ThemeButton } from "./Theme";
import { MENU_EVENT } from "./TopBar";
import { postJson } from "@/lib/client";
import type { ChatType } from "@/lib/chats";
import { useLocal, writeLocal } from "@/lib/useLocal";
import { chatApi, chatHref, refreshChats, showChange, useLibrary, useLibraryFailed, type Chat, type Subject } from "@/lib/useChats";

const TYPE: Record<ChatType, [IconName, string]> = { chat: ["chat", "Chat"], slide: ["slide", "Slides"], solve: ["check", "Working"] };
const same = (a: Chat, b: { setId: string; thread: string }) => a.setId === b.setId && a.thread === b.thread;
const inDays = (n: number) => (n === 0 ? "today" : `${n} day${n === 1 ? "" : "s"}`);

/** Put the list away, or bring it back. public/theme.js does the same before the first paint. */
function putAway(away: boolean) {
  writeLocal("openchalk:chats-hidden", away);
  if (away) document.documentElement.dataset.chats = "hidden";
  else delete document.documentElement.dataset.chats;
}

/** Every chat, under its subject. It stays put while the pages beside it change. */
export function Sidebar() {
  const path = usePathname();
  const router = useRouter();
  const library = useLibrary();
  const failed = useLibraryFailed();
  const [shut, setShut] = useLocal<string[]>("openchalk:shut", []);
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState("");
  const [menu, setMenu] = useState<{ chat: Chat; at: DOMRect } | null>(null);
  const [naming, setNaming] = useState<Chat | null>(null);
  const [asked, setAsked] = useState<Chat | null>(null);
  const aside = useRef<HTMLElement>(null);

  useEffect(() => {
    void refreshChats();
  }, [path]);
  // The page changed, so the drawer has done its job.
  const [was, setWas] = useState(path);
  if (was !== path) {
    setWas(path);
    setOpen(false);
  }

  useEffect(() => {
    const show = () => {
      putAway(false);
      setOpen(true);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener(MENU_EVENT, show);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener(MENU_EVENT, show);
      window.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    if (open) aside.current?.querySelector<HTMLElement>("a, button")?.focus();
  }, [open]);

  const isHere = (href: string) => decodeURIComponent(path) === decodeURIComponent(href);
  const words = find.trim().toLowerCase();
  const subjects = library?.subjects ?? [];

  async function change(chat: Chat, body: Partial<Chat>) {
    showChange((l) => {
      const chats = l.chats.map((c) => (same(c, chat) ? { ...c, ...body } : c));
      return { ...l, chats: "pinned" in body ? [...chats].sort((a, b) => Number(b.pinned) - Number(a.pinned)) : chats };
    });
    try {
      await postJson(chatApi(chat), body, "PATCH");
      if (isHere(chatHref(chat)) && body.title) router.refresh();
    } catch (e) {
      toast((e as Error).message);
    }
    void refreshChats();
  }

  async function move(chat: Chat, to: Subject) {
    try {
      const next = await postJson<Chat>(chatApi(chat), { moveTo: to.id }, "PATCH");
      setShut(shut.filter((x) => x !== to.id));
      await refreshChats();
      toast(`Moved to ${to.title}`);
      if (isHere(chatHref(chat))) router.replace(chatHref(next));
    } catch (e) {
      toast((e as Error).message);
    }
  }

  async function remove(chat: Chat) {
    setAsked(null);
    showChange((l) => ({ ...l, chats: l.chats.filter((c) => !same(c, chat)) }));
    const res = await fetch(chatApi(chat), { method: "DELETE" }).catch(() => null);
    if (!res?.ok) toast("The chat could not be deleted. Try again.");
    else if (isHere(chatHref(chat))) router.push(`/sets/${chat.setId}`);
    void refreshChats();
  }

  return (
    <>
      <a className="skip" href="#main">Skip to the page</a>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <aside ref={aside} className={`sb ${open ? "open" : ""}`} aria-label="Chats">
        <div className="sb-top">
          <Brand />
          <ThemeButton />
          <button className="ib put" aria-label="Hide chats" title="Hide chats" onClick={() => (open ? setOpen(false) : putAway(true))}><Icon name="panel" /></button>
        </div>
        <Link className="new-chat" href="/" onClick={() => setOpen(false)}><Icon name="plus" /> New chat</Link>
        {(library?.chats.length ?? 0) > 0 && (
          <label className="find"><Icon name="find" /><input type="search" aria-label="Search chats" placeholder="Search chats" value={find} onChange={(e) => setFind(e.target.value)} /></label>
        )}
        <nav className="sb-list" aria-label="Your subjects">
          {failed && !library && <p className="none">Your chats could not be read. <button className="link" onClick={() => void refreshChats()}>Try again</button></p>}
          {subjects.map((s) => {
            const chats = (library?.chats ?? []).filter((c) => c.setId === s.id && (!words || `${c.title} ${s.title}`.toLowerCase().includes(words)));
            if (words && !chats.length && !s.title.toLowerCase().includes(words)) return null;
            const unfolded = Boolean(words) || !shut.includes(s.id);
            return (
              <section key={s.id} className="sj">
                <div className="sj-head" data-on={isHere(`/sets/${s.id}`) || undefined}>
                  <button className="fold" aria-expanded={unfolded} aria-label={`Chats in ${s.title}`} onClick={() => setShut(unfolded ? [...shut, s.id] : shut.filter((x) => x !== s.id))}><Icon name="down" /></button>
                  <Link className="sj-name" href={`/sets/${s.id}`} aria-current={isHere(`/sets/${s.id}`) ? "page" : undefined}><i style={{ background: s.board }} /><span>{s.title}</span></Link>
                  {s.days !== null && <span className={`days ${s.days < 8 ? "soon" : ""}`} title="Days to the exam">{inDays(s.days)}</span>}
                </div>
                {unfolded && chats.map((c) => {
                  const here = isHere(chatHref(c));
                  const [icon, kind] = TYPE[c.type];
                  return (
                    <div key={c.thread} className="chat-row" data-on={here || undefined}>
                      {naming && same(c, naming) ? (
                        <form className="chat-link" onSubmit={(e) => { e.preventDefault(); (e.currentTarget.elements[0] as HTMLInputElement).blur(); }}>
                          <Icon name={icon} />
                          <input
                            defaultValue={c.title} aria-label="Name of this chat" autoFocus maxLength={80} onFocus={(e) => e.target.select()}
                            onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setNaming(null); } }}
                            onBlur={(e) => { const title = e.target.value.trim(); setNaming(null); if (title && title !== c.title) void change(c, { title }); }}
                          />
                        </form>
                      ) : (
                        <>
                          <Link className="chat-link" href={chatHref(c)} aria-current={here ? "page" : undefined} title={c.title}>
                            <Icon name={icon} /><span><span className="sr-only">{kind}: </span>{c.title}</span>{c.pinned && <Icon name="pin" />}
                          </Link>
                          <button className="more" aria-label={`Options for ${c.title}`} aria-haspopup="menu" aria-expanded={menu ? same(c, menu.chat) : false} onClick={(e) => setMenu({ chat: c, at: e.currentTarget.getBoundingClientRect() })}><Icon name="more" /></button>
                        </>
                      )}
                    </div>
                  );
                })}
                {unfolded && !chats.length && !words && <p className="none">No chats yet</p>}
              </section>
            );
          })}
          {words && library && !library.chats.some((c) => c.title.toLowerCase().includes(words)) && !subjects.some((s) => s.title.toLowerCase().includes(words)) && <p className="none">No chat is called that.</p>}
        </nav>
        <div className="sb-foot">
          <span>{library?.place}</span>
          <Link className="ib" href="/settings" aria-label="Settings" title="Settings"><Icon name="gear" /></Link>
        </div>
      </aside>
      {menu && (
        <ChatMenu
          chat={menu.chat} at={menu.at} subjects={subjects.filter((s) => s.id !== menu.chat.setId)} onClose={() => setMenu(null)}
          onPin={() => void change(menu.chat, { pinned: !menu.chat.pinned })} onName={() => setNaming(menu.chat)} onMove={(s) => void move(menu.chat, s)} onDelete={() => setAsked(menu.chat)}
        />
      )}
      {asked && <ConfirmDelete chat={asked} onNo={() => setAsked(null)} onYes={() => void remove(asked)} />}
    </>
  );
}

function ChatMenu({ chat, at, subjects, onClose, onPin, onName, onMove, onDelete }: { chat: Chat; at: DOMRect; subjects: Subject[]; onClose: () => void; onPin: () => void; onName: () => void; onMove: (s: Subject) => void; onDelete: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!;
    const from = document.activeElement as HTMLElement | null;
    el.showPopover();
    el.style.left = `${Math.max(8, Math.min(at.left, innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(at.bottom + 4, innerHeight - el.offsetHeight - 8))}px`;
    el.querySelector("button")?.focus();
    const closed = (e: Event) => {
      if ((e as ToggleEvent).newState !== "closed") return;
      if (document.activeElement === document.body) from?.focus();
      onClose();
    };
    el.addEventListener("toggle", closed);
    return () => el.removeEventListener("toggle", closed);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- opened once
  const pick = (f: () => void) => () => {
    box.current?.hidePopover();
    f();
  };
  const step = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...box.current!.querySelectorAll("button")];
    all[(all.indexOf(document.activeElement as HTMLButtonElement) + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].focus();
  };
  return (
    <div ref={box} popover="auto" className="pop-menu" role="menu" aria-label={chat.title} onKeyDown={step}>
      <button role="menuitem" onClick={pick(onPin)}><Icon name="pin" /> {chat.pinned ? "Unpin" : "Pin to the top"}</button>
      <button role="menuitem" onClick={pick(onName)}><Icon name="solve" /> Rename</button>
      {chat.type !== "slide" && subjects.length > 0 && (
        <>
          <p>Move to</p>
          {subjects.map((s) => <button key={s.id} role="menuitem" onClick={pick(() => onMove(s))}><i style={{ background: s.board }} /> {s.title}</button>)}
        </>
      )}
      <button role="menuitem" className="danger" onClick={pick(onDelete)}><Icon name="bin" /> Delete</button>
    </div>
  );
}

function ConfirmDelete({ chat, onYes, onNo }: { chat: Chat; onYes: () => void; onNo: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => box.current?.showModal(), []);
  return (
    <dialog ref={box} className="ask-box" aria-labelledby="ask-title" onClose={onNo}>
      <h2 id="ask-title">Delete this chat?</h2>
      <p>“{chat.title}” and everything said in it will be gone. Flashcards made from it stay.</p>
      <div className="row"><button className="delete-now" onClick={onYes}>Delete</button><button onClick={onNo} autoFocus>Keep it</button></div>
    </dialog>
  );
}
