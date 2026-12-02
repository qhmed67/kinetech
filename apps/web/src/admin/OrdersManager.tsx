import { useEffect, useMemo, useState } from "react";
import {
  IconBrandWhatsapp,
  IconCopy,
  IconDownload,
  IconPhone,
  IconReceipt2,
  IconRefresh,
  IconSearch,
} from "@tabler/icons-react";
import { useLang } from "../components/lang";
import { OrderStatusBadge } from "../components/OrderStatusBadge";
import {
  formatOrderDate,
  formatOrderPrice,
  formatWhatsapp,
  nextStatuses,
  orderStatusLabel,
  whatsappStatusUrl,
  whatsappUrl,
  type CourseOrder,
  type OrderEvent,
  type OrderStatus,
  ORDER_STATUSES,
} from "../lib/orders";
import { getOrderEventsDb, listAdminOrdersDb, updateOrderStatusApi } from "../lib/db/ordersDb";
import { ordersToCsv } from "../lib/ordersCsv";

type Filter = "all" | OrderStatus;

const SUMMARY: OrderStatus[] = ["new", "contacted", "confirmed", "paid"];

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
    setOrders(null);
    try {
      setOrders(await listAdminOrdersDb());
    } catch {
      setError(a.updateFail);
      setOrders([]);
    }
  };

  useEffect(() => {
    let alive = true;
    listAdminOrdersDb()
      .then((rows) => {
        if (alive) setOrders(rows);
      })
      .catch(() => {
        if (alive) {
          setOrders([]);
          setError(a.updateFail);
        }
      });
    return () => {
      alive = false;
    };
  }, [a.updateFail]);

  useEffect(() => {
    if (!orders) return;
    const fromLink = new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("order")?.toUpperCase() ?? null;
    const fromDashboard = sessionStorage.getItem("kt-admin-order");
    sessionStorage.removeItem("kt-admin-order");
    const requested = fromLink ?? fromDashboard;
    if (!requested) return;
    // Drop the deep-link query so selecting another order later is not
    // overridden when the list reloads.
    if (fromLink) window.history.replaceState(null, "", "#/admin/orders");
    if (orders.some((order) => order.code === requested)) {
      setFilter("all");
      setQuery("");
      setSelectedCode(requested);
    }
  }, [orders]);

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
    if (selectedCode && !visible.some((order) => order.code === selectedCode)) {
      setSelectedCode(null);
    }
  }, [visible, selectedCode]);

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

  const countText = a.orderCount
    .replace("{shown}", String(visible.length))
    .replace("{total}", String(orders?.length ?? 0));

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4" style={{ borderColor: "color-mix(in srgb, var(--kt-deep) 16%, transparent)" }}>
        <div className="min-w-0 border-s-[3px] ps-3" style={{ borderColor: "var(--kt-teal)" }}>
          <p className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: "var(--muted)" }}>KINETECH / ORDERS</p>
          <h1 className="mt-1 text-[26px] font-bold leading-none sm:text-[30px]" style={{ fontFamily: "var(--font-display)", letterSpacing: "-.03em" }}>{a.title}</h1>
          <p className="mt-2 max-w-[64ch] text-[12.5px] leading-6" style={{ color: "var(--muted)" }}>{a.sub}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void load()} disabled={orders === null && !error} className="btn btn-secondary" style={{ borderRadius: 2, minHeight: 38 }}>
            <IconRefresh size={15} stroke={1.9} aria-hidden />
            {a.refresh}
          </button>
          <button type="button" onClick={exportCsv} disabled={visible.length === 0} className="btn btn-secondary" style={{ borderRadius: 2, minHeight: 38 }}>
            <IconDownload size={15} stroke={1.9} aria-hidden />
            {a.exportCsv}
          </button>
        </div>
      </div>

      {error !== "" && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-s-2 p-4 text-sm font-bold" style={{ borderColor: "#B3261E", background: "#FFF4F3", color: "#B3261E", borderRadius: 2 }}>
          <span>{error}</span>
          <button type="button" onClick={() => void load()} className="font-bold underline">{a.refresh}</button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {SUMMARY.map((status) => {
          const active = filter === status;
          return (
            <button
              key={status}
              type="button"
              onClick={() => setFilter(active ? "all" : status)}
              aria-pressed={active}
              className="border bg-white p-3.5 text-start transition-colors hover:bg-[var(--surface)]"
              style={active ? { borderColor: "var(--kt-deep)", boxShadow: "inset 0 -3px 0 var(--kt-teal)", borderRadius: 2 } : { borderColor: "var(--kt-line)", borderRadius: 2 }}
            >
              <span className="block text-[10px] font-bold uppercase tracking-[0.08em]" style={{ color: "var(--muted)" }}>{orderStatusLabel(status, t)}</span>
              <span className="mt-2 block text-[28px] font-bold leading-none" dir="ltr" style={{ fontFamily: "var(--font-display)", fontVariantNumeric: "tabular-nums" }}>
                {orders === null ? "—" : counts[status]}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-2 border bg-white p-3 sm:grid-cols-[minmax(0,1fr)_220px]" style={{ borderColor: "var(--kt-line)", borderRadius: 2 }}>
        <div className="relative">
          <label htmlFor="orders-search" className="sr-only">{a.searchPh}</label>
          <IconSearch size={16} stroke={1.8} aria-hidden className="pointer-events-none absolute inset-y-0 start-3 my-auto" style={{ color: "var(--muted)" }} />
          <input
            id="orders-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={a.searchPh}
            dir="auto"
            className="min-h-10 w-full border bg-white pe-3 ps-9 text-sm outline-none focus:border-[var(--accent)]"
            style={{ borderColor: "var(--kt-line)", borderRadius: 2 }}
          />
        </div>
        <div>
          <label htmlFor="orders-status" className="sr-only">{a.statusFilter}</label>
          <select
            id="orders-status"
            value={filter}
            onChange={(event) => setFilter(event.target.value as Filter)}
            className="min-h-10 w-full border bg-white px-3 text-sm outline-none focus:border-[var(--accent)]"
            style={{ borderColor: "var(--kt-line)", borderRadius: 2 }}
          >
            <option value="all">{a.all}</option>
            {ORDER_STATUSES.map((status) => (
              <option key={status} value={status}>{orderStatusLabel(status, t)}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start">
        <section
          className="min-w-0 overflow-hidden border"
          style={{ background: "#fff", borderColor: "var(--kt-line)", borderRadius: 2, boxShadow: "0 1px 2px rgba(26,26,26,.05)" }}
          aria-label={a.title}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 px-4 py-3" style={{ borderColor: "var(--kt-deep)" }}>
            <h2 className="text-[15px] font-bold" style={{ fontFamily: "var(--font-display)" }}>{a.title}</h2>
            <span className="font-mono text-[10px] font-bold" dir="ltr" style={{ color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>{countText}</span>
          </div>

          {orders === null && error === "" ? (
            <div className="grid gap-2 p-4" aria-label="loading">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="h-20 animate-pulse rounded-sm" style={{ background: "var(--surface)" }} />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <p className="p-6 text-sm" style={{ color: "var(--muted)" }}>{a.empty}</p>
          ) : (
            <ul className="lg:max-h-[72vh] lg:overflow-y-auto">
              {visible.map((order) => {
                const active = order.code === selectedCode;
                return (
                  <li key={order.id} className="border-b last:border-b-0" style={{ borderColor: "var(--kt-line)" }}>
                    <button
                      type="button"
                      onClick={() => setSelectedCode(order.code)}
                      aria-pressed={active}
                      className="block w-full px-4 py-3.5 text-start transition-colors hover:bg-[var(--surface)]"
                      style={active ? { background: "#F6F3FA", boxShadow: "inset 3px 0 0 var(--kt-teal)" } : undefined}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span dir="ltr" className="text-sm font-bold" style={{ fontFamily: "var(--font-display)", fontVariantNumeric: "tabular-nums" }}>{order.code}</span>
                        <OrderStatusBadge status={order.status} />
                      </div>
                      <p className="mt-1.5 truncate text-[13.5px] font-bold">{order.customer_name}</p>
                      <p className="mt-0.5 truncate text-[11.5px]" style={{ color: "var(--muted)" }}>{order.course_title}</p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-dashed pt-2 text-[10.5px]" style={{ borderColor: "var(--kt-line)", color: "var(--muted)" }}>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <bdi dir="ltr">{formatWhatsapp(order.whatsapp)}</bdi>
                          <span aria-hidden>·</span>
                          <bdi dir="ltr">{formatOrderDate(order.created_at, lang)}</bdi>
                        </span>
                        <bdi dir="ltr" className="font-bold" style={{ color: "var(--kt-deep)", fontVariantNumeric: "tabular-nums" }}>
                          {formatOrderPrice(order.price_cents, lang)}
                        </bdi>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {selected ? (
          <aside
            className="min-w-0 overflow-hidden border lg:sticky lg:top-4"
            style={{ background: "#fff", borderColor: "var(--kt-line)", borderRadius: 2, boxShadow: "0 1px 2px rgba(26,26,26,.05)" }}
            aria-label={selected.code}
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 p-4" style={{ borderColor: "var(--kt-deep)" }}>
              <div className="min-w-0">
                <p className="text-[9px] font-bold uppercase tracking-[0.16em]" style={{ color: "var(--muted)" }}>{a.orderDetails}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <code dir="ltr" className="text-[16px] font-bold" style={{ fontFamily: "var(--font-mono)" }}>{selected.code}</code>
                  <button
                    type="button"
                    onClick={() => void copyCode()}
                    className="inline-flex h-7 w-7 items-center justify-center border"
                    style={{ borderColor: "var(--kt-line)", borderRadius: 2, color: "var(--muted)" }}
                    aria-label={copied ? t.orders.copied : t.orders.copy}
                  >
                    <IconCopy size={13} stroke={1.9} aria-hidden />
                  </button>
                </div>
              </div>
              <OrderStatusBadge status={selected.status} />
            </div>

            <div className="grid gap-5 p-4">
              <section>
                <h3 className="text-[9px] font-bold uppercase tracking-[0.16em]" style={{ color: "var(--muted)" }}>{a.customer}</h3>
                <p className="mt-2 text-[18px] font-bold leading-tight" style={{ fontFamily: "var(--font-display)" }}>{selected.customer_name}</p>
                <div className="mt-2 grid gap-1.5 text-[12px]">
                  <a href={`tel:${selected.whatsapp}`} className="flex items-center gap-2 font-bold" dir="ltr" style={{ color: "var(--kt-deep)" }}>
                    <IconPhone size={14} stroke={1.9} aria-hidden />
                    {formatWhatsapp(selected.whatsapp)}
                  </a>
                  <p className="break-all text-[11.5px]" style={{ color: "var(--muted)" }}>{selected.email}</p>
                </div>

                <div className="mt-3 grid gap-2">
                  <a
                    href={whatsappStatusUrl(selected, selected.status, t)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-10 items-center justify-center gap-2 px-3 text-[12px] font-bold text-white"
                    style={{ background: "#128C4B", borderRadius: 2 }}
                  >
                    <IconBrandWhatsapp size={16} stroke={1.9} aria-hidden />
                    {a.sendWa}
                  </a>
                  <div className="grid grid-cols-2 gap-2">
                    <a
                      href={whatsappUrl(selected.whatsapp, a.receiptMsg.replace("{name}", selected.customer_name).replace("{code}", selected.code).replace("{course}", selected.course_title))}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-10 items-center justify-center gap-1.5 border px-2 text-[10.5px] font-bold"
                      style={{ borderColor: "var(--kt-line)", color: "var(--kt-deep)", borderRadius: 2 }}
                    >
                      <IconReceipt2 size={14} stroke={1.9} aria-hidden />
                      {a.requestReceipt}
                    </a>
                    <a
                      href={`tel:${selected.whatsapp}`}
                      className="inline-flex min-h-10 items-center justify-center gap-1.5 border px-2 text-[10.5px] font-bold"
                      style={{ borderColor: "var(--kt-line)", color: "var(--kt-deep)", borderRadius: 2 }}
                    >
                      <IconPhone size={14} stroke={1.9} aria-hidden />
                      {a.call}
                    </a>
                  </div>
                </div>
              </section>

              <section className="border-t pt-4" style={{ borderColor: "var(--kt-line)" }}>
                <h3 className="text-[9px] font-bold uppercase tracking-[0.16em]" style={{ color: "var(--muted)" }}>{a.course}</h3>
                <p className="mt-2 text-[14px] font-bold leading-snug">{selected.course_title}</p>
                <dl className="mt-2 grid grid-cols-2 gap-3 text-[11px]">
                  <div>
                    <dt style={{ color: "var(--muted)" }}>{a.price}</dt>
                    <dd className="mt-0.5 text-right font-bold" dir="ltr">{formatOrderPrice(selected.price_cents, lang)}</dd>
                  </div>
                  <div>
                    <dt style={{ color: "var(--muted)" }}>{a.created}</dt>
                    <dd className="mt-0.5 font-bold"><bdi dir="ltr">{formatOrderDate(selected.created_at, lang)}</bdi></dd>
                  </div>
                </dl>
                <p className="mt-3 border-s-2 ps-2.5 text-[10.5px] leading-5" style={{ borderColor: "var(--kt-teal)", color: "var(--muted)" }}>
                  {a.activationNote}
                </p>
              </section>

              {selected.note && (
                <section className="border-t pt-4" style={{ borderColor: "var(--kt-line)" }}>
                  <h3 className="text-[9px] font-bold uppercase tracking-[0.16em]" style={{ color: "var(--muted)" }}>{a.note}</h3>
                  <p className="mt-2 whitespace-pre-wrap border p-3 text-[12px] leading-6" style={{ borderColor: "var(--kt-line)", background: "var(--surface)", borderRadius: 2 }}>
                    {selected.note}
                  </p>
                </section>
              )}

              <section className="border-t pt-4" style={{ borderColor: "var(--kt-line)" }}>
                <h3 className="text-[9px] font-bold uppercase tracking-[0.16em]" style={{ color: "var(--muted)" }}>{a.timeline}</h3>
                {events === null ? (
                  <div className="mt-3 h-16 animate-pulse rounded-sm" style={{ background: "var(--surface)" }} />
                ) : events.length === 0 ? (
                  <p className="mt-2 text-[11.5px]" style={{ color: "var(--muted)" }}>{a.noEvents}</p>
                ) : (
                  <ol className="mt-3 grid gap-3">
                    {events.map((event) => (
                      <li key={event.id} className="relative border-s ps-3" style={{ borderColor: "var(--kt-line)" }}>
                        <span aria-hidden className="absolute -start-[4px] top-1.5 h-1.5 w-1.5" style={{ background: "var(--kt-teal)" }} />
                        <p className="text-[11.5px] font-bold leading-5">
                          {event.from_status ? `${orderStatusLabel(event.from_status, t)} → ${orderStatusLabel(event.to_status, t)}` : orderStatusLabel(event.to_status, t)}
                        </p>
                        <p className="mt-0.5 text-[10px]" style={{ color: "var(--muted)" }}>
                          <bdi dir="ltr">{formatOrderDate(event.at, lang)}</bdi>
                          {event.actor ? ` · ${a.by} ${event.actor === "student" ? t.orders.student : event.actor}` : ""}
                        </p>
                        {event.note && <p className="mt-1 text-[11px] leading-5" style={{ color: "var(--muted)" }}>{event.note}</p>}
                      </li>
                    ))}
                  </ol>
                )}
                {eventsError !== "" && <p role="alert" className="mt-2 text-[11px] font-bold" style={{ color: "#B3261E" }}>{eventsError}</p>}
              </section>

              <section className="border-t pt-4" style={{ borderColor: "var(--kt-line)" }}>
                <h3 className="text-[9px] font-bold uppercase tracking-[0.16em]" style={{ color: "var(--muted)" }}>{a.actions}</h3>
                <label htmlFor="order-note" className="sr-only">{a.transitionNote}</label>
                <textarea
                  id="order-note"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder={a.transitionNotePh}
                  rows={2}
                  className="mt-2 w-full resize-y border bg-white p-2.5 text-[12px] leading-5 outline-none focus:border-[var(--accent)]"
                  style={{ borderColor: "var(--kt-line)", borderRadius: 2 }}
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  {nextStatuses(selected.status).length === 0 ? (
                    <p className="text-[11.5px]" style={{ color: "var(--muted)" }}>{a.noActions}</p>
                  ) : (
                    nextStatuses(selected.status).map((status) => {
                      const danger = status === "cancelled";
                      return (
                        <button
                          key={status}
                          type="button"
                          onClick={() => void update(status)}
                          disabled={busy !== null}
                          className="inline-flex min-h-[38px] items-center justify-center border px-3 text-[11px] font-bold transition-opacity disabled:opacity-50"
                          style={danger
                            ? { borderColor: "#B3261E", color: "#B3261E", background: "#fff", borderRadius: 2 }
                            : { borderColor: "var(--kt-deep)", color: "var(--bg)", background: "var(--kt-deep)", borderRadius: 2 }}
                        >
                          {busy === status ? a.updating : orderStatusLabel(status, t)}
                        </button>
                      );
                    })
                  )}
                </div>
                {telegramWarn && (
                  <p role="status" className="mt-3 border-s-2 p-3 text-[11.5px] font-bold" style={{ background: "#FFF8E6", color: "#9A6B00", borderColor: "#9A6B00", borderRadius: 2 }}>
                    {a.telegramFail}
                  </p>
                )}
                {actionError !== "" && (
                  <p role="alert" className="mt-3 border-s-2 p-3 text-[11.5px] font-bold" style={{ background: "#FFF4F3", color: "#B3261E", borderColor: "#B3261E", borderRadius: 2 }}>
                    {actionError}
                  </p>
                )}
              </section>
            </div>
          </aside>
        ) : (
          <div className="grid min-h-[260px] place-items-center border bg-white p-6 text-center" style={{ borderColor: "var(--kt-line)", borderRadius: 2 }}>
            <div>
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-full" style={{ background: "var(--surface)", color: "var(--accent)" }}>
                <IconReceipt2 size={24} stroke={1.7} aria-hidden />
              </span>
              <p className="mt-3 max-w-[30ch] text-sm font-bold" style={{ fontFamily: "var(--font-display)" }}>{a.select}</p>
            </div>
          </div>
        )}
      </div>

      <div className="border bg-white p-4" style={{ borderColor: "var(--kt-line)", borderRadius: 2 }}>
        <h2 className="text-sm font-bold" style={{ fontFamily: "var(--font-display)" }}>{a.bot}</h2>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>{a.botHint}</p>
      </div>
    </div>
  );
}
