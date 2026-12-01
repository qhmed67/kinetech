import { useState } from "react";
import {
  IconBook2,
  IconChevronRight,
  IconLayoutGrid,
  IconSchool,
  IconUser,
} from "@tabler/icons-react";
import type { KtUser } from "../auth";
import { NotificationBell } from "./NotificationBell";
import { useLang } from "./lang";

type RailItem = { href: string; label: string; Icon: typeof IconLayoutGrid };

const COLLAPSE_KEY = "kt-rail-collapsed";

/**
 * Vertical app navigation for the lesson view. On desktop it is the white
 * start-side column that replaces the top bar; mobile keeps the top bar.
 * It also carries notifications and the language switch.
 */
export function LessonRail({ user }: { user: KtUser | null }) {
  const { t, toggle } = useLang();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
      /* private mode: keep the expanded rail */
      return false;
    }
  });

  const flip = () => {
    setCollapsed((c) => {
      const next = !c;
      try {
        window.localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        /* ignore storage failures */
      }
      return next;
    });
  };

  const items: RailItem[] = [
    { href: "#/", label: t.rail.home, Icon: IconLayoutGrid },
    { href: "#/courses", label: t.rail.courses, Icon: IconBook2 },
    { href: "#/baccalaureate", label: t.nav.baccalaureate, Icon: IconSchool },
    { href: "#/dashboard", label: t.rail.account, Icon: IconUser },
  ];
  const current = window.location.hash.replace(/^#\/?/, "");
  const activeOf = (href: string) => (href === "#/" ? current === "" : current.startsWith(href.slice(1)));

  return (
    <nav
      aria-label={t.rail.title}
      className="sticky top-0 hidden h-dvh shrink-0 flex-col bg-white px-4 py-5 xl:flex"
      style={{ width: collapsed ? 76 : 196 }}
    >
      <div className={collapsed ? "flex justify-center" : "flex items-center justify-between gap-3"}>
        {!collapsed && (
          <span className="text-sm font-bold" style={{ color: "var(--fg)" }}>
            {t.rail.collapse}
          </span>
        )}
        <button
          type="button"
          onClick={flip}
          aria-label={collapsed ? t.rail.expand : t.rail.collapse}
          aria-expanded={!collapsed}
          className="grid h-9 w-9 place-items-center rounded-[10px] transition-opacity hover:opacity-85"
          style={{ background: "var(--kt-deep)", color: "#fff" }}
        >
          <IconChevronRight
            size={18}
            stroke={2}
            aria-hidden="true"
            className={collapsed ? "rtl:rotate-180" : "ltr:rotate-180"}
          />
        </button>
      </div>

      <ul className="mt-10 grid gap-2">
        {items.map(({ href, label, Icon }) => {
          const active = activeOf(href);
          return (
            <li key={href}>
              <a
                href={href}
                title={label}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[48px] items-center gap-3 rounded-[12px] px-3 transition-colors hover:bg-[color-mix(in_srgb,var(--kt-line)_55%,white)] ${collapsed ? "justify-center" : ""}`}
                style={{ color: active ? "var(--accent)" : "var(--fg)" }}
              >
                <Icon size={22} stroke={1.7} aria-hidden="true" className="shrink-0" />
                {!collapsed && <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{label}</span>}
              </a>
            </li>
          );
        })}
      </ul>

      <div
        className={`mt-auto flex gap-2 ${collapsed ? "flex-col items-center" : "items-center"}`}
      >
        <NotificationBell user={user} placement="top" align="start" />
        <button
          type="button"
          onClick={toggle}
          aria-label="Switch language"
          className="grid h-11 min-w-11 place-items-center rounded-full border px-2 text-sm font-bold transition-colors hover:bg-[color-mix(in_srgb,var(--kt-line)_45%,white)]"
          style={{ borderColor: "var(--kt-line)", color: "var(--muted)" }}
        >
          {t.toggle}
        </button>
      </div>
    </nav>
  );
}
