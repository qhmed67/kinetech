import { useEffect, useState } from "react";
import { IconChevronRight, IconTicket } from "@tabler/icons-react";
import { useLang } from "../components/lang";
import { OrderStatusBadge } from "../components/OrderStatusBadge";
import type { KtUser } from "../auth";
import { listMyOrdersDb } from "../lib/db/ordersDb";
import { formatOrderDate, formatOrderPrice, type CourseOrder } from "../lib/orders";

export function Orders({ user, ready }: { user: KtUser | null; ready: boolean }) {
  const { lang, t } = useLang();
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

  if (!ready) {
    return (
      <main id="content" className="section" style={{ paddingTop: 28 }}>
        <div className="kt-wrap max-w-[820px]">
          <div className="h-9 w-48 animate-pulse rounded motion-reduce:animate-none" style={{ background: "var(--kt-line)" }} />
          <div className="mt-6 h-28 animate-pulse rounded-[18px] motion-reduce:animate-none" style={{ background: "var(--kt-line)" }} />
          <div className="mt-3 h-28 animate-pulse rounded-[18px] motion-reduce:animate-none" style={{ background: "var(--kt-line)" }} />
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main id="content" className="section" style={{ paddingTop: 28 }}>
        <div className="kt-wrap max-w-[560px]">
          <div className="rounded-[22px] border bg-white p-7 text-center" style={{ borderColor: "var(--kt-line)" }}>
            <h1 className="text-[25px] font-bold">{o.signInFirst}</h1>
            <a className="btn btn-primary mt-5" href={signInHref}>{o.signIn}</a>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main id="content" className="section" style={{ paddingTop: 28 }}>
      <div className="kt-wrap max-w-[820px]">
        <a href="#/dashboard" className="text-sm font-bold" style={{ color: "var(--accent)" }}>{o.backDashboard}</a>
        <h1 className="mt-4 text-[32px] font-bold md:text-[40px]">{o.title}</h1>
        <p className="mt-2 text-[14px]" style={{ color: "var(--muted)" }}>{o.orderListSub}</p>

        {failed && (
          <div className="mt-6 rounded-[14px] border bg-white p-5" style={{ borderColor: "var(--kt-line)" }}>
            <p className="text-sm font-semibold" style={{ color: "#B3261E" }}>{o.loadFail}</p>
            <button type="button" className="btn btn-secondary mt-3" onClick={() => { setReload((v) => v + 1); }}>{o.admin.refresh}</button>
          </div>
        )}

        {!failed && orders === null && (
          <div className="mt-6 space-y-3">
            <div className="h-28 animate-pulse rounded-[18px] motion-reduce:animate-none" style={{ background: "var(--kt-line)" }} />
            <div className="h-28 animate-pulse rounded-[18px] motion-reduce:animate-none" style={{ background: "var(--kt-line)" }} />
          </div>
        )}

        {!failed && orders !== null && orders.length === 0 && (
          <div className="mt-6 rounded-[22px] border bg-white px-6 py-10 text-center" style={{ borderColor: "var(--kt-line)" }}>
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full" style={{ background: "var(--teal-soft)" }}>
              <IconTicket size={26} stroke={1.6} aria-hidden="true" style={{ color: "var(--kt-deep)" }} />
            </span>
            <p className="mt-4 text-[17px] font-bold">{o.empty}</p>
            <a href="#/courses" className="btn btn-primary mt-5">{o.emptyCta}</a>
          </div>
        )}

        {!failed && orders !== null && orders.length > 0 && (
          <ul className="mt-6 space-y-3">
            {orders.map((order) => (
              <li key={order.id}>
                <a
                  href={`#/orders/${order.code}`}
                  className="group block rounded-[18px] border bg-white p-5 transition-colors hover:border-[var(--accent)]"
                  style={{ borderColor: "var(--kt-line)" }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[12px] font-bold" dir="ltr">{order.code}</span>
                    <OrderStatusBadge status={order.status} />
                  </div>
                  <h2 className="mt-2 text-[19px] font-bold leading-[1.35]">{order.course_title}</h2>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[12px]" style={{ color: "var(--muted)" }}>
                    <span><bdi dir="ltr">{formatOrderDate(order.created_at, lang)}</bdi></span>
                    <span className="font-bold" style={{ color: "var(--accent)" }}>{formatOrderPrice(order.price_cents, lang)}</span>
                  </div>
                  <span className="mt-3 inline-flex items-center gap-1 text-[12px] font-bold" style={{ color: "var(--kt-deep)" }}>
                    {o.viewTicket}
                    <IconChevronRight size={15} stroke={2} aria-hidden="true" className="transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
