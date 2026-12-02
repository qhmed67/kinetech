import { useLang } from "./lang";
import { orderStatusLabel, type OrderStatus } from "../lib/orders";

const TONE: Record<OrderStatus, { fg: string; bg: string; border: string }> = {
  new: { fg: "var(--muted)", bg: "var(--surface)", border: "var(--kt-line)" },
  contacted: {
    fg: "var(--accent)",
    bg: "color-mix(in srgb, var(--accent) 7%, white)",
    border: "color-mix(in srgb, var(--accent) 28%, white)",
  },
  confirmed: { fg: "var(--kt-deep)", bg: "var(--teal-soft)", border: "color-mix(in srgb, var(--kt-teal) 55%, white)" },
  paid: { fg: "var(--bg)", bg: "var(--kt-teal)", border: "var(--kt-teal)" },
  completed: { fg: "var(--bg)", bg: "var(--kt-deep)", border: "var(--kt-deep)" },
  cancelled: {
    fg: "#B3261E",
    bg: "color-mix(in srgb, #B3261E 7%, white)",
    border: "color-mix(in srgb, #B3261E 28%, white)",
  },
};

export function OrderStatusBadge({ status, stamp = false }: { status: OrderStatus; stamp?: boolean }) {
  const { t } = useLang();
  const tone = TONE[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-bold ${stamp ? "px-3.5 py-1.5 text-[12px]" : "px-2.5 py-1 text-[11px]"}`}
      style={{
        color: tone.fg,
        background: tone.bg,
        borderColor: tone.border,
        fontFamily: stamp ? "var(--font-display)" : undefined,
        transform: stamp ? "rotate(-3deg)" : undefined,
      }}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 rounded-full"
        style={{ background: tone.fg }}
      />
      {orderStatusLabel(status, t)}
    </span>
  );
}
