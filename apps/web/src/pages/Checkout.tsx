import { useEffect, useRef, useState } from "react";
import { navigate } from "../router";
import {
  IconBrandWhatsapp,
  IconCreditCard,
  IconShieldCheck,
  IconTicket,
} from "@tabler/icons-react";
import { SafeImg } from "../components/SafeImg";
import { useLang } from "../components/lang";
import { getCourse, useContent } from "../store";
import type { KtUser } from "../auth";
import { createOrderApi, type OrderApiError } from "../lib/db/ordersDb";
import { useAccessGate } from "../hooks/useAccessGate";
import {
  formatOrderPrice,
  formatWhatsapp,
  normalizeWhatsapp,
  supportWhatsappUrl,
} from "../lib/orders";

const INPUT =
  "mt-2 min-h-[52px] w-full rounded-[3px] border bg-white px-4 py-3 text-[15px] outline-none transition-colors focus:border-[var(--accent)]";
const ACTION =
  "inline-flex min-h-12 items-center justify-center gap-2 px-6 text-[12px] font-bold uppercase tracking-[0.08em] transition-colors disabled:cursor-not-allowed disabled:opacity-60";

export function Checkout({
  slug,
  user,
  ready,
}: {
  slug: string;
  user: KtUser | null;
  ready: boolean;
}) {
  const { lang, t } = useLang();
  const o = t.orders;
  useContent();
  const course = getCourse(lang, slug);
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState(user?.name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});
  const [busy, setBusy] = useState(false);
  const [apiError, setApiError] = useState<OrderApiError | null>(null);
  const attempt = useRef<string>(crypto.randomUUID());
  const signInHref = `/signin.html?next=${encodeURIComponent(`/checkout/${slug}`)}`;
  // Unpriced courses cannot become orders (the API rejects a zero price), so
  // the booking still starts here and finishes as a WhatsApp message with the
  // course link instead of a dead end.
  const noPriceWhatsappUrl = supportWhatsappUrl(
    o.noPriceWaMsg.replace("{course}", course?.name ?? slug).replace(
      "{link}",
      `${window.location.origin}/courses/${slug}`,
    ),
  );

  useEffect(() => {
    if (ready && !user) window.location.replace(signInHref);
  }, [ready, signInHref, user]);

  // Booking is gated on the server, not on the CTA: anyone who types
  // #/checkout/<slug> or keeps a stale tab lands here and is told the truth
  // instead of filling a form that the API would refuse.
  const gate = useAccessGate(slug);
  const blocked = gate.state.kind === "enrolled" || gate.state.kind === "requested";

  if (!ready || !course) {
    return (
      <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 28 }}>
        <div className="kt-wrap max-w-[980px]">
          <div className="h-4 w-32 animate-pulse rounded motion-reduce:animate-none" style={{ background: "var(--kt-line)" }} />
          <div className="mt-6 h-10 w-64 animate-pulse rounded motion-reduce:animate-none" style={{ background: "var(--kt-line)" }} />
          <div className="mt-8 h-72 animate-pulse rounded-[4px] motion-reduce:animate-none" style={{ background: "var(--kt-line)" }} />
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 28 }}>
        <div className="kt-wrap max-w-[560px]">
          <div className="border bg-white p-7 text-center" style={{ borderColor: "var(--kt-line)" }}>
            <h1 className="text-[26px] font-bold">{o.signInFirst}</h1>
            <a className="btn btn-primary mt-5" href={signInHref}>{o.signIn}</a>
          </div>
        </div>
      </main>
    );
  }

  // Checked after the sign-in branch but before the WhatsApp fallback: an
  // unpriced course never renders the form, so gating only in the form would
  // let a held course slip through to a WhatsApp request.
  if (blocked) {
    const held = gate.state.kind === "enrolled";
    const code = gate.state.kind === "requested" ? gate.state.code : null;
    return (
      <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 28 }}>
        <div className="kt-wrap max-w-[560px]">
          <div className="border bg-white p-7 text-center" style={{ borderColor: "var(--kt-line)" }} role="status">
            <h1 className="text-[24px] font-bold leading-snug">{held ? o.alreadyEnrolledT : o.alreadyRequestedT}</h1>
            <p className="mt-3 text-sm leading-relaxed" style={{ color: "var(--muted)" }}>
              {held ? o.alreadyEnrolledD : o.alreadyRequestedD}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <a className="btn btn-primary" href={held ? `/courses/${slug}` : `/orders/${code}`}>
                {held ? o.openCourse : o.viewTicket}
              </a>
              <a className="btn btn-secondary" href="/orders">{o.myOrders}</a>
            </div>
          </div>
        </div>
      </main>
    );
  }
  if (user.banned) {
    return (
      <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 28 }}>
        <div className="kt-wrap max-w-[560px]">
          <div className="border bg-white p-7" style={{ borderColor: "var(--kt-line)" }}>
            <h1 className="text-[24px] font-bold">{o.banned}</h1>
            <a className="btn btn-secondary mt-5" href={supportWhatsappUrl("")}>{o.help}</a>
          </div>
        </div>
      </main>
    );
  }

  if (!course.price) {
    return (
      <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 28 }}>
        <div className="kt-wrap max-w-[560px]">
          <div className="border bg-white p-7 text-center" style={{ borderColor: "var(--kt-line)" }}>
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full" style={{ background: "var(--teal-soft)" }}>
              <IconBrandWhatsapp size={24} stroke={1.7} aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-[24px] font-bold">{o.noPrice}</h1>
            <p className="mt-2 text-[14px] leading-relaxed" style={{ color: "var(--muted)" }}>{o.noPriceSub}</p>
          <a className="btn btn-primary mt-5" href={noPriceWhatsappUrl} target="_blank" rel="noreferrer">{o.noPriceWa}</a>
          <a className="mt-4 block text-sm font-bold" href={`/courses/${slug}`} style={{ color: "var(--accent)" }}>{o.backCourse}</a>
          </div>
        </div>
      </main>
    );
  }

  const priceText = course.priceCents != null ? formatOrderPrice(course.priceCents, lang) : course.price;
  const reviewName = name.trim();
  const reviewPhone = formatWhatsapp(normalizeWhatsapp(phone) ?? "");
  const reviewRows: Array<[string, string, "ltr"?]> = [
    [o.courseL, course.name],
    [o.priceL, priceText],
    [o.nameL, reviewName],
    [o.whatsappL, reviewPhone, "ltr"],
    [o.emailL, user.email, "ltr"],
    ...(note.trim() ? [[o.noteL, note.trim()]] as Array<[string, string]> : []),
  ];

  function toReview() {
    const next: { name?: string; phone?: string } = {};
    if (name.trim().length < 2) next.name = o.invalidName;
    if (!phone.trim()) next.phone = o.requiredWhatsapp;
    else if (!normalizeWhatsapp(phone)) next.phone = o.invalidWhatsapp;
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const normalized = normalizeWhatsapp(phone);
    if (!normalized) return;
    setName(name.trim());
    setPhone(formatWhatsapp(normalized));
    setApiError(null);
    setStep(2);
    window.scrollTo({ top: 0 });
  }

  async function submit() {
    if (busy || !course) return;
    const normalized = normalizeWhatsapp(phone);
    if (!normalized) {
      setStep(1);
      setErrors({ phone: o.invalidWhatsapp });
      return;
    }
    setBusy(true);
    setApiError(null);
    try {
      const result = await createOrderApi({
        course_slug: slug,
        customer_name: name.trim(),
        whatsapp: normalized,
        note: note.trim(),
        idempotency_key: attempt.current,
        lang,
      });
      if (result.ok) {
        navigate(`/orders/${result.order.code}`);
        return;
      }
      setApiError(result);
    } catch {
      setApiError({
        ok: false,
        code: "SYS_001",
        ar: o.submitFail,
        en: o.submitFail,
      });
    } finally {
      setBusy(false);
    }
  }

  const stepMark = (n: 1 | 2) => {
    const done = step > n;
    const current = step === n;
    return (
      <span
        className="grid h-7 w-7 flex-none place-items-center border text-[11px] font-bold"
        style={{
          borderColor: current || done ? "var(--kt-deep)" : "var(--border)",
          background: current || done ? "var(--kt-deep)" : "transparent",
          color: current || done ? "var(--bg)" : "var(--muted)",
        }}
      >
        {String(n).padStart(2, "0")}
      </span>
    );
  };


  return (
    <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 22 }}>
      <div className="kt-wrap max-w-[1060px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <a href={`/courses/${slug}`} className="text-sm font-bold" style={{ color: "var(--accent)" }}>
            {o.backCourse}
          </a>
          <ol className="flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.08em]" aria-label={o.checkoutTitle}>
            <li className="flex items-center gap-2" aria-current={step === 1 ? "step" : undefined}>
              {stepMark(1)}
              <span style={{ color: step === 1 ? "var(--fg)" : "var(--muted)" }}>{o.stepDetails}</span>
            </li>
            <span aria-hidden="true" className="h-px w-5" style={{ background: "var(--border)" }} />
            <li className="flex items-center gap-2" aria-current={step === 2 ? "step" : undefined}>
              {stepMark(2)}
              <span style={{ color: step === 2 ? "var(--fg)" : "var(--muted)" }}>{o.stepReview}</span>
            </li>
          </ol>
        </div>

        <div className="mt-6 flex flex-wrap items-end justify-between gap-4 border-b pb-5" style={{ borderColor: "color-mix(in srgb, var(--kt-deep) 16%, transparent)" }}>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em]" style={{ color: "var(--accent)" }}>
              KineTech Academy / {o.checkoutTitle}
            </p>
            <h1 className="mt-2 text-[34px] font-bold leading-[1.05] md:text-[48px]" style={{ fontFamily: "var(--font-display)", letterSpacing: "-.03em" }}>
              {step === 1 ? o.checkoutTitle : o.reviewTitle}
            </h1>
            <p className="mt-2 max-w-[52ch] text-[13px] leading-6" style={{ color: "var(--muted)" }}>
              {step === 1 ? o.checkoutSub : o.reviewSub}
            </p>
          </div>
          <span className="hidden border border-dashed px-3 py-1.5 font-mono text-[10px] sm:inline-block" style={{ borderColor: "var(--border)", color: "var(--muted)" }} dir="ltr">
            01 / 02
          </span>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)] lg:items-start">
          <section className="order-2 border bg-white p-5 sm:p-7 lg:order-1" style={{ borderColor: "var(--kt-deep)", borderTopWidth: 3 }}>
            {apiError && (
              <div role="alert" className="mb-5 border-s-2 px-4 py-3 text-[13px] font-semibold" style={{ borderColor: "#B3261E", background: "#FBEAE8", color: "#7A1A12" }}>
                <p>{lang === "ar" ? apiError.ar : apiError.en}</p>
                {/* The server refused because a booking already exists. The
                    way out is the existing ticket, not another press. */}
                {apiError.reason === "already_requested" || apiError.reason === "already_enrolled" ? (
                  <a className="mt-2 inline-block underline decoration-dashed underline-offset-4" href="/orders">
                    {o.myOrders}
                  </a>
                ) : null}
              </div>
            )}

            <div key={step} className="checkout-step">
              {step === 1 ? (
                <form noValidate onSubmit={(e) => { e.preventDefault(); toReview(); }}>
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-[22px] font-bold" style={{ fontFamily: "var(--font-display)" }}>{o.stepDetails}</h2>
                    <span className="font-mono text-[10px]" style={{ color: "var(--muted)" }}>01</span>
                  </div>
                  <p className="mt-1 text-[13px]" style={{ color: "var(--muted)" }}>{o.whatsappHint}</p>

                  <div className="mt-5">
                    <label htmlFor="order-name" className="text-[11px] font-bold uppercase tracking-[0.08em]">{o.nameL}</label>
                    <input
                      id="order-name"
                      className={INPUT}
                      value={name}
                      onChange={(e) => { setName(e.target.value); setErrors((v) => ({ ...v, name: undefined })); }}
                      placeholder={o.namePh}
                      autoComplete="name"
                      maxLength={80}
                      aria-invalid={Boolean(errors.name)}
                      aria-describedby={errors.name ? "order-name-error" : undefined}
                      style={{ borderColor: errors.name ? "#B3261E" : "var(--kt-line)" }}
                    />
                    {errors.name && <p id="order-name-error" className="mt-1.5 text-[12px] font-semibold" style={{ color: "#B3261E" }}>{errors.name}</p>}
                  </div>

                  <div className="mt-4">
                    <label htmlFor="order-phone" className="text-[11px] font-bold uppercase tracking-[0.08em]">{o.whatsappL}</label>
                    <input
                      id="order-phone"
                      className={INPUT}
                      value={phone}
                      onChange={(e) => { setPhone(e.target.value); setErrors((v) => ({ ...v, phone: undefined })); }}
                      placeholder={o.whatsappPh}
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      dir="ltr"
                      maxLength={20}
                      aria-invalid={Boolean(errors.phone)}
                      aria-describedby={errors.phone ? "order-phone-error" : "order-phone-hint"}
                      style={{ borderColor: errors.phone ? "#B3261E" : "var(--kt-line)", textAlign: "left" }}
                    />
                    {errors.phone ? (
                      <p id="order-phone-error" className="mt-1.5 text-[12px] font-semibold" style={{ color: "#B3261E" }}>{errors.phone}</p>
                    ) : (
                      <p id="order-phone-hint" className="mt-1.5 text-[11.5px]" style={{ color: "var(--muted)" }}>{o.whatsappHint}</p>
                    )}
                  </div>

                  <div className="mt-4">
                    <label htmlFor="order-email" className="text-[11px] font-bold uppercase tracking-[0.08em]">{o.emailL}</label>
                    <input
                      id="order-email"
                      className={INPUT}
                      value={user.email}
                      readOnly
                      type="email"
                      dir="ltr"
                      style={{ borderColor: "var(--kt-line)", background: "var(--surface)", textAlign: "left" }}
                    />
                    <p className="mt-1.5 text-[11.5px]" style={{ color: "var(--muted)" }}>{o.emailHint}</p>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-baseline justify-between gap-3">
                      <label htmlFor="order-note" className="text-[11px] font-bold uppercase tracking-[0.08em]">{o.noteL}</label>
                      <span className="text-[10px]" style={{ color: "var(--muted)" }}>{note.length}/500</span>
                    </div>
                    <textarea
                      id="order-note"
                      className={`${INPUT} min-h-[96px] resize-y`}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder={o.notePh}
                      maxLength={500}
                      rows={3}
                      style={{ borderColor: "var(--kt-line)" }}
                    />
                  </div>

                  <p className="mt-5 flex items-start gap-2 text-[12px] leading-6" style={{ color: "var(--muted)" }}>
                    <IconShieldCheck size={17} stroke={1.7} aria-hidden="true" className="mt-0.5 flex-none" style={{ color: "var(--kt-teal)" }} />
                    {o.consent}
                  </p>

                  <button type="submit" className={`${ACTION} mt-5 w-full sm:w-auto`} style={{ background: "var(--kt-deep)", color: "var(--bg)" }}>
                    {o.continue}
                  </button>
                </form>
              ) : (
                <div>
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-[22px] font-bold" style={{ fontFamily: "var(--font-display)" }}>{o.reviewTitle}</h2>
                    <span className="font-mono text-[10px]" style={{ color: "var(--muted)" }}>02</span>
                  </div>
                  <p className="mt-1 text-[13px]" style={{ color: "var(--muted)" }}>{o.reviewSub}</p>

                  <dl className="mt-5 border-y" style={{ borderColor: "var(--kt-line)" }}>
                    {reviewRows.map(([label, value, dir]) => (
                      <div key={label} className="grid grid-cols-[110px_1fr] gap-3 border-b px-0.5 py-3 text-[13px] last:border-b-0" style={{ borderColor: "var(--kt-line)" }}>
                        <dt style={{ color: "var(--muted)" }}>{label}</dt>
                        <dd dir={dir} className="min-w-0 break-words text-end font-bold">{value}</dd>
                      </div>
                    ))}
                  </dl>

                  <div className="mt-5 border border-dashed p-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="flex items-center gap-2 text-[12px] font-bold">
                        <IconCreditCard size={18} stroke={1.7} aria-hidden="true" style={{ color: "var(--accent)" }} />
                        {o.payPreviewT}
                      </p>
                      <span className="text-[10px] font-bold" style={{ color: "var(--muted)" }}>{o.instapay}</span>
                    </div>
                    <p className="mt-2 text-[12px] leading-6" style={{ color: "var(--muted)" }}>{o.payPreviewB}</p>
                  </div>

                  <div className="mt-4 p-4" style={{ background: "var(--teal-soft)" }}>
                    <p className="flex items-start gap-2 text-[12px] font-semibold leading-6" style={{ color: "var(--kt-deep)" }}>
                      <IconTicket size={18} stroke={1.7} aria-hidden="true" className="mt-0.5 flex-none" />
                      {o.consent}
                    </p>
                  </div>

                  <div className="mt-5 flex flex-wrap gap-3">
                    <button type="button" className={ACTION} style={{ background: "var(--kt-deep)", color: "var(--bg)" }} disabled={busy} onClick={() => void submit()}>
                      {busy ? o.submitting : o.submit}
                    </button>
                    <button
                      type="button"
                      className={ACTION}
                      style={{ border: "1px solid var(--border)", color: "var(--fg)" }}
                      disabled={busy}
                      onClick={() => { setApiError(null); setStep(1); window.scrollTo({ top: 0 }); }}
                    >
                      {o.back}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          <aside className="order-1 border bg-white lg:order-2" style={{ borderColor: "var(--kt-line)" }}>
            <div className="relative">
              <SafeImg
                src={course.photoCard || course.photoDetail}
                alt={course.name}
                className="h-44 w-full object-cover sm:h-52"
                style={{ background: "var(--surface)" }}
              />
              <span className="absolute bottom-3 start-3 border px-2 py-1 font-mono text-[9px] uppercase tracking-[0.12em]" style={{ borderColor: "var(--bg)", background: "var(--bg)", color: "var(--kt-deep)" }}>
                {t.detail.level} / {course.level}
              </span>
            </div>
            <div className="p-5">
              <h2 className="text-[20px] font-bold leading-[1.3]" style={{ fontFamily: "var(--font-display)" }}>{course.name}</h2>
              <p className="mt-2 text-[12.5px] leading-6" style={{ color: "var(--muted)" }}>{course.quote}</p>

              <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3 border-t pt-4 text-[11px]" style={{ borderColor: "var(--kt-line)" }}>
                <div><dt style={{ color: "var(--muted)" }}>{t.detail.duration}</dt><dd className="mt-0.5 font-bold">{course.duration}</dd></div>
                <div><dt style={{ color: "var(--muted)" }}>{t.detail.scheduleL}</dt><dd className="mt-0.5 font-bold">{course.schedule}</dd></div>
                <div><dt style={{ color: "var(--muted)" }}>{t.detail.lessons}</dt><dd className="mt-0.5 font-bold">{course.lessons}</dd></div>
              </dl>

              <div className="mt-4 flex items-end justify-between gap-3 border-t pt-4" style={{ borderColor: "var(--kt-line)" }}>
                <span className="text-[10px] font-bold uppercase tracking-[0.08em]" style={{ color: "var(--muted)" }}>{o.priceL}</span>
                <span className="text-[24px] font-bold leading-none" style={{ color: "var(--accent)", fontFamily: "var(--font-display)" }}>{priceText}</span>
              </div>
              <p className="mt-3 text-[10.5px] leading-5" style={{ color: "var(--muted)" }}>{o.pendingNote}</p>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}
