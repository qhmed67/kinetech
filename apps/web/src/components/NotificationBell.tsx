import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { KtUser } from "../auth";
import { navigate } from "../router";
import { isSupabaseConfigured } from "../lib/db/env";
import { mergeActivity, readSeenSessionsIso, SESSIONS_SEEN_EVENT } from "../lib/seen";
import { useLang } from "./lang";

type Notification = { id: string; title: string; message: string; is_read: boolean; created_at: string };
type Session = { id: string; title: string; date: string };

/**
 * Merged notification preview: general notices + lesson sessions, newest
 * first, top three. The bell is a preview, the dashboard widgets are the
 * full centers. Used by the top bar and by the lesson rail.
 */
export function NotificationBell({
  user,
  className = "relative grid h-11 w-11 place-items-center rounded-full",
  placement = "bottom",
  align = "end",
}: {
  user: KtUser | null;
  className?: string;
  placement?: "bottom" | "top";
  /** Which edge of the trigger the panel is anchored to. The rail passes
   * "start" so the panel opens inward instead of off-screen. */
  align?: "start" | "end";
}) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[] | null>(null);
  const [sessions, setSessions] = useState<Session[] | null>(null);
  // Recount the badge when another view marks sessions seen (same-tab
  // storage events don't fire — the marker module dispatches this instead).
  const [, setSeenTick] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onSeen = () => setSeenTick((t) => t + 1);
    window.addEventListener(SESSIONS_SEEN_EVENT, onSeen);
    return () => window.removeEventListener(SESSIONS_SEEN_EVENT, onSeen);
  }, []);

  // Modern dropdown behavior: outside click or Escape dismisses.
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Live notifications + lesson sessions (server truth). Null = loading/offline.
  // Refetches when the bell opens too — a notice landing mid-session must
  // appear without a full reload.
  useEffect(() => {
    if (!isSupabaseConfigured() || !user) {
      setNotifications(null);
      setSessions(null);
      return;
    }
    let alive = true;
    void import("../lib/db/activityDb")
      .then((m) => Promise.all([m.getNotifications(5), m.getUpcomingSessions(5)]))
      .then(([notifs, live]) => {
        if (alive) {
          setNotifications(notifs);
          setSessions(live);
        }
      })
      .catch(() => {
        if (alive) {
          setNotifications([]);
          setSessions([]);
        }
      });
    return () => {
      alive = false;
    };
  }, [user?.email, open]);

  const notifUnread = notifications === null ? 0 : notifications.filter((n) => !n.is_read).length;
  // Lessons badge: rows newer than the last seen marker (null marker = 0,
  // so first run never blasts; the overview visit below starts counting).
  const seenIso = readSeenSessionsIso();
  const newSessions =
    sessions === null || seenIso === null ? 0 : sessions.filter((s) => s.date > seenIso).length;
  const unread = notifUnread + newSessions;
  // Merged preview feed: sessions + general interleaved by recency (FIFO),
  // top 3 only — the bell is a preview, widgets are the full centers.
  const feed = mergeActivity(sessions ?? [], notifications ?? [], 3, seenIso);

  const toggle = () => {
    setOpen((v) => !v);
    if (notifications !== null && notifications.some((n) => !n.is_read)) {
      void import("../lib/db/activityDb")
        .then((m) => m.markNotificationsRead())
        .then(() => setNotifications((cur) => (cur ?? []).map((n) => ({ ...n, is_read: true }))))
        .catch(() => {
          /* badge stays */
        });
    }
  };

  if (!user) return null;

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={toggle}
        aria-label={t.dashboard.notifT}
        aria-expanded={open}
        className={className}
        style={{ border: "1px solid var(--kt-line)", background: "var(--bg)", color: "var(--kt-deep)" }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true" className={`h-5 w-5 ${unread > 0 ? "bell-ring" : ""}`}>
          <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6" />
          <path d="M10 20a2 2 0 0 0 4 0" />
        </svg>
        {unread > 0 && (
          <span
            className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-bold text-white"
            style={{ background: "#B3261E" }}
          >
            {unread}
          </span>
        )}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, scale: 0.94, y: placement === "top" ? 8 : -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: placement === "top" ? 4 : -4 }}
            transition={{ type: "spring", stiffness: 480, damping: 28 }}
            className={`absolute z-[120] max-h-[60vh] w-72 overflow-y-auto rounded-2xl border bg-white shadow-xl ${
              align === "start" ? "start-0" : "end-0"
            } ${placement === "top" ? "bottom-full mb-2 origin-bottom" : "top-full mt-2 origin-top"}`}
            style={{ borderColor: "var(--kt-line)" }}
          >
            {sessions === null || notifications === null ? (
              <ul className="mt-3 grid gap-2" aria-label="loading">
                {[0, 1].map((i) => (
                  <li key={i} className="animate-pulse rounded-xl p-5 text-sm" style={{ background: "var(--surface)" }} />
                ))}
              </ul>
            ) : feed.length === 0 ? (
              <p className="px-4 py-3 text-[13px] leading-snug" style={{ color: "var(--muted)" }}>
                {t.dashboard.notifEmpty}
              </p>
            ) : (
              feed.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    navigate("/dashboard");
                  }}
                  className="flex w-full items-start gap-2.5 border-b px-4 py-3 text-start text-[13px] leading-snug last:border-0 hover:bg-neutral-50"
                  style={{ borderColor: "var(--kt-line)", opacity: f.unread ? 1 : 0.7 }}
                >
                  <span
                    aria-hidden="true"
                    className="mt-1.5 h-2 w-2 flex-none rounded-full"
                    style={{ background: f.unread ? "var(--kt-teal)" : "var(--kt-line)" }}
                  />
                  <span>
                    <span className="block font-bold">{f.title}</span>
                    {f.message && <span className="block">{f.message}</span>}
                  </span>
                </button>
              ))
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
