import { useEffect, useState } from "react";
import { supabase } from "../lib/db/client";

/** The order statuses that still hold a seat; "cancelled" releases it. */
const LIVE = ["new", "contacted", "confirmed", "paid", "completed"];

/** Newest live ticket per course slug, so an enrolled student can still
    reach the receipt the enrolment came from. `null` means "not asked yet". */
export function useTicketSlugs(slugs: string[]): Record<string, string> | null {
  const [codes, setCodes] = useState<Record<string, string> | null>(null);
  const key = slugs.join(",");

  useEffect(() => {
    if (!key) return;
    let alive = true;
    const run = async () => {
      const client = supabase();
      const { data: session } = (await client?.auth.getSession()) ?? { data: { session: null } };
      const user = session?.session?.user;
      if (!client || !user) {
        if (alive) setCodes({});
        return;
      }
      const { data, error } = await client
        .from("orders")
        .select("code,course_slug,status")
        .eq("user_id", user.id)
        .in("course_slug", key.split(","))
        .in("status", LIVE)
        .order("created_at", { ascending: false });
      if (!alive) return;
      if (error) {
        setCodes(null);
        return;
      }
      const next: Record<string, string> = {};
      // Newest first, so the first row per course is the live ticket.
      for (const row of (data as Array<{ code: string; course_slug: string }> | null) ?? []) {
        if (!next[row.course_slug]) next[row.course_slug] = row.code;
      }
      setCodes(next);
    };
    void run();
    return () => {
      alive = false;
    };
  }, [key]);

  return codes;
}
