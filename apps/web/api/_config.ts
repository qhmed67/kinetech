// Canonical playback-guard thresholds + error catalog for POST /api/play
// and POST /api/session-register.
//
// NOTE: api/*.ts are SELF-CONTAINED (no relative imports — Vercel's bundler
// chokes on them) and carry inline copies of these values. This file is the
// readable source of truth plus the thresholds asserted by tests — change
// all three together (config.ts, api/play.ts, request_play() SQL defaults in
// supabase/migrations/20261032_play_security_core.sql).
// Every error below is bilingual (AR first in UI) with an explicit code the
// client switches on (not on message text).

export const PLAY = {
  /** R1: max play requests per window before 429. */
  r1Max: 5,
  /** R1 window, seconds. */
  r1Secs: 30,
  /** R2: distinct-minutes sum over trailing window that only FLAGS. */
  r2Warn: 120,
  /** R2: distinct-minutes sum that DENIES. */
  r2Deny: 240,
  /** R2 trailing window, minutes. */
  r2Mins: 60,
  /** R3: distinct IPs in 24h that only FLAGS (mobile networks rotate). */
  r3Max: 3,
  /** Duplicate-guard window, SECONDS: same video+session inside this burns
      nothing (aborted retries, double mounts). Human rewatches always burn. */
  repeatSecs: 90,
} as const;

export type PlayErrorCode =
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
  | "BAD_REQUEST"
  | "SERVER_ERROR"
  | "METHOD_NOT_ALLOWED"
  | "SYS_003"
  | "APP_001"
  | "TOO_MANY_SESSIONS"
  | "TOO_MANY_DEVICES"
  | "LESSON_LOCKED";

export const PLAY_ERRORS: Record<PlayErrorCode, { status: number; ar: string; en: string }> = {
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
  BAD_REQUEST: { status: 400, ar: "طلب غير صالح.", en: "Bad request." },
  SERVER_ERROR: { status: 500, ar: "خطأ في الخادم — حاول مجددًا.", en: "Server error — please retry." },
  METHOD_NOT_ALLOWED: { status: 405, ar: "طريقة غير مسموحة.", en: "Method not allowed." },
  SYS_003: { status: 503, ar: "البث المباشر غير متاح — جرّب الفيديو العادي.", en: "Direct Drive is not enabled on this deployment — try the normal Drive player." },
  APP_001: { status: 426, ar: "هذا الإصدار من التطبيق لم يعد مدعومًا. حدّث التطبيق للمتابعة.", en: "This app version is no longer supported. Update the app to continue." },
  TOO_MANY_SESSIONS: { status: 403, ar: "عدد الجلسات المفتوحة تجاوز الحد المسموح. أغلق جلسات أخرى أو تواصل مع الدعم.", en: "Too many open sessions for this account. Close another session or contact support." },
  TOO_MANY_DEVICES: { status: 403, ar: "عدد الأجهزة المفتوحة تجاوز الحد المسموح. تواصل مع الدعم.", en: "Too many devices are playing at once. Contact support." },
  LESSON_LOCKED: { status: 403, ar: "الدرس السابق لم يبدأ بعد.", en: "The previous lesson has not started yet." },
};
