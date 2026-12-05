// POST /api/orders — course booking requests and admin status changes.
// Self-contained on purpose: no relative/workspace imports (Vercel bundler).
// The browser never supplies price, status, or enrollment; the server owns them.

import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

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
// Statuses a student may walk back themselves: their own untouched request,
// or one where staff merely reached out. "confirmed" means seats and money
// were committed, so from there it needs a human.
const CANCELLABLE: OrderStatus[] = ["new", "contacted"];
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
  // Staff only: the admin panel opens the order's ticket in its detail
  // panel. The student-facing #/orders/:code route is account-scoped.
  return base + "/#/admin/orders?order=" + encodeURIComponent(code);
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
const ALREADY_REQUESTED = { ar: "عندك طلب حجز قايم للكورس ده بالفعل.", en: "You already have a live booking request for this course." };
const CANCEL_LATE = { ar: "الطلب اتأكد، مش ممكن إلغاءه من هنا. كلّم الدعم.", en: "This booking is confirmed and can't be cancelled here. Contact support." };
const RATE_LIMITED = { ar: "محاولات كثيرة. جرّب بعد شوية.", en: "Too many attempts. Try again later." };
const NOT_FOUND = { ar: "الطلب غير موجود.", en: "Order not found." };
const BAD_TRANSITION = { ar: "الحالة الحالية لا تسمح بالتغيير ده.", en: "This status change is not allowed." };
const NOT_ADMIN = { ar: "مش مسموح.", en: "Not allowed." };

async function ordersHandler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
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

    const action = body.action === "status" ? "status" : body.action === "cancel" ? "cancel" : "create";

    if (action === "cancel") {
      const code = str(body.code, 16).toUpperCase();
      if (!/^KT-[A-Z0-9]{6}$/.test(code)) return fail(s, 400, "VAL_001", "invalid_code", BAD_BODY.ar, BAD_BODY.en);
      // The route only ever cancels the caller's own row, so a guessed code
      // cannot touch somebody else's booking.
      const { data: owned, error: ownedError } = await service
        .from("orders")
        .select(ORDER_COLUMNS)
        .eq("code", code)
        .eq("user_id", user.id)
        .maybeSingle();
      if (ownedError) return fail(s, 500, "DB_001", "order_read", "تعذر قراءة الطلب.", "Could not read the order.");
      if (!owned) return fail(s, 404, "VAL_001", "not_found", NOT_FOUND.ar, NOT_FOUND.en);
      const before = (owned as unknown as OrderRow).status;
      if (!CANCELLABLE.includes(before)) {
        return fail(s, 409, "VAL_001", "cancel_too_late", CANCEL_LATE.ar, CANCEL_LATE.en);
      }
      const { data: rpc, error: rpcError } = await service.rpc("apply_order_transition", {
        p_code: code,
        p_to: "cancelled",
        p_actor: "student",
        p_note: null,
        p_actor_id: user.id,
      });
      if (rpcError) return fail(s, 500, "DB_001", "cancel", "تعذر إلغاء الطلب.", "Could not cancel the order.");
      const result = rpc as { ok?: boolean; error?: string; applied?: boolean; previous?: OrderStatus } | null;
      if (!result?.ok) {
        if (result?.error === "invalid_transition") return fail(s, 409, "VAL_001", "cancel_too_late", CANCEL_LATE.ar, CANCEL_LATE.en);
        return fail(s, 404, "VAL_001", "not_found", NOT_FOUND.ar, NOT_FOUND.en);
      }
      const { data: after, error: afterError } = await service
        .from("orders")
        .select(ORDER_COLUMNS + ",telegram_chat_id,telegram_message_id")
        .eq("code", code)
        .single();
      if (afterError || !after) return fail(s, 500, "DB_001", "order_read", "تعذر قراءة الطلب.", "Could not read the order.");
      const order = after as unknown as OrderRow;
      if (result.applied === true && order.telegram_message_id) {
        const edited = await editOrderCard(order);
        const update = await service.from("orders").update({ telegram_error: edited ? null : "edit_failed" }).eq("id", order.id);
        if (update.error) emit("warn", "order.telegram_update_failed", "could not persist telegram state", { order_id: order.id });
      }
      emit("info", "order.cancelled_by_student", "student cancelled their booking", {
        order_id: order.id,
        previous: result.previous ?? before,
        applied: result.applied === true,
      });
      return s.status(200).json({
        ok: true,
        order,
        status: order.status,
        previous: result.previous ?? before,
        applied: result.applied === true,
      });
    }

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
    // A second request is a 409, never a silent replay of the first: handing
    // back an old ticket made a repeat press look like a new booking and hid
    // the fact that the student already holds this course.
    if (live) return fail(s, 409, "VAL_001", "already_requested", ALREADY_REQUESTED.ar, ALREADY_REQUESTED.en);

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
      const telegramError = "error" in card ? card.error : "send_failed";
      const update = await service.from("orders").update({ telegram_error: telegramError }).eq("id", inserted.id);
      if (update.error) emit("warn", "order.telegram_save_failed", "could not save telegram error", { order_id: inserted.id });
    }

    emit("info", "order.created", "order created", { order_id: inserted.id, telegram: card.ok });
    return s.status(201).json({ ok: true, order: inserted, telegram: card.ok });

  });
}

type TgUser = { id: number; first_name?: string; username?: string; is_bot?: boolean };
type TgChat = { id: number; type?: string };
type TgMessage = { message_id: number; chat: TgChat; from?: TgUser; text?: string };
type TgCallback = { id: string; from: TgUser; message?: TgMessage; data?: string };
type TgUpdate = { update_id?: number; message?: TgMessage; callback_query?: TgCallback };
type TgDb = SupabaseClient<any, "public", "public", any, any>;

function sameSecret(a: string, b: string): boolean {
  if (!a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function readTelegramBody(req: ApiRequest): TgUpdate | null {
  const raw = req.body;
  if (typeof raw === "string") {
    if (raw.length > 64000) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as TgUpdate) : null;
    } catch {
      return null;
    }
  }
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as TgUpdate) : null;
}

function webhookError(res: ApiResponse, status: number, code: string, ar: string, en: string): unknown {
  return res.status(status).json({ ok: false, code, ar, en });
}

function adminUrl(): string {
  const base = (env("PUBLIC_SITE_URL") || "https://kinetechtest.vercel.app").replace(/\/+$/, "");
  return base + "/#/admin/orders";
}

function statusMessage(order: OrderRow): string {
  const name = order.customer_name;
  const course = order.course_title;
  if (order.status === "contacted") return "أهلاً " + name + "، تواصلنا معاك بخصوص حجز كورس " + course + ". لو محتاج أي حاجة، رد علينا هنا.";
  if (order.status === "confirmed") return "أهلاً " + name + "، حجزك في كورس " + course + " اتأكد. هنتواصل معاك لتأكيد الموعد والدفع.";
  if (order.status === "paid") return "أهلاً " + name + "، وصلنا دفعتك لكورس " + course + ". بنراجعها وهنفعّل وصولك.";
  if (order.status === "completed") return "أهلاً " + name + "، تم إكمال حجزك في كورس " + course + ". أهلاً بيك.";
  if (order.status === "cancelled") return "أهلاً " + name + "، تم إلغاء حجزك في كورس " + course + ". لو ده مش مقصود، كلمنا.";
  return "أهلاً " + name + "، عندنا طلب حجز لكورس " + course + ". هنراجعه ونتواصل معاك.";
}

function whatsappStatusUrl(order: OrderRow): string {
  return "https://wa.me/" + order.whatsapp + "?text=" + encodeURIComponent(statusMessage(order));
}

function staffIds(): number[] {
  const raw = env("TELEGRAM_STAFF_IDS");
  if (!raw) return [];
  return raw.split(",").map((part) => Number(part.trim())).filter((id) => Number.isSafeInteger(id) && id > 0);
}

async function isStaff(service: TgDb, userId: number): Promise<boolean> {
  if (staffIds().includes(userId)) return true;
  const { data, error } = await service
    .from("telegram_staff")
    .select("active")
    .eq("telegram_user_id", userId)
    .maybeSingle();
  if (error) {
    emit("warn", "telegram.staff_read_failed", "staff read failed", { user_id: userId });
    return false;
  }
  return Boolean(data && (data as { active?: boolean }).active);
}

async function bumpLoginAttempts(service: TgDb, userId: number): Promise<number | null> {
  const windowStart = new Date(Math.floor(Date.now() / 600000) * 600000);
  const { data, error } = await service.rpc("bump_order_rate_limit", {
    p_key: "tg-login:" + userId,
    p_window_start: windowStart.toISOString(),
    p_limit: 5,
  });
  if (error) {
    emit("warn", "telegram.login_rate_failed", "login rate limit failed", { user_id: userId });
    return null;
  }
  return typeof data === "number" ? data : null;
}

async function grantStaff(service: TgDb, from: TgUser): Promise<boolean> {
  const name = (from.first_name || from.username || "staff").slice(0, 80);
  const insert = await service.from("telegram_staff").insert({
    telegram_user_id: from.id,
    name,
    role: "staff",
    active: true,
  });
  if (insert.error && insert.error.code !== "23505") {
    emit("error", "telegram.grant_failed", "staff grant failed", { user_id: from.id }, {
      code: "DB_001",
      type: "PostgresError",
      message: insert.error.message.slice(0, 200),
    });
    return false;
  }
  return isStaff(service, from.id);
}

function helpText(): string {
  return [
    "<b>أوامر البوت</b>",
    "/orders — آخر الطلبات",
    "/help — المساعدة",
    "",
    "كارت كل طلب فيه أزرار الحالة. تغيير الحالة بيجهز رسالة واتساب للطالب.",
  ].join("\n");
}

function startText(): string {
  return [
    "<b>مرحباً بك في KineTech</b>",
    "ده بوت متابعة الطلبات. اختار من الأوامر:",
    "/orders — آخر الطلبات",
    "/help — المساعدة",
  ].join("\n");
}

async function sendTelegram(chatId: number, text: string, markup?: TgButton[][]): Promise<boolean> {
  const result = await telegram("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(markup ? { reply_markup: { inline_keyboard: markup } } : {}),
  });
  return result?.ok === true;
}

async function answerCallback(id: string, text?: string, alert = false): Promise<void> {
  await telegram("answerCallbackQuery", { callback_query_id: id, text: text || "", show_alert: alert });
}

async function sendOrderList(service: TgDb, chatId: number): Promise<void> {
  const { data, error } = await service
    .from("orders")
    .select("code,course_title,customer_name,status,created_at")
    .order("created_at", { ascending: false })
    .limit(8);
  if (error) {
    await sendTelegram(chatId, "تعذر قراءة الطلبات. جرّب تاني.");
    return;
  }
  const rows = (data ?? []) as Array<{ code: string; course_title: string; customer_name: string; status: OrderStatus; created_at: string }>;
  if (rows.length === 0) {
    await sendTelegram(chatId, "مفيش طلبات لسه.");
    return;
  }
  const lines = ["<b>آخر الطلبات</b>"];
  for (const row of rows) {
    lines.push("");
    lines.push("<code>" + escapeHtml(row.code) + "</code> — " + escapeHtml(row.course_title));
    lines.push(escapeHtml(row.customer_name) + " · " + LABEL[row.status] + " · " + row.created_at.slice(0, 10));
  }
  await sendTelegram(chatId, lines.join("\n"), [[{ text: "لوحة الطلبات", url: adminUrl() }]]);
}

async function webhookHandler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  return withLogging(req, res, async (s) => {
    if (req.method !== "POST") return webhookError(s, 405, "VAL_001", "طريقة غير مسموحة.", "Method not allowed.");

    const webhookSecret = env("TELEGRAM_WEBHOOK_SECRET");
    // A webhook secret can also be derived from the bot token. Vercel stores
    // the token as sensitive (unreadable) and the secret is not always set;
    // deriving one keeps setWebhook possible without ever exposing the token.
    const botToken = env("TELEGRAM_BOT_TOKEN");
    const derivedSecret = botToken
      ? createHash("sha256").update(`telegram-webhook:${botToken}`).digest("hex")
      : "";
    const suppliedSecret = headerFirst(req.headers, "x-telegram-bot-api-secret-token");
    if (!webhookSecret && !derivedSecret) {
      return webhookError(s, 500, "SYS_002", "إعدادات البوت ناقصة.", "Bot configuration is missing.");
    }
    if (!sameSecret(webhookSecret, suppliedSecret) && !sameSecret(derivedSecret, suppliedSecret)) {
      return webhookError(s, 401, "AUTH_001", "مش مسموح.", "Not allowed.");
    }

    const url = env("SUPABASE_URL");
    const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey || !env("TELEGRAM_BOT_TOKEN")) {
      return webhookError(s, 500, "SYS_002", "إعدادات الخادم ناقصة.", "Server configuration is missing.");
    }

    const update = readTelegramBody(req);
    if (!update) return s.status(200).json({ ok: true });
    const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    try {
      const callback = update.callback_query;
      if (callback) {
        if (!(await isStaff(service, callback.from.id))) {
          await answerCallback(callback.id, "مش مسموح.", true);
          emit("warn", "telegram.callback_denied", "callback denied", { user_id: callback.from.id, update_id: update.update_id });
          return s.status(200).json({ ok: true });
        }
        const match = /^o:(KT-[A-Z0-9]{6}):(new|contacted|confirmed|paid|completed|cancelled)$/.exec(callback.data || "");
        if (!match) {
          await answerCallback(callback.id, "طلب غير معروف.", true);
          return s.status(200).json({ ok: true });
        }
        const code = match[1];
        const status = match[2] as OrderStatus;
        const { data: rpc, error: rpcError } = await service.rpc("apply_order_transition", {
          p_code: code,
          p_to: status,
          p_actor: "telegram",
          p_note: null,
          p_actor_id: null,
        });
        if (rpcError) {
          await answerCallback(callback.id, "تعذر تحديث الطلب. جرّب تاني.", true);
          emit("error", "telegram.transition_failed", "transition failed", { code, status }, {
            code: "DB_001",
            type: "PostgresError",
            message: rpcError.message.slice(0, 200),
          });
          return s.status(200).json({ ok: true });
        }
        const result = rpc as { ok?: boolean; error?: string; applied?: boolean };
        if (!result?.ok) {
          const message = result?.error === "invalid_transition" ? "التغيير ده مش مسموح من الحالة الحالية." : "الطلب مش موجود.";
          await answerCallback(callback.id, message, true);
          return s.status(200).json({ ok: true });
        }
        if (result.applied !== true) {
          await answerCallback(callback.id, "الحالة محدثة بالفعل.");
          return s.status(200).json({ ok: true });
        }

        const { data: after, error: afterError } = await service
          .from("orders")
          .select(ORDER_COLUMNS)
          .eq("code", code)
          .single();
        if (afterError || !after) {
          await answerCallback(callback.id, "تم التحديث، لكن تعذر قراءة الكارت.", true);
          return s.status(200).json({ ok: true });
        }
        const order = after as unknown as OrderRow;
        const chatId = callback.message?.chat.id;
        const messageId = callback.message?.message_id;
        let edited = false;
        if (chatId && messageId) {
          const edit = await telegram("editMessageText", {
            chat_id: chatId,
            message_id: messageId,
            text: cardText(order, "update"),
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: { inline_keyboard: keyboard(order) },
          });
          edited = edit?.ok === true;
          if (!edited) await sendTelegram(chatId, cardText(order, "update"), keyboard(order));
          await sendTelegram(
            chatId,
            "الحالة اتحدثت إلى <b>" + LABEL[order.status] + "</b>.\nاضغط الزرار لفتح واتساب الطالب بالرسالة الجاهزة.",
            [[{ text: "إرسال الحالة واتساب", url: whatsappStatusUrl(order) }]],
          );
        }
        const updateError = await service.from("orders").update({ telegram_error: edited ? null : "edit_failed" }).eq("id", order.id);
        if (updateError.error) emit("warn", "telegram.state_save_failed", "state save failed", { order_id: order.id });
        await answerCallback(callback.id, "تم تحديث الحالة.");
        emit("info", "telegram.transition", "telegram transition", { code, status, user_id: callback.from.id, edited });
        return s.status(200).json({ ok: true });
      }

      const message = update.message;
      if (!message || !message.from) return s.status(200).json({ ok: true });
      if (message.chat.type && message.chat.type !== "private") return s.status(200).json({ ok: true });

      const text = (message.text || "").trim();
      const command = text.split(/\s+/)[0].split("@")[0].toLowerCase();
      const authorized = await isStaff(service, message.from.id);

      if (!authorized) {
        if (!text || command === "/start" || command === "/help") {
          await sendTelegram(message.chat.id, "ابعت كلمة مرور البوت عشان تقدر تدير الطلبات.");
          return s.status(200).json({ ok: true });
        }
        const expected = env("TELEGRAM_ACCESS_PASSWORD");
        if (!expected) {
          await sendTelegram(message.chat.id, "دخول البوت مش مظبوط. كلم المسؤول.");
          emit("warn", "telegram.password_missing", "password missing", { user_id: message.from.id });
          return s.status(200).json({ ok: true });
        }
        const attempts = await bumpLoginAttempts(service, message.from.id);
        if (attempts === null) {
          await sendTelegram(message.chat.id, "تعذر التحقق دلوقتي. جرّب تاني.");
          return s.status(200).json({ ok: true });
        }
        if (attempts > 5) {
          await sendTelegram(message.chat.id, "محاولات كتير. جرّب تاني بعد 10 دقائق.");
          return s.status(200).json({ ok: true });
        }
        if (!sameSecret(text.slice(0, 200), expected)) {
          await sendTelegram(message.chat.id, "كلمة المرور غلط. فاضل " + Math.max(0, 5 - attempts) + " محاولة.");
          emit("warn", "telegram.password_failed", "password failed", { user_id: message.from.id, attempts });
          return s.status(200).json({ ok: true });
        }
        const granted = await grantStaff(service, message.from);
        if (!granted) {
          await sendTelegram(message.chat.id, "الحساب مش مفعّل. كلم المسؤول.");
          return s.status(200).json({ ok: true });
        }
        await sendTelegram(message.chat.id, startText());
        emit("info", "telegram.staff_granted", "staff granted", { user_id: message.from.id });
        return s.status(200).json({ ok: true });
      }

      if (command === "/orders") {
        await sendOrderList(service, message.chat.id);
      } else if (command === "/start") {
        await sendTelegram(message.chat.id, startText());
      } else {
        await sendTelegram(message.chat.id, helpText());
      }
      return s.status(200).json({ ok: true });
    } catch (error) {
      emit("error", "telegram.update_failed", "telegram update failed", { update_id: update.update_id }, {
        code: "SYS_001",
        type: error instanceof Error ? error.name : "Error",
        message: error instanceof Error ? error.message.slice(0, 300) : "unhandled error",
      });
      return s.status(200).json({ ok: true });
    }
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  if (headerFirst(req.headers, "x-telegram-bot-api-secret-token") !== "") return webhookHandler(req, res);
  return ordersHandler(req, res);
}
