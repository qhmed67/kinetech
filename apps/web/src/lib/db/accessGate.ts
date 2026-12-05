import { supabase } from "./client";
import { courseIdBySlug } from "./coursesDb";

export type AccessState =
  | { kind: "free" }
  | { kind: "enrolled"; code?: string }
  | { kind: "requested"; code: string }
  | { kind: "unknown" };

export type AccessGate = { state: AccessState; retry: () => void };

/** course slug -> ticket code (open request) or "enrolled", for one list page. */
export type OwnedMap = Record<string, "enrolled" | string>;

/** Server order statuses that still hold a seat; "cancelled" releases it. */
const LIVE = ["new", "contacted", "confirmed", "paid", "completed"];

/**
 * Decides from the SERVER whether this student may book a course at all.
 * The enrolment table is the same row the database checks on insert, and the
 * live order is the row the API rejects a second request with — so the answer
 * here and the answer at booking time cannot drift for longer than one round
 * trip. Nobody may gate a booking on local state alone: the localStorage
 * mirror is written by the browser and a fresh device starts empty.
 */
export async function checkAccess(slug: string): Promise<AccessState> {
  const client = supabase();
  const { data: session } = (await client?.auth.getSession()) ?? { data: { session: null } };
  const user = session?.session?.user;
  if (!client || !user) return { kind: "free" };

  const courseId = await courseIdBySlug(slug);

  // Own rows only: RLS scopes both selects to the signed-in user, and the
  // course filter keeps the payload to one course. A slug that does not
  // resolve is an unreadable check, not a free course: answering "free"
  // would reopen the booking the gate exists to close.
  if (!courseId) return { kind: "unknown" };
  const { data: enrollment, error: enrollError } = await client
    .from("enrollments")
    .select("course_id")
    .eq("user_id", user.id)
    .eq("course_id", courseId)
    .maybeSingle();
  if (enrollError) return { kind: "unknown" };

  const { data: orders, error: orderError } = await client
    .from("orders")
    .select("code,status")
    .eq("user_id", user.id)
    .eq("course_slug", slug)
    .in("status", LIVE)
    .order("created_at", { ascending: false })
    .limit(1);
  if (orderError) return { kind: "unknown" };

  const live = (orders as Array<{ code: string; status: string }> | null)?.[0];
  if (live) return { kind: "requested", code: live.code };
  // A held seat outranks an open request: access is what the student came for.
  if (enrollment) return { kind: "enrolled" };
  return { kind: "free" };
}

/**
 * The same question for a whole catalog page, in two queries instead of two
 * per card. A slug missing from the map is bookable.
 */
export async function checkOwned(slugs: string[]): Promise<OwnedMap> {
  const client = supabase();
  const { data: session } = (await client?.auth.getSession()) ?? { data: { session: null } };
  const user = session?.session?.user;
  if (!client || !user || slugs.length === 0) return {};

  const [{ data: grants, error: grantError }, { data: orders, error: orderError }] = await Promise.all([
    client.from("enrollments").select("courses!inner(slug)").eq("user_id", user.id),
    client
      .from("orders")
      .select("code,status,course_slug")
      .eq("user_id", user.id)
      .in("course_slug", slugs)
      .in("status", LIVE)
      .order("created_at", { ascending: false }),
  ]);
  if (grantError || orderError) throw new Error("access check failed");

  const owned: OwnedMap = {};
  for (const row of (grants as Array<{
    courses: { slug: string } | Array<{ slug: string }>;
  }> | null) ?? []) {
    const slug = Array.isArray(row.courses) ? row.courses[0]?.slug : row.courses?.slug;
    if (slug) owned[slug] = "enrolled";
  }
  // Newest first, so the first row per course is the live ticket.
  for (const row of (orders as Array<{ code: string; course_slug: string }> | null) ?? []) {
    if (!owned[row.course_slug]) owned[row.course_slug] = row.code;
  }
  return owned;
}