import { describe, expect, it } from "vitest";
import { STR } from "../i18n";
import {
  formatOrderDate,
  formatOrderPrice,
  formatWhatsapp,
  isOrderStatus,
  nextStatuses,
  normalizeWhatsapp,
  orderStatusLabel,
  orderStatusMessage,
  supportWhatsappUrl,
  whatsappStatusUrl,
  type CourseOrder,
} from "./orders";

const order: CourseOrder = {
  id: "o1",
  code: "KT-ABC123",
  user_id: "u1",
  course_id: "c1",
  course_slug: "python",
  course_title: "Python Basics",
  customer_name: "Ahmed",
  whatsapp: "201012345678",
  email: "ahmed@example.com",
  note: null,
  price_cents: 125050,
  status: "new",
  created_at: "2026-12-02T20:00:00.000Z",
  updated_at: "2026-12-02T20:00:00.000Z",
};

describe("normalizeWhatsapp", () => {
  it("normalises Egyptian mobiles and international prefixes", () => {
    expect(normalizeWhatsapp("01012345678")).toBe("201012345678");
    expect(normalizeWhatsapp("+20 101 234 5678")).toBe("201012345678");
    expect(normalizeWhatsapp("0020 101 234 5678")).toBe("201012345678");
    expect(normalizeWhatsapp("1012345678")).toBe("201012345678");
    expect(normalizeWhatsapp("+44 7911 123456")).toBe("447911123456");
  });

  it("rejects empty, short, and non-numeric input", () => {
    expect(normalizeWhatsapp("")).toBeNull();
    expect(normalizeWhatsapp("12345")).toBeNull();
    expect(normalizeWhatsapp("not a phone")).toBeNull();
    expect(normalizeWhatsapp("0123456789")).toBeNull();
  });
});

describe("order presentation", () => {
  it("formats the stored digits and price in both languages", () => {
    expect(formatWhatsapp(order.whatsapp)).toBe("+201012345678");
    expect(formatOrderPrice(order.price_cents, "en")).toBe("EGP 1,250.50");
    expect(formatOrderPrice(order.price_cents, "ar")).toBe("1,250.50 ج.م");
  });

  it("formats dates in Cairo with Latin digits", () => {
    const en = formatOrderDate(order.created_at, "en");
    expect(en).toContain("2026");
    expect(en).toContain("22:00");
    expect(formatOrderDate(order.created_at, "ar")).toContain("22:00");
    expect(formatOrderDate("not-a-date", "en")).toBe("");
  });

  it("labels statuses and offers only the SQL matrix transitions", () => {
    expect(orderStatusLabel("new", STR.en)).toBe("New request");
    expect(orderStatusLabel("cancelled", STR.ar)).toBe("ملغي");
    expect(nextStatuses("new")).toEqual(["contacted", "confirmed", "paid", "cancelled"]);
    expect(nextStatuses("paid")).toEqual(["completed", "cancelled"]);
    expect(nextStatuses("completed")).toEqual([]);
    expect(nextStatuses("cancelled")).toEqual([]);
  });

  it("fills the WhatsApp template and encodes the URL", () => {
    const message = orderStatusMessage(order, "new", STR.en);
    expect(message).toContain("Ahmed");
    expect(message).toContain("KT-ABC123");
    expect(message).toContain("Python Basics");
    expect(message).not.toContain("{name}");
    expect(message).not.toContain("{course}");

    const url = whatsappStatusUrl(order, "new", STR.ar);
    expect(url.startsWith("https://wa.me/201012345678?text=")).toBe(true);
    expect(url).toContain(encodeURIComponent("KT-ABC123"));
    expect(supportWhatsappUrl()).toBe("https://wa.me/201042031062?text=");
  });

  it("validates status strings from the wire", () => {
    expect(isOrderStatus("paid")).toBe(true);
    expect(isOrderStatus("refunded")).toBe(false);
    expect(isOrderStatus(null)).toBe(false);
  });
});
