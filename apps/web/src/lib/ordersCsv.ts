import type { Strings } from "../i18n";
import { orderStatusLabel, type CourseOrder } from "./orders";

/**
 * Excel opens a UTF-8 CSV correctly only with a BOM. Every field is quoted,
 * and leading formula characters are neutralised because the customer
 * controls their name and note.
 */
export function ordersToCsv(orders: readonly CourseOrder[], t: Strings): string {
  const headers = [
    t.orders.admin.csv.code,
    t.orders.admin.csv.created,
    t.orders.admin.csv.status,
    t.orders.admin.csv.student,
    t.orders.admin.csv.whatsapp,
    t.orders.admin.csv.email,
    t.orders.admin.csv.course,
    t.orders.admin.csv.price,
    t.orders.admin.csv.note,
  ];
  const rows = orders.map((order) => [
    order.code,
    order.created_at,
    orderStatusLabel(order.status, t),
    order.customer_name,
    `+${order.whatsapp}`,
    order.email,
    order.course_title,
    (order.price_cents / 100).toFixed(2),
    order.note ?? "",
  ]);
  const body = [headers, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
  return `\uFEFF${body}\r\n`;
}

function cell(value: string): string {
  const formulaSafe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}
