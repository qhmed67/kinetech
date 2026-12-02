import { useEffect, useRef, useState } from "react";
import { getCourse, useContent } from "../store";
import { SafeImg } from "../components/SafeImg";
import { useLang } from "../components/lang";
const WA = "https://wa.me/201042031062";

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
                <p className="mt-2 text-xs leading-relaxed" style={{ color: "var(--muted)" }}>
                  {d.seats}: {course.seats}
                </p>
              </div>
              {course.priceCents && course.priceCents > 0 ? (
                <a
                  href={`#/checkout/${course.slug}`}
                  className="btn btn-primary w-full sm:w-auto"
                  style={{ padding: "14px 40px", fontSize: 16 }}
                >
                  {t.orders.checkoutTitle}
                </a>
              ) : (
                <a
                  href={WA}
                  className="btn btn-primary w-full sm:w-auto"
                  style={{ padding: "14px 40px", fontSize: 16 }}
                >
                  {d.enroll}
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
          <a
            href={WA}
            tabIndex={past ? 0 : -1}
            className="btn btn-primary flex-none"
            style={{ minHeight: 40, padding: "8px 22px", fontSize: 14 }}
          >
            {d.enroll}
          </a>
        </div>
      </div>
    </main>
  );
}
