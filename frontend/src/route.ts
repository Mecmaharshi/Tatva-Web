// Hash routing, written by hand instead of a router library (ADR 0003): #/inbox, #/project/<id>.

import { useEffect, useState } from "react";

export type Route =
  | { page: "inbox" | "due" | "waiting" | "done" | "study" | "reports" | "backups" }
  | { page: "context" | "project"; id: string };

export function parseRoute(hash: string): Route {
  const [page, id] = hash.replace(/^#\/?/, "").split("/");
  if ((page === "context" || page === "project") && id) return { page, id };
  const pages = ["due", "waiting", "done", "study", "reports", "backups"] as const;
  const named = pages.find((name) => name === page);
  if (named) return { page: named };
  return { page: "inbox" };
}

export function href(route: Route): string {
  return "id" in route ? `#/${route.page}/${route.id}` : `#/${route.page}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const update = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return route;
}
