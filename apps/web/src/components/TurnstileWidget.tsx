import { useEffect, useRef } from "react";
import { getTurnstileSiteKey } from "../lib/db/env";

/* Cloudflare Turnstile (explicit render). The token is single-use: callers
   pass resetKey changes to remount a fresh widget after every attempt.
   Renders nothing when the build has no site key (local dev w/o env). */

type TurnstileApi = {
  render: (el: HTMLElement, opts: {
    sitekey: string;
    callback: (token: string) => void;
    "expired-callback"?: () => void;
    "error-callback"?: () => void;
  }) => string;
  remove: (id: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loadPromise: Promise<void> | null = null;

function loadTurnstileApi(): Promise<void> {
  if (loadPromise) return loadPromise;
  loadPromise = new Promise<void>((resolve, reject) => {
    if (window.turnstile) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("turnstile-load-failed"));
    document.head.appendChild(script);
  });
  return loadPromise;
}

export function TurnstileWidget({
  onToken,
  resetKey,
}: {
  onToken: (token: string | null) => void;
  resetKey: number;
}) {
  const siteKey = getTurnstileSiteKey();
  const boxRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef(onToken);
  tokenRef.current = onToken;

  useEffect(() => {
    if (!siteKey || !boxRef.current) return;
    let widgetId: string | null = null;
    let cancelled = false;
    void loadTurnstileApi()
      .then(() => {
        if (cancelled || !boxRef.current || !window.turnstile) return;
        widgetId = window.turnstile.render(boxRef.current, {
          sitekey: siteKey,
          callback: (token: string) => tokenRef.current(token),
          "expired-callback": () => tokenRef.current(null),
          "error-callback": () => tokenRef.current(null),
        });
      })
      .catch(() => {
        if (!cancelled) tokenRef.current(null);
      });
    return () => {
      cancelled = true;
      if (widgetId && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          /* already gone */
        }
      }
    };
  }, [siteKey, resetKey]);

  if (!siteKey) return null;
  return <div ref={boxRef} />;
}

export function turnstileConfigured(): boolean {
  return getTurnstileSiteKey().length > 0;
}
