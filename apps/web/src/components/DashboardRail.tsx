import { useState } from "react";
import {
  IconBook2,
  IconChevronRight,
  IconClipboardText,
  IconLanguage,
  IconLayoutDashboard,
  IconLock,
  IconLogout,
  IconNotebook,
  IconSettings,
  IconUser,
} from "@tabler/icons-react";
import { initialsOf, type KtUser } from "../auth";
import { useLang } from "./lang";

export type RailTab = { key: string; label: string; Icon: typeof IconLayoutDashboard };

const COLLAPSE_KEY = "kt-rail-collapsed";

/**
 * Dashboard navigation, built on the same start-side rail as the lesson
 * view so the signed-in half reads as one shell. Mobile keeps its own
 * horizontal tabs inside the page.
 */
export function DashboardRail({
  user,
  active,
  tabs,
  tracks,
  onSelect,
  onActivate,
  onSignOut,
}: {
  user: KtUser;
  active: string;
  tabs: RailTab[];
  tracks: readonly string[];
  onSelect: (key: string) => void;
  onActivate: (track: string) => void;
  onSignOut: () => void;
}) {
  const { t, toggle } = useLang();
  const d = t.dashboard;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const flip = () => {
    setCollapsed((c) => {
      const next = !c;
      try {
        window.localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        /* private mode: keep the expanded rail */
      }
      return next;
    });
  };

  const primary = tabs.filter((x) =>
    ["overview", "courses", "exams", "assignments"].includes(x.key),
  );
  const account = tabs.filter((x) => ["profile", "settings"].includes(x.key));
  const spaces = ["courses", "marketing", "programming", "design"] as const;

  const item = ({ key, label, Icon }: RailTab) => {
    const current = active === key;
    return (
      <button
        key={key}
        type="button"
        onClick={() => onSelect(key)}
        title={label}
        aria-label={label}
        aria-current={current ? "page" : undefined}
        className={`flex min-h-[40px] w-full items-center gap-3 rounded-[12px] px-3 text-start transition-colors hover:bg-[color-mix(in_srgb,var(--kt-line)_45%,white)] ${collapsed ? "justify-center" : ""}`}
        style={
          current
            ? { background: "color-mix(in srgb, var(--kt-line) 52%, white)", color: "var(--accent)" }
            : { color: "var(--fg)" }
        }
      >
        <Icon size={21} stroke={1.7} aria-hidden="true" className="shrink-0" />
        {!collapsed && <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{label}</span>}
      </button>
    );
  };

  return (
    <nav
      aria-label="dashboard"
      className="sticky top-0 hidden h-dvh shrink-0 flex-col overflow-x-hidden overflow-y-auto bg-white px-4 py-5 transition-[width] duration-300 ease-out motion-reduce:transition-none xl:flex"
      style={{ width: collapsed ? 84 : 232 }}
    >
      <div className={`flex gap-2.5 ${collapsed ? "flex-col items-center" : "items-center"}`}>
        <span
          className="grid h-9 w-9 flex-none place-items-center rounded-full text-xs font-bold text-white"
          style={{ background: "var(--kt-deep)", fontFamily: "var(--font-display)" }}
          aria-hidden="true"
        >
          {initialsOf(user.name)}
        </span>
        {!collapsed && (
          <span className="min-w-0 flex-1" title={user.name}>
            <span className="block truncate text-[13px] font-bold" style={{ color: "var(--fg)" }}>
              {user.name}
            </span>
            <span className="block truncate text-[11px]" style={{ color: "var(--muted)" }}>
              {d.title}
            </span>
          </span>
        )}
        <button
          type="button"
          onClick={flip}
          aria-label={collapsed ? t.rail.expand : t.rail.collapse}
          aria-expanded={!collapsed}
          className={`grid h-8 w-8 flex-none place-items-center rounded-[9px] transition-opacity hover:opacity-85 ${collapsed ? "" : "ms-auto"}`}
          style={{ background: "var(--kt-deep)", color: "#fff" }}
        >
          <IconChevronRight
            size={16}
            stroke={2}
            aria-hidden="true"
            className={`transition-transform duration-300 ${collapsed ? "rtl:rotate-180" : "ltr:rotate-180"}`}
          />
        </button>
      </div>

      <ul className="mt-6 grid gap-1">{primary.map(item)}</ul>

      <div className="my-2 h-px flex-none" style={{ background: "var(--kt-line)" }} />
      {!collapsed && (
        <p
          className="mb-1 px-3 text-[10px] font-bold uppercase tracking-[0.14em]"
          style={{ color: "var(--muted)", fontFamily: "var(--font-display)" }}
        >
          {d.tracksT}
        </p>
      )}
      <ul className="grid gap-0.5">
        {spaces.map((tr) => {
          const on = tracks.includes(tr);
          return (
            <li key={tr}>
              <button
                type="button"
                onClick={() => (on ? onSelect(tr) : onActivate(tr))}
                title={d.trackNames[tr]}
                aria-label={d.trackNames[tr]}
                aria-current={active === tr ? "page" : undefined}
                className={`flex min-h-[32px] w-full items-center gap-3 rounded-[10px] px-3 text-start transition-colors hover:bg-[color-mix(in_srgb,var(--kt-line)_45%,white)] ${collapsed ? "justify-center" : ""}`}
                style={{ color: on ? "var(--fg)" : "var(--muted)" }}
              >
                <span
                  aria-hidden="true"
                  className="grid h-4 w-4 flex-none place-items-center"
                >
                  {on ? (
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ background: active === tr ? "var(--accent)" : "var(--kt-teal)" }}
                    />
                  ) : (
                    <IconLock size={14} stroke={1.8} />
                  )}
                </span>
                {!collapsed && <span className="truncate text-[14px] font-bold">{d.trackNames[tr]}</span>}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="my-2 h-px flex-none" style={{ background: "var(--kt-line)" }} />
      <ul className="grid gap-1">{account.map(item)}</ul>

      <div className={`mt-auto grid gap-1 pt-4 ${collapsed ? "justify-items-center" : ""}`}>
        <button
          type="button"
          onClick={toggle}
          aria-label="Switch language"
          title={t.toggle}
          className={`flex min-h-[36px] items-center rounded-[10px] text-[13px] font-bold transition-colors hover:bg-[color-mix(in_srgb,var(--kt-line)_45%,white)] ${
            collapsed ? "h-10 w-10 justify-center" : "w-full gap-2 px-3"
          }`}
          style={{ color: "var(--muted)" }}
        >
          <IconLanguage size={18} stroke={1.8} aria-hidden="true" />
          {!collapsed && <span className="truncate">{t.toggle}</span>}
        </button>
        <button
          type="button"
          onClick={onSignOut}
          title={t.nav.signout}
          className={`flex min-h-[40px] items-center gap-2 rounded-[10px] px-3 text-[14px] font-bold transition-colors hover:bg-[color-mix(in_srgb,#B3261E_8%,white)] ${
            collapsed ? "justify-center" : "w-full"
          }`}
          style={{ color: "#B3261E" }}
        >
          <IconLogout size={19} stroke={1.8} aria-hidden="true" />
          {!collapsed && <span className="truncate">{t.nav.signout}</span>}
        </button>
      </div>
    </nav>
  );
}

export const DASHBOARD_ICONS = {
  overview: IconLayoutDashboard,
  courses: IconBook2,
  exams: IconClipboardText,
  assignments: IconNotebook,
  profile: IconUser,
  settings: IconSettings,
} as const;
