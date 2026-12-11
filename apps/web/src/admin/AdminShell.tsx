import type { ComponentType } from "react";
import { navigate } from "../router";
import {
  IconBook2,
  IconBriefcase,
  IconChecklist,
  IconExternalLink,
  IconLayoutDashboard,
  IconLogout,
  IconReceipt2,
  IconSettings,
  IconUsers,
} from "@tabler/icons-react";
import { useLang } from "../components/lang";
import type { Strings } from "../i18n";
import { isSupabaseConfigured } from "../lib/db/env";
import { resetAdminCache, useVerifiedAdmin } from "../lib/db/adminGuard";
import { BUILD_HASH } from "../build";

type NavItem = {
  page: string;
  label: string;
  Icon: ComponentType<{ size?: number; stroke?: number; "aria-hidden"?: boolean }>;
};

/** Sign-out clears every cached admin grant before the route changes. */
function signOut() {
  resetAdminCache();
  void import("../lib/db/sync")
    .then((m) => m.clearCloudCache())
    .catch(() => {});
  void import("../auth")
    .then((m) => m.signOutEverywhere())
    .catch(() => {});
  navigate("/admin/login");
}

export function AdminShell({
  active,
  children,
}: {
  active: string;
  children: React.ReactNode;
}) {
  const { lang, t, toggle: toLang } = useLang();
  const cloud = isSupabaseConfigured();
  const verdict = useVerifiedAdmin();

  // Zero-trust: verified Supabase role only. Offline/unconfigured = deny.
  if (!cloud || verdict === "denied") {
    navigate("/admin/login");
    return null;
  }
  if (verdict === "checking") {
    return (
      <main id="content" className="adm" style={{ display: "grid", placeItems: "center" }}>
        <p style={{ color: "var(--adm-mute)" }}>…</p>
      </main>
    );
  }

  return (
    <AdminLayout active={active} lang={lang} t={t} onToggleLang={toLang} onLogout={signOut}>
      {children}
    </AdminLayout>
  );
}

/** Pure markup half of the shell: the gate above needs a live Supabase
    session, so tests and previews render this directly. */
export function AdminLayout({
  active,
  lang,
  t,
  onToggleLang,
  onLogout,
  children,
}: {
  active: string;
  lang: "en" | "ar";
  t: Strings;
  onToggleLang: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  const a = t.admin;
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
    <div className="adm" dir={lang === "ar" ? "rtl" : "ltr"}>
      <header className="adm-hd">
        <span className="adm-logo">
          <img src="/assets/logo.png" alt="" width={42} height={42} />
        </span>
        <span className="adm-bn">KINE<b>TECH</b></span>
        <span className="adm-pill">ADMIN</span>
        <div className="adm-hl">
          <span className="adm-build" dir="ltr" title="Deployed commit — quote in bug reports">
            build {BUILD_HASH}
          </span>
          <a href="/" className="adm-hb">
            <IconExternalLink size={18} stroke={1.8} aria-hidden />
            <span>{a.viewSite}</span>
          </a>
          <button type="button" className="adm-hb o" onClick={onToggleLang} aria-label="Switch language">
            {t.toggle}
          </button>
          <button type="button" className="adm-hb t" onClick={onLogout}>
            <IconLogout size={18} stroke={1.8} aria-hidden />
            <span>{a.logout}</span>
          </button>
        </div>
      </header>

      <div className="adm-shell">
        <aside className="adm-nav" aria-label={a.dashT}>
          <div className="adm-nav-h">
            <b>{a.dashT}</b>
            <bdi dir="ltr">KINETECH / OPS</bdi>
          </div>
          {nav.map(({ page, label, Icon }) => (
            <a
              key={page}
              href={`/admin/${page}`}
              aria-current={active === page ? "page" : undefined}
            >
              {label}
              <Icon size={20} stroke={1.8} aria-hidden />
            </a>
          ))}
          <hr />
          <a href="/">
            {a.viewSite}
            <IconExternalLink size={20} stroke={1.8} aria-hidden />
          </a>
        </aside>
        <main id="content" className="adm-main">{children}</main>
      </div>
    </div>
  );
}
