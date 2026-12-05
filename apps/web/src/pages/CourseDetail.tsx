import { useEffect, useRef, useState } from "react";
import { getCourse, useContent } from "../store";
import { SafeImg } from "../components/SafeImg";
import { useLang } from "../components/lang";
import { getUser } from "../auth";
import { isSupabaseConfigured } from "../lib/db/env";
import { useAccessGate } from "../hooks/useAccessGate";

type Seats = { taken: number; cap: number | null };

/** Seats already granted on this course, so the hero can hide a CTA the
    server would reject anyway. Failure leaves the seats unknown (null). */
function useSeats(slug: string): Seats | null {
  const [seats, setSeats] = useState<Seats | null>(null);
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let alive = true;
    void import("../lib/db/coursesDb")
      .then((m) => m.getCourseSeats(slug))
      .then((s) => { if (alive) setSeats(s); })
      .catch(() => { if (alive) setSeats(null); });
    return () => { alive = false; };
  }, [slug]);
  return seats;
}

type Booking = { code: string; live: boolean };

/** The student's own booking for this course: live (blocks a new one) or
    cancelled (only a comfort note on the CTA). Null until it is known. */
function useBooking(slug: string): Booking | null {
  const [booking, setBooking] = useState<Booking | null>(null);
  const [uid, setUid] = useState(() => getUser()?.email ?? null);
  useEffect(() => {
    const onUser = () => setUid(getUser()?.email ?? null);
    window.addEventListener("kt-user", onUser);
    return () => window.removeEventListener("kt-user", onUser);
  }, []);
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let alive = true;
    void import("../lib/db/ordersDb")
      .then((m) => m.myOrdersForCourseDb(slug))
      .then((rows) => {
        if (!alive) return;
        const live = rows.find((r) => r.status !== "cancelled") ?? null;
        const pick = live ?? rows[0] ?? null;
        setBooking(pick ? { code: pick.code, live: Boolean(live) } : null);
      })
      .catch(() => { if (alive) setBooking(null); });
    return () => { alive = false; };
  }, [slug, uid]);
  return booking;
}

function FactIcon({ path }: { path: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--kt-teal)"
      strokeWidth="2"
      aria-hidden="true"
      className="h-5 w-5 flex-none"
    >
      <path d={path} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CourseDetail({ slug }: { slug: string }) {
  const { lang, t } = useLang();
  const d = t.detail;
  useContent();
  const course = getCourse(lang, slug);
  const price = course?.price ?? d.contactPricing;
  const seats = useSeats(slug);
  // Enrolment is server-owned: the grants sync writes it to the local user,
  // and the CTA stays dead until the admin revokes the course.
  const enrolled = getUser()?.enrolled.includes(slug) ?? false;
  // A full course is equally unbookable; only pass when seats are known to be
  // left, so an offline probe never opens a booking the server will refuse.
  const full = seats !== null && seats.cap !== null && seats.taken >= seats.cap;
  const booking = useBooking(slug);
  // A request already in flight is as final as a granted seat: the server
  // answers a second one with 409, so the CTA shows the ticket instead.
  const requested = booking?.live === true;
  // The local mirror is written by this browser and can lag behind a grant or
  // arrive on a device that never saw one, so the CTA follows the server.
  // Until it answers the button is disabled — the window where a fast click
  // used to book a course the student already owned.
  const access = useAccessGate(slug);
  const held = access.state.kind === "enrolled";
  const waiting = access.state.kind === "unknown" && !enrolled && !requested && !full;
  const closed = enrolled || held || requested || full || waiting;
  const closedLabel = enrolled || held ? d.enrolledBtn : requested ? d.requestedBtn : waiting ? d.checkingBtn : d.fullBtn;
  const topRef = useRef<HTMLDivElement>(null);
  const [past, setPast] = useState(false);

  useEffect(() => {
    const el = topRef.current;
    if (!el || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(([e]) => setPast(!e.isIntersecting), {
      threshold: 0,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  if (!course) return null;

  const facts = [
    {
      label: d.duration,
      value: course.duration,
      icon: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
    },
    {
      label: d.lessons,
      value: course.lessons,
      icon: "M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 5.5v15",
    },
    {
      label: d.scheduleL,
      value: course.schedule,
      icon: "M8 3v4M16 3v4M4 9h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z",
    },
  ];

  return (
    <main id="content" className="section" style={{ paddingTop: 16 }}>
      <div className="kt-wrap">
        <a
          href="#/courses"
          className="text-sm font-bold"
          style={{ color: "var(--accent)" }}
        >
          {d.back}
        </a>

        <div
          ref={topRef}
          className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center lg:gap-10"
        >
          <div
            className="relative overflow-hidden rounded-[28px] border bg-white p-2"
            style={{ borderColor: "var(--kt-line)" }}
          >
            <SafeImg
              src={course.photoDetail || course.photoCard}
              alt={course.name}
              className="max-h-[460px] w-full rounded-[22px] object-contain"
              style={{ background: "var(--surface)" }}
            />
            {course.bac && (
              <span
                className="absolute start-5 top-5 rounded-full px-3.5 py-1.5 text-xs font-bold backdrop-blur"
                style={{
                  background: "color-mix(in srgb, white 92%, transparent)",
                  color: "var(--kt-deep)",
                  fontFamily: "var(--font-display)",
                }}
              >
                {t.catalog.catBac}
              </span>
            )}
          </div>

          <div className="min-w-0">
            <p
              className="text-[11px] font-bold uppercase tracking-[0.14em]"
              style={{ color: "var(--accent)", fontFamily: "var(--font-display)" }}
            >
              {d.level} · {course.level}
            </p>
            <h1
              className="mt-2 text-[32px] font-bold leading-[1.12] md:text-[44px]"
              style={{ fontFamily: "var(--font-display)", letterSpacing: "-0.02em" }}
            >
              {course.name}
            </h1>
            <p className="mt-3 max-w-[52ch] text-[15px] leading-relaxed" style={{ color: "var(--muted)" }}>
              {course.quote}
            </p>

            <div
              className="mt-7 flex flex-wrap items-end justify-between gap-5 border-t pt-6"
              style={{ borderColor: "var(--kt-line)" }}
            >
              <div>
                <p
                  className="text-[11px] font-bold uppercase tracking-[0.12em]"
                  style={{ color: "var(--muted)", fontFamily: "var(--font-display)" }}
                >
                  {d.priceL}
                </p>
                <p
                  className="mt-1 text-4xl font-bold leading-[1.35]"
                  dir={lang === "ar" ? "rtl" : "ltr"}
                  style={{
                    color: "var(--accent)",
                    fontFamily: "var(--font-display)",
                    letterSpacing: "-0.02em",
                  }}
                >
                  {price}
                </p>
              </div>
              {requested ? (
                <span className="grid gap-2">
                  <a
                    href={`#/orders/${booking?.code}`}
                    data-ticket
                    className="btn btn-primary w-full sm:w-auto"
                    style={{ padding: "14px 40px", fontSize: 16 }}
                  >
                    {d.requestedBtn}
                  </a>
                  <a
                    href={`#/orders/${booking?.code}`}
                    className="text-[12.5px] font-bold underline decoration-dashed underline-offset-4"
                    style={{ color: "var(--muted)" }}
                  >
                    {t.orders.revoke}
                  </a>
                </span>
              ) : enrolled || held ? (
                <a
                  href={`#/courses/${course.slug}/watch`}
                  className="btn btn-primary w-full sm:w-auto"
                  style={{ padding: "14px 40px", fontSize: 16 }}
                >
                  {d.enrolledBtn}
                </a>
              ) : closed ? (
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  className="btn btn-primary w-full cursor-not-allowed opacity-60 sm:w-auto"
                  style={{ padding: "14px 40px", fontSize: 16 }}
                >
                  {closedLabel}
                </button>
              ) : (
                <a
                  href={`#/checkout/${course.slug}`}
                  className="btn btn-primary w-full sm:w-auto"
                  style={{ padding: "14px 40px", fontSize: 16 }}
                >
                  {t.orders.checkoutTitle}
                </a>
              )}
            </div>
          </div>
        </div>

        <dl
          className="mt-6 grid gap-px overflow-hidden rounded-[24px] border sm:grid-cols-2 lg:grid-cols-3"
          style={{ borderColor: "var(--kt-line)", background: "var(--kt-line)" }}
        >
          {facts.map((f) => (
            <div key={f.label} className="flex items-center gap-3 bg-white p-4 sm:p-5">
              <span
                className="grid h-9 w-9 flex-none place-items-center rounded-full"
                style={{ background: "var(--teal-soft)" }}
              >
                <FactIcon path={f.icon} />
              </span>
              <span className="min-w-0">
                <dt className="text-xs" style={{ color: "var(--muted)" }}>
                  {f.label}
                </dt>
                <dd
                  className="mt-0.5 truncate font-bold"
                  dir="auto"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {f.value}
                </dd>
              </span>
            </div>
          ))}
        </dl>

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,0.7fr)] lg:items-start">
          <section
            className="rounded-[24px] border bg-white p-5 sm:p-7"
            style={{ borderColor: "var(--kt-line)" }}
          >
            <h2 className="text-[24px] font-bold" style={{ fontFamily: "var(--font-display)" }}>
              {d.curriculum}
            </h2>
            <ol className="mt-4">
              {course.modules.map((m, i) => (
                <li
                  key={m.t}
                  className="flex gap-4 border-b py-4 last:border-0 last:pb-0"
                  style={{ borderColor: "var(--kt-line)" }}
                >
                  <span
                    aria-hidden="true"
                    className="grid h-8 w-8 flex-none place-items-center rounded-full text-[11px] font-bold"
                    dir="ltr"
                    style={{
                      background: "var(--surface)",
                      color: "var(--accent)",
                      fontFamily: "var(--font-display)",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-bold" style={{ fontFamily: "var(--font-display)" }}>
                      {m.t}
                    </h3>
                    <p className="mt-1 text-[14px] leading-relaxed" style={{ color: "var(--muted)" }}>
                      {m.d}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <div className="grid gap-6">
            <section
              className="rounded-[24px] border bg-white p-6"
              style={{ borderColor: "var(--kt-line)" }}
            >
              <p
                className="text-[11px] font-bold uppercase tracking-[0.14em]"
                style={{ color: "var(--muted)", fontFamily: "var(--font-display)" }}
              >
                {d.instructor}
              </p>
              <div className="mt-4 flex items-center gap-3">
                {course.instructor.photo ? (
                  <SafeImg
                    src={course.instructor.photo}
                    alt={course.instructor.name}
                    className="h-14 w-14 flex-none rounded-full object-cover"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="grid h-14 w-14 flex-none place-items-center rounded-full text-lg font-bold"
                    style={{
                      background: "var(--kt-deep)",
                      color: "#fff",
                      fontFamily: "var(--font-display)",
                    }}
                  >
                    {course.instructor.name.replace(/^(ENG\/|م\/)\s*/, "").trim().charAt(0)}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="font-bold" style={{ fontFamily: "var(--font-display)" }}>
                    {course.instructor.name}
                  </p>
                  <p className="text-sm" style={{ color: "var(--muted)" }}>
                    {course.instructor.spec}
                  </p>
                </div>
              </div>
              {course.instructor.bio && (
                <p className="mt-4 text-[14px] leading-relaxed" style={{ color: "var(--muted)" }}>
                  {course.instructor.bio}
                </p>
              )}
            </section>

            {course.outcomes.length > 0 && (
              <section
                className="rounded-[24px] border bg-white p-6"
                style={{ borderColor: "var(--kt-line)" }}
              >
                <h2 className="text-[20px] font-bold" style={{ fontFamily: "var(--font-display)" }}>
                  {d.outcomesT}
                </h2>
                <ul className="mt-4 grid gap-2.5">
                  {course.outcomes.map((o) => (
                    <li key={o} className="flex items-start gap-2.5 text-[14px] leading-relaxed">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="var(--kt-teal)"
                        strokeWidth="3"
                        aria-hidden="true"
                        className="mt-0.5 h-4 w-4 flex-none"
                      >
                        <path d="M4 12.5 9.5 18 20 6.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      {o}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      </div>

      {/* slim sticky enroll — only after scrolling past the top */}
      <div
        aria-hidden={!past}
        className={`fixed inset-x-0 bottom-0 z-30 border-t bg-white/95 backdrop-blur transition-transform duration-300 ${
          past ? "" : "translate-y-full"
        }`}
        style={{ borderColor: "var(--kt-line)" }}
      >
        <div className="kt-wrap flex items-center gap-3 py-2.5">
          <p className="min-w-0 flex-1 truncate text-sm">
            <strong style={{ fontFamily: "var(--font-display)" }}>
              {course.name}
            </strong>{" "}
            <span style={{ color: "var(--muted)" }}>·</span>{" "}
            <span
              className="font-bold"
              dir={lang === "ar" ? "rtl" : "ltr"}
              style={{ color: "var(--accent)" }}
            >
              {price}
            </span>
          </p>
          {requested ? (
            <a
              href={`#/orders/${booking?.code}`}
              tabIndex={past ? 0 : -1}
              className="btn btn-primary flex-none"
              style={{ minHeight: 40, padding: "8px 22px", fontSize: 14 }}
            >
              {d.requestedBtn}
            </a>
          ) : enrolled || held ? (
            <a
              href={`#/courses/${course.slug}/watch`}
              tabIndex={past ? 0 : -1}
              className="btn btn-primary flex-none"
              style={{ minHeight: 40, padding: "8px 22px", fontSize: 14 }}
            >
              {d.enrolledBtn}
            </a>
          ) : closed ? (
            <button
              type="button"
              disabled
              aria-disabled="true"
              className="btn btn-primary flex-none cursor-not-allowed opacity-60"
              style={{ minHeight: 40, padding: "8px 22px", fontSize: 14 }}
            >
              {closedLabel}
            </button>
          ) : (
            <a
              href={`#/checkout/${course.slug}`}
              tabIndex={past ? 0 : -1}
              className="btn btn-primary flex-none"
              style={{ minHeight: 40, padding: "8px 22px", fontSize: 14 }}
            >
              {t.orders.checkoutTitle}
            </a>
          )}
        </div>
      </div>
    </main>
  );
}
