import { useEffect, useState } from "react";

/** The tabs in the order of the bottom bar, each with the views it is split into. The first view opens by default. */
export const tabViews = {
  overview: {},
  assets: { stock: "종목별", account: "계좌별" },
  trades: { record: "기록", month: "월별", sold: "실현손익", tax: "세금" },
  simulation: {},
  insights: { theme: "주간 테마", calendar: "일정", review: "결산" }
} as const satisfies Record<string, Record<string, string>>;

export type Tab = keyof typeof tabViews;
export type Route = { tab: Tab; view: string };

/** Reads "#trades/tax". Anything unknown falls back to the overview, or to the first view of the tab. */
export function parseRoute(hash: string): Route {
  const [name, view = ""] = hash.replace(/^#/, "").split("/");
  const tab = Object.hasOwn(tabViews, name) ? (name as Tab) : "overview";
  const views = Object.keys(tabViews[tab]);
  return { tab, view: views.includes(view) ? view : views[0] ?? "" };
}

const routeHash = ({ tab, view }: Route) => `#${tab}${view && view !== Object.keys(tabViews[tab])[0] ? `/${view}` : ""}`;

/** The tab lives in the address, so a reload keeps it and going back returns to the one before. */
export function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));

  useEffect(() => {
    const read = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);

  function go(next: Route) {
    // Views are switched back and forth; only tabs are worth a step back.
    window.history[next.tab === route.tab ? "replaceState" : "pushState"](null, "", routeHash(next));
    setRoute(next);
  }

  return [route, go] as const;
}
