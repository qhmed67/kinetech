import { expect, test } from "@playwright/test";

/* The student-facing order pages must fail closed: no session means the
   static sign-in page, with the original hash preserved for the return trip. */

test("checkout sends signed-out students to sign in and keeps the return route", async ({ page }) => {
  await page.context().clearCookies();
  await page.goto("/#/checkout/python-data");
  await expect.poll(async () => page.url(), { timeout: 15000 }).toContain("signin.html");
  await expect.poll(async () => page.url(), { timeout: 15000 }).toContain("next=");
  await expect(page.locator("#signinForm")).toBeVisible();
});

test("orders and tickets redirect signed-out visitors to sign in", async ({ page }) => {
  await page.context().clearCookies();
  await page.goto("/#/orders");
  await expect.poll(async () => page.url(), { timeout: 15000 }).toContain("signin.html");
  await page.goto("/#/orders/KT-ABC123");
  await expect.poll(async () => page.url(), { timeout: 15000 }).toContain("signin.html");
});
