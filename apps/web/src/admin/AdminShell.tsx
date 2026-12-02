import { useLang } from "../components/lang";
import { isSupabaseConfigured } from "../lib/db/env";
import { resetAdminCache, useVerifiedAdmin } from "../lib/db/adminGuard";
import { BUILD_HASH } from "../build";

export function AdminShell({
  active,
  children,
}: {
  active: string;
  children: React.ReactNode;
}) {
  const { t, toggle } = useLang();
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

  const nav = (page: string, label: string) => (
    <a
      key={page}
      href={`#/admin/${page}`}
      aria-current={active === page ? "page" : undefined}
      className="block flex-none whitespace-nowrap rounded-xl px-4 py-3 text-sm font-bold transition-colors"
      style={
        active === page
          ? { background: "var(--kt-deep)", color: "#fff" }
          : { color: "var(--muted)" }
      }
    >
      {label}
    </a>
  );

  return (
    <div style={{ background: "var(--surface)", minHeight: "100dvh" }}>
      <header style={{ background: "var(--kt-deep)" }}>
        <div className="kt-wrap flex items-center gap-4 py-3" dir="ltr">
          <span
            className="rounded-full px-3 py-1 text-xs font-bold uppercase tracking-[0.12em]"
            style={{ background: "var(--kt-teal)", color: "var(--kt-deep)", fontFamily: "var(--font-display)" }}
          >
            {a.dashT}
          </span>
          <span className="flex-1" />
          <span dir="ltr" className="hidden rounded px-2 py-1 font-mono text-[11px] text-white/50 sm:inline" title="Deployed commit — quote in bug reports">
            build {BUILD_HASH}
          </span>
          <button
            type="button"
            onClick={toggle}
            aria-label="Switch language"
            className="rounded-full border border-white/30 px-4 py-1.5 text-sm font-bold text-white"
          >
            {t.toggle}
          </button>
          <a href="#/" className="text-sm font-bold text-white/80">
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
            className="text-sm font-bold"
            style={{ color: "#FF9D97" }}
          >
            {a.logout}
          </button>
        </div>
      </header>
      <div className="kt-wrap grid gap-6 py-8 lg:grid-cols-[220px_1fr]">
        <nav
          className="flex h-fit flex-wrap justify-center gap-1 rounded-[20px] border bg-white p-2 sm:p-3 lg:grid lg:content-start lg:justify-start lg:overflow-visible lg:sticky lg:top-6"
          style={{ borderColor: "var(--kt-line)" }}
          aria-label="admin"
        >
          {nav("dashboard", a.dashT)}
          {nav("courses", a.coursesT)}
          {nav("orders", a.ordersT)}
          {nav("services", a.servicesT)}
          {nav("users", a.usersT)}
          {nav("grading", a.gradingT)}
          {nav("settings", a.settingsT)}
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
