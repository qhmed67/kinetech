// POST /api/orders — course booking requests and admin status changes.
// Self-contained on purpose: no relative/workspace imports (Vercel bundler).
// The browser never supplies price, status, or enrollment; the server owns them.

import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

type OrderStatus = "new" | "contacted" | "confirmed" | "paid" | "completed" | "cancelled";
type ApiRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};
type ApiResponse = {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => unknown;
  setHeader?: (name: string, value: string) => void;
};

const ROUTE = "/api/orders";
const REQ = new AsyncLocalStorage<string>();
const ORDER_COLUMNS =
  "id,code,user_id,course_id,course_slug,course_title,customer_name,whatsapp,email,note,price_cents,status,created_at,updated_at";
const STATUSES: OrderStatus[] = ["new", "contacted", "confirmed", "paid", "completed", "cancelled"];
const NEXT: Record<OrderStatus, OrderStatus[]> = {
  new: ["contacted", "confirmed", "paid", "cancelled"],
  contacted: ["confirmed", "paid", "cancelled"],
  confirmed: ["paid", "cancelled"],
  paid: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};
const LABEL: Record<OrderStatus, string> = {
  new: "جديد",
  contacted: "تم التواصل",
  confirmed: "مؤكد",
  paid: "مدفوع",
  completed: "مكتمل",
  cancelled: "ملغي",
};
const BUTTON: Record<OrderStatus, string> = {
  new: "جديد",
  contacted: "تم التواصل",
  confirmed: "تأكيد الحجز",
  paid: "تم الدفع",
  completed: "إكمال الطلب",
  cancelled: "إلغاء",
};
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

type Level = "info" | "warn" | "error";
const MIN_LEVEL: Record<Level, number> = { info: 20, warn: 30, error: 40 };

function env(name: string): string {
  try {
    const g = globalThis as unknown as { process?: { env?: Record<string, string | undefined> } };
    const value = g.process?.env?.[name];
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

function emit(level: Level, event: string, msg: string, ctx: Record<string, unknown> = {}, error?: { code: string; type: string; message: string }): void {
  try {
    const min = env("LOG_LEVEL") as Level;
    if (min in MIN_LEVEL && MIN_LEVEL[level] < MIN_LEVEL[min]) return;
    const id = REQ.getStore();
    const record: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level,
      service: "kinetech-api",
      env: env("VERCEL_ENV") || "dev",
      version: env("VERCEL_GIT_COMMIT_SHA") || "dev",
      module: "api.orders",
      event,
      msg,
      ...(id ? { correlation_id: id } : {}),
      ctx,
    };
    if (error) record.error = { ...error, cause: null, stack: null };
    process.stdout.write(JSON.stringify(record) + "\n"); // allow-print
  } catch {
    /* logging never breaks a response */
  }
}

function requestId(headers: ApiRequest["headers"]): string {
  const pick = (name: string): string | string[] | undefined => {
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === name) return value;
    }
    return undefined;
  };
  const raw = pick("x-request-id") ?? pick("x-correlation-id");
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value)
    ? value
    : "req_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

async function withLogging(req: ApiRequest, res: ApiResponse, fn: (s: ApiResponse) => Promise<unknown>): Promise<unknown> {
  const id = requestId(req.headers);
  const started = Date.now();
  let status = 200;
  let ended = false;
  res.setHeader?.("x-request-id", id);
  const tracked: ApiResponse = {
    status(code) {
      status = code;
      res.status(code);
      return tracked;
    },
    json(body) {
      if (!ended) {
        ended = true;
        emit("info", "api.request.end", "request finished", {
          route: ROUTE,
          method: req.method ?? "GET",
          status,
          duration_ms: Date.now() - started,
        });
      }
      return res.json(body);
    },
  };
  return REQ.run(id, async () => {
    try {
      return await fn(tracked);
    } catch (error) {
      if (!ended) {
        ended = true;
        emit("error", "api.request.error", "unhandled error", { route: ROUTE, duration_ms: Date.now() - started }, {
          code: "SYS_001",
          type: error instanceof Error ? error.name : "Error",
          message: error instanceof Error ? error.message.slice(0, 500) : "unhandled error",
        });
        return res.status(500).json({
          ok: false,
          code: "SYS_001",
          ar: "خطأ في الخادم — حاول مجددًا.",
          en: "Server error — please retry.",
          correlation_id: id,
        });
      }
      return undefined;
    }
  });
}

type Env = { url: string; anonKey: string; serviceKey: string };
function readEnv(): Env | null {
  const url = env("SUPABASE_URL");
  const anonKey = env("SUPABASE_ANON_KEY");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  return url && anonKey && serviceKey ? { url, anonKey, serviceKey } : null;
}

function fail(res: ApiResponse, status: number, code: string, reason: string, ar: string, en: string): unknown {
  emit("warn", "api.request.rejected", en, { route: ROUTE, code, reason }, { code, type: "ApiError", message: en });
  return res.status(status).json({ ok: false, code, reason, ar, en, correlation_id: REQ.getStore() ?? null });
}

function headerFirst(headers: ApiRequest["headers"], name: string): string {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name) {
      const v = Array.isArray(value) ? value[0] : value;
      return typeof v === "string" ? v : "";
    }
  }
  return "";
}

function bearer(headers: ApiRequest["headers"]): string | null {
  const match = headerFirst(headers, "authorization").match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : "";
  return token || null;
}

function objectBody(req: ApiRequest): Record<string, unknown> | null {
  const raw = req.body;
  if (typeof raw === "string") {
    if (raw.length > 12000) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

function str(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function normalizeWhatsapp(raw: string): string | null {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (/^01[0125]\d{8}$/.test(digits)) digits = "20" + digits.slice(1);
  else if (/^1[0125]\d{8}$/.test(digits)) digits = "20" + digits;
  if (digits.startsWith("20") && digits.length === 13 && digits[2] === "0") digits = "20" + digits.slice(3);
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

function newCode(): string {
  const bytes = randomBytes(6);
  let out = "";
  for (let i = 0; i < 6; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return "KT-" + out;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function ticketUrl(code: string): string {
  const base = (env("PUBLIC_SITE_URL") || "https://kinetechtest.vercel.app").replace(/\/+$/, "");
  return base + "/#/orders/" + code;
}

type OrderRow = {
  id: string;
  code: string;
  user_id: string | null;
  course_id: string | null;
  course_slug: string;
  course_title: string;
  customer_name: string;
  whatsapp: string;
  email: string;
  note: string | null;
  price_cents: number;
  status: OrderStatus;
  created_at: string;
  updated_at: string;
  telegram_chat_id?: string | null;
  telegram_message_id?: string | null;
};

function priceLabel(cents: number): string {
  return (cents / 100).toFixed(2) + " جنيه";
}

function cardText(order: OrderRow, kind: "new" | "update"): string {
  const lines = [
    "<b>" + (kind === "new" ? "طلب حجز جديد" : "تحديث حالة الطلب") + "</b>",
    "الكود: <code>" + escapeHtml(order.code) + "</code>",
    "الكورس: " + escapeHtml(order.course_title),
    "الطالب: " + escapeHtml(order.customer_name),
    "واتساب: " + escapeHtml(order.whatsapp),
    "الإيميل: " + escapeHtml(order.email),
    "السعر: " + escapeHtml(priceLabel(order.price_cents)),
    "الحالة: " + LABEL[order.status],
  ];
  if (order.note) lines.push("ملاحظة: " + escapeHtml(order.note));
  return lines.join("\n");
}

type TgButton = { text: string; url?: string; callback_data?: string };
function keyboard(order: OrderRow): TgButton[][] {
  const rows: TgButton[][] = [];
  rows.push([{ text: "واتساب الطالب", url: "https://wa.me/" + order.whatsapp }]);
  rows.push([{ text: "فتح التذكرة", url: ticketUrl(order.code) }]);
  const buttons = NEXT[order.status].map((status) => ({ text: BUTTON[status], callback_data: "o:" + order.code + ":" + status }));
  if (buttons.length > 0) rows.push(buttons.slice(0, 2));
  if (buttons.length > 2) rows.push(buttons.slice(2));
  return rows;
}

type TgResult = { ok?: boolean; result?: { message_id?: number }; description?: string };
type TgSend = { ok: true; messageId: string | null } | { ok: false; error: string };

async function telegram(method: string, payload: Record<string, unknown>): Promise<TgResult | null> {
  const token = env("TELEGRAM_BOT_TOKEN");
  if (!token) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    return (await response.json()) as TgResult;
  } catch (error) {
    return { ok: false, description: error instanceof Error ? error.message.slice(0, 160) : "telegram failed" };
  } finally {
    clearTimeout(timer);
  }
}

async function sendOrderCard(order: OrderRow): Promise<TgSend> {
  const chatId = env("TELEGRAM_CHAT_ID");
  if (!chatId || !env("TELEGRAM_BOT_TOKEN")) return { ok: false, error: "not_configured" };
  const result = await telegram("sendMessage", {
    chat_id: chatId,
    text: cardText(order, "new"),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: keyboard(order) },
  });
  if (!result || result.ok !== true) return { ok: false, error: result?.description?.slice(0, 200) || "send_failed" };
  return { ok: true, messageId: result.result?.message_id ? String(result.result.message_id) : null };
}

async function editOrderCard(order: OrderRow): Promise<boolean> {
  if (!order.telegram_chat_id || !order.telegram_message_id) return false;
  const result = await telegram("editMessageText", {
    chat_id: order.telegram_chat_id,
    message_id: Number(order.telegram_message_id),
    text: cardText(order, "update"),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: keyboard(order) },
  });
  return result?.ok === true;
}

const BAD_BODY = { ar: "البيانات المرسلة غير صالحة.", en: "Invalid request." };
const BAD_COURSE = { ar: "الكورس غير متاح للحجز أونلاين.", en: "This course is not available for online booking." };
const ALREADY_ENROLLED = { ar: "أنت مسجل بالفعل في الكورس.", en: "You are already enrolled in this course." };
const RATE_LIMITED = { ar: "محاولات كثيرة. جرّب بعد شوية.", en: "Too many attempts. Try again later." };
const NOT_FOUND = { ar: "الطلب غير موجود.", en: "Order not found." };
const BAD_TRANSITION = { ar: "الحالة الحالية لا تسمح بالتغيير ده.", en: "This status change is not allowed." };
const NOT_ADMIN = { ar: "مش مسموح.", en: "Not allowed." };

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  return withLogging(req, res, async (s) => {
    if (req.method !== "POST") return fail(s, 405, "VAL_001", "method", "طريقة غير مسموحة.", "Method not allowed.");
    const envs = readEnv();
    if (!envs) return fail(s, 500, "SYS_002", "config", "إعدادات الخادم ناقصة.", "Server configuration is missing.");

    const body = objectBody(req);
    if (!body) return fail(s, 400, "VAL_001", "invalid_body", BAD_BODY.ar, BAD_BODY.en);
    if (typeof body.website === "string" && body.website.trim() !== "") {
      return fail(s, 400, "VAL_001", "invalid_body", BAD_BODY.ar, BAD_BODY.en);
    }

    const token = bearer(req.headers);
    if (!token) return fail(s, 401, "AUTH_001", "not_signed_in", "سجّل دخولك الأول.", "Sign in first.");

    const auth = createClient(envs.url, envs.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user) return fail(s, 401, "AUTH_001", "invalid_token", "انتهت الجلسة — سجّل الدخول تاني.", "Session invalid — sign in again.");

    const service = createClient(envs.url, envs.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: profile, error: profileError } = await service
      .from("profiles")
      .select("role,banned,email")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) return fail(s, 500, "DB_001", "profile_read", "تعذر قراءة الحساب.", "Could not read the account.");
    if (!profile) return fail(s, 403, "AUTH_002", "profile_missing", "الحساب غير موجود.", "Account not found.");
    const profileRow = profile as { role?: string; banned?: boolean; email?: string };
    if (profileRow.banned) return fail(s, 403, "AUTH_002", "banned", "الحساب موقوف. كلّم الدعم.", "Account suspended. Contact support.");

    const action = body.action === "status" ? "status" : "create";

    if (action === "status") {
      if (profileRow.role !== "admin") return fail(s, 403, "AUTH_002", "not_admin", NOT_ADMIN.ar, NOT_ADMIN.en);
      const code = str(body.code, 16).toUpperCase();
      const status = str(body.status, 20) as OrderStatus;
      const note = str(body.note, 500);
      if (!/^KT-[A-Z0-9]{6}$/.test(code) || !STATUSES.includes(status)) {
        return fail(s, 400, "VAL_001", "invalid_status", BAD_BODY.ar, BAD_BODY.en);
      }
      const { data: before, error: beforeError } = await service
        .from("orders")
        .select(ORDER_COLUMNS + ",telegram_chat_id,telegram_message_id")
        .eq("code", code)
        .maybeSingle();
      if (beforeError) return fail(s, 500, "DB_001", "order_read", "تعذر قراءة الطلب.", "Could not read the order.");
      if (!before) return fail(s, 404, "VAL_001", "not_found", NOT_FOUND.ar, NOT_FOUND.en);

      const { data: rpc, error: rpcError } = await service.rpc("apply_order_transition", {
        p_code: code,
        p_to: status,
        p_actor: "admin",
        p_note: note || null,
        p_actor_id: user.id,
      });
      if (rpcError) return fail(s, 500, "DB_001", "transition", "تعذر تحديث الطلب.", "Could not update the order.");
      const result = rpc as { ok?: boolean; error?: string; applied?: boolean; previous?: OrderStatus };
      if (!result?.ok) {
        if (result?.error === "invalid_transition") return fail(s, 409, "VAL_001", "invalid_transition", BAD_TRANSITION.ar, BAD_TRANSITION.en);
        return fail(s, 404, "VAL_001", "not_found", NOT_FOUND.ar, NOT_FOUND.en);
      }

      const { data: after, error: afterError } = await service
        .from("orders")
        .select(ORDER_COLUMNS + ",telegram_chat_id,telegram_message_id")
        .eq("code", code)
        .single();
      if (afterError || !after) return fail(s, 500, "DB_001", "order_read", "تعذر قراءة الطلب.", "Could not read the order.");
      const order = after as unknown as OrderRow;
      let edited = false;
      if (result.applied === true && order.telegram_message_id) {
        edited = await editOrderCard(order);
        const update = await service.from("orders").update({ telegram_error: edited ? null : "edit_failed" }).eq("id", order.id);
        if (update.error) emit("warn", "order.telegram_update_failed", "could not persist telegram state", { order_id: order.id });
      }
      emit("info", "order.status_changed", "order status changed", { order_id: order.id, status: order.status, applied: result.applied === true, telegram: edited });
      return s.status(200).json({
        ok: true,
        order,
        status: order.status,
        previous: result.previous ?? order.status,
        applied: result.applied === true,
        telegram: edited,
      });
    }

    const courseSlug = str(body.course_slug, 80);
    const customerName = str(body.customer_name, 80);
    const whatsapp = normalizeWhatsapp(str(body.whatsapp, 32));
    const note = str(body.note, 500);
    const idempotencyKey = str(body.idempotency_key, 36).toLowerCase();
    const lang = body.lang === "en" ? "en" : "ar";
    if (
      !/^[a-z0-9-]{1,80}$/.test(courseSlug) ||
      customerName.length < 2 ||
      !whatsapp ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(idempotencyKey)
    ) {
      return fail(s, 400, "VAL_001", "invalid_fields", BAD_BODY.ar, BAD_BODY.en);
    }

    const { data: existingKey, error: keyError } = await service
      .from("orders")
      .select(ORDER_COLUMNS)
      .eq("idempotency_key", idempotencyKey)
      .eq("user_id", user.id)
      .maybeSingle();
    if (keyError) return fail(s, 500, "DB_001", "idempotency_read", "تعذر التحقق من الطلب.", "Could not check the order.");
    if (existingKey) return s.status(200).json({ ok: true, order: existingKey as unknown as OrderRow, telegram: false });

    const windowStart = new Date();
    windowStart.setUTCMinutes(0, 0, 0);
    const { data: hits, error: rateError } = await service.rpc("bump_order_rate_limit", {
      p_key: "order-create:" + user.id,
      p_window_start: windowStart.toISOString(),
      p_limit: 10,
    });
    if (!rateError && typeof hits === "number" && hits > 10) {
      return fail(s, 429, "VAL_001", "rate_limited", RATE_LIMITED.ar, RATE_LIMITED.en);
    }
    if (rateError) emit("warn", "order.rate_limit_unavailable", "rate limit check skipped", { message: rateError.message.slice(0, 200) });

    const { data: course, error: courseError } = await service
      .from("courses")
      .select("id,slug,price_cents,course_translations(lang,name)")
      .eq("slug", courseSlug)
      .maybeSingle();
    if (courseError) return fail(s, 500, "DB_001", "course_read", "تعذر قراءة الكورس.", "Could not read the course.");
    if (!course || !course.price_cents || course.price_cents <= 0) {
      return fail(s, 400, "VAL_001", "invalid_course", BAD_COURSE.ar, BAD_COURSE.en);
    }
    const courseRow = course as unknown as {
      id: string;
      slug: string;
      price_cents: number;
      course_translations?: Array<{ lang: string; name: string }> | null;
    };

    const { data: enrolled, error: enrolledError } = await service
      .from("enrollments")
      .select("user_id")
      .eq("user_id", user.id)
      .eq("course_id", courseRow.id)
      .maybeSingle();
    if (enrolledError) return fail(s, 500, "DB_001", "enrollment_read", "تعذر قراءة التسجيل.", "Could not read enrollment.");
    if (enrolled) return fail(s, 409, "VAL_001", "already_enrolled", ALREADY_ENROLLED.ar, ALREADY_ENROLLED.en);

    const { data: live, error: liveError } = await service
      .from("orders")
      .select(ORDER_COLUMNS)
      .eq("user_id", user.id)
      .eq("course_id", courseRow.id)
      .neq("status", "cancelled")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (liveError) return fail(s, 500, "DB_001", "order_read", "تعذر قراءة الطلب.", "Could not read the order.");
    if (live) return s.status(200).json({ ok: true, order: live as unknown as OrderRow, telegram: false });

    const email = user.email || profileRow.email || "";
    if (!email) return fail(s, 400, "VAL_001", "email_missing", "الإيميل غير متاح.", "Account email is unavailable.");
    const translations = Array.isArray(courseRow.course_translations) ? courseRow.course_translations : [];
    const title =
      translations.find((item) => item.lang === lang)?.name ||
      translations.find((item) => item.lang === "ar")?.name ||
      courseRow.slug;

    let inserted: OrderRow | null = null;
    let insertError: { code?: string; message?: string } | null = null;
    for (let attempt = 0; attempt < 3 && !inserted; attempt += 1) {
      const result = await service
        .from("orders")
        .insert({
          code: newCode(),
          user_id: user.id,
          course_id: courseRow.id,
          course_slug: courseRow.slug,
          course_title: title,
          customer_name: customerName,
          whatsapp,
          email,
          note: note || null,
          price_cents: courseRow.price_cents,
          idempotency_key: idempotencyKey,
        })
        .select(ORDER_COLUMNS)
        .single();
      if (!result.error && result.data) {
        inserted = result.data as unknown as OrderRow;
        break;
      }
      insertError = result.error;
      if (result.error?.code === "23505") {
        const retryLive = await service
          .from("orders")
          .select(ORDER_COLUMNS)
          .eq("user_id", user.id)
          .eq("course_id", courseRow.id)
          .neq("status", "cancelled")
          .maybeSingle();
        if (retryLive.data) return s.status(200).json({ ok: true, order: retryLive.data as unknown as OrderRow, telegram: false });
        const retryKey = await service
          .from("orders")
          .select(ORDER_COLUMNS)
          .eq("idempotency_key", idempotencyKey)
          .eq("user_id", user.id)
          .maybeSingle();
        if (retryKey.data) return s.status(200).json({ ok: true, order: retryKey.data as unknown as OrderRow, telegram: false });
      }
    }
    if (!inserted) {
      emit("error", "order.insert_failed", "order insert failed", {}, {
        code: "DB_001",
        type: "PostgresError",
        message: insertError?.message?.slice(0, 300) || "insert failed",
      });
      return fail(s, 500, "DB_001", "insert", "تعذر إنشاء الطلب.", "Could not create the order.");
    }

    const event = await service.from("order_events").insert({
      order_id: inserted.id,
      from_status: null,
      to_status: "new",
      actor: "student",
      actor_id: user.id,
      note: null,
    });
    if (event.error) emit("warn", "order.event_failed", "initial event write failed", { order_id: inserted.id });

    const card = await sendOrderCard(inserted);
    if (card.ok) {
      const update = await service
        .from("orders")
        .update({
          telegram_chat_id: env("TELEGRAM_CHAT_ID"),
          telegram_message_id: card.messageId,
          telegram_notified_at: new Date().toISOString(),
          telegram_error: null,
        })
        .eq("id", inserted.id);
      if (update.error) emit("warn", "order.telegram_save_failed", "could not save telegram ids", { order_id: inserted.id });
    } else {
      const update = await service.from("orders").update({ telegram_error: card.error }).eq("id", inserted.id);
      if (update.error) emit("warn", "order.telegram_save_failed", "could not save telegram error", { order_id: inserted.id });
    }

    emit("info", "order.created", "order created", { order_id: inserted.id, telegram: card.ok });
    return s.status(201).json({ ok: true, order: inserted, telegram: card.ok });

  });
}


