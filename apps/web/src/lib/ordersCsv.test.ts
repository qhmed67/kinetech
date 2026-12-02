import { describe, expect, it } from "vitest";
import { STR } from "../i18n";
import { ordersToCsv } from "./ordersCsv";
import type { CourseOrder } from "./orders";

function order(overrides: Partial<CourseOrder> = {}): CourseOrder {
  return {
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
    ...overrides,
  };
}

describe("ordersToCsv", () => {
  it("writes a BOM, English headers, CRLF rows, and the status label", () => {
    const csv = ordersToCsv([order()], STR.en);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.endsWith("\r\n")).toBe(true);
    const lines = csv.slice(1).split("\r\n").filter(Boolean);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('"Code","Created","Status","Student","WhatsApp","Email","Course","Price EGP","Note"');
    expect(lines[1]).toContain('"KT-ABC123"');
    expect(lines[1]).toContain('"New request"');
    expect(lines[1]).toContain('"1250.50"');
    expect(lines[1]).toContain('"Python Basics"');
  });

  it("uses Arabic headers and status labels when asked", () => {
    const csv = ordersToCsv([order({ status: "cancelled" })], STR.ar);
    expect(csv).toContain('"الكود"');
    expect(csv).toContain('"ملغي"');
    expect(csv).toContain('"السعر بالجنيه"');
  });

  it("neutralises spreadsheet formulas and keeps phone numbers as text", () => {
    const csv = ordersToCsv(
      [
        order({
          customer_name: '=HYPERLINK("https://evil.test","click")',
          note: "-2+3",
          email: "@bad.test",
        }),
      ],
      STR.en,
    );
    expect(csv).toContain('"\'=HYPERLINK(""https://evil.test"",""click"")"');
    expect(csv).toContain('"\'-2+3"');
    expect(csv).toContain('"\'@bad.test"');
    expect(csv).toContain("\"'+201012345678\"");
  });

  it("quotes embedded quotes, commas, and newlines", () => {
    const csv = ordersToCsv([order({ note: 'said "hi", then\nleft', customer_name: "Doe, Jane" })], STR.en);
    expect(csv).toContain('"Doe, Jane"');
    expect(csv).toContain('"said ""hi"", then\nleft"');
  });

  it("writes an empty note as an empty quoted field", () => {
    const csv = ordersToCsv([order()], STR.en);
    expect(csv).toContain("\"'+201012345678\"");
    expect(csv.trimEnd().endsWith('""')).toBe(true);
  });
});
