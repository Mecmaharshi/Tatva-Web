// Hash routing, written by hand instead of a router library (ADR 0003): #/ (Home), #/inbox, #/project/<id>.

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

export type Route =
  | { page: "home" | "inbox" | "due" | "waiting" | "done" | "study" | "reports" | "backups" }
  | { page: "context" | "project"; id: string };

export function parseRoute(hash: string): Route {
  const [page, id] = hash.replace(/^#\/?/, "").split("/");
  if ((page === "context" || page === "project") && id) return { page, id };
  const pages = ["inbox", "due", "waiting", "done", "study", "reports", "backups"] as const;
  const named = pages.find((name) => name === page);
  if (named) return { page: named };
  return { page: "home" };
}

export function href(route: Route): string {
  if (route.page === "home") return "#/";
  return "id" in route ? `#/${route.page}/${route.id}` : `#/${route.page}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    let current = parseRoute(window.location.hash);
    const update = () => {
      const next = parseRoute(window.location.hash);
      const from = current;
      current = next;
      navigate(from, next, () => setRoute(next));
    };
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return route;
}

/** How deep a page sits: Home, then the lists, contexts and tools, then a project. */
const DEPTH: Record<Route["page"], number> = {
  home: 0,
  inbox: 1,
  due: 1,
  waiting: 1,
  done: 1,
  study: 1,
  reports: 1,
  backups: 1,
  context: 1,
  project: 2,
};

/** The key of the page whose opening block morphs into its header (controls.tsx `shared`). */
function sharedKey(route: Route): string | null {
  switch (route.page) {
    case "inbox":
    case "due":
    case "waiting":
    case "done":
      return route.page;
    case "context":
      return `ctx-${route.id}`;
    case "project":
      return `prj-${route.id}`;
    default:
      return null;
  }
}

/** Gives transition names to the elements marked with this key, or takes them all away. */
function nameShared(key: string | null) {
  for (const element of document.querySelectorAll<HTMLElement>("[data-vt-key]")) {
    const named = key !== null && element.dataset.vtKey === key;
    element.style.viewTransitionName = named ? (element.dataset.vtName ?? "") : "";
  }
}

let latest = 0;

/** A route change as a view transition (ADR 0011): going deeper slides the page in from the right,
 * going back slides it the other way, and moving sideways cross-fades. While it runs, the root has
 * the vt-nav class, which gives the page, the dock and the shared elements their transition names. */
function navigate(from: Route, to: Route, commit: () => void) {
  const show = () => {
    commit();
    window.scrollTo(0, 0);
  };
  if (!("startViewTransition" in document) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return show();
  }
  const root = document.documentElement;
  const depth = DEPTH[to.page] - DEPTH[from.page];
  root.dataset.nav = depth > 0 ? "forward" : depth < 0 ? "back" : "swap";
  root.classList.add("vt-nav");
  // Only the block that opens the deeper page and that page's header morph into each other.
  const key = depth > 0 ? sharedKey(to) : depth < 0 ? sharedKey(from) : null;
  nameShared(key);
  const id = ++latest;
  const transition = document.startViewTransition(() => {
    flushSync(show);
    nameShared(key); // the new page's twin
  });
  void transition.finished.finally(() => {
    if (id !== latest) return; // a newer navigation owns the root now
    nameShared(null);
    root.classList.remove("vt-nav");
    delete root.dataset.nav;
  });
}
