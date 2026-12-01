import { useState } from "react";
import { IconBook2, IconChevronLeft, IconChevronRight, IconHome, IconSchool, IconUser } from "@tabler/icons-react";
import type { KtUser } from "../auth";
import { NotificationBell } from "./NotificationBell";
import { useLang } from "./lang";

type RailItem = { href: string; label: string; Icon: typeof IconHome };

const COLLAPSE_KEY = "kt-rail-collapsed";

/**
 * Vertical app navigation for the lesson view. The lesson page has no top
 * bar on desktop, so the rail carries the navigation, the notifications and
 * the language switch. Mobile keeps the top bar instead.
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
    { href: "#/", label: t.rail.home, Icon: IconHome },
    { href: "#/courses", label: t.rail.courses, Icon: IconBook2 },
    { href: "#/baccalaureate", label: t.nav.baccalaureate, Icon: IconSchool },
    { href: "#/dashboard", label: t.rail.account, Icon: IconUser },
  ];
  const current = window.location.hash.replace(/^#\/?/, "");

  return (
    <nav
      aria-label={t.rail.title}
      className="sticky top-6 hidden flex-col items-center gap-2 py-2 lg:flex"
      style={{ width: collapsed ? 76 : 104 }}
    >
      <button
        type="button"
        onClick={flip}
        aria-label={collapsed ? t.rail.expand : t.rail.collapse}
        aria-expanded={!collapsed}
        className="grid h-10 w-10 place-items-center rounded-full border transition-colors"
        style={{ borderColor: "var(--kt-line)", color: "var(--muted)" }}
      >
        {collapsed ? <IconChevronRight size={18} stroke={1.8} /> : <IconChevronLeft size={18} stroke={1.8} />}
      </button>

      <ul className="grid w-full gap-1 px-1">
        {items.map(({ href, label, Icon }) => {
          const active = href === "#/" ? current === "" : current.startsWith(href.slice(1));
          return (
            <li key={href}>
              <a
                href={href}
                title={label}
                aria-current={active ? "page" : undefined}
                className="flex min-h-[56px] w-full flex-col items-center justify-center gap-1 rounded-[18px] px-1 py-2 transition-colors"
                style={{
                  color: active ? "var(--accent)" : "var(--muted)",
                  background: active ? "var(--accent-soft)" : "transparent",
                }}
              >
                <Icon size={22} stroke={1.7} aria-hidden="true" />
                {!collapsed && (
                  <span className="text-[11px] font-bold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
                    {label}
                  </span>
                )}
              </a>
            </li>
          );
        })}
      </ul>

      <div className="grid justify-items-center gap-2 px-1">
        <NotificationBell user={user} />
        <button
          type="button"
          onClick={toggle}
          aria-label="Switch language"
          className="grid min-h-[44px] w-full place-items-center rounded-full border text-sm font-bold transition-colors"
          style={{ borderColor: "var(--kt-line)", color: "var(--muted)" }}
        >
          {t.toggle}
        </button>
      </div>
    </nav>
  );
}
