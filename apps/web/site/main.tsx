import { Component, startTransition, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import ErrorPage from "@/app/error";
import { FocusBar } from "@/components/FocusBar";
import { Lettering } from "@/components/Lettering";
import "katex/dist/katex.min.css";
import "@/app/globals.css";
import "./fonts.css";
import { askFor, install, trouble } from "./bridge";
import { draw, load } from "./draw";
import { startKeeping, keepIn } from "./keep";
import type { Rendered } from "./routes";
import { nav } from "./shims/navigation";

install();
if (import.meta.env.MODE === "test") Object.assign(globalThis, { __ask: askFor, __folder: keepIn });
startKeeping();

class Catch extends Component<{ children: ReactNode; on: unknown }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError = (error: Error) => ({ error });
  componentDidUpdate(before: { on: unknown }) {
    if (before.on !== this.props.on && this.state.error) this.setState({ error: null });
  }
  render() {
    return this.state.error ? <ErrorPage error={this.state.error} reset={() => this.setState({ error: null })} /> : this.props.children;
  }
}

type View = { tree: unknown; error?: Error };

function App() {
  const [view, setView] = useState<View | null>(null);
  const [old, setOld] = useState(false);
  useEffect(() => {
    let turn = 0;
    nav.go = async (href, how) => {
      const mine = ++turn;
      let next: View;
      let title = "OpenChalk";
      try {
        const r = await askFor<Rendered>({ kind: "page", url: href });
        await load(r.tree);
        next = { tree: r.tree };
        title = r.title;
      } catch (e) {
        next = { tree: null, error: e as Error };
      }
      if (mine !== turn) return; // the student has moved on
      if (how === "push") history.pushState(null, "", href);
      if (how === "replace") history.replaceState(null, "", href);
      nav.href = href;
      document.title = title;
      startTransition(() => {
        setView(next);
        nav.listeners.forEach((f) => f());
      });
      if (how === "push") scrollTo(0, 0);
      performance.mark(`shown:${href}`);
    };
    const here = () => location.pathname + location.search;
    const pop = () => nav.go(here(), "pop");
    const bad = (e: Event) => setView({ tree: null, error: new Error((e as CustomEvent<string>).detail) });
    addEventListener("popstate", pop);
    trouble.addEventListener("trouble", bad);
    const outdated = () => setOld(true);
    trouble.addEventListener("outdated", outdated);
    nav.href = here();
    nav.go(here(), "pop");
    return () => {
      removeEventListener("popstate", pop);
      trouble.removeEventListener("trouble", bad);
      trouble.removeEventListener("outdated", outdated);
    };
  }, []);
  if (!view) return null;
  return (
    <>
      <Lettering />
      <FocusBar />
      {old && (
        <div className="updated notice warn" role="alert">
          <p>OpenChalk was updated in another tab. Copy anything you are typing here, then reload.</p>
          <button onClick={() => location.reload()}>Reload</button>
        </div>
      )}
      <Catch on={view}>{view.error ? <ErrorPage error={view.error} reset={() => nav.go(nav.href, "refresh")} /> : (draw(view.tree) as ReactNode)}</Catch>
    </>
  );
}

createRoot(document.getElementById("app")!).render(<App />);
