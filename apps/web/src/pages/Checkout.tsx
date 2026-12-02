import { useEffect, useRef, useState } from "react";
import { IconBrandWhatsapp, IconShieldCheck, IconTicket } from "@tabler/icons-react";
import { SafeImg } from "../components/SafeImg";
import { useLang } from "../components/lang";
import { getCourse, useContent } from "../store";
import type { KtUser } from "../auth";
import { createOrderApi, type OrderApiError } from "../lib/db/ordersDb";
import {
  formatOrderPrice,
  formatWhatsapp,
  normalizeWhatsapp,
  supportWhatsappUrl,
} from "../lib/orders";

const INPUT =
  "mt-2 min-h-[48px] w-full rounded-[12px] border bg-white px-4 py-3 text-[15px] outline-none transition-colors focus:border-[var(--accent)]";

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
  const signInHref = `signin.html?next=${encodeURIComponent(`/#/checkout/${slug}`)}`;

  useEffect(() => {
    if (ready && !user) window.location.replace(signInHref);
  }, [ready, signInHref, user]);

  if (!ready || !course) {
    return (
      <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 28 }}>
        <div className="kt-wrap max-w-[980px]">
          <div className="h-4 w-32 animate-pulse rounded motion-reduce:animate-none" style={{ background: "var(--kt-line)" }} />
          <div className="mt-6 h-10 w-64 animate-pulse rounded motion-reduce:animate-none" style={{ background: "var(--kt-line)" }} />
          <div className="mt-8 h-72 animate-pulse rounded-[22px] motion-reduce:animate-none" style={{ background: "var(--kt-line)" }} />
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 28 }}>
        <div className="kt-wrap max-w-[560px]">
          <div className="rounded-[22px] border bg-white p-7 text-center" style={{ borderColor: "var(--kt-line)" }}>
            <h1 className="text-[26px] font-bold">{o.signInFirst}</h1>
            <a className="btn btn-primary mt-5" href={signInHref}>{o.signIn}</a>
          </div>
        </div>
      </main>
    );
  }

  if (user.banned) {
    return (
      <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 28 }}>
        <div className="kt-wrap max-w-[560px]">
          <div className="rounded-[22px] border bg-white p-7" style={{ borderColor: "var(--kt-line)" }}>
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
          <div className="rounded-[22px] border bg-white p-7 text-center" style={{ borderColor: "var(--kt-line)" }}>
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full" style={{ background: "var(--teal-soft)" }}>
              <IconBrandWhatsapp size={24} stroke={1.7} aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-[24px] font-bold">{o.noPrice}</h1>
            <a className="btn btn-primary mt-5" href={supportWhatsappUrl("")}>{t.detail.enroll}</a>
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
        window.location.hash = `#/orders/${result.order.code}`;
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

  const stepDot = (active: boolean, done: boolean) =>
    `grid h-8 w-8 flex-none place-items-center rounded-full border text-xs font-bold ${active || done ? "text-white" : ""}`;

  return (
    <main id="content" className="section" style={{ background: "var(--surface)", paddingTop: 24 }}>
      <div className="kt-wrap max-w-[980px]">
        <a href={`#/courses/${slug}`} className="text-sm font-bold" style={{ color: "var(--accent)" }}>
          {o.backCourse}
        </a>

        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold" style={{ color: "var(--accent)", fontFamily: "var(--font-display)" }}>
              {o.checkoutSub}
            </p>
            <h1 className="mt-1 text-[32px] font-bold md:text-[40px]">{o.checkoutTitle}</h1>
          </div>
          <ol className="flex items-center gap-2 text-[11px] font-bold" aria-label={o.checkoutTitle}>
            <li className="flex items-center gap-2" aria-current={step === 1 ? "step" : undefined}>
              <span
                className={stepDot(step === 1, step > 1)}
                style={{
                  background: step === 1 || step > 1 ? "var(--accent)" : "transparent",
                  borderColor: step === 1 || step > 1 ? "var(--accent)" : "var(--border)",
                  color: step === 1 || step > 1 ? "white" : "var(--muted)",
                }}
              >
                1
              </span>
              <span style={{ color: step === 1 ? "var(--fg)" : "var(--muted)" }}>{o.stepDetails}</span>
            </li>
            <span aria-hidden="true" className="h-px w-6" style={{ background: "var(--border)" }} />
            <li className="flex items-center gap-2" aria-current={step === 2 ? "step" : undefined}>
              <span
                className={stepDot(step === 2, false)}
                style={{
                  background: step === 2 ? "var(--accent)" : "transparent",
                  borderColor: step === 2 ? "var(--accent)" : "var(--border)",
                  color: step === 2 ? "white" : "var(--muted)",
                }}
              >
                2
              </span>
              <span style={{ color: step === 2 ? "var(--fg)" : "var(--muted)" }}>{o.stepReview}</span>
            </li>
          </ol>
        </div>

        <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(240px,0.72fr)_minmax(0,1.28fr)] lg:items-start">
          <aside className="rounded-[22px] border bg-white p-4 sm:p-5" style={{ borderColor: "var(--kt-line)" }}>
            <div className="flex gap-4 lg:block">
              <SafeImg
                src={course.photoCard || course.photoDetail}
                alt={course.name}
                className="h-24 w-24 flex-none rounded-[14px] object-cover lg:h-44 lg:w-full"
                style={{ background: "var(--surface)" }}
              />
              <div className="min-w-0 lg:mt-4">
                <p className="text-[10px] font-bold" style={{ color: "var(--accent)" }}>
                  {t.detail.level} · {course.level}
                </p>
                <h2 className="mt-1 text-[20px] font-bold leading-[1.3]">{course.name}</h2>
                <p className="mt-2 text-[13px] leading-relaxed" style={{ color: "var(--muted)" }}>{course.quote}</p>
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 border-t pt-4 text-[12px]" style={{ borderColor: "var(--kt-line)" }}>
              <div><dt style={{ color: "var(--muted)" }}>{t.detail.duration}</dt><dd className="mt-0.5 font-bold">{course.duration}</dd></div>
              <div><dt style={{ color: "var(--muted)" }}>{t.detail.scheduleL}</dt><dd className="mt-0.5 font-bold">{course.schedule}</dd></div>
              <div><dt style={{ color: "var(--muted)" }}>{t.detail.seats}</dt><dd className="mt-0.5 font-bold">{course.seats}</dd></div>
              <div><dt style={{ color: "var(--muted)" }}>{t.detail.lessons}</dt><dd className="mt-0.5 font-bold">{course.lessons}</dd></div>
            </dl>
            <div className="mt-4 flex items-end justify-between gap-3 border-t pt-4" style={{ borderColor: "var(--kt-line)" }}>
              <span className="text-[11px] font-bold" style={{ color: "var(--muted)" }}>{o.priceL}</span>
              <span className="text-[22px] font-bold" style={{ color: "var(--accent)", fontFamily: "var(--font-display)" }}>{priceText}</span>
            </div>
          </aside>

          <section className="rounded-[22px] border bg-white p-5 sm:p-7" style={{ borderColor: "var(--kt-line)" }}>
            {apiError && (
              <div role="alert" className="mb-5 rounded-[12px] border px-4 py-3 text-[13px] font-semibold" style={{ borderColor: "#E7B4AE", background: "#FBEAE8", color: "#7A1A12" }}>
                <p>{lang === "ar" ? apiError.ar : apiError.en}</p>
                {apiError.correlation_id && <p className="mt-1 font-mono text-[10px] opacity-70" dir="ltr">ref: {apiError.correlation_id}</p>}
              </div>
            )}

            {step === 1 ? (
              <form noValidate onSubmit={(e) => { e.preventDefault(); toReview(); }}>
                <h2 className="text-[22px] font-bold">{o.stepDetails}</h2>
                <p className="mt-1 text-[13px]" style={{ color: "var(--muted)" }}>{o.whatsappHint}</p>

                <div className="mt-5">
                  <label htmlFor="order-name" className="text-[12px] font-bold">{o.nameL}</label>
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
                  <label htmlFor="order-phone" className="text-[12px] font-bold">{o.whatsappL}</label>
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
                  <label htmlFor="order-email" className="text-[12px] font-bold">{o.emailL}</label>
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
                    <label htmlFor="order-note" className="text-[12px] font-bold">{o.noteL}</label>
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

                <p className="mt-5 flex items-start gap-2 text-[12px] leading-relaxed" style={{ color: "var(--muted)" }}>
                  <IconShieldCheck size={17} stroke={1.7} aria-hidden="true" className="mt-0.5 flex-none" style={{ color: "var(--kt-teal)" }} />
                  {o.consent}
                </p>

                <button type="submit" className="btn btn-primary mt-5 w-full sm:w-auto" style={{ paddingInline: 34 }}>{o.continue}</button>
              </form>
            ) : (
              <div>
                <h2 className="text-[22px] font-bold">{o.reviewTitle}</h2>
                <p className="mt-1 text-[13px]" style={{ color: "var(--muted)" }}>{o.reviewSub}</p>

                <dl className="mt-5 overflow-hidden rounded-[14px] border" style={{ borderColor: "var(--kt-line)" }}>
                  {reviewRows.map(([label, value, dir]) => (
                    <div key={label} className="grid grid-cols-[110px_1fr] gap-3 border-b px-4 py-3 text-[13px] last:border-b-0" style={{ borderColor: "var(--kt-line)" }}>
                      <dt style={{ color: "var(--muted)" }}>{label}</dt>
                      <dd dir={dir} className="font-bold break-words">{value}</dd>
                    </div>
                  ))}
                </dl>

                <div className="mt-5 rounded-[12px] p-4" style={{ background: "var(--teal-soft)" }}>
                  <p className="flex items-start gap-2 text-[12.5px] font-semibold leading-relaxed" style={{ color: "var(--kt-deep)" }}>
                    <IconTicket size={18} stroke={1.7} aria-hidden="true" className="mt-0.5 flex-none" />
                    {o.consent}
                  </p>
                </div>

                <div className="mt-5 flex flex-wrap gap-3">
                  <button type="button" className="btn btn-primary" style={{ paddingInline: 34 }} disabled={busy} onClick={() => void submit()}>
                    {busy ? o.submitting : o.submit}
                  </button>
                  <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setApiError(null); setStep(1); window.scrollTo({ top: 0 }); }}>
                    {o.back}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
