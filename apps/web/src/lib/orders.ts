import type { Lang, Strings } from "../i18n";

export type OrderStatus =
  | "new"
  | "contacted"
  | "confirmed"
  | "paid"
  | "completed"
  | "cancelled";

export const ORDER_STATUSES: readonly OrderStatus[] = [
  "new",
  "contacted",
  "confirmed",
  "paid",
  "completed",
  "cancelled",
];

export type CourseOrder = {
  id: string;
  code: string;
  user_id: string | null;
  course_id: string | null;
  course_slug: string;
  course_title: string;
  customer_name: string;
  whatsapp: string;
  email: string;
  note: string | null;
  price_cents: number;
  status: OrderStatus;
  created_at: string;
  updated_at: string;
};

export type OrderEvent = {
  id: number;
  from_status: OrderStatus | null;
  to_status: OrderStatus;
  actor: string;
  note: string | null;
  at: string;
};

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && ORDER_STATUSES.includes(value as OrderStatus);
}

/**
 * Stores one international form of the number. Egyptian mobiles are the
 * common case (01x), but international numbers are kept as entered.
 */
export function normalizeWhatsapp(input: string): string | null {
  let digits = input.trim().replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (/^01[0125]\d{8}$/.test(digits)) return `20${digits.slice(1)}`;
  if (/^1[0125]\d{8}$/.test(digits)) return `20${digits}`;
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return digits;
}

export function formatWhatsapp(digits: string): string {
  return digits ? `+${digits}` : "";
}

export const SUPPORT_WHATSAPP = "201042031062";

/** Owner's InstaPay collection account. Public payment data, never credentials. */
export const INSTAPAY = {
  handle: "ahmedyousseftaha@instapay",
  holder: "Ahmed Youssef Taha",
  url: "https://ipn.eg/S/ahmedyousseftaha/instapay/0xdJfL",
} as const;

export function whatsappUrl(digits: string, text: string): string {
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function supportWhatsappUrl(text = ""): string {
  return whatsappUrl(SUPPORT_WHATSAPP, text);
}

export function formatOrderPrice(cents: number, lang: Lang): string {
  const value = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
  return lang === "ar" ? `${value} ج.م` : `EGP ${value}`;
}

export function formatOrderDate(value: string, lang: Lang): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  // A 24-hour clock avoids a meridiem marker, and stripping the bidi marks
  // below keeps the numeric date from flipping under RTL.
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    calendar: "gregory",
    numberingSystem: "latn",
    timeZone: "Africa/Cairo",
  })
    .format(date)
    // ar-EG inserts right-to-left marks around the numeric parts. Inside a
    // bidi-isolated span they flip day and month, so emit a neutral date.
    .replace(/[\u200e\u200f\u061c]/g, "")
    .replace(/،/g, ",");
}

export function orderStatusLabel(status: OrderStatus, t: Strings): string {
  return t.orders.status[status];
}

/** Mirrors the SQL transition function; used only to offer valid actions. */
export function nextStatuses(status: OrderStatus): readonly OrderStatus[] {
  switch (status) {
    case "new":
      return ["contacted", "confirmed", "paid", "cancelled"];
    case "contacted":
      return ["confirmed", "paid", "cancelled"];
    case "confirmed":
      return ["paid", "cancelled"];
    case "paid":
      return ["completed", "cancelled"];
    default:
      return [];
  }
}

function fill(template: string, order: CourseOrder): string {
  return template
    .replace(/\{name\}/g, order.customer_name)
    .replace(/\{code\}/g, order.code)
    .replace(/\{course\}/g, order.course_title);
}

export function orderStatusMessage(order: CourseOrder, status: OrderStatus, t: Strings): string {
  return fill(t.orders.wa[status], order);
}

export function whatsappStatusUrl(order: CourseOrder, status: OrderStatus, t: Strings): string {
  return whatsappUrl(order.whatsapp, orderStatusMessage(order, status, t));
}

export function instaPayWhatsappUrl(order: CourseOrder, t: Strings): string {
  return supportWhatsappUrl(fill(t.orders.payWaMsg, order));
}
