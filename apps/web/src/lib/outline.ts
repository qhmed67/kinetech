export type OutlineGroup = { key: string; title: string; items: number[] };

/**
 * Lessons grouped by their subject. Consecutive lessons that share a subject
 * title collapse into one group; lessons without a subject stay flat and are
 * always visible, because a student must never lose the list they navigate.
 */
export function groupLessons(sections: string[]): OutlineGroup[] {
  const groups: OutlineGroup[] = [];
  sections.forEach((raw, i) => {
    const title = (raw ?? "").trim();
    const last = groups[groups.length - 1];
    if (title !== "" && last && last.title === title) {
      last.items.push(i);
      return;
    }
    if (title !== "") {
      groups.push({ key: `sec:${title}:${i}`, title, items: [i] });
      return;
    }
    if (last && last.title === "") {
      last.items.push(i);
      return;
    }
    groups.push({ key: `flat:${i}`, title: "", items: [i] });
  });
  return groups;
}
