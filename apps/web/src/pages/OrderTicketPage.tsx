import { useEffect, useState } from "react";
import {
  IconBrandWhatsapp,
  IconCopy,
  IconPrinter,
} from "@tabler/icons-react";
import { useLang } from "../components/lang";
import { OrderTicket } from "../components/OrderTicket";
import type { KtUser } from "../auth";
import { getOrderDb } from "../lib/db/ordersDb";
import {
  instaPayWhatsappUrl,
  supportWhatsappUrl,
  type CourseOrder,
} from "../lib/orders";

export function OrderTicketPage({
  code,
  user,
  ready,
}: {
  code: string;
  user: KtUser | null;
  ready: boolean;
}) {
  const { t } = useLang();
  const o = t.orders;
  const [order, setOrder] = useState<CourseOrder | null | undefined>(undefined);
  const canPay =
    order != null &&
    order.status !== "cancelled" &&
    order.status !== "new" &&
    order.status !== "contacted";
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [copied, setCopied] = useState(false);
  const signInHref = `signin.html?next=${encodeURIComponent(`/#/orders/${code}`)}`;

  useEffect(() => {
    if (ready && !user) window.location.replace(signInHref);
  }, [ready, signInHref, user]);

  useEffect(() => {
    if (!ready || !user) return;
    let alive = true;
    setFailed(false);
    setOrder(undefined);
    void getOrderDb(code)
      .then((row) => { if (alive) setOrder(row); })
      .catch(() => { if (alive) { setFailed(true); setOrder(undefined); } });
    return () => { alive = false; };
  }, [code, ready, user, reload]);

  if (!ready) {
    return (
      <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 28 }}>
        <div className="kt-wrap max-w-[480px]">
          <div className="h-96 animate-pulse rounded-[22px] motion-reduce:animate-none" style={{ background: "var(--kt-line)" }} />
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 28 }}>
        <div className="kt-wrap max-w-[560px]">
          <div className="rounded-[22px] border bg-white p-7 text-center" style={{ borderColor: "var(--kt-line)" }}>
            <h1 className="text-[25px] font-bold">{o.signInFirst}</h1>
            <a className="btn btn-primary mt-5" href={signInHref}>{o.signIn}</a>
          </div>
        </div>
      </main>
    );
  }

  if (failed || order === null) {
    return (
      <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 28 }}>
        <div className="kt-wrap max-w-[560px]">
          <div className="rounded-[22px] border bg-white p-7 text-center" style={{ borderColor: "var(--kt-line)" }}>
            <h1 className="text-[24px] font-bold">{failed ? o.loadFail : o.notFound}</h1>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              {failed && <button type="button" className="btn btn-secondary" onClick={() => setReload((v) => v + 1)}>{o.admin.refresh}</button>}
              <a className="btn btn-primary" href="#/orders">{o.myOrders}</a>
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (order === undefined) {
    return (
      <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 28 }}>
        <div className="kt-wrap max-w-[480px]">
          <div className="h-96 animate-pulse rounded-[22px] motion-reduce:animate-none" style={{ background: "var(--kt-line)" }} />
        </div>
      </main>
    );
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(order.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable; the code stays visible on the ticket */
    }
  };

  return (
    <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 24 }}>
      <div className="kt-wrap max-w-[520px]">
        <div className="flex items-center justify-between gap-3">
          <a href="#/orders" className="text-sm font-bold" style={{ color: "var(--accent)" }}>{o.myOrders}</a>
          <a href={`#/courses/${order.course_slug}`} className="text-sm font-bold" style={{ color: "var(--muted)" }}>{o.backCourse}</a>
        </div>

        <h1 className="sr-only">{o.orderTitle}</h1>
        <div className="mt-4">
          <OrderTicket order={order} />
        </div>

        <div className="mt-5 flex flex-wrap justify-center gap-2.5">
          {canPay && order ? (
            <a className="btn btn-primary" href={instaPayWhatsappUrl(order, t)} target="_blank" rel="noreferrer">
              <IconBrandWhatsapp size={18} stroke={1.8} aria-hidden="true" />
              {o.payWa}
            </a>
          ) : order?.status !== "cancelled" ? (
            <a className="btn btn-primary" href={supportWhatsappUrl("")} target="_blank" rel="noreferrer">
              <IconBrandWhatsapp size={18} stroke={1.8} aria-hidden="true" />
              {o.help}
            </a>
          ) : null}
          <button type="button" className="btn btn-secondary" onClick={() => void copy()}>
            <IconCopy size={17} stroke={1.8} aria-hidden="true" />
            {copied ? o.copied : o.copy}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
            <IconPrinter size={17} stroke={1.8} aria-hidden="true" />
            {o.print}
          </button>
        </div>

        <p className="mt-4 text-center text-[11.5px] leading-relaxed" style={{ color: "var(--muted)" }}>
          {o.pendingNote}{" "}
          <a href={supportWhatsappUrl("")} target="_blank" rel="noreferrer" className="font-bold underline decoration-dashed underline-offset-4" style={{ color: "var(--kt-deep)" }}>
            {o.help}
          </a>
        </p>
      </div>
    </main>
  );
}
