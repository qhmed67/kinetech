import { useMemo, useState } from "react";
import {
  IconChevronDown,
  IconChevronUp,
  IconCircleCheck,
  IconLock,
  IconPlayerPlayFilled,
} from "@tabler/icons-react";
import { groupLessons } from "../lib/outline";

export type LessonState = "current" | "done" | "locked" | "todo";

export type OutlineLabels = {
  lessonsT: string;
  progressT: string;
  watchT: string;
  lockedT: string;
  doneT: string;
};

function StatusGlyph({ state }: { state: LessonState }) {
  if (state === "locked") return <IconLock size={18} stroke={1.8} aria-hidden="true" />;
  if (state === "done") return <IconCircleCheck size={19} stroke={1.9} aria-hidden="true" />;
  return <IconPlayerPlayFilled size={17} aria-hidden="true" />;
}

function LessonRow({
  index,
  title,
  state,
  labels,
  onOpen,
}: {
  index: number;
  title: string;
  state: LessonState;
  labels: OutlineLabels;
  onOpen: (index: number) => void;
}) {
  const locked = state === "locked";
  const badge = locked ? labels.lockedT : state === "done" ? labels.doneT : labels.watchT;

  return (
    <li className="relative min-w-0">
      <button
        type="button"
        disabled={locked}
        onClick={() => onOpen(index)}
        aria-current={state === "current" ? "true" : undefined}
        className="flex w-full min-w-0 items-center gap-3 rounded-[12px] px-2.5 py-2.5 text-start transition-colors hover:bg-white disabled:cursor-not-allowed disabled:hover:bg-transparent"
        style={{
          background: "color-mix(in srgb, var(--kt-line) 58%, white)",
          opacity: locked ? 0.55 : 1,
        }}
      >
        <span
          aria-hidden="true"
          className="grid h-9 w-9 flex-none place-items-center rounded-full bg-white"
          style={{ color: "var(--kt-deep)" }}
        >
          <StatusGlyph state={state} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[16px] font-bold" style={{ color: "var(--fg)" }}>
          {title}
        </span>
        <span
          className="flex-none rounded-[8px] px-2.5 py-1 text-[12px] font-bold text-white"
          style={{ background: "var(--kt-deep)" }}
        >
          {badge}
        </span>
      </button>
      {state === "current" && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-3 bottom-0 h-[3px] rounded-full"
          style={{ background: "var(--accent)" }}
        />
      )}
    </li>
  );
}

function LessonRows({
  items,
  modules,
  labels,
  stateOf,
  onOpen,
}: {
  items: number[];
  modules: { t: string; d: string }[];
  labels: OutlineLabels;
  stateOf: (index: number) => LessonState;
  onOpen: (index: number) => void;
}) {
  return (
    <ul className="grid min-w-0 gap-2">
      {items.map((i) => (
        <LessonRow
          key={i}
          index={i}
          title={modules[i]?.t ?? ""}
          state={stateOf(i)}
          labels={labels}
          onOpen={onOpen}
        />
      ))}
    </ul>
  );
}

/**
 * Course curriculum for the lesson view: one accordion widget per subject,
 * and its lessons open directly beneath that widget. The subject of the open
 * lesson starts expanded; a subject with no name stays a flat, always-visible
 * list so its lessons can never be lost.
 */
export function CourseOutline({
  modules,
  sections,
  labels,
  currentIndex,
  stateOf,
  doneOf,
  onOpen,
}: {
  modules: { t: string; d: string }[];
  sections: string[];
  labels: OutlineLabels;
  currentIndex: number;
  stateOf: (index: number) => LessonState;
  doneOf: (index: number) => boolean;
  onOpen: (index: number) => void;
}) {
  const groups = useMemo(() => groupLessons(sections), [sections]);
  const [pick, setPick] = useState<{ at: number; key: string } | null>(null);
  const currentKey = groups.find((g) => g.title !== "" && g.items.includes(currentIndex))?.key ?? "";
  // The student may open another subject; that choice holds until the lesson
  // changes, then the subject of the open lesson wins again.
  const openKey = pick && pick.at === currentIndex ? pick.key : currentKey;

  return (
    <section
      aria-label={labels.lessonsT}
      className="min-w-0 rounded-[24px] border bg-white p-4 sm:p-5"
      style={{ borderColor: "var(--kt-line)" }}
    >
      <h2 className="px-1 text-[24px] font-bold" style={{ fontFamily: "var(--font-display)", color: "var(--fg)" }}>
        {labels.lessonsT}
      </h2>

      <div className="mt-4 grid gap-3">
        {groups.map((g) => {
          if (g.title === "") {
            return (
              <LessonRows
                key={g.key}
                items={g.items}
                modules={modules}
                labels={labels}
                stateOf={stateOf}
                onOpen={onOpen}
              />
            );
          }

          const open = openKey === g.key;
          const done = g.items.reduce((n, i) => n + (doneOf(i) ? 1 : 0), 0);
          const progress = `${done}/${g.items.length}`;

          return (
            <div key={g.key} className="grid min-w-0 gap-2">
              <button
                type="button"
                onClick={() => setPick({ at: currentIndex, key: open ? "" : g.key })}
                aria-expanded={open}
                className="flex w-full min-w-0 items-center gap-3 rounded-[16px] px-4 py-3.5 text-start transition-colors"
                style={{
                  background: open ? "var(--kt-deep)" : "color-mix(in srgb, var(--kt-line) 55%, white)",
                  color: open ? "#fff" : "var(--fg)",
                }}
              >
                <span className="min-w-0 flex-1 truncate text-[16px] font-bold">{g.title}</span>
                {!open && (
                  <span
                    className="num flex-none text-[14px] font-bold"
                    dir="ltr"
                    aria-label={`${labels.progressT}: ${progress}`}
                    style={{ color: "var(--fg)" }}
                  >
                    ({progress})
                  </span>
                )}
                <span
                  aria-hidden="true"
                  className="grid h-8 w-8 flex-none place-items-center rounded-full"
                  style={{
                    background: open
                      ? "color-mix(in srgb, var(--kt-deep) 72%, white)"
                      : "var(--kt-deep)",
                    color: "#fff",
                  }}
                >
                  {open ? <IconChevronDown size={16} stroke={2} /> : <IconChevronUp size={16} stroke={2} />}
                </span>
              </button>
              {open && (
                <LessonRows
                  items={g.items}
                  modules={modules}
                  labels={labels}
                  stateOf={stateOf}
                  onOpen={onOpen}
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
