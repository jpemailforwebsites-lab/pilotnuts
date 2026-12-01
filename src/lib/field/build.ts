import { cellIndex, countCells, isPlanted, parseCellKey } from "./math.ts";
import { postSettings, rowPosts, rowSpan } from "./posts.ts";
import { DEFAULT_DRIP, type BuildLabels, type BuildSettings, type CellState, type FieldDoc, type PostSettings, type WireGauge } from "./types.ts";
import { cellDrip, flowOf, gphEach, samePerVine, type FlowRate } from "./water.ts";
export { gpm1 } from "./water.ts";

/** Build list (box hardware). Pure: reads the doc and settings, never writes. */

export const BUILD_LABELS: BuildLabels = {
  endPost: "8 ft x 5-6 in treated round, set 3 ft",
  linePost: "8 ft steel T-post",
  arm: "24-36 in, slotted",
  bolt: "U-bolt",
  stake: "1/4 in x 4 ft steel rod stake",
  tube: "24 in",
};

export const BUILD_DEFAULTS: BuildSettings = {
  endGap: 4,
  tail: 6,
  arms: 2,
  topGauge: "14",
  wrap: 4,
  bracing: "anchor",
  anchorH: 5,
  anchorD: 4,
  anchorGauge: "14",
  roll125: 4000,
  roll14: null,
  wireWaste: 5,
  polyWaste: 5,
  stapleWaste: 10,
  polyTail: 2,
  headerEnd: "start",
  stakes: true,
  tubes: true,
  labels: BUILD_LABELS,
  runFt: {},
};

/** Allowed range per number setting. Steppers move by 1 inside these. */
export const BUILD_LIMITS = {
  endGap: [0, 20],
  tail: [0, 30],
  arms: [1, 3],
  wrap: [0, 20],
  anchorH: [1, 20],
  anchorD: [1, 20],
  wireWaste: [0, 50],
  polyWaste: [0, 50],
  stapleWaste: [0, 50],
  polyTail: [0, 20],
  roll: [1, 100000],
  runFt: [0, 10000],
} as const;

const NUM_KEYS = ["endGap", "tail", "arms", "wrap", "anchorH", "anchorD", "wireWaste", "polyWaste", "stapleWaste", "polyTail"] as const;
const LABEL_KEYS = ["endPost", "linePost", "arm", "bolt", "stake", "tube"] as const;
const LABEL_MAX = 60;

function inRange(n: unknown, lo: number, hi: number): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi;
}

function gauge(x: unknown): x is WireGauge {
  return x === "14" || x === "12.5";
}

/**
 * Valid settings or null. Missing keys take defaults (older saves stay readable);
 * a key that is present but wrong makes the whole value null, so the op is refused.
 */
export function cleanBuild(raw: unknown): BuildSettings | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const b = raw as { [K in keyof BuildSettings]?: unknown };
  const out: BuildSettings = { ...BUILD_DEFAULTS, labels: { ...BUILD_LABELS }, runFt: {} };
  for (const key of NUM_KEYS) {
    if (b[key] === undefined) continue;
    const [lo, hi] = BUILD_LIMITS[key];
    if (!inRange(b[key], lo, hi)) return null;
    out[key] = Math.round((b[key] as number) * 100) / 100;
  }
  if (!Number.isInteger(out.arms)) return null;
  for (const key of ["topGauge", "anchorGauge"] as const) {
    if (b[key] === undefined) continue;
    if (!gauge(b[key])) return null;
    out[key] = b[key] as WireGauge;
  }
  for (const key of ["roll125", "roll14"] as const) {
    if (b[key] === undefined) continue;
    if (b[key] === null) out[key] = null;
    else if (inRange(b[key], BUILD_LIMITS.roll[0], BUILD_LIMITS.roll[1])) out[key] = Math.round(b[key] as number);
    else return null;
  }
  if (b.bracing !== undefined) {
    if (b.bracing !== "anchor" && b.bracing !== "hbrace") return null;
    out.bracing = b.bracing as BuildSettings["bracing"];
  }
  if (b.headerEnd !== undefined) {
    if (b.headerEnd !== "start" && b.headerEnd !== "end") return null;
    out.headerEnd = b.headerEnd as BuildSettings["headerEnd"];
  }
  for (const key of ["stakes", "tubes"] as const) {
    if (b[key] === undefined) continue;
    if (typeof b[key] !== "boolean") return null;
    out[key] = b[key] as boolean;
  }
  if (b.labels !== undefined) {
    if (!b.labels || typeof b.labels !== "object" || Array.isArray(b.labels)) return null;
    const l = b.labels as { [K in keyof BuildLabels]?: unknown };
    for (const key of LABEL_KEYS) {
      if (l[key] === undefined) continue;
      if (typeof l[key] !== "string") return null;
      out.labels[key] = (l[key] as string).trim().slice(0, LABEL_MAX);
    }
  }
  if (b.runFt !== undefined) {
    if (!b.runFt || typeof b.runFt !== "object" || Array.isArray(b.runFt)) return null;
    const entries = Object.entries(b.runFt as Record<string, unknown>);
    if (entries.length > 100) return null;
    for (const [id, ft] of entries) {
      if (!id || id.length > 64) return null;
      if (!inRange(ft, BUILD_LIMITS.runFt[0], BUILD_LIMITS.runFt[1])) return null;
      out.runFt[id] = Math.round(ft * 10) / 10;
    }
  }
  return out;
}

/** Settings in use. Absent or unreadable = defaults. Read-only: never writes the doc. */
export function buildSettings(doc: Pick<FieldDoc, "build">): BuildSettings {
  return cleanBuild(doc.build) ?? BUILD_DEFAULTS;
}

/** One-line summary for the collapsed "Build settings" row, e.g. "Earth anchor · 2 arms · 14-ga". */
export function buildSummary(s: BuildSettings): string {
  return `${s.bracing === "anchor" ? "Earth anchor" : "H-brace"} · ${s.arms} ${s.arms === 1 ? "arm" : "arms"} · ${gaugeLabel(s.topGauge)}`;
}

export function gaugeLabel(g: WireGauge): string {
  return g === "14" ? "14-ga" : "12.5-ga HT";
}

/** ceil that ignores float dust (10 x 1.1 = 11.000000000000002 -> 11). */
export function ceilFt(x: number): number {
  return Math.ceil(x - 1e-9);
}

export type BuildTotals = {
  /** Rows with at least one in-span box cell. */
  rows: number;
  r1: number;
  r2: number;
  /** Rows with fewer than 2 end posts inside the box. */
  cut: number;
  /** Planted spaces in the box: live + dead + young + empty (black left out). */
  planted: number;
  /** Title only, from countCells (math.ts). Quantities stay on planted. */
  spaces: number;
  vines: number;
  /** Young + empty + dead in the box. */
  toPlant: number;
  ends: number;
  linePosts: number;
  /** Sum of clipped row lengths Lc, ft (no waste). */
  rowFt: number;
  cordonFt: number;
  dripWireFt: number;
  topFt: number;
  anchorWireFt: number;
  gauge125Ft: number;
  gauge14Ft: number;
  gripples: number;
  staplesRaw: number;
  polyRaw: number;
  emitters: number;
  connectors: number;
  closures: number;
  hangerClips: number;
  /** Rows whose header end is in the box. */
  headerRows: number;
  headerW: number;
  /** W + run to valve for every valve in the box, or null when a valve has no run set. */
  headerFt: number | null;
  /** Box drip, from flowOf. */
  rates: FlowRate[];
  flowGpm: number;
  noValveSpaces: number;
};

function planted(state: CellState | undefined): boolean {
  return state === "vacant" || (state != null && isPlanted(state));
}

function toPlant(state: CellState | undefined): boolean {
  return state === "dead" || state === "baby" || state === "vacant";
}

/** In-span box vines per row, sorted. Keys are "row:vine". Out-of-span and off-map keys are dropped. */
export function boxRows(doc: Pick<FieldDoc, "rows" | "vinesPerRow" | "edges">, keys: Iterable<string>): Map<number, number[]> {
  const rows = new Map<number, Set<number>>();
  for (const key of keys) {
    const cell = parseCellKey(key);
    if (!cell || cell.r < 1 || cell.r > doc.rows) continue;
    const span = rowSpan(doc.edges[cell.r - 1], doc.vinesPerRow);
    if (!span || cell.v < span.start || cell.v > span.end) continue;
    let set = rows.get(cell.r);
    if (!set) rows.set(cell.r, (set = new Set()));
    set.add(cell.v);
  }
  const out = new Map<number, number[]>();
  for (const r of [...rows.keys()].sort((a, b) => a - b)) out.set(r, [...rows.get(r)!].sort((a, b) => a - b));
  return out;
}

/** Totals for the box. `today` (YYYY-MM-DD) picks each valve's drip setting, as the valve page does. */
export function buildTotals(doc: FieldDoc, keyIn: Iterable<string>, s: BuildSettings, today: string, posts: PostSettings = postSettings(doc)): BuildTotals {
  const keys = [...keyIn];
  const V = doc.vineFt;
  const S = doc.rowFt;
  const anchor = s.bracing === "anchor";
  const w = 1 + s.wireWaste / 100;
  const anchorLeg = anchor ? Math.sqrt(s.anchorH * s.anchorH + s.anchorD * s.anchorD) + 4 : 25;
  const t: BuildTotals = {
    rows: 0, r1: 0, r2: 0, cut: 0, planted: 0, spaces: 0, vines: 0, toPlant: 0, ends: 0, linePosts: 0, rowFt: 0,
    cordonFt: 0, dripWireFt: 0, topFt: 0, anchorWireFt: 0, gauge125Ft: 0, gauge14Ft: 0,
    gripples: 0, staplesRaw: 0, polyRaw: 0, emitters: 0, connectors: 0, closures: 0, hangerClips: 0,
    headerRows: 0, headerW: 0, headerFt: null, rates: [], flowGpm: 0, noValveSpaces: 0,
  };
  const valveIds = new Set<string>();
  let wireBase = 0;
  let topBase = 0;
  let anchorBase = 0;
  for (const [r, vines] of boxRows(doc, keys)) {
    const span = rowSpan(doc.edges[r - 1], doc.vinesPerRow)!;
    const gaps = rowPosts(span, posts);
    const owners = gaps.map((g) => (g === span.start - 1 ? span.start : g));
    const inBox = new Set(vines);
    let rowEnds = 0;
    let headerIn = false;
    let otherIn = false;
    // Contiguous runs of box vines; each run is one clip (a..b).
    for (let i = 0; i < vines.length; ) {
      let j = i;
      while (j + 1 < vines.length && vines[j + 1] === vines[j] + 1) j += 1;
      const a = vines[i];
      const b = vines[j];
      i = j + 1;
      const k = b - a + 1;
      const startIn = a === span.start;
      const endIn = b === span.end;
      const ends = (startIn ? 1 : 0) + (endIn ? 1 : 0);
      rowEnds += ends;
      if (s.headerEnd === "start" ? startIn : endIn) headerIn = true;
      if (s.headerEnd === "start" ? endIn : startIn) otherIn = true;
      const lc = k * V + ends * (s.endGap - V / 2);
      t.rowFt += lc;
      wireBase += lc + ends * s.tail;
      topBase += s.arms * (2 * lc + ends * s.wrap);
      anchorBase += ends * anchorLeg;
      t.polyRaw += lc + ends * s.polyTail;
      for (let v = a; v <= b; v += 1) {
        const index = cellIndex(doc.vinesPerRow, r, v);
        const state = doc.states[index];
        if (!planted(state)) continue;
        t.planted += 1;
        if (toPlant(state)) t.toPlant += 1;
        const drip = cellDrip(doc, index, today);
        t.emitters += drip.emitters;
        if (drip.valveId) valveIds.add(drip.valveId);
      }
    }
    t.linePosts += owners.filter((owner) => inBox.has(owner)).length;
    t.rows += 1;
    if (t.r1 === 0) t.r1 = r;
    t.r2 = r;
    t.ends += rowEnds;
    if (rowEnds < 2) t.cut += 1;
    if (headerIn) t.headerRows += 1;
    if (otherIn) t.closures += 1;
  }
  t.connectors = t.headerRows;
  t.hangerClips = t.planted + t.closures;
  t.cordonFt = wireBase * w;
  t.dripWireFt = wireBase * w;
  t.topFt = topBase * w;
  t.anchorWireFt = anchorBase * w;
  t.gauge125Ft = t.cordonFt + (s.topGauge === "12.5" ? t.topFt : 0) + (s.anchorGauge === "12.5" ? t.anchorWireFt : 0);
  t.gauge14Ft = t.dripWireFt + (s.topGauge === "14" ? t.topFt : 0) + (s.anchorGauge === "14" ? t.anchorWireFt : 0);
  t.gripples = t.ends * (1 + s.arms + (anchor ? 1 : 0));
  t.staplesRaw = t.linePosts * 2 + t.ends;
  t.headerW = t.headerRows > 1 ? (t.headerRows - 1) * S : 0;
  const ids = [...valveIds];
  t.headerFt = ids.every((id) => s.runFt[id] != null) ? t.headerW + ids.reduce((sum, id) => sum + s.runFt[id], 0) : null;
  const flow = flowOf(doc, today, keys);
  t.rates = flow.rates;
  t.flowGpm = flow.gpm;
  t.noValveSpaces = flow.noValve?.spaces ?? 0;
  const count = countCells(doc, keys);
  t.spaces = count.spaces;
  t.vines = count.vines;
  return t;
}

export type BuildSection = "Posts and bracing" | "Wire" | "Fasteners" | "Drip" | "Vines";
/** note = short sheet note (as mock 02). label = the free-text label from Build settings; Copy and CSV add it after the note. */
export type BuildLine = { section: BuildSection; item: string; qty: number | null; unit: "count" | "ft" | "gal/hr" | "gpm"; note: string; label: string; rate?: number };

function rollNote(ft: number, roll: number | null): string {
  if (roll == null) return "";
  const rolls = ft > 0 ? ceilFt(ft / roll) : 0;
  const splices = Math.max(0, rolls - 1);
  return `${rolls} ${rolls === 1 ? "roll" : "rolls"} · ${splices} ${splices === 1 ? "splice" : "splices"}`;
}

function join(...parts: string[]): string {
  return parts.filter(Boolean).join(" · ");
}

/** Line items 1-23 in sheet order. Zero lines are dropped except Line posts. */
export function buildLines(t: BuildTotals, s: BuildSettings, posts: PostSettings): BuildLine[] {
  const L = s.labels;
  const anchor = s.bracing === "anchor";
  /** Gauge totals = sum of the rounded wire lines above them, so the total always equals its parts. */
  const sumFt = (g: WireGauge) => (g === "12.5" ? ceilFt(t.cordonFt) : ceilFt(t.dripWireFt))
    + (s.topGauge === g ? ceilFt(t.topFt) : 0) + (s.anchorGauge === g ? ceilFt(t.anchorWireFt) : 0);
  const ft125 = sumFt("12.5"), ft14 = sumFt("14");
  const lines: BuildLine[] = [
    { section: "Posts and bracing", item: "8ft T-Posts", qty: t.linePosts, unit: "count", note: `every ${posts.every} vines, primary ${posts.primary ? "on" : "off"}`, label: L.linePost },
    { section: "Posts and bracing", item: "End posts", qty: t.ends, unit: "count", note: "drill for cordon wire", label: L.endPost },
    ...(anchor
      ? [{ section: "Posts and bracing" as const, item: "Earth anchors", qty: t.ends, unit: "count" as const, note: "", label: "" }]
      : [
          { section: "Posts and bracing" as const, item: "Brace posts", qty: t.ends, unit: "count" as const, note: "", label: L.endPost },
          { section: "Posts and bracing" as const, item: "Brace rails", qty: t.ends, unit: "count" as const, note: "about 8 ft", label: "" },
        ]),
    { section: "Posts and bracing", item: "Cross arms", qty: t.linePosts * s.arms, unit: "count", note: `${s.arms} per line post`, label: L.arm },
    { section: "Posts and bracing", item: "U-bolts", qty: t.linePosts * s.arms, unit: "count", note: "1 per cross arm", label: L.bolt },
    { section: "Posts and bracing", item: "Nuts", qty: t.linePosts * s.arms * 2, unit: "count", note: "2 per U-bolt", label: "" },
    { section: "Wire", item: "Cordon wire 12.5-ga HT", qty: ceilFt(t.cordonFt), unit: "ft", note: "", label: "" },
    { section: "Wire", item: `Canopy wires ${gaugeLabel(s.topGauge)}`, qty: ceilFt(t.topFt), unit: "ft", note: `${s.arms} ${s.arms === 1 ? "loop" : "loops"} per row`, label: "" },
    { section: "Wire", item: "Drip wire 14-ga", qty: ceilFt(t.dripWireFt), unit: "ft", note: "", label: "" },
    { section: "Wire", item: `${anchor ? "Anchor wire" : "Brace wire"} ${gaugeLabel(s.anchorGauge)}`, qty: ceilFt(t.anchorWireFt), unit: "ft", note: "", label: "" },
    { section: "Wire", item: "12.5-ga HT total", qty: ft125, unit: "ft", note: rollNote(ft125, s.roll125), label: "" },
    { section: "Wire", item: "14-ga total", qty: ft14, unit: "ft", note: rollNote(ft14, s.roll14), label: "" },
    { section: "Fasteners", item: "Gripples", qty: t.gripples, unit: "count", note: "check size chart", label: "" },
    { section: "Fasteners", item: "Staples", qty: ceilFt(t.staplesRaw * (1 + s.stapleWaste / 100)), unit: "count", note: `+${s.stapleWaste}%`, label: "" },
    { section: "Fasteners", item: "T-post Clips", qty: t.linePosts * 2, unit: "count", note: "2 per T-post", label: "" },
    { section: "Drip", item: "1/2 in poly", qty: ceilFt(t.polyRaw * (1 + s.polyWaste / 100)), unit: "ft", note: "", label: "" },
    { section: "Drip", item: "Emitters", qty: t.emitters, unit: "count", note: gphEach(t.rates), label: "" },
    ...(samePerVine(t.rates) ? t.rates.slice(0, 1) : t.rates).map((x) => ({
      section: "Drip" as const, item: samePerVine(t.rates) ? "Per vine" : `Per vine · ${x.label}`, qty: null, unit: "gal/hr" as const,
      rate: x.galHr, note: `${x.emitters} x ${x.gph.toFixed(1)} gph`, label: "",
    })),
    { section: "Drip", item: "Flow needed", qty: null, unit: "gpm", rate: t.flowGpm, label: "",
      note: t.noValveSpaces > 0 ? `incl. ${t.noValveSpaces.toLocaleString("en-US")} no-valve spaces at ${DEFAULT_DRIP.emitters} x ${DEFAULT_DRIP.gph.toFixed(1)} gph` : "" },
    { section: "Drip", item: "PVC - Poly Adapter", qty: t.connectors, unit: "count", note: "", label: "" },
    { section: "Drip", item: "End Caps", qty: t.closures, unit: "count", note: "", label: "" },
    { section: "Drip", item: "Drip Line Clips", qty: t.hangerClips, unit: "count", note: "", label: "" },
  ];
  if (s.stakes) lines.push({ section: "Vines", item: "Training stakes", qty: t.toPlant, unit: "count", note: "young + empty + dead", label: L.stake });
  if (s.tubes) lines.push({ section: "Vines", item: "Grow tubes", qty: t.toPlant, unit: "count", note: "young + empty + dead", label: L.tube });
  return lines.filter((line) => line.item === "8ft T-Posts" || line.qty == null || line.qty > 0);
}

export function buildHeader(fieldName: string, t: BuildTotals): string {
  const rows = t.r1 === t.r2 ? `row ${t.r1}` : `rows ${t.r1}-${t.r2}`;
  return `${fieldName} · ${rows} · ${t.rows} ${t.rows === 1 ? "row" : "rows"} · ${t.spaces.toLocaleString("en-US")} spaces · ${t.vines.toLocaleString("en-US")} vines`;
}

export function buildFileName(fieldName: string, t: Pick<BuildTotals, "r1" | "r2">): string {
  const slug = fieldName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "field";
  return `build-${slug}-r${t.r1}-${t.r2}.csv`;
}

export function lineValue(line: BuildLine): string {
  if (line.rate != null) return `${line.rate.toFixed(1)} ${line.unit}`;
  return line.qty == null ? "–" : `${line.qty.toLocaleString("en-US")}${line.unit === "ft" ? " ft" : ""}`;
}

/** Plain text for Copy, same order as the sheet. */
export function buildText(fieldName: string, t: BuildTotals, lines: BuildLine[], metric: boolean): string {
  const out: string[] = [`Build · ${buildHeader(fieldName, t)}`];
  if (t.cut > 0) out.push(`${t.cut} ${t.cut === 1 ? "row" : "rows"} cut by box`);
  if (metric) out.push("Build list is in feet.");
  let section = "";
  const push = (sec: string) => {
    if (sec !== section) { out.push("", sec.toUpperCase()); section = sec; }
  };
  for (const line of lines) {
    if (line.section === "Vines") break;
    push(line.section);
    const note = join(line.note, line.label);
    out.push(`${line.item}: ${lineValue(line)}${note ? ` (${note})` : ""}`);
  }
  for (const line of lines) {
    if (line.section !== "Vines") continue;
    push(line.section);
    const note = join(line.note, line.label);
    out.push(`${line.item}: ${lineValue(line)}${note ? ` (${note})` : ""}`);
  }
  return out.join("\n");
}

function csvCell(x: string): string {
  return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x;
}

/** CSV: section,item,qty,unit,note. Per vine rows use gal/hr, Flow needed gpm. Starts with a UTF-8 BOM so Excel keeps "·" and "–". */
export function buildCsv(_t: BuildTotals, lines: BuildLine[]): string {
  const rows: string[][] = [["section", "item", "qty", "unit", "note"]];
  for (const line of lines) {
    rows.push([line.section, line.item, line.rate != null ? line.rate.toFixed(1) : line.qty == null ? "" : String(line.qty), line.unit, join(line.note, line.label)]);
  }
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
}
