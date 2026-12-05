import { useEffect, useState } from "react";
import { checkAccess, type AccessGate } from "../lib/db/accessGate";

/**
 * Ask the server once per course (and again on a retry) whether this student
 * already holds it or already has a request in. `null` means "still asking",
 * which every caller must render as "waiting", never as "you may book" —
 * that window is exactly where a fast click slips a second booking through.
 */
export function useAccessGate(slug: string): AccessGate {
  const [state, setState] = useState<AccessGate["state"] | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    void checkAccess(slug)
      .then((next) => {
        if (alive) setState(next);
      })
      .catch(() => {
        if (alive) setState({ kind: "unknown" });
      });
    return () => {
      alive = false;
    };
  }, [slug, attempt]);

  return { state: state ?? { kind: "unknown" }, retry: () => setAttempt((n) => n + 1) };
}