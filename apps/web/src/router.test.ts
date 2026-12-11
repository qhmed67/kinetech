import { describe, expect, it } from "vitest";
import { legacyHashPath, parsePath } from "./router";

describe("parsePath", () => {
  it("maps the root and home anchors", () => {
    expect(parsePath("/")).toEqual({ name: "home" });
    expect(parsePath("/", "#services")).toEqual({ name: "home", anchor: "services" });
    expect(parsePath("/services")).toEqual({ name: "home", anchor: "services" });
  });

  it("ignores auth callback fragments instead of routing on them", () => {
    expect(parsePath("/", "#access_token=abc&refresh_token=def")).toEqual({ name: "home" });
  });

  it("maps catalog and course routes", () => {
    expect(parsePath("/courses")).toEqual({ name: "courses" });
    expect(parsePath("/courses/python-data")).toEqual({ name: "course", slug: "python-data" });
    expect(parsePath("/courses/python-data/watch/2")).toEqual({
      name: "watch",
      slug: "python-data",
      video: 2,
    });
    expect(parsePath("/courses/python-data/watch")).toEqual({
      name: "watch",
      slug: "python-data",
      video: 0,
    });
    expect(parsePath("/checkout/python-data")).toEqual({ name: "checkout", slug: "python-data" });
  });

  it("404s unknown slugs and malformed order codes", () => {
    expect(parsePath("/courses/does-not-exist")).toEqual({ name: "notfound" });
    expect(parsePath("/orders/nope")).toEqual({ name: "notfound" });
    expect(parsePath("/totally/unknown")).toEqual({ name: "notfound" });
  });

  it("maps orders, dashboard tabs, services and admin routes", () => {
    expect(parsePath("/orders")).toEqual({ name: "orders" });
    expect(parsePath("/orders/KT-ABC123")).toEqual({ name: "order", code: "KT-ABC123" });
    expect(parsePath("/dashboard/exams")).toEqual({ name: "dashboard", tab: "exams" });
    expect(parsePath("/dashboard")).toEqual({ name: "dashboard", tab: undefined });
    expect(parsePath("/services/design")).toEqual({ name: "service", slug: "design" });
    expect(parsePath("/admin/login")).toEqual({ name: "adminLogin" });
    expect(parsePath("/admin/orders")).toEqual({ name: "admin", page: "orders" });
    expect(parsePath("/admin")).toEqual({ name: "admin", page: "dashboard" });
    expect(parsePath("/baccalaureate")).toEqual({ name: "baccalaureate" });
    expect(parsePath("/privacy")).toEqual({ name: "privacy" });
  });
});

describe("legacyHashPath (old #/ links keep working)", () => {
  it("converts route hashes to paths, preserving query strings", () => {
    expect(legacyHashPath("#/courses")).toBe("/courses");
    expect(legacyHashPath("#/admin/orders?order=KT-ABC123")).toBe("/admin/orders?order=KT-ABC123");
    expect(legacyHashPath("#/courses/python-data/watch/2")).toBe("/courses/python-data/watch/2");
  });

  it("converts home-anchor hashes to fragment anchors", () => {
    expect(legacyHashPath("#/services")).toBe("/#services");
    expect(legacyHashPath("#/academy")).toBe("/#academy");
  });

  it("leaves auth callback fragments and plain anchors alone", () => {
    expect(legacyHashPath("#access_token=abc")).toBeNull();
    expect(legacyHashPath("#services")).toBeNull();
    expect(legacyHashPath("")).toBeNull();
    expect(legacyHashPath("#")).toBeNull();
  });
});
