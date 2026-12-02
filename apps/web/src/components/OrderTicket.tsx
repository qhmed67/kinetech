import type { CSSProperties } from "react";
import { useLang } from "./lang";
import { OrderStatusBadge } from "./OrderStatusBadge";
import {
  formatOrderDate,
  formatOrderPrice,
  formatWhatsapp,
  orderStatusLabel,
  type CourseOrder,
} from "../lib/orders";

function Notch({ side }: { side: "start" | "end" }) {
  return <span className={`order-ticket-notch order-ticket-notch-${side}`} aria-hidden="true" />;
}

export function OrderTicket({ order }: { order: CourseOrder }) {
  const { lang, t } = useLang();
  const o = t.orders;
  const label = "text-[10px] font-bold";
  const value = "mt-1 text-[13px] font-bold";

  return (
    <article
      className="order-ticket mx-auto w-full max-w-[440px] overflow-visible"
      style={{ "--ticket-notch": "var(--surface)" } as CSSProperties}
      aria-label={`${o.ticketLabel} ${order.code}`}
    >
      <header
        className="relative overflow-hidden rounded-t-[22px] px-6 pb-5 pt-5"
        style={{ background: "var(--kt-deep)", color: "var(--bg)" }}
      >
        <div className="absolute inset-x-0 top-0 h-1" style={{ background: "var(--kt-teal)" }} />
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold" style={{ color: "var(--kt-teal)" }}>
              {o.ticketLabel}
            </p>
            <p className="mt-1 text-[19px] font-bold leading-none" style={{ fontFamily: "var(--font-display)" }}>
              <span>KINE</span>
              <span style={{ color: "var(--kt-teal)" }}>TECH</span>
            </p>
          </div>
          <div className="text-end">
            <p className="text-[10px]" style={{ color: "color-mix(in srgb, var(--bg) 68%, transparent)" }}>
              {o.orderCode}
            </p>
            <p className="mt-1 font-mono text-[13px] font-bold" dir="ltr" style={{ fontFamily: "var(--font-mono)" }}>
              {order.code}
            </p>
          </div>
        </div>
        <h1 className="mt-5 text-[25px] font-bold leading-[1.25]" style={{ color: "var(--bg)" }}>
          {order.course_title}
        </h1>
      </header>

      <div className="px-6 pb-4 pt-5" style={{ background: "var(--bg)" }}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className={label} style={{ color: "var(--muted)" }}>{o.priceL}</p>
            <p className="mt-1 text-[24px] font-bold leading-[1.3]" style={{ color: "var(--accent)", fontFamily: "var(--font-display)" }}>
              {formatOrderPrice(order.price_cents, lang)}
            </p>
          </div>
          <div className="pt-1">
            <OrderStatusBadge status={order.status} stamp />
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4 border-t pt-4" style={{ borderColor: "var(--kt-line)" }}>
          <div className="min-w-0">
            <p className={label} style={{ color: "var(--muted)" }}>{o.student}</p>
            <p className={`${value} break-words`}>{order.customer_name}</p>
          </div>
          <div className="min-w-0">
            <p className={label} style={{ color: "var(--muted)" }}>{o.whatsapp}</p>
            <p className={`${value} font-mono`} dir="ltr">{formatWhatsapp(order.whatsapp)}</p>
          </div>
        </div>

        <div className="mt-5 rounded-[12px] p-3.5" style={{ background: "var(--teal-soft)" }}>
          <p className="text-[10px] font-bold" style={{ color: "var(--kt-deep)" }}>{o.nextStep}</p>
          <p className="mt-1 text-[12.5px] font-semibold leading-relaxed" style={{ color: "var(--kt-deep)" }}>
            {o.next[order.status]}
          </p>
        </div>
        <p className="mt-3 text-[10.5px] leading-relaxed" style={{ color: "var(--muted)" }}>
          {o.pendingNote}
        </p>
      </div>

      <div className="order-ticket-perf">
        <Notch side="start" />
        <Notch side="end" />
      </div>

      <footer
        className="rounded-b-[22px] px-6 py-4"
        style={{ background: "color-mix(in srgb, var(--surface) 48%, white)" }}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className={label} style={{ color: "var(--muted)" }}>{o.orderCode}</p>
            <p className="mt-1 font-mono text-[17px] font-bold tracking-[0.04em]" dir="ltr">
              {order.code}
            </p>
          </div>
          <div className="text-end">
            <p className={label} style={{ color: "var(--muted)" }}>{o.issued}</p>
            <p className="mt-1 text-[12px] font-semibold"><bdi dir="ltr">{formatOrderDate(order.created_at, lang)}</bdi></p>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3 border-t pt-3" style={{ borderColor: "var(--kt-line)" }}>
          <span className="text-[10px] font-bold" style={{ color: "var(--muted)" }}>KineTech Academy</span>
          <span className={label} style={{ color: "var(--muted)" }}>{o.statusL}: {orderStatusLabel(order.status, t)}</span>
        </div>
      </footer>
    </article>
  );
}
