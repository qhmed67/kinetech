import { createContext, useContext, useState } from "react";
import {
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { useLang } from "../components/lang";

export function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="adm-sec">
      <div className="adm-sec-h">
        <h2>{title}</h2>
        {aside !== undefined && <span>{aside}</span>}
      </div>
      <div className="adm-g">{children}</div>
    </section>
  );
}

/** Inputs that belong to the Field rendered around them. */
const FieldInput = createContext<{ id: string } | null>(null);
let fieldSeq = 0;

export function Field({ label, opt, children }: { label: string; opt?: string; children: React.ReactNode }) {
  const [id] = useState(() => `field-${(fieldSeq += 1)}`);
  // The caption is not a wrapping <label>: nesting the control inside one makes
  // its placeholder join the accessible name, so getByLabel("Course name")
  // stops matching. Controls claim the caption as aria-label instead — they
  // are nested through arbitrary markup, which htmlFor cannot reach.
  const caption = opt === undefined ? label : `${label} (${opt})`;
  return (
    <div className="adm-f">
      <span className="adm-lb" id={id}>{caption}</span>
      <FieldInput.Provider value={{ id }}>{children}</FieldInput.Provider>
    </div>
  );
}

function useFieldLabel(props: { "aria-label"?: string; "aria-labelledby"?: string }) {
  const field = useContext(FieldInput);
  const own = props["aria-label"] !== undefined || props["aria-labelledby"] !== undefined;
  return own || !field ? {} : { "aria-labelledby": field.id };
}

export function Text(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} {...useFieldLabel(props)} className="adm-input" />;
}

export function Area(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} {...useFieldLabel(props)} rows={3} className="adm-input" />;
}

export function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label
      className="flex min-h-12 cursor-pointer items-center gap-3"
      style={{ background: "var(--adm-c1)", borderRadius: 14, padding: "0 16px" }}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5"
        style={{ accentColor: "var(--accent)" }}
      />
      <span style={{ fontWeight: 700 }}>{label}</span>
    </label>
  );
}

export function LangTabs({ value, onChange }: { value: "en" | "ar"; onChange: (v: "en" | "ar") => void }) {
  return (
    <div className="adm-seg" role="group" aria-label="language">
      {(["en", "ar"] as const).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => onChange(l)}
          aria-pressed={value === l}
          className="adm-chip"
        >
          <IconCheck size={16} stroke={2} aria-hidden />
          {l === "en" ? "EN" : "AR"}
        </button>
      ))}
    </div>
  );
}

export function StringList({
  items,
  onChange,
  addLabel,
  placeholder,
}: {
  items: string[];
  onChange: (items: string[]) => void;
  addLabel: string;
  placeholder?: string;
}) {
  const { lang } = useLang();
  return (
    <div className="grid gap-2">
      {items.map((s, i) => (
        <div key={i} className="flex gap-2">
          <input
            value={s}
            dir={lang === "ar" ? "rtl" : "ltr"}
            placeholder={placeholder}
            onChange={(e) => {
              const next = [...items];
              next[i] = e.target.value;
              onChange(next);
            }}
            className="adm-input"
          />
          <button
            type="button"
            onClick={() => onChange(items.filter((_, k) => k !== i))}
            aria-label="remove"
            className="adm-ib d"
          >
            <IconTrash size={17} stroke={1.8} aria-hidden />
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...items, ""])} className="adm-chip self-start">
        + {addLabel}
      </button>
    </div>
  );
}

/** Chip input: type a phrase, Enter to add it as a chip, × to remove. */
export function ChipInput({
  items,
  onChange,
  placeholder,
}: {
  items: string[];
  onChange: (items: string[]) => void;
  placeholder?: string;
}) {
  const { lang } = useLang();
  const [val, setVal] = useState("");
  const commit = (raw: string) => {
    const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length) onChange([...items, ...parts]);
    setVal("");
  };
  return (
    <div
      className="adm-chipin"
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.querySelector("input")?.focus();
      }}
    >
      {items.map((s, i) => (
        <span key={`${s}-${i}`} className="adm-tag">
          {s}
          <button
            type="button"
            aria-label="remove"
            onClick={(e) => {
              e.stopPropagation();
              onChange(items.filter((_, k) => k !== i));
            }}
          >
            <IconX size={14} stroke={2} aria-hidden />
          </button>
        </span>
      ))}
      <input
        value={val}
        dir={lang === "ar" ? "rtl" : "ltr"}
        placeholder={placeholder ?? (lang === "ar" ? "اكتب واضغط Enter" : "Type and press Enter")}
        onChange={(e) => setVal(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit(val);
          } else if (e.key === "Backspace" && !val && items.length) {
            onChange(items.slice(0, -1));
          } else if (e.key === ",") {
            e.preventDefault();
            commit(val);
          }
        }}
      />
    </div>
  );
}

export function RowActions({
  onUp,
  onDown,
  onDel,
  upFirst,
  downLast,
  delLast,
}: {
  onUp: () => void;
  onDown: () => void;
  onDel: () => void;
  upFirst?: boolean;
  downLast?: boolean;
  delLast?: boolean;
}) {
  return (
    <span className="flex flex-none gap-0.5">
      <button type="button" disabled={upFirst} onClick={onUp} aria-label="up" className="adm-ib">
        <IconArrowUp size={17} stroke={1.8} aria-hidden />
      </button>
      <button type="button" disabled={downLast} onClick={onDown} aria-label="down" className="adm-ib">
        <IconArrowDown size={17} stroke={1.8} aria-hidden />
      </button>
      <button type="button" disabled={delLast} onClick={onDel} aria-label="delete" className="adm-ib d">
        <IconTrash size={17} stroke={1.8} aria-hidden />
      </button>
    </span>
  );
}
