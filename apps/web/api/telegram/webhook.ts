// POST /api/telegram/webhook — staff-only order controls in Telegram.
// Self-contained: no relative/workspace imports (Vercel bundler).
// The bot password is an env value, never source. No update text is logged.

import { timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

type ApiRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};
type ApiResponse = {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => unknown;
};
type OrderStatus = "new" | "contacted" | "confirmed" | "paid" | "completed" | "cancelled";
type TgUser = { id: number; first_name?: string; username?: string; is_bot?: boolean };
type TgChat = { id: number; type?: string };
type TgMessage = { message_id: number; chat: TgChat; from?: TgUser; text?: string };
type TgCallback = { id: string; from: TgUser; message?: TgMessage; data?: string };
type TgUpdate = { update_id?: number; message?: TgMessage; callback_query?: TgCallback };

const ROUTE = "/api/telegram/webhook";
const ORDER_COLUMNS =
  "id,code,user_id,course_id,course_slug,course_title,customer_name,whatsapp,email,note,price_cents,status,created_at,updated_at";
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

function env(name: string): string {
  try {
    const g = globalThis as unknown as { process?: { env?: Record<string, string | undefined> } };
    const value = g.process?.env?.[name];
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

function log(level: "info" | "warn" | "error", event: string, ctx: Record<string, unknown> = {}, error?: { code: string; type: string; message: string }): void {
  try {
    const record: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level,
      service: "kinetech-api",
      env: env("VERCEL_ENV") || "dev",
      version: env("VERCEL_GIT_COMMIT_SHA") || "dev",
      module: "api.telegram.webhook",
      route: ROUTE,
      event,
      ctx,
    };
    if (error) record.error = { ...error, cause: null, stack: null };
    process.stdout.write(JSON.stringify(record) + "\n"); // allow-print
  } catch {
    /* logging never breaks a response */
  }
}

function header(headers: ApiRequest["headers"], name: string): string {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name) {
      const v = Array.isArray(value) ? value[0] : value;
      return typeof v === "string" ? v : "";
    }
  }
  return "";
}

function sameSecret(a: string, b: string): boolean {
  if (!a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function readBody(req: ApiRequest): TgUpdate | null {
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

function jsonError(res: ApiResponse, status: number, code: string, ar: string, en: string): unknown {
  return res.status(status).json({ ok: false, code, ar, en });
}

type OrderRow = {
  id: string;
  code: string;
  course_slug: string;
  course_title: string;
  customer_name: string;
  whatsapp: string;
  email: string;
  note: string | null;
  price_cents: number;
  status: OrderStatus;
  created_at: string;
  telegram_chat_id?: string | null;
  telegram_message_id?: string | null;
};

type TgButton = { text: string; url?: string; callback_data?: string };
type TgApiResult = { ok?: boolean; result?: unknown; description?: string };

async function tg(method: string, payload: Record<string, unknown>): Promise<TgApiResult | null> {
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
    return (await response.json()) as TgApiResult;
  } catch (error) {
    return { ok: false, description: error instanceof Error ? error.message.slice(0, 160) : "telegram failed" };
  } finally {
    clearTimeout(timer);
  }
}

async function send(chatId: number, text: string, markup?: TgButton[][]): Promise<boolean> {
  const result = await tg("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(markup ? { reply_markup: { inline_keyboard: markup } } : {}),
  });
  return result?.ok === true;
}

async function answer(id: string, text?: string, alert = false): Promise<void> {
  await tg("answerCallbackQuery", { callback_query_id: id, text: text || "", show_alert: alert });
}

type Db = SupabaseClient<any, "public", "public", any, any>;

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function priceLabel(cents: number): string {
  return (cents / 100).toFixed(2) + " جنيه";
}

function siteUrl(): string {
  return (env("PUBLIC_SITE_URL") || "https://kinetechtest.vercel.app").replace(/\/+$/, "");
}

function ticketUrl(code: string): string {
  return siteUrl() + "/#/orders/" + code;
}

function adminUrl(): string {
  return siteUrl() + "/#/admin/orders";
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

function keyboard(order: OrderRow): TgButton[][] {
  const rows: TgButton[][] = [];
  rows.push([{ text: "واتساب الطالب", url: "https://wa.me/" + order.whatsapp }]);
  rows.push([{ text: "فتح التذكرة", url: ticketUrl(order.code) }]);
  const buttons = NEXT[order.status].map((status) => ({ text: BUTTON[status], callback_data: "o:" + order.code + ":" + status }));
  if (buttons.length > 0) rows.push(buttons.slice(0, 2));
  if (buttons.length > 2) rows.push(buttons.slice(2));
  return rows;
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

async function isStaff(service: Db, userId: number): Promise<boolean> {
  if (staffIds().includes(userId)) return true;
  const { data, error } = await service
    .from("telegram_staff")
    .select("active")
    .eq("telegram_user_id", userId)
    .maybeSingle();
  if (error) {
    log("warn", "telegram.staff_read_failed", { user_id: userId });
    return false;
  }
  return Boolean(data && (data as { active?: boolean }).active);
}

async function bumpLoginAttempts(service: Db, userId: number): Promise<number | null> {
  const windowStart = new Date(Math.floor(Date.now() / 600000) * 600000);
  const { data, error } = await service.rpc("bump_order_rate_limit", {
    p_key: "tg-login:" + userId,
    p_window_start: windowStart.toISOString(),
    p_limit: 5,
  });
  if (error) {
    log("warn", "telegram.login_rate_failed", { user_id: userId });
    return null;
  }
  return typeof data === "number" ? data : null;
}

async function grantStaff(service: Db, from: TgUser): Promise<boolean> {
  const name = (from.first_name || from.username || "staff").slice(0, 80);
  const insert = await service.from("telegram_staff").insert({
    telegram_user_id: from.id,
    name,
    role: "staff",
    active: true,
  });
  if (insert.error && insert.error.code !== "23505") {
    log("error", "telegram.grant_failed", { user_id: from.id }, {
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

async function sendOrderList(service: Db, chatId: number): Promise<void> {
  const { data, error } = await service
    .from("orders")
    .select("code,course_title,customer_name,status,created_at")
    .order("created_at", { ascending: false })
    .limit(8);
  if (error) {
    await send(chatId, "تعذر قراءة الطلبات. جرّب تاني.");
    return;
  }
  const rows = (data ?? []) as Array<{ code: string; course_title: string; customer_name: string; status: OrderStatus; created_at: string }>;
  if (rows.length === 0) {
    await send(chatId, "مفيش طلبات لسه.");
    return;
  }
  const lines = ["<b>آخر الطلبات</b>"];
  for (const row of rows) {
    lines.push("");
    lines.push("<code>" + escapeHtml(row.code) + "</code> — " + escapeHtml(row.course_title));
    lines.push(escapeHtml(row.customer_name) + " · " + LABEL[row.status] + " · " + row.created_at.slice(0, 10));
  }
  await send(chatId, lines.join("\n"), [[{ text: "لوحة الطلبات", url: adminUrl() }]]);
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  if (req.method !== "POST") return jsonError(res, 405, "VAL_001", "طريقة غير مسموحة.", "Method not allowed.");

  const webhookSecret = env("TELEGRAM_WEBHOOK_SECRET");
  const suppliedSecret = header(req.headers, "x-telegram-bot-api-secret-token");
  if (!webhookSecret) return jsonError(res, 500, "SYS_002", "إعدادات البوت ناقصة.", "Bot configuration is missing.");
  if (!sameSecret(webhookSecret, suppliedSecret)) return jsonError(res, 401, "AUTH_001", "مش مسموح.", "Not allowed.");

  const url = env("SUPABASE_URL");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey || !env("TELEGRAM_BOT_TOKEN")) {
    return jsonError(res, 500, "SYS_002", "إعدادات الخادم ناقصة.", "Server configuration is missing.");
  }

  const update = readBody(req);
  if (!update) return res.status(200).json({ ok: true });
  const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const callback = update.callback_query;
    if (callback) {
      if (!(await isStaff(service, callback.from.id))) {
        await answer(callback.id, "مش مسموح.", true);
        log("warn", "telegram.callback_denied", { user_id: callback.from.id, update_id: update.update_id });
        return res.status(200).json({ ok: true });
      }
      const match = /^o:(KT-[A-Z0-9]{6}):(new|contacted|confirmed|paid|completed|cancelled)$/.exec(callback.data || "");
      if (!match) {
        await answer(callback.id, "طلب غير معروف.", true);
        return res.status(200).json({ ok: true });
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
        await answer(callback.id, "تعذر تحديث الطلب. جرّب تاني.", true);
        log("error", "telegram.transition_failed", { code, status }, {
          code: "DB_001",
          type: "PostgresError",
          message: rpcError.message.slice(0, 200),
        });
        return res.status(200).json({ ok: true });
      }
      const result = rpc as { ok?: boolean; error?: string; applied?: boolean };
      if (!result?.ok) {
        const message = result?.error === "invalid_transition" ? "التغيير ده مش مسموح من الحالة الحالية." : "الطلب مش موجود.";
        await answer(callback.id, message, true);
        return res.status(200).json({ ok: true });
      }
      if (result.applied !== true) {
        await answer(callback.id, "الحالة محدثة بالفعل.");
        return res.status(200).json({ ok: true });
      }

      const { data: after, error: afterError } = await service
        .from("orders")
        .select(ORDER_COLUMNS)
        .eq("code", code)
        .single();
      if (afterError || !after) {
        await answer(callback.id, "تم التحديث، لكن تعذر قراءة الكارت.", true);
        return res.status(200).json({ ok: true });
      }
      const order = after as unknown as OrderRow;
      const chatId = callback.message?.chat.id;
      const messageId = callback.message?.message_id;
      let edited = false;
      if (chatId && messageId) {
        const edit = await tg("editMessageText", {
          chat_id: chatId,
          message_id: messageId,
          text: cardText(order, "update"),
          parse_mode: "HTML",
          disable_web_page_preview: true,
          reply_markup: { inline_keyboard: keyboard(order) },
        });
        edited = edit?.ok === true;
        if (!edited) await send(chatId, cardText(order, "update"), keyboard(order));
        await send(
          chatId,
          "الحالة اتحدثت إلى <b>" + LABEL[order.status] + "</b>.\nاضغط الزرار لفتح واتساب الطالب بالرسالة الجاهزة.",
          [[{ text: "إرسال الحالة واتساب", url: whatsappStatusUrl(order) }]],
        );
      }
      const updateError = await service.from("orders").update({ telegram_error: edited ? null : "edit_failed" }).eq("id", order.id);
      if (updateError.error) log("warn", "telegram.state_save_failed", { order_id: order.id });
      await answer(callback.id, "تم تحديث الحالة.");
      log("info", "telegram.transition", { code, status, user_id: callback.from.id, edited });
      return res.status(200).json({ ok: true });
    }

    const message = update.message;
    if (!message || !message.from) return res.status(200).json({ ok: true });
    if (message.chat.type && message.chat.type !== "private") return res.status(200).json({ ok: true });

    const text = (message.text || "").trim();
    const command = text.split(/\s+/)[0].split("@")[0].toLowerCase();
    const authorized = await isStaff(service, message.from.id);

    if (!authorized) {
      if (!text || command === "/start" || command === "/help") {
        await send(message.chat.id, "ابعت كلمة مرور البوت عشان تقدر تدير الطلبات.");
        return res.status(200).json({ ok: true });
      }
      const expected = env("TELEGRAM_ACCESS_PASSWORD");
      if (!expected) {
        await send(message.chat.id, "دخول البوت مش مظبوط. كلم المسؤول.");
        log("warn", "telegram.password_missing", { user_id: message.from.id });
        return res.status(200).json({ ok: true });
      }
      const attempts = await bumpLoginAttempts(service, message.from.id);
      if (attempts === null) {
        await send(message.chat.id, "تعذر التحقق دلوقتي. جرّب تاني.");
        return res.status(200).json({ ok: true });
      }
      if (attempts > 5) {
        await send(message.chat.id, "محاولات كتير. جرّب تاني بعد 10 دقائق.");
        return res.status(200).json({ ok: true });
      }
      if (!sameSecret(text.slice(0, 200), expected)) {
        await send(message.chat.id, "كلمة المرور غلط. فاضل " + Math.max(0, 5 - attempts) + " محاولة.");
        log("warn", "telegram.password_failed", { user_id: message.from.id, attempts });
        return res.status(200).json({ ok: true });
      }
      const granted = await grantStaff(service, message.from);
      if (!granted) {
        await send(message.chat.id, "الحساب مش مفعّل. كلم المسؤول.");
        return res.status(200).json({ ok: true });
      }
      await send(message.chat.id, startText());
      log("info", "telegram.staff_granted", { user_id: message.from.id });
      return res.status(200).json({ ok: true });
    }

    if (command === "/orders") {
      await sendOrderList(service, message.chat.id);
    } else if (command === "/start") {
      await send(message.chat.id, startText());
    } else {
      await send(message.chat.id, helpText());
    }
    return res.status(200).json({ ok: true });
  } catch (error) {
    log("error", "telegram.update_failed", { update_id: update.update_id }, {
      code: "SYS_001",
      type: error instanceof Error ? error.name : "Error",
      message: error instanceof Error ? error.message.slice(0, 300) : "unhandled error",
    });
    return res.status(200).json({ ok: true });
  }
}


