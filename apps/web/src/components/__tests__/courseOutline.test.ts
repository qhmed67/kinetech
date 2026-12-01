import { describe, expect, it } from "vitest";
import { groupLessons } from "../../lib/outline";

describe("groupLessons", () => {
  it("collapses consecutive lessons that share a subject", () => {
    const groups = groupLessons(["First", "First", "Second"]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toEqual({ key: "sec:First:0", title: "First", items: [0, 1] });
    expect(groups[1]).toEqual({ key: "sec:Second:2", title: "Second", items: [2] });
  });

  it("keeps lessons without a subject flat and out of the subject list", () => {
    const groups = groupLessons(["", "", "Second"]);
    expect(groups[0].title).toBe("");
    expect(groups[0].items).toEqual([0, 1]);
    expect(groups[1].title).toBe("Second");
  });

  it("starts a new group when the subject changes back", () => {
    const groups = groupLessons(["First", "Second", "First"]);
    expect(groups.map((g) => g.title)).toEqual(["First", "Second", "First"]);
    expect(groups[2].items).toEqual([2]);
  });

  it("ignores blank subjects and keeps every lesson exactly once", () => {
    const sections = ["  ", "First", "  ", ""];
    const groups = groupLessons(sections);
    const items = groups.flatMap((g) => g.items);
    expect(items.sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    expect(groups.filter((g) => g.title !== "")).toHaveLength(1);
  });
});
