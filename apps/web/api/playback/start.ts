// POST /api/playback/start — the ONLY path to a NATIVE playback URL.
// Request:  { video_id: "<uuid>" } + Authorization: Bearer <user JWT>
//           + x-kt-device-id: <uuid>   (the device the grant is bound to)
// Success:  { ok: true, grant: { url, expiresAt, email, phoneLast4, minutes,
//                                  viewsLeft, deviceId } }
// Failure:  { ok: false, code, ar, en }
//
// The grant goes to the native shell ONLY — never to the WebView, never to a
// log line, never to a student-facing string.
//
// SELF-CONTAINED ON PURPOSE: no relative imports of any kind, and no imports
// from our workspace packages either (see api/play.ts — Vercel's function
// bundler fails to load a workspace package at runtime: FUNCTION_INVOCATION_FAILED).
// The gate is the SAME one the web uses (request_play RPC + the single-session
// check), so a student without an enrolment is refused here too.
//
// Media sources: an R2 lesson is served by the Cloudflare Worker behind a
// short-lived, device-bound token (signed right here). A Drive/YouTube link
// is a web embed that a native player cannot play, so it is refused with
// NATIVE_UNSUPPORTED_SOURCE and keeps playing in the browser.
//
// The token signing below MIRRORS packages/playback-token/src/index.ts — keep
// the two in sync. The shared TEST_VECTOR (packages/playback-token) is asserted
// by apps/web/src/native/__tests__/api-grant.test.ts, so a drift between the
// two copies fails the build.

import { AsyncLocalStorage } from "node:async_hooks";
import { createClient } from "@supabase/supabase-js";

// Mirrors api/play.ts — keep in sync.
const R1_MAX = 5;
const R1_SECS = 30;
const R2_WARN = 120;
const R2_DENY = 240;
const R2_MINS = 60;
const R3_MAX = 3;
const REPEAT_SECS = 90;

/** Playback tokens live this long. */
const TOKEN_TTL_SECONDS = 2 * 60 * 60;

const TOKEN_VERSION = 1;

type GrantPayload = {
  v: number;
  lid: string;
  uid: string;
  did: string;
  exp: number;
};

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Sign a playback token (HMAC-SHA256 over the base64url payload). */
export async function signPlaybackGrant(
  payload: GrantPayload,
  secret: string,
): Promise<string> {
  if (secret === "") throw new Error("playback token: empty secret");
  const encoder = new TextEncoder();
  const body = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
  const signature = await crypto.subtle.sign("HMAC", key as never, encoder.encode(body));
  return `${body}.${base64UrlEncode(new Uint8Array(signature))}`;
}

/** The Worker playlist URL for a lesson, with the token attached.
 *  Mirrors R2Source in packages/video-source (keep in sync — the drift guard
 *  in apps/web/src/native/__tests__/api-grant.test.ts compares the two). */
export function r2PlaylistUrl(workerUrl: string, lessonId: string, token: string): string {
  const base = workerUrl.replace(/\/+$/, "");
  return `${base}/v/${encodeURIComponent(lessonId)}/index.m3u8?t=${encodeURIComponent(token)}`;
}

/** The Worker playlist URL for a lesson, with a fresh token. */
async function workerPlaylistUrl(
  lessonId: string,
  userId: string,
  deviceId: string,
): Promise<string | null> {
  const secret = getEnvVar("GRANT_SECRET");
  const workerUrl = getEnvVar("VIDEO_WORKER_BASE_URL").replace(/\/+$/, "");
  if (secret === "" || workerUrl === "") return null;
  const now = Math.floor(Date.now() / 1000);
  const token = await signPlaybackGrant(
    { v: TOKEN_VERSION, lid: lessonId, uid: userId, did: deviceId, exp: now + TOKEN_TTL_SECONDS },
    secret,
  );
  return r2PlaylistUrl(workerUrl, lessonId, token);
}

/** Which provider owns the lesson. The `source` column wins; before the
 *  migration is applied the stored marker decides (r2:... vs a Drive link). */
function kindOf(record: { source?: string | null; srcUrl?: string | null }): "r2" | "drive" {
  if (typeof record.source === "string" && record.source !== "") {
    return record.source === "r2" ? "r2" : "drive";
  }
  const marker = (record.srcUrl ?? "").trim().toLowerCase();
  return marker.startsWith("r2:") ? "r2" : "drive";
}

/** The media id inside the R2 bucket. The marker 'r2:<mediaId>' names it
 *  (the video row id is a uuid, the media path may be any id — e.g. a test
 *  lesson uploaded as 'test-001'). The token and the URL both use it. */
function mediaIdOf(record: { src_url?: string | null }, fallback: string): string {
  const marker = (record.src_url ?? "").trim();
  const match = /^r2:(.+)$/i.exec(marker);
  const id = match ? match[1].trim() : "";
  return id !== "" ? id : fallback;
}

type PlaybackErrorCode =
  | "INVALID_TOKEN"
  | "SESSION_MISMATCH"
  | "BANNED"
  | "NOT_ENROLLED"
  | "VIEW_CAP"
  | "RATE_LIMITED"
  | "SUSPICIOUS_DENY"
  | "NOT_FOUND"
  | "VIDEO_MISSING"
  | "NO_PROFILE"
  | "NATIVE_UNSUPPORTED_SOURCE"
  | "DEVICE_LIMIT"
  | "SERVER_ERROR"
  | "METHOD_NOT_ALLOWED"
  | "BAD_REQUEST"
  | "APP_001"
  | "LESSON_LOCKED";

const PLAYBACK_ERRORS: Record<PlaybackErrorCode, { status: number; ar: string; en: string }> = {
  INVALID_TOKEN: { status: 401, ar: "انتهت الجلسة — سجّل الدخول مرة أخرى.", en: "Session invalid — please sign in again." },
  SESSION_MISMATCH: { status: 401, ar: "تم تسجيل الدخول من جهاز آخر. تم تسجيل خروج هذا الجهاز.", en: "Signed in on another device. This device has been signed out." },
  BANNED: { status: 403, ar: "تم إيقاف هذا الحساب. تواصل مع الدعم.", en: "This account is suspended. Contact support." },
  NOT_ENROLLED: { status: 403, ar: "غير مسجل في هذا الكورس.", en: "Not enrolled in this course." },
  VIEW_CAP: { status: 403, ar: "وصلت للحد الأقصى للمشاهدات (3).", en: "Viewing limit reached (3 views)." },
  RATE_LIMITED: { status: 429, ar: "طلبات كثيرة جدًا — انتظر قليلًا وحاول مجددًا.", en: "Too many requests — wait a moment and retry." },
  SUSPICIOUS_DENY: { status: 403, ar: "تم رفض التشغيل لنشاط غير معتاد. تواصل مع الدعم.", en: "Playback denied for unusual activity. Contact support." },
  NOT_FOUND: { status: 404, ar: "الفيديو غير موجود.", en: "Video not found." },
  VIDEO_MISSING: { status: 404, ar: "ملف الفيديو غير مرفق بعد.", en: "Video file not attached yet." },
  NO_PROFILE: { status: 403, ar: "الحساب غير مكتمل. تواصل مع الدعم.", en: "Account incomplete. Contact support." },
  NATIVE_UNSUPPORTED_SOURCE: { status: 415, ar: "الدرس ده مش متاح في التطبيق بعد. تابعه من الموقع.", en: "This lesson isn't available in the app yet — watch it on the website." },
  DEVICE_LIMIT: { status: 403, ar: "الحساب ده مسجل على أجهزة كتير. سجّل الخروج من جهاز قديم وحاول تاني.", en: "This account is active on too many devices. Sign out on an old device and try again." },
  SERVER_ERROR: { status: 500, ar: "خطأ في الخادم — حاول مجددًا.", en: "Server error — please retry." },
  METHOD_NOT_ALLOWED: { status: 405, ar: "طريقة غير مسموحة.", en: "Method not allowed." },
  BAD_REQUEST: { status: 400, ar: "طلب غير صالح.", en: "Bad request." },
  APP_001: { status: 426, ar: "هذا الإصدار من التطبيق لم يعد مدعومًا. حدّث التطبيق للمتابعة.", en: "This app version is no longer supported. Update the app to continue." },
  LESSON_LOCKED: { status: 403, ar: "الدرس السابق لم يبدأ بعد.", en: "The previous lesson has not started yet." },
};

export type ApiRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
};


export type ApiResponse = {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => unknown;
  setHeader?: (name: string, value: string) => void;
};

// --- request logging boundary (mirrored: api files must stay self-contained) ---
const ROUTE = "/api/playback/start";
const REQ = new AsyncLocalStorage<string>();
type Level = "info" | "warn" | "error";
type LogError = { code: string; type: string; message: string };
const MIN_LEVEL: Record<Level, number> = { info: 20, warn: 30, error: 40 };

function logEnv(name: string): string {
  try {
    const g = globalThis as unknown as { process?: { env?: Record<string, string | undefined> } };
    const value = g.process?.env?.[name];
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

function emit(level: Level, event: string, msg: string, ctx: Record<string, unknown> = {}, error?: LogError): void {
  try {
    const min = logEnv("LOG_LEVEL") as Level;
    if (min in MIN_LEVEL && MIN_LEVEL[level] < MIN_LEVEL[min]) return;
    const id = REQ.getStore();
    const rec: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level,
      service: "kinetech-api",
      env: logEnv("VERCEL_ENV") || "dev",
      version: logEnv("VERCEL_GIT_COMMIT_SHA") || "dev",
      module: "api.playback.start",
      event,
      msg,
      ...(id ? { correlation_id: id } : {}),
      ctx,
    };
    if (error) rec.error = { ...error, cause: null, stack: null };
    process.stdout.write(`${JSON.stringify(rec)}\n`); // allow-print
  } catch {
    /* logging must never break a response */
  }
}

const WARN_CODE: Record<PlaybackErrorCode, string> = {
  INVALID_TOKEN: "AUTH_001",
  SESSION_MISMATCH: "AUTH_002",
  BANNED: "AUTH_002",
  NOT_ENROLLED: "AUTH_002",
  VIEW_CAP: "AUTH_002",
  RATE_LIMITED: "AUTH_002",
  SUSPICIOUS_DENY: "AUTH_002",
  NOT_FOUND: "SYS_002",
  VIDEO_MISSING: "SYS_002",
  NO_PROFILE: "AUTH_002",
  NATIVE_UNSUPPORTED_SOURCE: "VAL_001",
  DEVICE_LIMIT: "AUTH_002",
  SERVER_ERROR: "SYS_002",
  METHOD_NOT_ALLOWED: "VAL_001",
  BAD_REQUEST: "VAL_001",
  APP_001: "APP_001",
  LESSON_LOCKED: "AUTH_002",
};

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
    : `req_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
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

function getEnvVar(name: string): string {
  try {
    const g = globalThis as unknown as {
      process?: { env?: Record<string, string | undefined> };
    };
    const v = g.process?.env?.[name];
    return typeof v === "string" ? v : "";
  } catch {
    return "";
  }
}

function readEnv(): Env | null {
  const url = getEnvVar("SUPABASE_URL");
  const anonKey = getEnvVar("SUPABASE_ANON_KEY");
  const serviceKey = getEnvVar("SUPABASE_SERVICE_ROLE_KEY");
  if (url === "" || anonKey === "" || serviceKey === "") return null;
  return { url, anonKey, serviceKey };
}

/* Fail loudly at start-up when the playback delivery is not configured: a
 * missing secret or base URL must not look like "the student has no access". */
function assertVideoConfig(): void {
  const missing: string[] = [];
  if (getEnvVar("GRANT_SECRET") === "") missing.push("GRANT_SECRET");
  if (getEnvVar("VIDEO_WORKER_BASE_URL") === "") missing.push("VIDEO_WORKER_BASE_URL");
  if (missing.length > 0) {
    logError(
      `[api/playback] FATAL: missing server env ${missing.join(", ")} — ` +
        "R2 playback is disabled until they are set (see .env.example)",
    );
  }
}
assertVideoConfig();

function logError(tag: string): void {
  emit("warn", "api.config.invalid", tag, { route: ROUTE });
}

function fail(res: ApiResponse, code: PlaybackErrorCode, detail?: string): unknown {
  const e = PLAYBACK_ERRORS[code];
  emit("warn", "api.request.rejected", e.en, { route: ROUTE, code, detail: detail ?? null }, {
    code: WARN_CODE[code],
    type: "ApiError",
    message: e.en,
  });
  return res.status(e.status).json({ ok: false, code, ar: e.ar, en: e.en, correlation_id: REQ.getStore() ?? null });
}

function knownCode(code: string): PlaybackErrorCode {
  return (code as PlaybackErrorCode) in PLAYBACK_ERRORS ? (code as PlaybackErrorCode) : "SERVER_ERROR";
}

function bearer(headers: ApiRequest["headers"]): string | null {
  const raw = headers.authorization ?? headers.Authorization;
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (typeof v !== "string") return null;
  const m = v.match(/^Bearer\s+(.+)$/i);
  const token = m ? m[1].trim() : "";
  return token !== "" ? token : null;
}

function headerFirst(headers: ApiRequest["headers"], name: string): string {
  const raw = headers[name.toLowerCase()] ?? headers[name];
  const v = Array.isArray(raw) ? raw[0] : raw;
  return typeof v === "string" ? v : "";
}

const B64ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function base64UrlToBinary(input: string): string | null {
  try {
    let s = input.replace(/-/g, "+").replace(/_/g, "/");
    const pad = s.length % 4;
    if (pad === 1) return null;
    if (pad > 1) s += "=".repeat(4 - pad);
    const val = (ch: string): number => {
      if (ch === "=") return 0;
      return B64ABC.indexOf(ch);
    };
    let out = "";
    for (let i = 0; i < s.length; i += 4) {
      const a = val(s.charAt(i));
      const b = val(s.charAt(i + 1));
      const c = val(s.charAt(i + 2));
      const d = val(s.charAt(i + 3));
      if (a < 0 || b < 0 || c < 0 || d < 0) return null;
      const n = (a << 18) | (b << 12) | (c << 6) | d;
      out += String.fromCharCode((n >> 16) & 255, (n >> 8) & 255, n & 255);
    }
    if (s.endsWith("==")) out = out.slice(0, -2);
    else if (s.endsWith("=")) out = out.slice(0, -1);
    return out;
  } catch {
    return null;
  }
}

// ---- app_settings: native_gate (server-side, service-role only) ----
// Fail-open: a missing/unreadable gate never blocks a student.
type NativeGate = {
  gate_enabled: boolean;
  min_supported_version: string;
  force_update: boolean;
  message_ar: string;
  message_en: string;
};
const NATIVE_GATE_DEFAULT: NativeGate = {
  gate_enabled: true,
  min_supported_version: "0.0.0",
  force_update: false,
  message_ar: "",
  message_en: "",
};
let nativeGateCache: { value: NativeGate; at: number } | null = null;
const NATIVE_GATE_TTL_MS = 20_000;

function parseSemver(v: string): [number, number, number] | null {
  const m = String(v).trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}
function isVersionBelow(version: string, min: string): boolean {
  const a = parseSemver(version);
  const b = parseSemver(min);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] < b[i]) return true;
    if (a[i] > b[i]) return false;
  }
  return false;
}
function normalizeNativeGate(v: unknown): NativeGate {
  if (!v || typeof v !== "object" || Array.isArray(v)) return NATIVE_GATE_DEFAULT;
  const r = v as Record<string, unknown>;
  return {
    gate_enabled: typeof r.gate_enabled === "boolean" ? r.gate_enabled : NATIVE_GATE_DEFAULT.gate_enabled,
    min_supported_version: typeof r.min_supported_version === "string" ? r.min_supported_version : NATIVE_GATE_DEFAULT.min_supported_version,
    force_update: typeof r.force_update === "boolean" ? r.force_update : NATIVE_GATE_DEFAULT.force_update,
    message_ar: typeof r.message_ar === "string" ? r.message_ar : NATIVE_GATE_DEFAULT.message_ar,
    message_en: typeof r.message_en === "string" ? r.message_en : NATIVE_GATE_DEFAULT.message_en,
  };
}
async function nativeGateFromDb(admin: { from: (t: string) => any }): Promise<NativeGate> {
  const now = Date.now();
  if (nativeGateCache && now - nativeGateCache.at < NATIVE_GATE_TTL_MS) return nativeGateCache.value;
  try {
    const { data, error } = await admin
      .from("app_settings")
      .select("value")
      .eq("key", "native_gate")
      .maybeSingle();
    if (error || !data) return NATIVE_GATE_DEFAULT;
    const gate = normalizeNativeGate((data as { value?: unknown }).value);
    nativeGateCache = { value: gate, at: now };
    return gate;
  } catch {
    return NATIVE_GATE_DEFAULT;
  }
}

function jwtSessionId(jwt: string): string | null {
  const parts = jwt.split(".");
  if (parts.length !== 3) return null;
  const bin = base64UrlToBinary(parts[1]);
  if (!bin) return null;
  const m = bin.match(/"session_id"\s*:\s*"([^"]+)"/);
  const sid = m ? m[1].trim().toLowerCase() : "";
  return sid !== "" ? sid : null;
}

const UUID_RE = /^[0-9a-fA-F-]{36}$/;

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** How many devices may play for one account at the same time. */
const MAX_DEVICES = 2;
/** A device that has not played for this long is forgotten. */
const DEVICE_WINDOW_DAYS = 30;

/** Minimal view of the two queries the device limit needs. */
type LessonUnlockDb = {
  from: (table: string) => {
    select: (columns: string) => LessonUnlockQuery;
  };
};

type LessonUnlockQuery = {
  eq: (column: string, value: string | number) => LessonUnlockQuery;
  maybeSingle: () => PromiseLike<{ data?: unknown; error?: unknown }>;
};

// Sequential unlock (20261041 rule), mirrored from api/play.ts: lesson N
// opens once N-1 has STARTED. Denies ONLY on positive evidence — any read
// failure or missing row allows.
async function lessonUnlocked(admin: LessonUnlockDb, userId: string, videoId: string): Promise<boolean> {
  try {
    const { data: vRow, error: vErr } = await admin
      .from("videos")
      .select("id,course_id,sort_order")
      .eq("id", videoId)
      .maybeSingle();
    if (vErr || !vRow) return true;
    const v = vRow as { course_id?: string; sort_order?: number };
    if (typeof v.sort_order !== "number" || v.sort_order <= 0) return true;
    const { data: prof } = await admin
      .from("profiles")
      .select("role")
      .eq("id", userId)
      .maybeSingle();
    if ((prof as { role?: string } | null)?.role === "admin") return true;
    const { data: own } = await admin
      .from("video_views")
      .select("unlocked")
      .eq("user_id", userId)
      .eq("video_id", videoId)
      .maybeSingle();
    if ((own as { unlocked?: boolean } | null)?.unlocked === true) return true;
    const { data: prev } = await admin
      .from("videos")
      .select("id")
      .eq("course_id", v.course_id ?? "")
      .eq("sort_order", v.sort_order - 1)
      .maybeSingle();
    const prevId = (prev as { id?: string } | null)?.id;
    if (!prevId) return true;
    const { data: pv } = await admin
      .from("video_views")
      .select("views_count,done,unlocked")
      .eq("user_id", userId)
      .eq("video_id", prevId)
      .maybeSingle();
    const row = pv as { views_count?: number; done?: boolean; unlocked?: boolean } | null;
    if (!row) return false;
    return row.done === true || row.unlocked === true
      || (typeof row.views_count === "number" && row.views_count > 0);
  } catch {
    return true;
  }
}

type DeviceLimitDb = {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        gte: (
          column: string,
          value: string,
        ) => PromiseLike<{ data?: unknown; error?: unknown }>;
      };
    };
    upsert: (
      row: Record<string, unknown>,
      options: { onConflict: string },
    ) => PromiseLike<{ error?: { message?: string } | null }>;
  };
};

/**
 * Record the device and refuse when the account is spread too wide.
 * The table is optional: before the migration is applied the limit is simply
 * skipped (the lesson still plays) — the server logs that once.
 */
async function checkDeviceLimit(
  admin: DeviceLimitDb,
  userId: string,
  deviceId: string,
): Promise<boolean> {
  try {
    const { error: upsertError } = await admin.from("playback_devices").upsert(
      { user_id: userId, device_id: deviceId, last_seen: new Date().toISOString() },
      { onConflict: "user_id,device_id" },
    );
    if (upsertError) {
      // The table does not exist yet (migration not applied) -> no limit.
      logError("[api/playback] device limit skipped (playback_devices missing)");
      return true;
    }
    const since = new Date(Date.now() - DEVICE_WINDOW_DAYS * 24 * 3600 * 1000).toISOString();
    const result = (await admin
      .from("playback_devices")
      .select("device_id")
      .eq("user_id", userId)
      .gte("last_seen", since)) as { data?: unknown; error?: unknown };
    if (result.error) return true;
    const devices = (Array.isArray(result.data) ? result.data : []) as { device_id?: string }[];
    return devices.length <= MAX_DEVICES;
  } catch {
    return true;
  }
}

type PlayResult = {
  email: string;
  phone_last4: string;
  minutes: number;
  views_left: number;
};

/** Playback session audit (device bound). Best-effort: never blocks the grant. */
async function auditPlayback(
  admin: { from: (table: string) => { insert: (row: Record<string, unknown>) => unknown } },
  userId: string,
  videoId: string,
  ip: string,
  ua: string,
): Promise<void> {
  try {
    await admin.from("watch_events").insert({
      user_id: userId,
      video_id: videoId,
      ip,
      user_agent: ua,
      denied: false,
      reason: "native-playback",
    });
  } catch {
    /* audit best-effort */
  }
}

/** When the playback token stops working. */
function tokenExpiry(): string {
  return new Date((Date.now() + TOKEN_TTL_SECONDS * 1000)).toISOString();
}

/** The grant the native app receives: a short-lived media URL plus the
 *  watermark identity. The URL never reaches the WebView or a log line. */
function grantResponse(
  res: ApiResponse,
  url: string,
  expiresAt: string,
  play: PlayResult,
  deviceId: string,
): unknown {
  return res.status(200).json({
    ok: true,
    grant: {
      url,
      expiresAt,
      email: play.email,
      phoneLast4: play.phone_last4,
      minutes: play.minutes,
      viewsLeft: play.views_left,
      deviceId,
    },
  });
}

async function handle(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  if (req.method !== "POST") return fail(res, "METHOD_NOT_ALLOWED", "method");
  const env = readEnv();
  if (!env) return fail(res, "SERVER_ERROR", "env-missing");

  const token = bearer(req.headers);
  if (!token) return fail(res, "INVALID_TOKEN", "no-bearer");

  const deviceId = headerFirst(req.headers, "x-kt-device-id").trim().toLowerCase();
  if (!UUID_RE.test(deviceId)) return fail(res, "BAD_REQUEST", "device-id");

  const rawBody = typeof req.body === "string" ? safeJson(req.body) : req.body;
  const body = (rawBody ?? {}) as { video_id?: unknown };
  const videoId = typeof body.video_id === "string" ? body.video_id.trim() : "";
  if (!UUID_RE.test(videoId)) return fail(res, "BAD_REQUEST", "video-id");

  const userClient = createClient(env.url, env.anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return fail(res, "INVALID_TOKEN", "get-user");

  const sessionId = jwtSessionId(token);
  if (!sessionId) return fail(res, "SERVER_ERROR", "no-session-claim");

  const admin = createClient(env.url, env.serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  // Last hop only: earlier XFF entries are client-supplied and spoofable.
  const ip = headerFirst(req.headers, "x-forwarded-for").split(",").pop()?.trim() ?? "";
  // The device id rides along in the audit row (no schema change needed).
  const ua = `${headerFirst(req.headers, "user-agent").slice(0, 400)} kt-device`.slice(0, 500);

  // ---- Native app version gate (fail-open on config read errors) ---------
  const appPlatform = headerFirst(req.headers, "x-app-platform").toLowerCase().trim();
  const appVersion = headerFirst(req.headers, "x-app-version").trim();
  if (appPlatform === "android" || appPlatform === "ios") {
    const gate = await nativeGateFromDb(admin);
    if (gate.gate_enabled && gate.force_update && isVersionBelow(appVersion, gate.min_supported_version)) {
      emit("warn", "app_gate.blocked", "native app version below minimum", {
        route: ROUTE, appPlatform, appVersion, min: gate.min_supported_version,
      }, { code: "APP_001", type: "AppUpdateRequired", message: "native app version below minimum" });
      const ar = gate.message_ar.trim() || PLAYBACK_ERRORS.APP_001.ar;
      const en = gate.message_en.trim() || PLAYBACK_ERRORS.APP_001.en;
      return res.status(426).json({ ok: false, code: "APP_001", ar, en, correlation_id: REQ.getStore() ?? null });
    }
  }

  // Single-session gate — same rule as api/play.ts.
  const { data: sess, error: sessError } = await admin
    .from("active_sessions")
    .select("session_id")
    .eq("user_id", authData.user.id)
    .maybeSingle();
  if (sessError) return fail(res, "SERVER_ERROR", "sessions-read");
  const row = sess as { session_id: string } | null;
  if (row && String(row.session_id).toLowerCase() !== sessionId) {
    try {
      await admin.from("watch_events").insert({
        user_id: authData.user.id,
        video_id: videoId,
        ip,
        user_agent: ua,
        denied: true,
        reason: "session-mismatch",
      });
    } catch {
      /* audit best-effort */
    }
    return fail(res, "SESSION_MISMATCH");
  }

  // Device limit — checked BEFORE the gate so a refused device does not burn a view.
  const deviceAllowed = await checkDeviceLimit(
    admin as unknown as DeviceLimitDb,
    authData.user.id,
    deviceId,
  );
  if (!deviceAllowed) return fail(res, "DEVICE_LIMIT");

  // Sequential unlock: previous lesson must have started (before the gate,
  // so a locked lesson never burns a view or a rate-limit slot).
  if (!(await lessonUnlocked(admin as unknown as LessonUnlockDb, authData.user.id, videoId))) {
    return fail(res, "LESSON_LOCKED", "prev-not-started");
  }

  // The gate: entitlement, view cap, rate limits, watermark identity.
  const { data: playRows, error: rpcError } = await userClient.rpc("request_play", {
    p_video: videoId,
    p_session: sessionId,
    p_ip: ip,
    p_ua: ua,
    p_r1_max: R1_MAX,
    p_r1_secs: R1_SECS,
    p_r2_warn: R2_WARN,
    p_r2_deny: R2_DENY,
    p_r2_mins: R2_MINS,
    p_r3_max: R3_MAX,
    p_repeat_mins: REPEAT_SECS,
  });
  if (rpcError) return fail(res, "SERVER_ERROR", "request-play");
  const play = (Array.isArray(playRows) ? playRows[0] : playRows) as {
    ok: boolean;
    code: string;
    flagged: boolean;
    minutes: number;
    email: string;
    phone_last4: string;
    views_left: number;
  } | null;
  if (!play || !play.ok) return fail(res, knownCode(play?.code ?? ""), `gate-${play?.code ?? "empty"}`);

  // The real media location (service role only). The `source` column tells
  // us which provider owns the lesson; before the migration is applied the
  // stored marker decides (r2:... vs a Drive link).
  const { data: srcRow, error: srcError } = await admin
    .from("video_sources")
    .select("src_url, source")
    .eq("video_id", videoId)
    .maybeSingle();
  if (srcError) {
    // The `source` column may not exist yet (migration not applied) — fall
    // back to the old shape and infer the provider from the marker.
    const { data: legacyRow, error: legacyError } = await admin
      .from("video_sources")
      .select("src_url")
      .eq("video_id", videoId)
      .maybeSingle();
    if (legacyError) return fail(res, "SERVER_ERROR", "sources-read");
    const legacySrc = ((legacyRow as { src_url?: string } | null)?.src_url ?? "").trim();
    if (legacySrc === "") return fail(res, "VIDEO_MISSING");
    if (kindOf({ srcUrl: legacySrc }) === "r2") {
      const url = await workerPlaylistUrl(videoId, authData.user.id, deviceId);
      if (!url) return fail(res, "SERVER_ERROR", "worker-not-configured");
      await auditPlayback(admin, authData.user.id, videoId, ip, ua);
      return grantResponse(res, url, tokenExpiry(), play, deviceId);
    }
    return fail(res, "NATIVE_UNSUPPORTED_SOURCE");
  }

  const record = (srcRow ?? {}) as { src_url?: string; source?: string };
  const raw = (record.src_url ?? "").trim();
  if (raw === "") return fail(res, "VIDEO_MISSING");

  const kind = kindOf(record);

  if (kind === "r2") {
    // The media id comes from the 'r2:<mediaId>' marker (the R2 path is
    // keyed by it; the video row id stays the uuid the DB uses).
    const url = await workerPlaylistUrl(
      mediaIdOf(record, videoId),
      authData.user.id,
      deviceId,
    );
    if (!url) return fail(res, "SERVER_ERROR", "worker-not-configured");
    await auditPlayback(admin, authData.user.id, videoId, ip, ua);
    return grantResponse(res, url, tokenExpiry(), play, deviceId);
  }

  // Drive (or any other web embed): a native player cannot play it.
  return fail(res, "NATIVE_UNSUPPORTED_SOURCE");
}

export default function handler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  return withLogging(req, res, (s) => handle(req, s));
}
