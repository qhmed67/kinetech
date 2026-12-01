import { useMemo, useState } from "react";
import { IconChevronDown, IconChevronUp, IconCircleCheck, IconLock, IconPlayerPlayFilled } from "@tabler/icons-react";
import { groupLessons } from "../lib/outline";
import type { VideoView } from "../store";

export type LessonState = "current" | "done" | "locked" | "todo";

export type OutlineLabels = {
  lessonsT: string;
  progressT: string;
  min: string;
  assignT: string;
  examT: string;
  lockedT: string;
  doneT: string;
  currentT: string;
  subjectListT: string;
};

function StatusGlyph({ state }: { state: LessonState }) {
  if (state === "locked") return <IconLock size={18} stroke={1.8} aria-hidden="true" />;
  if (state === "done") return <IconCircleCheck size={18} stroke={1.9} aria-hidden="true" />;
  return <IconPlayerPlayFilled size={18} aria-hidden="true" />;
}

function LessonRow({
  index,
  title,
  mins,
  hasAssign,
  hasExam,
  state,
  labels,
  onOpen,
}: {
  index: number;
  title: string;
  mins: number;
  hasAssign: boolean;
  hasExam: boolean;
  state: LessonState;
  labels: OutlineLabels;
  onOpen: (index: number) => void;
}) {
  const locked = state === "locked";
  const glyphColor =
    state === "done" ? "var(--kt-teal)" : state === "current" ? "var(--accent)" : "var(--muted)";
  const stateLabel =
    state === "locked" ? labels.lockedT : state === "done" ? labels.doneT : state === "current" ? labels.currentT : "";

  return (
    <li>
      <button
        type="button"
        disabled={locked}
        onClick={() => onOpen(index)}
        title={stateLabel || title}
        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start transition-colors"
        style={{
          borderBottom: state === "current" ? "2px solid var(--accent)" : "2px solid transparent",
          opacity: locked ? 0.6 : 1,
        }}
      >
        <span className="flex flex-none" style={{ color: glyphColor }}>
          <StatusGlyph state={state} />
        </span>
        <span className="min-w-0 flex-1">
          <span
            className="block truncate text-sm"
            style={{
              color: state === "current" ? "var(--accent)" : "var(--fg)",
              fontWeight: state === "current" ? 700 : 500,
            }}
          >
            {title}
          </span>
        </span>
        {hasAssign && (
          <span
            className="flex-none rounded-full px-2 py-0.5 text-[11px] font-bold"
            style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
          >
            {labels.assignT}
          </span>
        )}
        {hasExam && (
          <span
            className="flex-none rounded-full px-2 py-0.5 text-[11px] font-bold"
            style={{ background: "var(--teal-soft)", color: "var(--kt-deep)" }}
          >
            {labels.examT}
          </span>
        )}
        <span
          className="num flex-none text-xs"
          dir="ltr"
          style={{ color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}
        >
          {mins} {labels.min}
        </span>
      </button>
    </li>
  );
}

/**
 * Course curriculum for the lesson view: the lessons of the active subject on
 * top, every subject with its progress below. Server-locked lessons stay
 * disabled so the unlock chain keeps its single owner.
 */
export function CourseOutline({
  modules,
  sections,
  videos,
  labels,
  currentIndex,
  stateOf,
  onOpen,
}: {
  modules: { t: string; d: string }[];
  sections: string[];
  videos: VideoView[];
  labels: OutlineLabels;
  currentIndex: number;
  stateOf: (index: number) => LessonState;
  onOpen: (index: number) => void;
}) {
  const groups = useMemo(() => groupLessons(sections), [sections]);
  const subjects = useMemo(() => groups.filter((g) => g.title !== ""), [groups]);
  const flat = useMemo(
    () => groups.filter((g) => g.title === "").flatMap((g) => g.items),
    [groups],
  );

  const currentKey = subjects.find((g) => g.items.includes(currentIndex))?.key ?? "";
  // The student may browse another subject; the choice holds until the lesson
  // changes, then the subject of the open lesson wins again.
  const [pick, setPick] = useState<{ at: number; key: string } | null>(null);
  const activeKey = pick && pick.at === currentIndex ? pick.key : currentKey;

  const active = subjects.find((g) => g.key === activeKey) ?? subjects[0];
  const shown = [...(active?.items ?? []), ...flat];

  const doneIn = (items: number[]) => items.filter((i) => stateOf(i) === "done").length;
  const doneAll = doneIn(modules.map((_, i) => i));

  return (
    <div className="rounded-[20px] border bg-white p-3" style={{ borderColor: "var(--kt-line)" }}>
      <div className="flex items-center justify-between gap-3 px-2 pb-2 pt-1">
        <h2 className="text-sm font-bold" style={{ fontFamily: "var(--font-display)" }}>
          {labels.lessonsT}
        </h2>
        <span
          className="num text-xs"
          style={{ color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}
          aria-label={labels.progressT}
        >
          {doneAll} / {modules.length}
        </span>
      </div>

      <ul className="grid gap-0.5">
        {shown.map((i) => {
          const v = videos[i];
          return (
            <LessonRow
              key={`${modules[i]?.t ?? ""}-${i}`}
              index={i}
              title={modules[i]?.t ?? ""}
              mins={v?.mins ?? 10}
              hasAssign={!!v?.assign}
              hasExam={!!v?.exam}
              state={stateOf(i)}
              labels={labels}
              onOpen={onOpen}
            />
          );
        })}
      </ul>

      {subjects.length > 1 && (
        <ul className="mt-3 grid gap-2" aria-label={labels.subjectListT}>
          {subjects.map((g) => {
            const isActive = g.key === active?.key;
            return (
              <li key={g.key}>
                <button
                  type="button"
                  onClick={() => setPick({ at: currentIndex, key: g.key })}
                  aria-pressed={isActive}
                  className="flex w-full items-center justify-between gap-3 rounded-[18px] px-3 py-2.5 text-start transition-colors"
                  style={{ background: isActive ? "var(--surface)" : "transparent" }}
                >
                  <span
                    className="truncate text-sm font-bold"
                    style={{ fontFamily: "var(--font-display)", color: isActive ? "var(--fg)" : "var(--muted)" }}
                  >
                    {g.title}
                  </span>
                  <span className="flex flex-none items-center gap-2">
                    <span
                      className="num text-xs"
                      style={{ color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}
                    >
                      {doneIn(g.items)} / {g.items.length}
                    </span>
                    <span aria-hidden="true" style={{ color: "var(--muted)" }}>
                      {isActive ? <IconChevronDown size={16} stroke={1.8} /> : <IconChevronUp size={16} stroke={1.8} />}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
