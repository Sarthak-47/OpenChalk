import { useSyncExternalStore } from "react";

const FOLDER = import.meta.env.BASE_URL.slice(0, -1);
/** The app's address "/settings" as the browser shows it, which is "/OpenChalk/settings" in a folder of a host. */
export const shown = (href: string) => (href.startsWith("/") ? FOLDER + href : href);
/** And the other way round. */
export const here = () => (location.pathname.startsWith(`${FOLDER}/`) ? location.pathname.slice(FOLDER.length) : "/") + location.search;

/** The part of next/navigation the app uses. main.tsx does the moving. */
export const nav = {
  href: "/",
  go: (_href: string, _how: "push" | "replace" | "refresh" | "pop"): void => {},
  listeners: new Set<() => void>(),
};
const router = {
  push: (href: string) => nav.go(href, "push"),
  replace: (href: string) => nav.go(href, "replace"),
  refresh: () => nav.go(nav.href, "refresh"),
  back: () => history.back(),
  forward: () => history.forward(),
  prefetch: () => {},
};
export const useRouter = () => router;
const useHref = () => useSyncExternalStore((f) => (nav.listeners.add(f), () => void nav.listeners.delete(f)), () => nav.href);
export const usePathname = () => new URL(useHref(), location.origin).pathname;
export const useSearchParams = () => new URL(useHref(), location.origin).searchParams;
export function notFound(): never {
  throw Object.assign(new Error("Not found"), { digest: "NOT_FOUND" });
}
