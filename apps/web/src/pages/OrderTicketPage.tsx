import { useEffect, useState } from "react";
import {
  IconBrandWhatsapp,
  IconCopy,
  IconPrinter,
  IconX,
} from "@tabler/icons-react";
import { useLang } from "../components/lang";
import { OrderTicket } from "../components/OrderTicket";
import type { KtUser } from "../auth";
import { cancelOrderApi, getOrderDb } from "../lib/db/ordersDb";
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
  const { lang, t } = useLang();
  const o = t.orders;
  const [order, setOrder] = useState<CourseOrder | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);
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

  // Mirrors the server's CANCELLABLE list: once staff confirmed the seat the
  // button would only ever bounce, so it is not offered.
  const canRevoke = order.status === "new" || order.status === "contacted";
  const revoke = async () => {
    if (revoking) return;
    setRevoking(true);
    setRevokeError(null);
    try {
      const result = await cancelOrderApi(order.code, lang);
      if (result.ok) setOrder(result.order);
      else setRevokeError(lang === "ar" ? result.ar : result.en);
    } catch {
      setRevokeError(o.submitFail);
    } finally {
      setRevoking(false);
    }
  };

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
          {order.status !== "cancelled" ? (
            <a className="btn btn-primary" href={instaPayWhatsappUrl(order, t)} target="_blank" rel="noreferrer">
              <IconBrandWhatsapp size={18} stroke={1.8} aria-hidden="true" />
              {o.payWa}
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
          {canRevoke ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void revoke()}
              disabled={revoking}
              style={{ color: "#A0261C", borderColor: "color-mix(in oklch, #A0261C 35%, transparent)" }}
            >
              <IconX size={17} stroke={1.8} aria-hidden="true" />
              {revoking ? o.revoking : o.revoke}
            </button>
          ) : null}
        </div>

        {canRevoke ? (
          <p className="mt-3 text-center text-[11.5px] leading-relaxed" style={{ color: "var(--muted)" }}>
            {o.revokeHint}
          </p>
        ) : null}
        {revokeError ? (
          <p role="alert" className="mt-3 text-center text-[12px] font-semibold" style={{ color: "#A0261C" }}>
            {revokeError}
          </p>
        ) : null}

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
