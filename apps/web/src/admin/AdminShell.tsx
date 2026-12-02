import type { ComponentType } from "react";
import {
  IconBook2,
  IconBriefcase,
  IconChecklist,
  IconLayoutDashboard,
  IconReceipt2,
  IconSettings,
  IconUsers,
} from "@tabler/icons-react";
import { useLang } from "../components/lang";
import { isSupabaseConfigured } from "../lib/db/env";
import { resetAdminCache, useVerifiedAdmin } from "../lib/db/adminGuard";
import { BUILD_HASH } from "../build";

type NavItem = {
  page: string;
  label: string;
  Icon: ComponentType<{ size?: number; stroke?: number; "aria-hidden"?: boolean }>;
};

export function AdminShell({
  active,
  children,
}: {
  active: string;
  children: React.ReactNode;
}) {
  const { lang, t, toggle } = useLang();
  const a = t.admin;
  const cloud = isSupabaseConfigured();
  const verdict = useVerifiedAdmin();

  // Zero-trust: verified Supabase role only. Offline/unconfigured = deny.
  if (!cloud || verdict === "denied") {
    window.location.hash = "#/admin/login";
    return null;
  }
  if (verdict === "checking") {
    return (
      <main id="content" className="section">
        <div className="kt-wrap" style={{ maxWidth: 440 }}>
          <p style={{ color: "var(--muted)" }}>…</p>
        </div>
      </main>
    );
  }

  const nav: NavItem[] = [
    { page: "dashboard", label: a.dashT, Icon: IconLayoutDashboard },
    { page: "courses", label: a.coursesT, Icon: IconBook2 },
    { page: "orders", label: a.ordersT, Icon: IconReceipt2 },
    { page: "services", label: a.servicesT, Icon: IconBriefcase },
    { page: "users", label: a.usersT, Icon: IconUsers },
    { page: "grading", label: a.gradingT, Icon: IconChecklist },
    { page: "settings", label: a.settingsT, Icon: IconSettings },
  ];

  return (
    <div style={{ background: "var(--surface)", minHeight: "100dvh" }}>
      <header style={{ background: "var(--kt-deep)" }}>
        <div className="kt-wrap flex flex-wrap items-center gap-3 py-3" dir={lang === "ar" ? "rtl" : "ltr"}>
          <a href="#/admin/dashboard" className="flex min-w-0 items-center gap-2.5">
            <img
              src="/assets/logo.png"
              alt=""
              width={36}
              height={36}
              className="h-9 w-9 flex-none rounded-full object-cover"
              style={{ background: "var(--bg)" }}
            />
            <span className="truncate text-base font-bold" style={{ color: "var(--bg)", fontFamily: "var(--font-display)", letterSpacing: "-.03em" }}>
              KineTech
            </span>
            <span
              className="rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em]"
              style={{ background: "var(--kt-teal)", color: "var(--kt-deep)", fontFamily: "var(--font-display)" }}
            >
              {a.dashT}
            </span>
          </a>
          <span className="flex-1" />
          <span
            dir="ltr"
            className="hidden rounded px-2 py-1 font-mono text-[11px] sm:inline"
            style={{ background: "color-mix(in oklch, var(--bg) 8%, transparent)", color: "color-mix(in oklch, var(--bg) 62%, transparent)" }}
            title="Deployed commit — quote in bug reports"
          >
            build {BUILD_HASH}
          </span>
          <button
            type="button"
            onClick={toggle}
            aria-label="Switch language"
            className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-bold"
            style={{ border: "1px solid color-mix(in oklch, var(--bg) 30%, transparent)", color: "var(--bg)" }}
          >
            {t.toggle}
          </button>
          <a href="#/" className="hidden text-sm font-bold sm:inline" style={{ color: "color-mix(in oklch, var(--bg) 82%, transparent)" }}>
            {a.viewSite}
          </a>
          <button
            type="button"
            onClick={() => {
              resetAdminCache();
              void import("../lib/db/sync")
                .then((m) => m.clearCloudCache())
                .catch(() => {});
              void import("../auth")
                .then((m) => m.signOutEverywhere())
                .catch(() => {});
              window.location.hash = "#/admin/login";
            }}
            className="min-h-11 text-sm font-bold"
            style={{ color: "color-mix(in oklch, var(--bg) 72%, transparent)" }}
          >
            {a.logout}
          </button>
        </div>
      </header>
      <div className="kt-wrap grid gap-6 py-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        <nav
          className="h-fit min-w-0 rounded-[20px] border bg-white p-2 lg:sticky lg:top-6"
          style={{ borderColor: "var(--kt-line)" }}
          aria-label={a.dashT}
        >
          <p className="hidden px-3 pb-2 pt-1 text-[11px] font-bold uppercase tracking-[0.14em] lg:block" style={{ color: "var(--muted)", fontFamily: "var(--font-display)" }}>
            {a.dashT}
          </p>
          <div className="flex w-full min-w-0 gap-1 overflow-x-auto lg:grid">
            {nav.map(({ page, label, Icon }) => {
              const selected = active === page;
              return (
                <a
                  key={page}
                  href={`#/admin/${page}`}
                  aria-current={selected ? "page" : undefined}
                  className="flex flex-none items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold transition-colors"
                  style={
                    selected
                      ? { background: "var(--kt-deep)", color: "var(--bg)", borderInlineStart: "3px solid var(--kt-teal)" }
                      : { color: "var(--muted)", borderInlineStart: "3px solid transparent" }
                  }
                >
                  <Icon size={18} stroke={1.8} aria-hidden />
                  <span className="whitespace-nowrap">{label}</span>
                </a>
              );
            })}
          </div>
          <div className="mt-2 hidden border-t px-3 pt-3 lg:block" style={{ borderColor: "var(--kt-line)" }}>
            <a href="#/" className="text-sm font-bold" style={{ color: "var(--accent)" }}>
              {a.viewSite}
            </a>
          </div>
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
