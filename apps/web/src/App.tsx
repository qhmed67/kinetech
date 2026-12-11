import { useCallback, useEffect, useMemo, useState } from "react";
import { TopNav } from "./components/TopNav";
import { Hero } from "./components/Hero";
import { Pillars } from "./components/Pillars";
import { Services } from "./components/Services";
import { Academy } from "./components/Academy";
import { Reviews } from "./components/Reviews";
import { Contact } from "./components/Contact";
import { Footer } from "./components/Footer";
import { Courses } from "./pages/Courses";
import { CourseDetail } from "./pages/CourseDetail";
import { Checkout } from "./pages/Checkout";
import { Orders } from "./pages/Orders";
import { OrderTicketPage } from "./pages/OrderTicketPage";
import { Watch } from "./pages/Watch";
import { Dashboard } from "./pages/Dashboard";
import { Baccalaureate } from "./pages/Baccalaureate";
import { ServicePage } from "./pages/ServicePage";
import { About } from "./pages/About";
import { ContactPage } from "./pages/ContactPage";
import { Privacy } from "./pages/Legal";
import { Terms } from "./pages/Legal";
import { NotFound } from "./pages/NotFound";
import { LangContext } from "./components/lang";
import { STR, getInitialLang, type Lang } from "./i18n";
import { clearUser, getUser, signOutEverywhere, subscribeUserChanged, type KtUser } from "./auth";
import { applyLegacyHashCompat, navigate, parsePath, type Route } from "./router";
import { wireStoreSync } from "./store";
import { AdminLogin } from "./admin/AdminLogin";
import { AdminApp } from "./admin/AdminApp";
import { AppUpdateRequired } from "./components/AppUpdateRequired";

function syncDoc(lang: Lang) {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  try {
    window.localStorage.setItem("kt-lang", lang);
  } catch {
    /* ignore */
  }
}

function Landing() {
  return (
    <main id="content">
      <Hero />
      <Pillars />
      <Services />
      <Academy />
      <Reviews />
      <Contact />
    </main>
  );
}

export default function App() {
  const [lang, setLang] = useState<Lang>(getInitialLang);
  const [fading, setFading] = useState(false);
  const [route, setRoute] = useState<Route>(() => {
    // Old #/… links (and Supabase auth fragments) arrive on first load:
    // convert route hashes to paths, leave auth fragments untouched.
    applyLegacyHashCompat();
    return parsePath(window.location.pathname, window.location.hash);
  });
  const [user, setUser] = useState<KtUser | null>(() => getUser());
  // M1: protected pages wait for cloud bootstrap before deciding redirects —
  // otherwise a valid server session on a fresh cache bounces to sign-in.
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    syncDoc(lang);
  }, [lang]);

  // Per-route title/description: the static index.html carries the
  // homepage defaults crawlers snapshot first; this keeps the tab,
  // history and share text honest as the hash route changes.
  useEffect(() => {
    const seo = STR[lang].seo;
    let title = seo.home;
    let desc: string | undefined = seo.homeDesc;
    switch (route.name) {
      case "courses": title = seo.courses; desc = seo.coursesDesc; break;
      case "course": title = seo.course; desc = seo.courseDesc; break;
      case "baccalaureate": title = seo.baccalaureate; desc = seo.bacDesc; break;
      case "service": title = seo.service; desc = seo.serviceDesc; break;
      case "about": title = seo.about; break;
      case "contact": title = seo.contact; break;
      case "privacy": title = seo.privacy; break;
      case "terms": title = seo.terms; break;
      case "dashboard":
      case "watch":
      case "checkout":
      case "orders":
      case "order":
        title = seo.app;
        break;
      case "adminLogin":
      case "admin":
        title = seo.admin;
        break;
      case "notfound":
        title = seo.notfound;
        break;
      default:
        break;
    }
    document.title = title;
    if (desc) {
      document.querySelector('meta[name="description"]')?.setAttribute("content", desc);
    }
  }, [route, lang]);

  useEffect(() => {
    const onHash = () => {
      setRoute(parsePath(window.location.pathname, window.location.hash));
      window.scrollTo(0, 0);
      // Catalog freshness: hash navigation never reloads the tab, so a
      // one-time boot hydrate would show yesterday's courses forever.
      // Non-forced hydrate obeys the 30s cooldown + dedupe — cheap.
      void import("./lib/db/sync")
        .then((m) => m.hydrateStoreFromDb().catch(() => {}))
        .catch(() => {});
      // Grant freshness: an admin grant/revoke mid-session must reach this
      // browser without forcing a logout — re-adopt server grants (purges
      // revoked courses, unlocks re-granted ones) on every navigation.
      void import("./lib/db/sync")
        .then((m) => m.syncMyGrants())
        .then((changed) => {
          if (changed) setUser(getUser());
        })
        .catch(() => {});
    };
    window.addEventListener("hashchange", onHash);
    window.addEventListener("popstate", onHash);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("popstate", onHash);
    };
  }, []);

  // Home anchors (#/services …): scroll to the section after paint,
  // overriding the top-scroll above. Runs on first load too.
  useEffect(() => {
    if (route.name !== "home" || !route.anchor) return;
    const id = route.anchor;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const t1 = window.setTimeout(() => {
      window.requestAnimationFrame(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      });
    }, 60);
    return () => window.clearTimeout(t1);
  }, [route]);

  // Internal path links (<a href="/courses">) navigate client-side like
  // the old hash links did; files (signin.html, assets) and external or
  // modified clicks keep their native behavior.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as HTMLElement)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href") ?? "";
      if (!href.startsWith("/") || href.startsWith("//") || href.startsWith("/api/")) return;
      if (/\.[a-z0-9]+(?:[?#]|$)/i.test(href)) return;
      e.preventDefault();
      navigate(href);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === "kt-user") setUser(getUser());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    // Supabase source of truth: catalog hydrate runs via store on first read;
    // here adopt server session/watch progress when configured.
    const unsub = subscribeUserChanged(() => setUser(getUser()));
    void import("./lib/db/sync")
      .then((m) => m.bootstrapFromCloud(() => setUser(getUser())))
      .catch(() => {
        /* offline — local session stays */
      })
      .finally(() => setAuthReady(true));
    // Session revalidation: a deleted/banned account is signed out HERE,
    // within a minute — no manual sign-out needed. Protected pages bounce
    // via their existing guards once the user state clears.
    const reval = window.setInterval(() => {
      void import("./lib/db/sync")
        .then((m) => m.syncMyGrants())
        .then((changed) => {
          if (changed) setUser(getUser());
        })
        .catch(() => {
          /* offline — keep current session */
        });
    }, 60000);
    return () => {
      unsub();
      window.clearInterval(reval);
    };
  }, []);

  const toggle = useCallback(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setLang((l) => (l === "en" ? "ar" : "en"));
      return;
    }
    setFading(true);
    window.setTimeout(() => {
      setLang((l) => (l === "en" ? "ar" : "en"));
      window.scrollTo(0, 0);
      setFading(false);
    }, 220);
  }, []);

  const signout = useCallback(() => {
    // Full purge: local cache + Supabase session + id/role caches.
    // clearUser-only sign-outs leak the server session into the next account.
    void signOutEverywhere()
      .catch(() => {
        clearUser();
      })
      .finally(() => {
        setUser(getUser());
        navigate("/");
      });
  }, []);

  const ctx = useMemo(
    () => ({ lang, t: STR[lang], toggle }),
    [lang, toggle],
  );

  useEffect(() => {
    wireStoreSync();
  }, []);

  useEffect(() => {
    if (route.name !== "home") return;
    if (!("IntersectionObserver" in window)) {
      document
        .querySelectorAll(".reveal")
        .forEach((el) => el.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 },
    );
    document.querySelectorAll(".reveal").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [lang, route.name]);

  const isAdminRoute = route.name === "adminLogin" || route.name === "admin";
  // The signed-in views carry their own vertical rail from xl up, so the top
  // bar steps aside there. Below xl it stays as the only global navigation.
  const hasAppRail = route.name === "watch" || route.name === "dashboard";

  return (
    <LangContext.Provider value={ctx}>
      {/* Blocking "update required" screen — WEB layer, so an old native
          shell still renders it (it loads this web app from Vercel).
          Fail-open: it never shows without a known, too-old client version. */}
      <AppUpdateRequired />
      {isAdminRoute ? (
        <div className="langfade" style={{ opacity: fading ? 0 : 1 }} aria-busy={fading}>
          {route.name === "adminLogin" && <AdminLogin />}
          {route.name === "admin" && <AdminApp page={route.page} />}
        </div>
      ) : (
      <div
        className="langfade"
        style={{ opacity: fading ? 0 : 1 }}
        aria-busy={fading}
      >
        <div className={hasAppRail ? "xl:hidden" : undefined}>
          <TopNav user={user} onSignout={signout} />
        </div>
        {route.name === "home" && <Landing />}
        {route.name === "courses" && <Courses />}
        {route.name === "course" && <CourseDetail slug={route.slug} />}
        {route.name === "checkout" && (
          <Checkout key={route.slug} slug={route.slug} user={user} ready={authReady} />
        )}
        {route.name === "orders" && <Orders user={user} ready={authReady} />}
        {route.name === "order" && (
          <OrderTicketPage code={route.code} user={user} ready={authReady} />
        )}
        {route.name === "watch" && (
          <Watch slug={route.slug} video={route.video} user={user} ready={authReady} />
        )}
        {route.name === "baccalaureate" && <Baccalaureate />}
        {route.name === "dashboard" && (
          <Dashboard user={user} onSignout={signout} tab={route.tab} ready={authReady} onUserChange={() => setUser(getUser())} />
        )}
        {route.name === "service" && <ServicePage slug={route.slug} />}
        {route.name === "about" && <About />}
        {route.name === "contact" && <ContactPage />}
        {route.name === "privacy" && <Privacy />}
        {route.name === "terms" && <Terms />}
        {route.name === "notfound" && <NotFound />}
        <Footer />
      </div>
      )}
    </LangContext.Provider>
  );
}
