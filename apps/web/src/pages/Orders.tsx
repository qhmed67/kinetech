import { useEffect, useMemo, useState } from "react";
import {
  IconAlertTriangle,
  IconArrowLeft,
  IconArrowRight,
  IconCalendarEvent,
  IconReceipt2,
  IconTicket,
} from "@tabler/icons-react";
import { useLang } from "../components/lang";
import { OrderStatusBadge } from "../components/OrderStatusBadge";
import type { KtUser } from "../auth";
import { listMyOrdersDb } from "../lib/db/ordersDb";
import { formatOrderDate, formatOrderPrice, type CourseOrder } from "../lib/orders";

/* "طلباتي" is the student's quiet back-office, not a storefront. Every
   surface is soft: an off-white page, raised cards with a light source from
   the top-start corner and a pressed well inside them. Tokens stay local so
   the public catalogue keeps its sharper look. */

/** Orders that still need money or a human: everything before "paid". */
const isActive = (s: CourseOrder["status"]) => s === "new" || s === "contacted" || s === "confirmed";
const isSettled = (s: CourseOrder["status"]) => s === "paid" || s === "completed";

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="ord-stat">
      <span className="ord-stat-v" dir="ltr">{value}</span>
      <span className="ord-stat-l">{label}</span>
    </div>
  );
}

function OrderCard({ order }: { order: CourseOrder }) {
  const { lang, t } = useLang();
  const o = t.orders;
  const Arrow = lang === "ar" ? IconArrowLeft : IconArrowRight;
  return (
    <li>
      <a href={`#/orders/${order.code}`} className="ord-card group">
        <div className="ord-card-top">
          <span className="ord-code" dir="ltr">
            <IconTicket size={14} stroke={1.8} aria-hidden="true" />
            {order.code}
          </span>
          <OrderStatusBadge status={order.status} />
        </div>
        <h2 className="ord-title">{order.course_title}</h2>
        <div className="ord-meta">
          <span>
            <IconCalendarEvent size={15} stroke={1.8} aria-hidden="true" />
            <bdi dir="ltr">{formatOrderDate(order.created_at, lang)}</bdi>
          </span>
          <span className="ord-price">{formatOrderPrice(order.price_cents, lang)}</span>
        </div>
        <span className="ord-go">
          {o.viewTicket}
          <Arrow size={15} stroke={2} aria-hidden="true" />
        </span>
      </a>
    </li>
  );
}

export function Orders({ user, ready }: { user: KtUser | null; ready: boolean }) {
  const { t } = useLang();
  const o = t.orders;
  const [orders, setOrders] = useState<CourseOrder[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const signInHref = `signin.html?next=${encodeURIComponent("/#/orders")}`;

  useEffect(() => {
    if (ready && !user) window.location.replace(signInHref);
  }, [ready, signInHref, user]);

  useEffect(() => {
    if (!ready || !user) return;
    let alive = true;
    setFailed(false);
    void listMyOrdersDb()
      .then((rows) => { if (alive) setOrders(rows); })
      .catch(() => { if (alive) { setFailed(true); setOrders([]); } });
    return () => { alive = false; };
  }, [ready, user, reload]);

  const counts = useMemo(() => {
    const rows = orders ?? [];
    return {
      total: rows.length,
      active: rows.filter((r) => isActive(r.status)).length,
      settled: rows.filter((r) => isSettled(r.status)).length,
    };
  }, [orders]);

  if (!ready) {
    return (
      <main id="content" className="ord-page">
        <div className="kt-wrap max-w-[880px]">
          <div className="ord-skel h-8 w-40" />
          <div className="ord-skel mt-4 h-12 w-64" />
          <div className="ord-skel mt-6 h-24 w-full" />
          <div className="ord-skel mt-3 h-40 w-full" />
          <div className="ord-skel mt-3 h-40 w-full" />
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main id="content" className="ord-page">
        <div className="kt-wrap max-w-[560px]">
          <div className="ord-panel text-center">
            <h1 className="text-[24px] font-bold">{o.signInFirst}</h1>
            <a className="btn btn-primary mt-5" href={signInHref}>{o.signIn}</a>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main id="content" className="ord-page">
      <div className="kt-wrap max-w-[880px]">
        <a href="#/dashboard" className="ord-back">
          <IconArrowRight size={16} stroke={2} aria-hidden="true" className="rtl:hidden" />
          <IconArrowLeft size={16} stroke={2} aria-hidden="true" className="ltr:hidden" />
          {o.backDashboard}
        </a>

        <p className="ord-eyebrow">{o.eyebrow}</p>
        <h1 className="ord-h1">{o.title}</h1>
        <p className="ord-sub">{o.orderListSub}</p>

        {orders !== null && orders.length > 0 && !failed && (
          <div className="ord-stats">
            <Stat label={o.statTotal} value={counts.total} />
            <Stat label={o.statActive} value={counts.active} />
            <Stat label={o.statPaid} value={counts.settled} />
          </div>
        )}

        {failed && (
          <div className="ord-panel ord-panel-bad" role="alert">
            <p className="ord-bad-t">
              <IconAlertTriangle size={18} stroke={1.8} aria-hidden="true" />
              {o.loadFail}
            </p>
            <button type="button" className="ord-btn" onClick={() => { setReload((v) => v + 1); }}>
              {o.retry}
            </button>
          </div>
        )}

        {!failed && orders === null && (
          <div className="mt-6 grid gap-3">
            <div className="ord-skel h-40 w-full" />
            <div className="ord-skel h-40 w-full" />
          </div>
        )}

        {!failed && orders !== null && orders.length === 0 && (
          <div className="ord-panel mt-6 text-center">
            <span className="ord-orb" aria-hidden="true">
              <IconTicket size={26} stroke={1.7} />
            </span>
            <p className="mt-4 text-[17px] font-bold">{o.empty}</p>
            <a href="#/courses" className="btn btn-primary mt-5">{o.emptyCta}</a>
          </div>
        )}

        {!failed && orders !== null && orders.length > 0 && (
          <>
            <p className="ord-count">
              <IconReceipt2 size={16} stroke={1.8} aria-hidden="true" />
              {orders.length === 1 ? o.countOne : o.countMany.replace("{n}", String(orders.length))}
            </p>
            <ul className="ord-list">
              {orders.map((order) => <OrderCard key={order.id} order={order} />)}
            </ul>
          </>
        )}
      </div>
    </main>
  );
}
