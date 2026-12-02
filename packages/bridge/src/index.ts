/* Typed, versioned messages between the web UI and the native shell
 * (2027-architecture.md §2.3).
 *
 * Rules that both sides MUST honour:
 *   1. Messages carry ids only — never a URL, a token, a licence or a path.
 *   2. The version must match, unknown types are dropped, and a malformed
 *      payload is never partially executed.
 *   3. Nothing a peer sends is ever evaluated as code or used as a path.
 */

export const BRIDGE_VERSION = 1;

export type WebToNative =
  | { v: 1; type: "playVideo"; lessonId: string }
  | { v: 1; type: "authCode"; code: string }
  | { v: 1; type: "logout" }
  | { v: 1; type: "downloadLesson"; lessonId: string }
  /**
   * The identity the native layer floats over the playback (the page got it
   * from the server grant — the native side never asks for it again, so no
   * extra view is burned).
   */
  | { v: 1; type: "watermark"; email: string; phoneLast4: string }
  /**
   * The page announces an expanded player overlay (native shell only): the
   * shell uses it so the hardware back button can collapse the overlay via
   * `closeExpand` instead of leaving the app.
   */
  | { v: 1; type: "player-fullscreen"; expanded: boolean }
/**
 * Open a site the page cannot open itself: the WebView only allows the app's
 * own origin, so anything else (an InstaPay page, WhatsApp) is handed to the
 * shell, which opens it in the device browser. https and wa.me only.
 */
| { v: 1; type: "openExternal"; url: string };

export type NativeToWeb =
  | { v: 1; type: "playerClosed"; lessonId: string; progressSec: number }
  | { v: 1; type: "deviceStatus"; ok: boolean; reason?: string }
  | { v: 1; type: "downloadState"; lessonId: string; state: "queued" | "done" | "failed" }
  /** The shell asks the page to collapse the expanded player overlay. */
  | { v: 1; type: "closeExpand" }
  /**
   * The shell reports that it landed on the orientation it locked: the
   * WebView is about to report it via resize. The page re-measures/reconciles.
   */
  | { v: 1; type: "player-orientation-settled"; orientation: "landscape" | "portrait"; seq: number };

export type BridgeMessage = WebToNative | NativeToWeb;

/** Custom event the shell dispatches inside the page for native → web. */
export const NATIVE_EVENT = "kt:native";

/** Flag the shell injects before the page content loads. */
export const NATIVE_FLAG = "__KT_NATIVE__";

/** User-Agent marker the shell appends (a hint only, never trusted alone). */
export const NATIVE_UA_MARK = "KineTechApp/";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/** Parse + validate a raw payload (string or object) from the peer side. */
export function parseMessage(raw: unknown): BridgeMessage | null {
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!isRecord(data)) return null;
  if (data.v !== BRIDGE_VERSION) return null;
  const type = data.type;
  if (typeof type !== "string") return null;

  switch (type) {
    case "playVideo":
    case "downloadLesson":
      return isNonEmptyString(data.lessonId)
        ? { v: 1, type, lessonId: data.lessonId }
        : null;
    case "authCode":
      return isNonEmptyString(data.code) ? { v: 1, type, code: data.code } : null;
    case "watermark":
      return typeof data.email === "string" && typeof data.phoneLast4 === "string"
        ? { v: 1, type, email: data.email, phoneLast4: data.phoneLast4 }
        : null;
    case "logout":
      return { v: 1, type };
    case "playerClosed":
      return isNonEmptyString(data.lessonId) && typeof data.progressSec === "number"
        ? { v: 1, type, lessonId: data.lessonId, progressSec: data.progressSec }
        : null;
    case "deviceStatus":
      return typeof data.ok === "boolean"
        ? {
            v: 1,
            type,
            ok: data.ok,
            reason: typeof data.reason === "string" ? data.reason : undefined,
          }
        : null;
    case "downloadState":
      return isNonEmptyString(data.lessonId) &&
        (data.state === "queued" || data.state === "done" || data.state === "failed")
        ? { v: 1, type, lessonId: data.lessonId, state: data.state }
        : null;
    case "player-fullscreen":
      return typeof data.expanded === "boolean" ? { v: 1, type, expanded: data.expanded } : null;
    case "openExternal": {
      // Only absolute https pages or wa.me deep links leave the shell: the
      // handler on the native side opens the system browser, so anything
      // else (a custom scheme, a javascript: URL) must never get through.
      if (!isNonEmptyString(data.url) || data.url.length > 2048) return null;
      try {
        const url = new URL(data.url);
        const allowed =
          url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "wa.me");
        return allowed ? { v: 1, type, url: url.toString() } : null;
      } catch {
        return null;
      }
    }
    case "player-orientation-settled":
      return (
        (data.orientation === "landscape" || data.orientation === "portrait") &&
        typeof data.seq === "number"
          ? { v: 1, type, orientation: data.orientation, seq: data.seq }
          : null
      );
    default:
      // Unknown types are dropped — never forwarded, never executed.
      return null;
  }
}

export function isWebToNative(message: BridgeMessage): message is WebToNative {
  return (
    message.type === "playVideo" ||
    message.type === "authCode" ||
    message.type === "logout" ||
    message.type === "downloadLesson" ||
    message.type === "watermark" ||
    message.type === "player-fullscreen" ||
    message.type === "openExternal"
  );
}

export function isNativeToWeb(message: BridgeMessage): message is NativeToWeb {
  return (
    message.type === "playerClosed" ||
    message.type === "deviceStatus" ||
    message.type === "downloadState" ||
    message.type === "closeExpand" ||
    message.type === "player-orientation-settled"
  );
}

/* ---------------------------------------------------------------------------
 * Playback grant (native side only).
 *
 * The grant is issued by the server for ONE device and ONE lesson. It carries
 * a short-lived media URL — it must never travel to the WebView, never be
 * logged and never be rendered to the student.
 * ------------------------------------------------------------------------- */

export type PlaybackGrant = {
  /** Short-lived media URL for the native player. */
  url: string;
  /** ISO timestamp when the URL stops working. */
  expiresAt: string;
  /** Watermark identity (email + last 4 of the phone). */
  email: string;
  phoneLast4: string;
  /** Lesson length in minutes (server truth). */
  minutes: number;
  /** Views left for this lesson (server truth). */
  viewsLeft: number;
  /** The device the grant was issued for. */
  deviceId: string;
};

/** Codes the server answers with when a native playback cannot start. */
export type PlaybackDenied =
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
  | "SERVER_ERROR";

export type PlaybackResult =
  | { ok: true; grant: PlaybackGrant }
  | { ok: false; code: PlaybackDenied; ar: string; en: string };

/** Validate the server answer before it reaches the player. */
export function parsePlaybackResult(raw: unknown): PlaybackResult | null {
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!isRecord(data)) return null;
  if (data.ok === false) {
    const code = typeof data.code === "string" ? data.code : "SERVER_ERROR";
    return {
      ok: false,
      code: code as PlaybackDenied,
      ar: typeof data.ar === "string" ? data.ar : "",
      en: typeof data.en === "string" ? data.en : "",
    };
  }
  if (data.ok !== true) return null;
  if (!isRecord(data.grant)) return null;
  const g = data.grant;
  if (!isNonEmptyString(g.url)) return null;
  if (typeof g.expiresAt !== "string") return null;
  if (typeof g.email !== "string" || typeof g.phoneLast4 !== "string") return null;
  if (typeof g.minutes !== "number" || typeof g.viewsLeft !== "number") return null;
  if (typeof g.deviceId !== "string") return null;
  return {
    ok: true,
    grant: {
      url: g.url,
      expiresAt: g.expiresAt,
      email: g.email,
      phoneLast4: g.phoneLast4,
      minutes: g.minutes,
      viewsLeft: g.viewsLeft,
      deviceId: g.deviceId,
    },
  };
}
