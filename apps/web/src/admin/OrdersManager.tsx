import { useEffect, useMemo, useState } from "react";
import { useLang } from "../components/lang";
import { OrderStatusBadge } from "../components/OrderStatusBadge";
import {
  formatOrderDate,
  formatOrderPrice,
  formatWhatsapp,
  nextStatuses,
  orderStatusLabel,
  whatsappStatusUrl,
  type CourseOrder,
  type OrderEvent,
  type OrderStatus,
  ORDER_STATUSES,
} from "../lib/orders";
import { getOrderEventsDb, listAdminOrdersDb, updateOrderStatusApi } from "../lib/db/ordersDb";
import { ordersToCsv } from "../lib/ordersCsv";

type Filter = "all" | OrderStatus;

function filterOrders(orders: CourseOrder[], filter: Filter, query: string): CourseOrder[] {
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  return orders.filter((order) => {
    if (filter !== "all" && order.status !== filter) return false;
    if (!q) return true;
    return (
      order.code.toLowerCase().includes(q) ||
      order.customer_name.toLowerCase().includes(q) ||
      order.email.toLowerCase().includes(q) ||
      order.course_title.toLowerCase().includes(q) ||
      (digits !== "" && order.whatsapp.includes(digits))
    );
  });
}

export function OrdersManager() {
  const { lang, t } = useLang();
  const a = t.orders.admin;
  const [orders, setOrders] = useState<CourseOrder[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [events, setEvents] = useState<OrderEvent[] | null>(null);
  const [eventsError, setEventsError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<OrderStatus | null>(null);
  const [actionError, setActionError] = useState("");
  const [telegramWarn, setTelegramWarn] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = async () => {
    setError("");
    try {
      setOrders(await listAdminOrdersDb());
    } catch {
      setError(a.updateFail);
    }
  };

  useEffect(() => {
    let alive = true;
    listAdminOrdersDb()
      .then((rows) => {
        if (alive) setOrders(rows);
      })
      .catch(() => {
        if (alive) setError(a.updateFail);
      });
    return () => {
      alive = false;
    };
  }, [a.updateFail]);

  const counts = useMemo(() => {
    const next: Record<Filter, number> = {
      all: 0,
      new: 0,
      contacted: 0,
      confirmed: 0,
      paid: 0,
      completed: 0,
      cancelled: 0,
    };
    for (const order of orders ?? []) {
      next.all += 1;
      next[order.status] += 1;
    }
    return next;
  }, [orders]);

  const visible = useMemo(() => filterOrders(orders ?? [], filter, query), [orders, filter, query]);
  const selected = orders?.find((order) => order.code === selectedCode) ?? null;
  const selectedId = selected?.id ?? null;

  useEffect(() => {
    if (!orders) return;
    if (visible.length === 0) {
      setSelectedCode(null);
      return;
    }
    if (!visible.some((order) => order.code === selectedCode)) {
      setSelectedCode(visible[0].code);
    }
  }, [orders, visible, selectedCode]);

  useEffect(() => {
    setNote("");
    setActionError("");
    setTelegramWarn(false);
    setCopied(false);
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setEvents(null);
      setEventsError("");
      return;
    }
    let alive = true;
    setEvents(null);
    setEventsError("");
    getOrderEventsDb(selectedId)
      .then((rows) => {
        if (alive) setEvents(rows);
      })
      .catch(() => {
        if (alive) setEventsError(a.updateFail);
      });
    return () => {
      alive = false;
    };
  }, [selectedId, a.updateFail]);

  const update = async (status: OrderStatus) => {
    if (!selected || busy) return;
    setBusy(status);
    setActionError("");
    setTelegramWarn(false);
    try {
      const result = await updateOrderStatusApi({ code: selected.code, status, note });
      if (!result.ok) {
        setActionError(result.reason === "invalid_transition" ? a.invalidTransition : a.updateFail);
        return;
      }
      if (!result.applied) {
        // Another staff member reached the same status first. The server
        // state is already what we wanted, so do not report a failure.
        setOrders((current) =>
          current ? current.map((order) => (order.code === selected.code ? { ...order, status: result.status } : order)) : current,
        );
        setNote("");
        return;
      }
      setOrders((current) =>
        current ? current.map((order) => (order.code === selected.code ? { ...order, status: result.status } : order)) : current,
      );
      setNote("");
      if (!result.telegram) setTelegramWarn(true);
      try {
        setEvents(await getOrderEventsDb(selected.id));
      } catch {
        // The transition already landed; only the timeline refresh failed.
        setEventsError(a.updateFail);
      }
    } catch {
      setActionError(a.updateFail);
    } finally {
      setBusy(null);
    }
  };

  const exportCsv = () => {
    if (visible.length === 0) return;
    const blob = new Blob([ordersToCsv(visible, t)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "kinetech-orders-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const copyCode = async () => {
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(selected.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const chip = (value: Filter, label: string) => (
    <button
      key={value}
      type="button"
      onClick={() => setFilter(value)}
      aria-pressed={filter === value}
      className="inline-flex items-center gap-1.5 border px-3 py-2 text-[11px] font-bold transition-colors"
      style={
        filter === value
          ? { background: "var(--kt-deep)", borderColor: "var(--kt-deep)", color: "var(--bg)" }
          : { background: "#fff", borderColor: "var(--kt-line)", color: "var(--muted)" }
      }
    >
      {label}
      <span dir="ltr" className="tabular-nums" style={{ opacity: 0.7 }}>
        {counts[value]}
      </span>
    </button>
  );

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4" style={{ borderColor: "color-mix(in srgb, var(--kt-deep) 16%, transparent)" }}>
        <div className="min-w-0 border-s-[3px] ps-3" style={{ borderColor: "var(--kt-teal)" }}>
          <p className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: "var(--muted)" }}>KINETECH / ORDERS</p>
          <h1 className="mt-1 text-[28px] font-bold leading-none" style={{ fontFamily: "var(--font-display)", letterSpacing: "-.03em" }}>{a.title}</h1>
          <p className="mt-2 max-w-[64ch] text-[12.5px] leading-6" style={{ color: "var(--muted)" }}>{a.sub}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void load()} disabled={orders === null && !error} className="btn btn-secondary" style={{ borderRadius: 2, minHeight: 40 }}>
            {a.refresh}
          </button>
          <button type="button" onClick={exportCsv} disabled={visible.length === 0} className="btn btn-primary" style={{ borderRadius: 2, minHeight: 40 }}>
            {a.exportCsv}
          </button>
        </div>
      </div>

      <div className="grid gap-3 border bg-white p-3 sm:p-4" style={{ borderColor: "var(--kt-line)", borderRadius: 2 }}>
        <label htmlFor="orders-search" className="sr-only">{a.searchPh}</label>
        <input
          id="orders-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={a.searchPh}
          dir="auto"
          className="min-h-11 w-full border bg-white px-4 text-sm outline-none focus:border-[var(--accent)]"
          style={{ borderColor: "var(--kt-line)", borderRadius: 2 }}
        />
        <div className="flex flex-wrap gap-2" role="group" aria-label={a.title}>
          {chip("all", a.all)}
          {ORDER_STATUSES.map((status) => chip(status, orderStatusLabel(status, t)))}
        </div>
      </div>

      {error !== "" && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-s-2 p-4 text-sm font-bold" style={{ borderColor: "#B3261E", background: "#FFF4F3", color: "#B3261E", borderRadius: 2 }}>
          <span>{error}</span>
          <button type="button" onClick={() => void load()} className="font-bold underline">{a.refresh}</button>
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start">
        <section className="min-w-0 overflow-hidden border bg-white" style={{ borderColor: "var(--kt-line)", borderRadius: 2 }} aria-label={a.title}>
          {orders === null && error === "" ? (
            <div className="grid gap-2 p-4" aria-label="loading">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="h-20 animate-pulse rounded-xl" style={{ background: "var(--surface)" }} />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <p className="p-6 text-sm" style={{ color: "var(--muted)" }}>{a.empty}</p>
          ) : (
            <ul className="lg:max-h-[70vh] lg:overflow-y-auto">
              {visible.map((order) => {
                const active = order.code === selectedCode;
                return (
                  <li key={order.id} className="border-b last:border-b-0" style={{ borderColor: "var(--kt-line)" }}>
                    <button
                      type="button"
                      onClick={() => setSelectedCode(order.code)}
                      aria-pressed={active}
                      className="block w-full px-4 py-3.5 text-start transition-colors hover:bg-[var(--surface)]"
                      style={active ? { background: "var(--surface)", boxShadow: "inset 2px 0 0 var(--kt-teal)" } : undefined}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span dir="ltr" className="text-sm font-bold" style={{ fontFamily: "var(--font-display)", fontVariantNumeric: "tabular-nums" }}>{order.code}</span>
                        <OrderStatusBadge status={order.status} />
                      </div>
                      <p className="mt-1 truncate text-sm font-bold">{order.customer_name}</p>
                      <p className="mt-0.5 truncate text-xs" style={{ color: "var(--muted)" }}>{order.course_title}</p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: "var(--muted)" }}>
                        <span dir="ltr">{formatWhatsapp(order.whatsapp)}</span>
                        <span><bdi dir="ltr">{formatOrderDate(order.created_at, lang)}</bdi></span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside className="min-w-0 self-start border bg-white p-4 sm:p-5 lg:sticky lg:top-5" style={{ borderColor: "var(--kt-line)", borderRadius: 2 }} aria-live="polite">
          {!selected ? (
            <p className="text-sm" style={{ color: "var(--muted)" }}>{a.select}</p>
          ) : (
            <div className="grid gap-5">
              <div>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p dir="ltr" className="text-lg font-bold" style={{ fontFamily: "var(--font-display)", fontVariantNumeric: "tabular-nums" }}>{selected.code}</p>
                    <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}><bdi dir="ltr">{formatOrderDate(selected.created_at, lang)}</bdi></p>
                  </div>
                  <OrderStatusBadge status={selected.status} />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => void copyCode()} className="border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: "var(--kt-line)", color: "var(--accent)", borderRadius: 2 }}>
                    {copied ? t.orders.copied : t.orders.copy}
                  </button>
                  <a href={"#/orders/" + selected.code} className="border px-3 py-1.5 text-[11px] font-bold" style={{ borderColor: "var(--kt-line)", color: "var(--accent)", borderRadius: 2 }}>
                    {a.viewTicket}
                  </a>
                </div>
              </div>

              <div>
                <h2 className="text-lg font-bold" style={{ fontFamily: "var(--font-display)" }}>{selected.course_title}</h2>
                <p className="mt-1 text-sm font-bold" dir="ltr">{formatOrderPrice(selected.price_cents, lang)}</p>
              </div>

              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt style={{ color: "var(--muted)" }}>{a.customer}</dt>
                <dd className="min-w-0 break-words font-bold">{selected.customer_name}</dd>
                <dt style={{ color: "var(--muted)" }}>{t.orders.whatsapp}</dt>
                <dd className="min-w-0">
                  <a href={"https://wa.me/" + selected.whatsapp} target="_blank" rel="noreferrer" dir="ltr" className="font-bold" style={{ color: "var(--accent)" }}>
                    {formatWhatsapp(selected.whatsapp)}
                  </a>
                </dd>
                <dt style={{ color: "var(--muted)" }}>{t.orders.emailL}</dt>
                <dd className="min-w-0 break-all">{selected.email}</dd>
                <dt style={{ color: "var(--muted)" }}>{a.created}</dt>
                <dd><bdi dir="ltr">{formatOrderDate(selected.created_at, lang)}</bdi></dd>
              </dl>

              {selected.note && (
                <div className="border-s-2 p-3" style={{ background: "var(--surface)", borderColor: "var(--kt-teal)", borderRadius: 2 }}>
                  <p className="text-xs font-bold uppercase tracking-[0.08em]" style={{ color: "var(--muted)", fontFamily: "var(--font-display)" }}>{a.note}</p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm">{selected.note}</p>
                </div>
              )}

              <div className="flex flex-wrap gap-3 text-sm font-bold">
                <a href={"https://wa.me/" + selected.whatsapp} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>{a.contact}</a>
                <a href={whatsappStatusUrl(selected, selected.status, t)} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>{a.sendWa}</a>
              </div>

              <div>
                <h3 className="text-sm font-bold" style={{ fontFamily: "var(--font-display)" }}>{a.timeline}</h3>
                {events === null && eventsError === "" ? (
                  <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>…</p>
                ) : eventsError !== "" ? (
                  <p role="alert" className="mt-2 text-sm font-bold" style={{ color: "#B3261E" }}>{eventsError}</p>
                ) : events && events.length === 0 ? (
                  <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>{a.noEvents}</p>
                ) : (
                  <ol className="mt-3 grid gap-3">
                    {(events ?? []).map((event) => (
                      <li key={event.id} className="border-s-2 ps-3" style={{ borderColor: "var(--kt-line)" }}>
                        <p className="text-sm font-bold">
                          {event.from_status ? orderStatusLabel(event.from_status, t) + " ← " : ""}
                          {orderStatusLabel(event.to_status, t)}
                        </p>
                        <p className="mt-0.5 text-xs" style={{ color: "var(--muted)" }}>
                          {event.actor} · <bdi dir="ltr">{formatOrderDate(event.at, lang)}</bdi>
                        </p>
                        {event.note && <p className="mt-1 whitespace-pre-wrap break-words text-sm">{event.note}</p>}
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              <div className="border-t pt-4" style={{ borderColor: "var(--kt-line)" }}>
                <label htmlFor="order-transition-note" className="text-sm font-bold" style={{ fontFamily: "var(--font-display)" }}>{a.transitionNote}</label>
                <textarea
                  id="order-transition-note"
                  rows={2}
                  maxLength={500}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder={a.transitionNotePh}
                  className="mt-2 w-full resize-y border bg-white p-3 text-sm outline-none focus:border-[var(--accent)]"
                  style={{ borderColor: "var(--kt-line)" }}
                />
                <div className="mt-3">
                  <p className="text-sm font-bold" style={{ fontFamily: "var(--font-display)" }}>{a.actions}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {nextStatuses(selected.status).length === 0 ? (
                      <p className="text-sm" style={{ color: "var(--muted)" }}>{a.noActions}</p>
                    ) : (
                      nextStatuses(selected.status).map((status) => {
                        const danger = status === "cancelled";
                        const secondary = status === "contacted";
                        return (
                          <button
                            key={status}
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void update(status)}
                            className={danger ? "btn" : secondary ? "btn btn-secondary" : "btn btn-primary"}
                            style={danger ? { background: "#B3261E", borderColor: "#B3261E", color: "#fff", borderRadius: 2, minHeight: 38 } : { borderRadius: 2, minHeight: 38 }}
                          >
                            {busy === status ? "…" : orderStatusLabel(status, t)}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
                {telegramWarn && (
                  <p role="status" className="mt-3 border-s-2 p-3 text-sm font-bold" style={{ background: "#FFF8E6", color: "#9A6B00", borderColor: "#9A6B00", borderRadius: 2 }}>
                    {a.telegramFail}
                  </p>
                )}
                {actionError !== "" && (
                  <p role="alert" className="mt-3 border-s-2 p-3 text-sm font-bold" style={{ background: "#FFF4F3", color: "#B3261E", borderColor: "#B3261E", borderRadius: 2 }}>
                    {actionError}
                  </p>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      <div className="border bg-white p-4" style={{ borderColor: "var(--kt-line)", borderRadius: 2 }}>
        <h2 className="text-sm font-bold" style={{ fontFamily: "var(--font-display)" }}>{a.bot}</h2>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>{a.botHint}</p>
      </div>
    </div>
  );
}
