/* Web side of the hybrid shell bridge (2027-architecture.md §2.1).
 *
 * The web app is the UI; it never talks to the native side directly. It
 * posts JSON messages that the shell validates, and listens for the events
 * the shell dispatches back into the page.
 *
 * Detection uses the flag the shell injects before the page content loads
 * (a page cannot set it itself). The User-Agent suffix is only a hint — it
 * can be spoofed by any browser, so it is never trusted on its own.
 */

import {
  NATIVE_EVENT,
  NATIVE_FLAG,
  NATIVE_UA_MARK,
  parseMessage,
  type BridgeMessage,
  type NativeToWeb,
  type WebToNative,
} from "@kinetech/bridge";

declare global {
  interface Window {
    __KT_NATIVE__?: boolean;
    __KT_NATIVE_VERSION__?: number;
    /** Installed app version, injected by the native shell (semver). */
    __KT_APP_VERSION__?: string;
    /** "android" | "ios" — injected by the native shell. */
    __KT_APP_PLATFORM__?: string;
    ReactNativeWebView?: { postMessage: (message: string) => void };
  }
}

/** True when the page runs inside the KineTech native shell. */
export function isNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  return window[NATIVE_FLAG] === true;
}

/** Secondary hint only: the shell appends this to the User-Agent. */
export function hasNativeUserAgent(): boolean {
  if (typeof navigator === "undefined") return false;
  return navigator.userAgent.includes(NATIVE_UA_MARK);
}

/**
 * Open a page outside the app. The native shell only loads the app's own
 * origin, so a plain target="_blank" is dead there; hand the URL to the
 * shell instead. In a browser this keeps the normal new-tab behaviour.
 */
export function openExternal(url: string): void {
  if (isNativeApp()) {
    bridgeSend({ v: 1, type: "openExternal", url });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/**
 * Route every external link in the page through the shell. The shell blocks
 * navigation away from the app origin, so without this InstaPay and WhatsApp
 * links do nothing on a phone. One listener covers every page.
 */
export function installExternalLinks(): void {
  if (typeof document === "undefined" || !isNativeApp()) return;
  document.addEventListener(
    "click",
    (event) => {
      if (event.defaultPrevented) return;
      const node = event.target;
      if (!(node instanceof Element)) return;
      const anchor = node.closest('a[target="_blank"]');
      const href = anchor?.getAttribute("href") ?? "";
      if (!/^https?:\/\//i.test(href)) return;
      // Internal new-tab links stay in the app; only outside pages go out.
      if (new URL(href).origin === window.location.origin) return;
      event.preventDefault();
      openExternal(href);
    },
    true,
  );
}

/**
 * Installed native app version, as injected by the shell into the page.
 * Empty string when the shell did not inject one (older builds).
 */
export function nativeAppVersion(): string {
  if (typeof window === "undefined") return "";
  const v = window.__KT_APP_VERSION__;
  return typeof v === "string" ? v.trim() : "";
}

/** "android" | "ios" as injected by the shell; empty in a browser. */
export function nativeAppPlatform(): string {
  if (typeof window === "undefined") return "";
  const p = window.__KT_APP_PLATFORM__;
  return typeof p === "string" ? p.trim().toLowerCase() : "";
}

/** Send a message to the native shell. Returns false when not in the shell. */
export function bridgeSend(message: WebToNative): boolean {
  if (typeof window === "undefined") return false;
  const target = window.ReactNativeWebView;
  if (!target || typeof target.postMessage !== "function") return false;
  try {
    target.postMessage(JSON.stringify(message));
    return true;
  } catch {
    return false;
  }
}

/**
 * Listen for native → web messages of one type.
 * Returns an unsubscribe function.
 */
export function bridgeOn<T extends NativeToWeb["type"]>(
  type: T,
  handler: (message: Extract<NativeToWeb, { type: T }>) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    const message = parseMessage(detail) as BridgeMessage | null;
    if (!message) return;
    if (message.type !== type) return;
    handler(message as Extract<NativeToWeb, { type: T }>);
  };
  window.addEventListener(NATIVE_EVENT, listener);
  return () => window.removeEventListener(NATIVE_EVENT, listener);
}
