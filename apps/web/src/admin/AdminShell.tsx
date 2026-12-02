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
      <header style={{ background: "var(--kt-deep)", borderTop: "3px solid var(--kt-teal)" }}>
        <div
          className="kt-wrap flex flex-wrap items-center gap-3 py-3"
          style={{ maxWidth: 1480 }}
          dir={lang === "ar" ? "rtl" : "ltr"}
        >
          <a href="#/admin/dashboard" className="flex min-w-0 items-center gap-2.5">
            <img
              src="/assets/logo.png"
              alt=""
              width={34}
              height={34}
              className="h-[34px] w-[34px] flex-none rounded-full object-cover"
              style={{ background: "var(--bg)" }}
            />
            <span className="truncate text-[15px] font-bold" style={{ color: "var(--bg)", fontFamily: "var(--font-display)", letterSpacing: "-.03em" }}>
              KineTech
            </span>
            <span
              className="border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.16em]"
              style={{ borderColor: "color-mix(in oklch, var(--bg) 30%, transparent)", color: "var(--kt-teal)" }}
            >
              Admin
            </span>
          </a>
          <span className="flex-1" />
          <span
            dir="ltr"
            className="hidden px-2 py-1 font-mono text-[10px] sm:inline"
            style={{ background: "color-mix(in oklch, var(--bg) 7%, transparent)", color: "color-mix(in oklch, var(--bg) 62%, transparent)" }}
            title="Deployed commit — quote in bug reports"
          >
            build {BUILD_HASH}
          </span>
          <a href="#/" className="hidden text-[12px] font-bold sm:inline" style={{ color: "color-mix(in oklch, var(--bg) 80%, transparent)" }}>
            {a.viewSite}
          </a>
          <button
            type="button"
            onClick={toggle}
            aria-label="Switch language"
            className="inline-flex min-h-9 items-center border px-3 text-[11px] font-bold uppercase tracking-[0.08em]"
            style={{ borderColor: "color-mix(in oklch, var(--bg) 26%, transparent)", color: "var(--bg)" }}
          >
            {t.toggle}
          </button>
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
            className="min-h-9 text-[11px] font-bold"
            style={{ color: "color-mix(in oklch, var(--bg) 64%, transparent)" }}
          >
            {a.logout}
          </button>
        </div>
      </header>

      <div
        className="kt-wrap grid gap-5 py-5 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start"
        style={{ maxWidth: 1480 }}
      >
        <nav
          className="h-fit min-w-0 border bg-white lg:sticky lg:top-5"
          style={{ borderColor: "var(--kt-line)", borderRadius: 2 }}
          aria-label={a.dashT}
        >
          <div className="hidden border-b px-4 py-3 lg:block" style={{ borderColor: "var(--kt-line)" }}>
            <p className="text-[9px] font-bold uppercase tracking-[0.18em]" style={{ color: "var(--muted)", fontFamily: "var(--font-display)" }}>
              {a.dashT}
            </p>
            <p className="mt-1 font-mono text-[9px]" style={{ color: "var(--muted)" }}>KINETECH / OPS</p>
          </div>
          <div className="grid w-full min-w-0 grid-cols-2 gap-0.5 p-1.5 lg:grid-cols-1">
            {nav.map(({ page, label, Icon }) => {
              const selected = active === page;
              return (
                <a
                  key={page}
                  href={`#/admin/${page}`}
                  aria-current={selected ? "page" : undefined}
                  className="flex flex-none items-center gap-2.5 px-3 py-2.5 text-[12.5px] font-bold transition-colors"
                  style={
                    selected
                      ? { background: "var(--kt-deep)", color: "var(--bg)", borderInlineStart: "2px solid var(--kt-teal)" }
                      : { color: "var(--muted)", borderInlineStart: "2px solid transparent" }
                  }
                >
                  <Icon size={17} stroke={1.8} aria-hidden />
                  <span className="whitespace-nowrap">{label}</span>
                </a>
              );
            })}
          </div>
          <div className="mx-3 hidden border-t py-3 lg:block" style={{ borderColor: "var(--kt-line)" }}>
            <a href="#/" className="text-[12px] font-bold" style={{ color: "var(--accent)" }}>
              {a.viewSite}
            </a>
          </div>
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
