import { countCells, statusShares } from "./math.ts";
import type { CellState, FieldDoc } from "./types.ts";

export type ViewInfoRow = {
  state: CellState | "outside" | "planted";
  label: string;
  count: number;
  percent: string;
  muted: boolean;
  planted?: boolean;
  note?: string;
};

/** Rows for View → Info tray. Counts = countCells; shares = statusShares (QF-23, largest remainder, five sum to 100.0). No "Not counted". Outside only when outside > 0. Planted last (Live+Weak+Young). */
export function viewInfoRows(
  doc: Pick<FieldDoc, "rows" | "vinesPerRow" | "edges" | "states">,
  keys: readonly string[],
): { boxed: boolean; title: string; rows: ViewInfoRow[] } {
  const boxed = keys.length > 0;
  const c = countCells(doc, boxed ? keys : undefined);
  const shares = statusShares(c);
  const rows: ViewInfoRow[] = [
    { state: "live", label: "Live", count: c.live, percent: `${shares.live.text}%`, muted: false },
    { state: "stunted", label: "Weak", count: c.stunted, percent: `${shares.stunted.text}%`, muted: false },
    { state: "dead", label: "Dead", count: c.dead, percent: `${shares.dead.text}%`, muted: false },
    { state: "baby", label: "Young", count: c.young, percent: `${shares.young.text}%`, muted: false },
    { state: "vacant", label: "Empty", count: c.empty, percent: `${shares.empty.text}%`, muted: false },
  ];
  if (c.outside > 0) {
    rows.push({
      state: "outside",
      label: "Outside row edges",
      count: c.outside,
      percent: "—",
      muted: true,
    });
  }
  rows.push({
    state: "planted",
    label: "Planted",
    count: c.live + c.stunted + c.young,
    percent: `${shares.planted.text}%`,
    muted: false,
    planted: true,
    note: "Live+Weak+Young",
  });
  return {
    boxed,
    title: `${boxed ? "Box" : "Whole field"} · ${c.spaces.toLocaleString("en-US")} spaces`,
    rows,
  };
}

// Keep old name as alias so existing call sites keep working during review
export const viewInfoModel = viewInfoRows;
