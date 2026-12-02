import { useEffect, useState } from "react";
import {
  IconBook2,
  IconClock,
  IconPlus,
  IconReceipt2,
  IconSettings,
  IconVideo,
  IconWorld,
} from "@tabler/icons-react";
import { loadStore, useContent } from "../store";
import { useLang } from "../components/lang";
import { OrderStatusBadge } from "../components/OrderStatusBadge";
import { listAdminOrdersDb } from "../lib/db/ordersDb";
import { formatOrderDate, type CourseOrder } from "../lib/orders";
import { UsersManager } from "./UsersManager";
import { Grading } from "./Grading";
import { AdminShell } from "./AdminShell";
import { CoursesList } from "./CoursesList";
import { CourseForm } from "./CourseForm";
import { ServicesEditor } from "./ServicesEditor";
import { Diagnostics } from "./Diagnostics";
import { Settings } from "./Settings";
import { OrdersManager } from "./OrdersManager";

function Home() {
  const { t, lang } = useLang();
  const a = t.admin;
  useContent();
  const s = loadStore();
  const videos = s.courses.reduce((n, c) => n + c.videos.length, 0);
  const [orders, setOrders] = useState<CourseOrder[] | null>(null);
  const [ordersFailed, setOrdersFailed] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    listAdminOrdersDb()
      .then((rows) => {
        if (alive) {
          setOrders(rows);
          setOrdersFailed(false);
        }
      })
      .catch(() => {
        if (alive) {
          setOrders([]);
          setOrdersFailed(true);
        }
      });
    return () => {
      alive = false;
    };
  }, [reload]);

  const newCount = orders === null ? null : orders.filter((order) => order.status === "new").length;
  const latest = orders === null ? [] : orders.slice(0, 5);
  const stats = [
    { label: a.coursesT, value: s.courses.length, to: "#/admin/courses", Icon: IconBook2 },
    { label: a.videosL, value: videos, to: "#/admin/courses", Icon: IconVideo },
    { label: a.ordersT, value: orders === null ? "—" : orders.length, to: "#/admin/orders", Icon: IconReceipt2 },
    { label: a.newOrders, value: newCount === null ? "—" : newCount, to: "#/admin/orders", Icon: IconClock },
  ];
  const quick = [
    { label: a.addCourse, href: "#/admin/courses/new", Icon: IconPlus },
    { label: a.ordersT, href: "#/admin/orders", Icon: IconReceipt2 },
    { label: a.settingsT, href: "#/admin/settings", Icon: IconSettings },
    { label: a.viewSite, href: "#/", Icon: IconWorld },
  ];

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow" style={{ marginBottom: 8 }}>KineTech</p>
          <h1 className="text-2xl font-bold sm:text-3xl" style={{ fontFamily: "var(--font-display)" }}>{a.dashT}</h1>
          <p className="mt-2 max-w-[64ch] text-sm" style={{ color: "var(--muted)" }}>{a.homeSub}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="#/admin/courses/new" className="btn btn-primary">
            <IconPlus size={17} stroke={2} aria-hidden />
            {a.addCourse}
          </a>
          <a href="#/admin/orders" className="btn btn-secondary">{a.ordersT}</a>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(({ label, value, to, Icon }) => (
          <a
            key={label}
            href={to}
            className="rounded-[20px] border bg-white p-4 transition-colors hover:border-[var(--accent)]"
            style={{ borderColor: "var(--kt-line)" }}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold sm:text-sm" style={{ color: "var(--muted)" }}>{label}</p>
              <Icon size={18} stroke={1.8} aria-hidden />
            </div>
            <p className="mt-2 text-2xl font-bold sm:text-3xl" dir="ltr" style={{ fontFamily: "var(--font-display)", fontVariantNumeric: "tabular-nums" }}>
              {value}
            </p>
          </a>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,.6fr)]">
        <section className="overflow-hidden rounded-[24px] border bg-white" style={{ borderColor: "var(--kt-line)" }}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4" style={{ borderColor: "var(--kt-line)" }}>
            <h2 className="text-lg font-bold" style={{ fontFamily: "var(--font-display)" }}>{a.latestOrders}</h2>
            <a href="#/admin/orders" className="text-sm font-bold" style={{ color: "var(--accent)" }}>{a.ordersT}</a>
          </div>
          {ordersFailed && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4 text-sm" style={{ borderColor: "var(--kt-line)", color: "var(--muted)" }}>
              <span>{t.orders.admin.updateFail}</span>
              <button type="button" onClick={() => setReload((n) => n + 1)} className="font-bold underline">
                {t.orders.admin.refresh}
              </button>
            </div>
          )}
          {orders === null ? (
            <div className="grid gap-2 p-4" aria-label="loading">
              {[0, 1, 2].map((row) => (
                <div key={row} className="h-16 animate-pulse rounded-xl" style={{ background: "var(--surface)" }} />
              ))}
            </div>
          ) : latest.length === 0 ? (
            <div className="grid min-h-[240px] place-items-center p-6 text-center">
              <div>
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-full" style={{ background: "var(--surface)", color: "var(--accent)" }}>
                  <IconReceipt2 size={24} stroke={1.7} aria-hidden />
                </span>
                <p className="mt-3 font-bold" style={{ fontFamily: "var(--font-display)" }}>{a.noOrdersYet}</p>
                <p className="mt-1 max-w-[36ch] text-sm" style={{ color: "var(--muted)" }}>{a.noOrdersHint}</p>
                <a href="#/admin/orders" className="mt-3 inline-flex text-sm font-bold" style={{ color: "var(--accent)" }}>{a.ordersT}</a>
              </div>
            </div>
          ) : (
            <ul>
              {latest.map((order) => (
                <li key={order.id} className="border-b last:border-b-0" style={{ borderColor: "var(--kt-line)" }}>
                  <a href={`#/orders/${order.code}`} className="flex flex-wrap items-center gap-3 p-4 transition-colors hover:bg-[var(--surface)]">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span dir="ltr" className="text-sm font-bold" style={{ fontFamily: "var(--font-display)", fontVariantNumeric: "tabular-nums" }}>{order.code}</span>
                        <OrderStatusBadge status={order.status} />
                      </div>
                      <p className="mt-1 truncate text-sm font-bold">{order.customer_name}</p>
                      <p className="truncate text-xs" style={{ color: "var(--muted)" }}>{order.course_title}</p>
                    </div>
                    <span className="text-xs" style={{ color: "var(--muted)" }}>
                      <bdi dir="ltr">{formatOrderDate(order.created_at, lang)}</bdi>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="h-fit rounded-[24px] border bg-white p-4" style={{ borderColor: "var(--kt-line)" }}>
          <h2 className="text-lg font-bold" style={{ fontFamily: "var(--font-display)" }}>{a.quickT}</h2>
          <div className="mt-2 grid gap-1">
            {quick.map(({ label, href, Icon }) => (
              <a
                key={label}
                href={href}
                className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-bold transition-colors hover:bg-[var(--surface)]"
                style={{ color: "var(--fg)" }}
              >
                <Icon size={18} stroke={1.8} aria-hidden />
                {label}
              </a>
            ))}
          </div>
        </section>
      </div>

      <Diagnostics />
    </div>
  );
}
export function AdminApp({ page }: { page: string }) {
  if (page === "courses") {
    return (
      <AdminShell active="courses">
        <CoursesList />
      </AdminShell>
    );
  }
  if (page === "courses/new") {
    return (
      <AdminShell active="courses">
        <CourseForm />
      </AdminShell>
    );
  }
  const cm = page.match(/^courses\/(.+)$/);
  if (cm) {
    const editSlug = decodeURIComponent(cm[1]);
    return (
      <AdminShell active="courses">
        {/* Keyed by slug: navigating new→edit must not reuse stale form state. */}
        <CourseForm key={editSlug} slug={editSlug} />
      </AdminShell>
    );
  }
  if (page === "orders") {
    return (
      <AdminShell active="orders">
        <OrdersManager />
      </AdminShell>
    );
  }
  if (page === "services") {
    return (
      <AdminShell active="services">
        <ServicesEditor />
      </AdminShell>
    );
  }
  if (page === "users") {
    return (
      <AdminShell active="users">
        <UsersManager />
      </AdminShell>
    );
  }
  if (page === "grading") {
    return (
      <AdminShell active="grading">
        <Grading />
      </AdminShell>
    );
  }
  if (page === "settings") {
    return (
      <AdminShell active="settings">
        <Settings />
      </AdminShell>
    );
  }
  return (
    <AdminShell active="dashboard">
      <Home />
    </AdminShell>
  );
}
