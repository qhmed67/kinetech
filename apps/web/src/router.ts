import { courseExists } from "./store";

export const COURSE_SLUGS = ["python-data", "robotics", "solidworks"] as const;

export type Route =
  | { name: "home"; anchor?: string }
  | { name: "courses" }
  | { name: "course"; slug: string }
  | { name: "checkout"; slug: string }
  | { name: "orders" }
  | { name: "order"; code: string }
  | { name: "watch"; slug: string; video: number }
  | { name: "baccalaureate" }
  | { name: "dashboard"; tab?: string }
  | { name: "service"; slug: "marketing" | "software" | "design" }
  | { name: "about" }
  | { name: "contact" }
  | { name: "privacy" }
  | { name: "terms" }
  | { name: "adminLogin" }
  | { name: "admin"; page: string }
  | { name: "notfound" };

export function courseIndex(slug: string): number {
  return COURSE_SLUGS.indexOf(slug as (typeof COURSE_SLUGS)[number]);
}

const HOME_ANCHORS = new Set(["services", "pillars", "academy", "contact"]);

export function parsePath(pathname: string, hash = ""): Route {
  // Query strings ride the path (Telegram deep links such as
  // /admin/orders?order=KT-XXXXXX) but never change which page renders.
  const h = pathname.replace(/^\//, "").split("?")[0];
  if (!h) {
    // In-page anchors ride the fragment: home + scroll target (App
    // scrolls to the anchor after paint).
    const anchor = hash.replace(/^#/, "").split("?")[0];
    if (HOME_ANCHORS.has(anchor)) return { name: "home", anchor };
    return { name: "home" };
  }
  if (HOME_ANCHORS.has(h)) return { name: "home", anchor: h };
  if (h === "courses") return { name: "courses" };
  const wm = h.match(/^courses\/([a-z0-9-]+)\/watch(?:\/(\d+))?$/);
  if (wm) {
    if (!courseExists(wm[1])) return { name: "notfound" };
    return {
      name: "watch",
      slug: wm[1],
      video: Math.max(0, parseInt(wm[2] ?? "0", 10) || 0),
    };
  }
  const ck = h.match(/^checkout\/([a-z0-9-]+)$/);
  if (ck) {
    if (!courseExists(ck[1])) return { name: "notfound" };
    return { name: "checkout", slug: ck[1] };
  }
  if (h === "orders") return { name: "orders" };
  const om = h.match(/^orders\/([A-Za-z0-9-]+)$/);
  if (om) {
    if (!/^KT-[A-Z0-9]{6}$/i.test(om[1])) return { name: "notfound" };
    return { name: "order", code: om[1].toUpperCase() };
  }
  const cm = h.match(/^courses?\/([a-z0-9-]+)$/);
  if (cm) {
    if (!courseExists(cm[1])) return { name: "notfound" };
    return { name: "course", slug: cm[1] };
  }
  if (h === "baccalaureate") return { name: "baccalaureate" };
  const dm = h.match(/^dashboard(?:\/([a-z]+))?$/);
  if (dm) return { name: "dashboard", tab: dm[1] };
  const sm = h.match(/^services\/(marketing|software|design)$/);
  if (sm)
    return {
      name: "service",
      slug: sm[1] as "marketing" | "software" | "design",
    };
  if (h === "about") return { name: "about" };
  if (h === "contact") return { name: "contact" };
  if (h === "privacy") return { name: "privacy" };
  if (h === "terms") return { name: "terms" };
  if (h === "admin/login") return { name: "adminLogin" };
  const am = h.match(/^admin(?:\/([\w/-]+))?$/);
  if (am) return { name: "admin", page: am[1] ?? "dashboard" };
  return { name: "notfound" };
}

export function navigate(to: string) {
  const path = to.startsWith("/") ? to : `/${to}`;
  if (`${window.location.pathname}${window.location.search}` === path) return;
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function go(to: string) {
  navigate(to);
}

/** Old hash-router URLs (#/courses/…) -> real paths, so shared or
    bookmarked links keep working. Auth callback fragments
    (#access_token=…) are NOT routes and stay untouched for the
    Supabase client to consume. */
export function legacyHashPath(hash: string): string | null {
  if (!hash.startsWith("#/")) return null;
  const rest = hash.slice(2);
  if (HOME_ANCHORS.has(rest.split("?")[0])) return `/#${rest}`;
  return `/${rest}`;
}

export function applyLegacyHashCompat(): boolean {
  const path = legacyHashPath(window.location.hash);
  if (!path) return false;
  window.history.replaceState(null, "", path);
  return true;
}
