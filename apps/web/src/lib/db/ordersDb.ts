import { supabase } from "./client";
import { apiFetch } from "../http";
import type { CourseOrder, OrderEvent, OrderStatus } from "../orders";

const ORDER_COLUMNS =
  "id,code,user_id,course_id,course_slug,course_title,customer_name,whatsapp,email,note,price_cents,status,created_at,updated_at";

export type OrderApiError = {
  ok: false;
  code: string;
  ar: string;
  en: string;
  reason?: string;
  correlation_id?: string;
};

export type CreateOrderResult =
  | { ok: true; order: CourseOrder; telegram: boolean }
  | OrderApiError;

export type UpdateOrderResult =
  | { ok: true; status: OrderStatus; previous: OrderStatus; applied: boolean; telegram: boolean }
  | OrderApiError;

async function accessToken(): Promise<string | null> {
  const client = supabase();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

async function postOrder(body: Record<string, unknown>): Promise<unknown> {
  const token = await accessToken();
  if (!token) {
    return {
      ok: false,
      code: "AUTH_001",
      ar: "سجّل دخولك الأول.",
      en: "Sign in first.",
      reason: "not_signed_in",
    } satisfies OrderApiError;
  }
  const response = await apiFetch("/api/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  return response.json().catch(() => ({
    ok: false,
    code: "SYS_001",
    ar: "حصل خطأ غير متوقع. جرّب تاني.",
    en: "Unexpected error. Try again.",
  }));
}

export async function createOrderApi(input: {
  course_slug: string;
  customer_name: string;
  whatsapp: string;
  note: string;
  idempotency_key: string;
  lang: "ar" | "en";
}): Promise<CreateOrderResult> {
  return (await postOrder({ action: "create", ...input })) as CreateOrderResult;
}

export type CancelOrderResult =
  | { ok: true; order: CourseOrder; status: OrderStatus; previous: OrderStatus; applied: boolean }
  | OrderApiError;

/// A student may close their own booking only while it is still waiting on
/// them. Once the academy has confirmed, cancelling is a conversation with a
/// human, not a button.
export async function cancelOrderApi(code: string, lang: "ar" | "en"): Promise<CancelOrderResult> {
  return (await postOrder({ action: "cancel", code, lang })) as CancelOrderResult;
}

/// The student's bookings for one course, newest first. Cancelled rows are
/// kept: the course page needs them to tell "never booked" from "cancelled".
export async function myOrdersForCourseDb(slug: string): Promise<CourseOrder[]> {
  const client = supabase();
  if (!client) return [];
  const { data: session } = await client.auth.getSession();
  const userId = session.session?.user.id;
  if (!userId) return [];
  const { data, error } = await client
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("user_id", userId)
    .eq("course_slug", slug)
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) throw error;
  return (data ?? []) as CourseOrder[];
}

export async function updateOrderStatusApi(input: {
  code: string;
  status: OrderStatus;
  note: string;
}): Promise<UpdateOrderResult> {
  return (await postOrder({ action: "status", ...input })) as UpdateOrderResult;
}

export async function listMyOrdersDb(): Promise<CourseOrder[]> {
  const client = supabase();
  if (!client) return [];
  const { data: session } = await client.auth.getSession();
  const userId = session.session?.user.id;
  if (!userId) return [];
  const { data, error } = await client
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as CourseOrder[];
}

export async function getOrderDb(code: string): Promise<CourseOrder | null> {
  const client = supabase();
  if (!client) return null;
  const { data: session } = await client.auth.getSession();
  const userId = session.session?.user.id;
  if (!userId) return null;
  // Ticket URLs are owner-only. Admins read every order through the dashboard,
  // never through a student route, even though RLS allows them to.
  const { data, error } = await client
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("code", code.trim().toUpperCase())
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return (data as CourseOrder | null) ?? null;
}

export async function getOrderEventsDb(orderId: string): Promise<OrderEvent[]> {
  const client = supabase();
  if (!client) return [];
  const { data, error } = await client
    .from("order_events")
    .select("id,from_status,to_status,actor,note,at")
    .eq("order_id", orderId)
    .order("at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as OrderEvent[];
}

export async function listAdminOrdersDb(): Promise<CourseOrder[]> {
  const client = supabase();
  if (!client) return [];
  const { data, error } = await client
    .from("orders")
    .select(ORDER_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as CourseOrder[];
}
