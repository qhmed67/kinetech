import {
  IconChartBar,
  IconCheck,
  IconClock,
  IconSearch,
} from "@tabler/icons-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { formatOrderPrice, supportWhatsappUrl } from "../lib/orders";
import { listCourses, useContent } from "../store";
import { useOutsideClick } from "@/hooks/use-outside-click";
import { useLang } from "../components/lang";
import { useOwnedSlugs } from "../hooks/useOwnedSlugs";
import { useTicketSlugs } from "../hooks/useTicketSlugs";
import { AnimImg } from "../components/SafeImg";

/** A card's booking button: the ticket when one exists, a wait while the
    server has not answered yet, and the booking page only when it is free. */
function CardBooking({
  slug,
  owned,
  ticket,
}: {
  slug: string;
  owned: Record<string, string> | null;
  ticket: Record<string, string> | null;
}) {
  const { t } = useLang();
  if (!owned) {
    return (
      <span className="btn btn-primary catpage-book cursor-progress opacity-60" aria-disabled="true">
        {t.detail.checkingBtn}
      </span>
    );
  }
  const held = owned[slug];
  if (held === "enrolled") {
    // The enrolment row keeps no order reference, so the ticket is found by
    // course; without one the course page is still the right destination.
    const code = ticket?.[slug];
    return (
      <a
        href={code ? `#/orders/${code}` : `#/courses/${slug}`}
        className="btn btn-primary catpage-book"
      >
        {code ? t.detail.enrolledTicketBtn : t.detail.enrolledBtn}
      </a>
    );
  }
  if (held) {
    return (
      <a href={`#/orders/${held}`} className="btn btn-primary catpage-book">
        {t.detail.requestedBtn}
      </a>
    );
  }
  return (
    <a href={`#/checkout/${slug}`} className="btn btn-primary catpage-book">
      {t.orders.checkoutTitle}
    </a>
  );
}

export function Courses() {
  const { lang, t } = useLang();
  const c = t.catalog;
  const v = useContent();
  const all = useMemo(() => listCourses(lang), [lang, v]);
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [active, setActive] = useState<number | null>(null);
  // Booking from a card skips the course page, so the card has to know the
  // answer the server would give. One query covers the whole list.
  const owned = useOwnedSlugs(useMemo(() => all.map((course) => course.slug), [all]));
  const tickets = useTicketSlugs(useMemo(() => all.map((course) => course.slug), [all]));
  const modalRef = useRef<HTMLDivElement>(null);
  const uid = useId();

  const filters = [
    { key: "all", label: c.filterAll, count: all.length },
    { key: "bac", label: c.catBac, count: all.filter((course) => course.bac).length },
    { key: "tech", label: c.catProg, count: all.filter((course) => course.cat === "tech").length },
    { key: "other", label: c.catOther, count: all.filter((course) => course.cat === "other").length },
  ];

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all
      .map((course, i) => ({ course, i }))
      .filter(({ course }) => {
        if (filter === "bac" && !course.bac) return false;
        if (filter !== "all" && filter !== "bac" && course.cat !== filter) return false;
        if (
          needle &&
          !(
            course.name +
            " " +
            course.designation +
            " " +
            course.quote +
            " " +
            course.instructor.name
          )
            .toLowerCase()
            .includes(needle)
        )
          return false;
        return true;
      });
  }, [all, filter, q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActive(null);
    };
    if (active !== null) document.body.style.overflow = "hidden";
    else document.body.style.overflow = "";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [active]);

  useOutsideClick(modalRef, () => setActive(null));

  const openCard = (e: React.SyntheticEvent, i: number) => {
    if ((e.target as HTMLElement).closest("a")) return;
    setActive(i);
  };

  const activeCourse = active !== null ? all[active] ?? null : null;
  const priceFor = (course: (typeof all)[number]) =>
    course.priceCents != null
      ? course.priceCents === 0
        ? c.free
        : formatOrderPrice(course.priceCents, lang)
      : course.price ?? t.detail.contactPricing;

  return (
    <main id="content" className="section catpage overflow-hidden">
      <div className="kt-wrap">
        <header className="catpage-hero">
          <h1 id="catalog-h">{c.h2}</h1>
          <p>{c.sub}</p>
          <label className="catpage-search">
            <span className="sr-only">{c.searchLabel}</span>
            <IconSearch size={20} stroke={1.7} aria-hidden="true" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={c.searchPh}
              dir={lang === "ar" ? "rtl" : "ltr"}
            />
          </label>
          <div className="catpage-chips" role="group" aria-label={c.eyebrow}>
            {filters.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                aria-pressed={filter === f.key}
                className="catpage-chip"
              >
                <span className="catpage-chip-check" aria-hidden="true">
                  <IconCheck size={14} stroke={2.4} />
                </span>
                {f.label}
                <small>{f.count}</small>
              </button>
            ))}
          </div>
        </header>

        <div className="catpage-bar">
          <b aria-live="polite">
            {list.length === 1 ? c.countOne : c.count.replace("{n}", String(list.length))}
          </b>
        </div>

        {list.length === 0 ? (
          <p className="catpage-empty">{c.empty}</p>
        ) : (
          <div className="catpage-grid">
            {list.map(({ course, i }) => {
              const isBac = course.bac;
              const isTech = course.cat === "tech";
              const label = isTech ? c.catProg : isBac ? c.catBac : c.catOther;

              return (
                <motion.article
                  key={course.slug}
                  layoutId={`cat-card-${i}-${uid}`}
                  layout="position"
                  onClick={(e) => openCard(e, i)}
                  className="catpage-card"
                >
                  <div className="catpage-thumb">
                    <AnimImg
                      layoutId={`cat-img-${i}-${uid}`}
                      src={course.photoCard}
                      alt=""
                      loading={i < 3 ? "eager" : "lazy"}
                      decoding="async"
                      draggable={false}
                      className="catpage-photo"
                    />
                  </div>
                  <div className="catpage-card-body">
                    <span className="catpage-category">{label}</span>
                    <motion.p
                      layoutId={`cat-desig-${i}-${uid}`}
                      className="catpage-who"
                    >
                      {course.designation}
                    </motion.p>
                    <motion.h3 layoutId={`cat-title-${i}-${uid}`}>{course.name}</motion.h3>
                    <div className="catpage-meta">
                      <span>
                        <IconClock size={15} stroke={1.7} aria-hidden="true" />
                        <span dir="ltr">{course.duration}</span>
                      </span>
                      <span>
                        <IconChartBar size={15} stroke={1.7} aria-hidden="true" />
                        {course.level}
                      </span>
                    </div>
                    <div className="catpage-card-foot">
                      <span className="catpage-price" dir="auto">
                        {priceFor(course)}
                      </span>
                      <a href={`#/courses/${course.slug}`} className="catpage-details">
                        {c.details}
                      </a>
                    </div>
                    <CardBooking slug={course.slug} owned={owned} ticket={tickets} />
                  </div>
                </motion.article>
              );
            })}
          </div>
        )}

        <aside className="catpage-suggest">
          <div>
            <h2>{c.suggestT}</h2>
            <p>{c.suggestD}</p>
          </div>
          <a
            href={supportWhatsappUrl(c.suggestWa)}
            target="_blank"
            rel="noreferrer"
            className="btn catpage-suggest-cta"
          >
            {c.suggestCta}
          </a>
        </aside>
      </div>

      <AnimatePresence>
        {active !== null && activeCourse && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="catpage-modal-backdrop fixed inset-0 z-[100] h-full w-full bg-black/25 backdrop-blur-[6px]"
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {active !== null && activeCourse ? (
          <div className="fixed inset-0 z-[100] grid place-items-center p-4">
            <motion.div
              layoutId={`cat-card-${active}-${uid}`}
              ref={modalRef}
              className="catpage-modal relative flex max-h-[90dvh] w-full max-w-[500px] flex-col overflow-hidden rounded-3xl bg-white"
            >
              <button
                type="button"
                aria-label={c.close}
                onClick={() => setActive(null)}
                className="catpage-modal-close absolute right-4 top-4 z-10 grid h-9 w-9 place-items-center rounded-full bg-white shadow-lg"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  aria-hidden="true"
                  className="h-4 w-4 text-black"
                >
                  <path d="M18 6l-12 12" />
                  <path d="M6 6l12 12" />
                </svg>
              </button>
              <AnimImg
                layoutId={`cat-img-${active}-${uid}`}
                src={activeCourse.photoCard}
                alt={activeCourse.name}
                width={500}
                height={500}
                className="h-80 w-full shrink-0 object-cover object-top sm:h-96"
              />
              <div className="overflow-y-auto p-6">
                <motion.p
                  layoutId={`cat-desig-${active}-${uid}`}
                  className="text-[11px] font-bold uppercase tracking-[0.12em]"
                  style={{
                    color: "var(--accent)",
                    fontFamily: "var(--font-display)",
                  }}
                >
                  {activeCourse.designation}
                </motion.p>
                <motion.h3
                  layoutId={`cat-title-${active}-${uid}`}
                  className="mt-1 text-2xl font-bold"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {activeCourse.name}
                </motion.h3>
                <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--muted)" }}>
                  {activeCourse.quote}
                </p>
                <CardBooking slug={activeCourse.slug} owned={owned} ticket={tickets} />
                <a
                  href={`#/courses/${activeCourse.slug}`}
                  className="mt-3 block text-center text-sm font-bold"
                  style={{ color: "var(--accent)" }}
                >
                  {c.details}
                </a>
              </div>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>
    </main>
  );
}
