import { useState } from "react";
import {
  IconArrowUpRight,
  IconBrandWhatsapp,
  IconCheck,
  IconCopy,
} from "@tabler/icons-react";
import { useLang } from "./lang";
import { OrderStatusBadge } from "./OrderStatusBadge";
import {
  INSTAPAY,
  formatOrderDate,
  formatOrderPrice,
  formatWhatsapp,
  instaPayWhatsappUrl,
  type CourseOrder,
} from "../lib/orders";

export function OrderTicket({ order }: { order: CourseOrder }) {
  const { lang, t } = useLang();
  const o = t.orders;
  const [copied, setCopied] = useState(false);
  const canPay = order.status !== "cancelled";

  async function copyHandle() {
    try {
      await navigator.clipboard.writeText(INSTAPAY.handle);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="ticket-shadow mx-auto w-full max-w-[420px]">
      <article className="ticket-paper order-ticket px-5 pb-6 pt-6" aria-label={`${o.ticketLabel} ${order.code}`}>
        <header>
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <img
                src="/assets/logo.png"
                alt=""
                width={38}
                height={38}
                className="h-[38px] w-[38px] flex-none rounded-full object-cover"
                style={{ background: "var(--surface)" }}
              />
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
                  KineTech Academy
                </p>
                <p className="mt-0.5 text-[10px] leading-tight" style={{ color: "var(--muted)" }}>
                  {o.ticketLabel}
                </p>
              </div>
            </div>
            <span
              className="flex-none border px-2 py-1 text-[9px] font-bold uppercase tracking-[0.14em]"
              style={{ borderColor: "var(--kt-line)", color: "var(--muted)" }}
            >
              {o.orderCode}
            </span>
          </div>

          <div className="mt-5 flex items-end justify-between gap-4 border-y border-dashed py-3" style={{ borderColor: "color-mix(in srgb, var(--kt-deep) 25%, transparent)" }}>
            <div>
              <p className="font-mono text-[20px] font-bold leading-none tracking-[0.06em]" dir="ltr" style={{ fontFamily: "var(--font-mono)" }}>
                {order.code}
              </p>
              <p className="mt-1 text-[10px]" style={{ color: "var(--muted)" }}>
                {formatOrderDate(order.created_at, lang)}
              </p>
            </div>
            <OrderStatusBadge status={order.status} stamp />
          </div>

          <p className="mt-5 text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: "var(--muted)" }}>
            {o.courseL}
          </p>
          <h1 className="mt-1 text-[24px] font-bold leading-[1.25]" style={{ fontFamily: "var(--font-display)" }}>
            {order.course_title}
          </h1>

          <dl className="mt-5 grid grid-cols-2 gap-4">
            <div className="min-w-0">
              <dt className="text-[10px]" style={{ color: "var(--muted)" }}>{o.student}</dt>
              <dd className="mt-0.5 break-words text-[13px] font-bold">{order.customer_name}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[10px]" style={{ color: "var(--muted)" }}>{o.whatsapp}</dt>
              <dd className="mt-0.5 font-mono text-[12px] font-bold" dir="ltr">{formatWhatsapp(order.whatsapp)}</dd>
            </div>
          </dl>
        </header>

        <div className="my-5 border-t border-dashed" style={{ borderColor: "color-mix(in srgb, var(--kt-deep) 25%, transparent)" }} />

        <section aria-labelledby="ticket-total">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p id="ticket-total" className="text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: "var(--muted)" }}>
                {o.priceL}
              </p>
              <p className="mt-1 text-[30px] font-bold leading-none" style={{ color: "var(--kt-deep)", fontFamily: "var(--font-display)", whiteSpace: "nowrap" }}>
                {formatOrderPrice(order.price_cents, lang)}
              </p>
            </div>
            <span className="border border-dashed px-2 py-1 text-[9px] font-bold" style={{ borderColor: "var(--kt-line)", color: "var(--muted)" }}>
              {o.statusL}: {o.status[order.status]}
            </span>
          </div>
          <p className="mt-3 text-[11px] leading-5" style={{ color: "var(--muted)" }}>
            {o.pendingNote}
          </p>
        </section>

        {canPay && (
          <>
            <div className="my-5 border-t border-dashed" style={{ borderColor: "color-mix(in srgb, var(--kt-deep) 25%, transparent)" }} />

            <section aria-labelledby="ticket-payment">
              <div className="flex items-center justify-between gap-3">
                <h2 id="ticket-payment" className="text-[13px] font-bold" style={{ fontFamily: "var(--font-display)" }}>
                  {o.payT}
                </h2>
                <span className="border border-dashed px-2 py-0.5 text-[9px] font-bold" style={{ borderColor: "var(--kt-line)", color: "var(--muted)" }}>
                  {o.instapay}
                </span>
              </div>

              <div className="ticket-payment mt-3 px-3.5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold" style={{ color: "var(--muted)" }}>{o.instapayHandle}</span>
                  <span className="text-[10px]" style={{ color: "var(--muted)" }}>{INSTAPAY.holder}</span>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <code className="flex-none whitespace-nowrap text-[11px] font-bold leading-5" dir="ltr" style={{ fontFamily: "var(--font-mono)" }}>
                    {INSTAPAY.handle}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyHandle()}
                    className="inline-flex min-h-8 flex-none items-center gap-1 border px-2 text-[10px] font-bold"
                    style={{ borderColor: "var(--kt-line)", color: "var(--kt-deep)" }}
                  >
                    {copied ? <IconCheck size={13} stroke={2} aria-hidden /> : <IconCopy size={13} stroke={2} aria-hidden />}
                    {copied ? o.instapayCopied : o.instapayCopy}
                  </button>
                </div>

                <a
                  href={INSTAPAY.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 flex min-h-10 items-center justify-center gap-2 px-3 text-[11px] font-bold"
                  style={{ background: "var(--kt-deep)", color: "var(--bg)" }}
                >
                  {o.instapayOpen}
                  <IconArrowUpRight size={15} stroke={2} aria-hidden />
                </a>

                <p className="mt-2.5 text-[11px] leading-[1.7]" style={{ color: "var(--muted)" }}>
                  {o.instapayScreenshot}
                </p>
                <p className="mt-1.5 text-[10.5px] leading-5" style={{ color: "var(--muted)" }}>
                  {o.payIfNoContact}
                </p>
                <a
                  href={instaPayWhatsappUrl(order, t)}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex min-h-9 items-center gap-1.5 text-[10.5px] font-bold underline decoration-dashed underline-offset-4"
                  style={{ color: "var(--kt-deep)" }}
                >
                  <IconBrandWhatsapp size={15} stroke={1.9} aria-hidden />
                  {o.payWa}
                </a>
              </div>
            </section>
          </>
        )}

        <div className="my-5 border-t border-dashed" style={{ borderColor: "color-mix(in srgb, var(--kt-deep) 25%, transparent)" }} />

        <div className="ticket-barcode h-7 w-full" aria-hidden="true" />
        <footer className="mt-3 flex items-start justify-between gap-3 text-[9.5px] leading-4" style={{ color: "var(--muted)" }}>
          <p className="max-w-[24ch]">{o.next[order.status]}</p>
          <p className="flex-none text-end">
            <span className="block font-bold">KineTech</span>
            <span className="mt-0.5 block font-mono" dir="ltr">{order.code}</span>
          </p>
        </footer>
      </article>
    </div>
  );
}
