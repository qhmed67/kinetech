import { useEffect, useState } from "react";
import { checkOwned, type OwnedMap } from "../lib/db/accessGate";

/** List-page answers for a whole catalog in one round trip. `null` means
    "not asked yet" — a caller must wait, never offer a booking on it. */
export function useOwnedSlugs(slugs: string[]): OwnedMap | null {
  const [owned, setOwned] = useState<OwnedMap | null>(null);
  const key = slugs.join(",");

  useEffect(() => {
    if (!key) return;
    let alive = true;
    void checkOwned(key.split(","))
      .then((next) => {
        if (alive) setOwned(next);
      })
      .catch(() => {
        if (alive) setOwned(null);
      });
    return () => {
      alive = false;
    };
  }, [key]);

  return owned;
}