/**
 * Tests history for the Data tab. A word is shown only when the record already
 * carries one: a vigor class, a jar texture, or a category string on a lab
 * result. Numeric readings stay numbers. Sample soil bands are not applied.
 */
import { seasonOf } from "./budget.ts";
import { activeVarietals } from "./doc.ts";
import { mapBudgetGroups } from "./budget.ts";
import { displayAcres, formatFixed } from "./math.ts";
import type { JarDraft, LabReport, LabResult } from "./plan-evidence.ts";
import { ELEMENT_NAME } from "./soil-status.ts";
import { NUTRIENT_KEYS, type FieldDoc, type NutrientKey } from "./types.ts";
import { acresToArea, areaSuffix, formatDay, formatMonth } from "./units.ts";

export const NO_TESTS = "No tests yet";

export type TestKind = "soil" | "petiole" | "crop" | "jar";

export type TestHistoryMethod = {
  lab: string;
  method: string;
  depth: string;
  date: string;
};

export type TestHistoryElement = {
  code: string;
  cells: string[];
};

export type TestHistoryRow = {
  kind: TestKind;
  label: string;
  text: string;
  sub: string;
  trend: number[] | null;
  seasons: number[];
  elements: TestHistoryElement[];
  method: TestHistoryMethod | null;
};

export type TestHistoryCard = {
  id: string;
  name: string;
  color: string;
  acres: string;
  count: number;
  empty: boolean;
  line: string | null;
  rows: TestHistoryRow[];
};

type Raw = {
  id: string;
  kind: TestKind;
  date: string;
  scope: string;
  element: string;
  value: number | null;
  unit: string;
  word: string | null;
  method: string;
  timing: "" | "bloom" | "veraison";
  lab: string;
  depth: string;
  /** Bucketing year. Stored season on a LabReport, else seasonOf(date). */
  year: number;
};

const LABELS: Record<TestKind, string> = {
  soil: "Soil says",
  petiole: "Petiole says",
  crop: "Crop says",
  jar: "Jar says",
};

const KIND_ORDER: TestKind[] = ["soil", "petiole", "crop", "jar"];

function scopeOf(id: string | undefined): string {
  const text = (id || "").trim();
  return !text || text === "field" ? "" : text;
}

function kept(date: string, season: number, lat: number | null | undefined): boolean {
  if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return false;
  const year = seasonOf(date.slice(0, 10), lat);
  return Number.isFinite(year) && year <= season;
}

function nutrientCode(raw: string): string {
  const text = raw.trim();
  if (!text) return "";
  if ((NUTRIENT_KEYS as readonly string[]).includes(text)) return text;
  const hit = NUTRIENT_KEYS.find((key) => ELEMENT_NAME[key].toLowerCase() === text.toLowerCase());
  return hit ?? text;
}

function elementName(code: string): string {
  if ((NUTRIENT_KEYS as readonly string[]).includes(code)) return ELEMENT_NAME[code as NutrientKey].toLowerCase();
  return code.trim().toLowerCase();
}

function nutrientRank(code: string): number {
  const index = NUTRIENT_KEYS.indexOf(code as NutrientKey);
  return index < 0 ? NUTRIENT_KEYS.length : index;
}

function numeric(raw: string): number | null {
  const text = raw.trim().replace(/,/g, "");
  if (!/^[-+]?\d+(\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function numText(value: number): string {
  return String(Math.round((value + Number.EPSILON) * 1000) / 1000);
}

function storedCategory(result: LabResult): string {
  const extra = result as LabResult & { category?: unknown };
  return typeof extra.category === "string" ? extra.category.trim() : "";
}

function methodLabel(method: string): string {
  const text = method.trim();
  if (!text) return "";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function timingLabel(timing: Raw["timing"]): string {
  if (timing === "bloom") return "Bloom";
  if (timing === "veraison") return "Veraison";
  return "";
}

function phrase(row: Raw, withName: boolean): string {
  if (row.kind === "jar") return row.word?.trim() || "—";
  if (row.kind === "crop") return row.word?.trim().toLowerCase() || "—";
  if (row.word) {
    const word = row.word.trim().toLowerCase();
    if (!withName || !row.element) return word;
    return `${elementName(row.element)} ${word}`;
  }
  if (row.value == null) return "—";
  return [withName ? row.element : "", numText(row.value), row.unit.trim()].filter(Boolean).join(" ");
}

function subLine(row: Raw): string {
  if (row.kind === "jar") {
    const year = row.date.slice(0, 4);
    return /^\d{4}$/.test(year) ? `Texture · ${year}` : "Texture";
  }
  const when = formatMonth(row.date);
  if (row.kind === "crop") return when === row.date ? "Vigor" : `Vigor · ${when}`;
  const timing = timingLabel(row.timing);
  if (timing) return `${timing} · ${when}`;
  const method = methodLabel(row.method);
  if (method) return `${method} · ${when}`;
  return when;
}

function latest(rows: Raw[]): Raw | null {
  if (!rows.length) return null;
  return rows.slice().sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.year !== b.year) return b.year - a.year;
    return nutrientRank(a.element) - nutrientRank(b.element);
  })[0] ?? null;
}

function trendOf(rows: Raw[], head: Raw): number[] | null {
  if (!head.element || head.value == null) return null;
  const unit = head.unit.trim();
  const points = rows
    .filter((row) => row.element === head.element && row.unit.trim() === unit && row.value != null)
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((row) => row.value as number);
  return points.length >= 2 ? points : null;
}

function grid(rows: Raw[], season: number, lat: number | null | undefined): TestHistoryElement[] {
  const seasons = [season, season - 1, season - 2];
  const codes = [...new Set(rows.map((row) => row.element).filter(Boolean))];
  codes.sort((a, b) => nutrientRank(a) - nutrientRank(b) || a.localeCompare(b));
  return codes.map((code) => ({
    code,
    cells: seasons.map((year) => {
      const found = latest(rows.filter((row) => row.element === code && row.year === year));
      return found ? phrase(found, false) : "—";
    }),
  }));
}

function methodOf(row: Raw | null, kind: TestKind): TestHistoryMethod | null {
  if (!row || (kind !== "soil" && kind !== "petiole")) return null;
  return {
    lab: row.lab.trim() || "—",
    method: methodLabel(row.method) || "—",
    depth: row.depth.trim() || "—",
    date: row.date ? formatDay(row.date, 0) : "—",
  };
}

function acresText(doc: FieldDoc, id: string, unit: "acres" | "ha"): string {
  const acres = id
    ? mapBudgetGroups(doc).find((group) => group.id === `varietal:${id}`)?.acres ?? 0
    : displayAcres(doc).acres;
  if (!(acres > 0)) return "—";
  const shown = acresToArea(acres, unit);
  return `${formatFixed(shown, shown >= 10 ? 1 : 2)} ${areaSuffix(unit)}`;
}

function pushReport(out: Raw[], report: LabReport, lat: number | null | undefined, season: number) {
  const date = report.date?.slice(0, 10) ?? "";
  if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return;
  const stored = typeof report.season === "number" && Number.isFinite(report.season) ? report.season : null;
  const year = stored ?? seasonOf(date, lat);
  if (!Number.isFinite(year) || year > season) return;
  const kind = report.kind === "soil" ? "soil" : report.kind === "tissue" && (report.tissue === "petiole" || report.tissue === "blade") ? "petiole" : null;
  if (!kind) return;
  const timing = report.timing === "bloom" || report.timing === "veraison" ? report.timing : "";
  const base = {
    id: report.id,
    kind,
    date,
    scope: scopeOf(report.scopeId),
    method: report.method?.trim() || "",
    timing,
    lab: report.lab?.trim() || "",
    depth: report.depth?.trim() || "",
    year,
  } as const;
  let keptResult = 0;
  for (const result of report.results ?? []) {
    if (result.nutrient.trim().toLowerCase() === "texture") continue;
    const category = storedCategory(result);
    const value = numeric(result.value ?? "");
    const word = category || (value == null ? (result.value ?? "").trim() : "");
    out.push({
      ...base,
      element: nutrientCode(result.nutrient),
      value,
      unit: (result.unit ?? "").trim(),
      word: word || null,
    });
    keptResult += 1;
  }
  if (!keptResult) {
    out.push({ ...base, element: "", value: null, unit: "", word: null });
  }
}

function collect(doc: FieldDoc, season: number, reports: readonly LabReport[], jars: readonly JarDraft[]): Raw[] {
  const out: Raw[] = [];
  const lat = doc.lat;
  for (const entry of doc.soils) {
    if ((entry.kind !== "soil" && entry.kind !== "petiole") || !kept(entry.date, season, lat)) continue;
    const value = typeof entry.value === "number" && Number.isFinite(entry.value) ? entry.value : null;
    const date = entry.date.slice(0, 10);
    out.push({
      id: entry.id,
      kind: entry.kind,
      date,
      scope: scopeOf(entry.varietalId),
      element: entry.element ? nutrientCode(entry.element) : "",
      value,
      unit: "",
      word: null,
      method: entry.method?.trim() || "",
      timing: "",
      lab: entry.lab?.trim() || "",
      depth: "",
      year: seasonOf(date, lat),
    });
  }
  for (const report of reports) {
    if (report.fieldId && report.fieldId !== doc.id) continue;
    pushReport(out, report, lat, season);
  }
  for (const row of doc.vigor ?? []) {
    const date = row.date?.slice(0, 10) ?? "";
    if (!/^\d{4}-\d{2}-\d{2}/.test(date)) continue;
    const year = typeof row.season === "number" && Number.isFinite(row.season) ? row.season : seasonOf(date, lat);
    if (!(year <= season)) continue;
    if (row.vigor !== "weak" && row.vigor !== "medium" && row.vigor !== "vigorous") continue;
    out.push({
      id: row.id,
      kind: "crop",
      date,
      scope: scopeOf(row.varietalId),
      element: "",
      value: null,
      unit: "",
      word: row.vigor,
      method: "",
      timing: "",
      lab: "",
      depth: "",
      year,
    });
  }
  for (const jar of jars) {
    if (jar.fieldId && jar.fieldId !== doc.id) continue;
    if (jar.status !== "saved") continue;
    const date = (jar.savedAt || jar.started || "").slice(0, 10);
    if (!kept(date, season, lat)) continue;
    out.push({
      id: `jar:${jar.fieldId}:${jar.scopeId}`,
      kind: "jar",
      date,
      scope: scopeOf(jar.scopeId),
      element: "",
      value: null,
      unit: "",
      word: jar.texture?.trim() || null,
      method: "",
      timing: "",
      lab: "",
      depth: "",
      year: seasonOf(date, lat),
    });
  }
  return out;
}

function rowFor(kind: TestKind, rows: Raw[], season: number, lat: number | null | undefined): TestHistoryRow | null {
  const mine = rows.filter((row) => row.kind === kind);
  const head = latest(mine);
  if (!head) return null;
  const seasons = [season, season - 1, season - 2];
  return {
    kind,
    label: LABELS[kind],
    text: phrase(head, true),
    sub: subLine(head),
    trend: trendOf(mine, head),
    seasons,
    elements: kind === "soil" || kind === "petiole" ? grid(mine, season, lat) : [],
    method: methodOf(head, kind),
  };
}

function newest(rows: TestHistoryRow[], readings: Raw[]): TestHistoryRow | null {
  const picks = rows.map((row) => ({ row, date: latest(readings.filter((item) => item.kind === row.kind))?.date ?? "" }));
  const primary = picks.filter((item) => item.row.kind !== "jar");
  const pool = primary.length ? primary : picks;
  pool.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : KIND_ORDER.indexOf(a.row.kind) - KIND_ORDER.indexOf(b.row.kind)));
  return pool[0]?.row ?? null;
}

function cardOf(doc: FieldDoc, id: string, name: string, color: string, readings: Raw[], season: number, unit: "acres" | "ha"): TestHistoryCard {
  const mine = readings.filter((row) => row.scope === id);
  const rows = KIND_ORDER.map((kind) => rowFor(kind, mine, season, doc.lat)).filter((row): row is TestHistoryRow => !!row);
  const count = new Set(mine.map((row) => row.id)).size;
  const head = newest(rows, mine);
  const line = head ? `${head.label} ${head.text} · ${count} ${count === 1 ? "test" : "tests"}` : null;
  return {
    id,
    name,
    color,
    acres: acresText(doc, id, unit),
    count,
    empty: count === 0,
    line,
    rows,
  };
}

/** One card per varietal in scope. Whole field lists every varietal, plus a field card when a test has no varietal. */
export function testHistory(
  doc: FieldDoc,
  scopeId: string,
  season: number,
  input?: { reports?: readonly LabReport[]; jars?: readonly JarDraft[]; areaUnit?: "acres" | "ha" },
): TestHistoryCard[] {
  const unit = input?.areaUnit ?? "acres";
  const readings = collect(doc, season, input?.reports ?? [], input?.jars ?? []);
  if (scopeId !== "field") {
    const varietal = activeVarietals(doc).find((item) => item.id === scopeId);
    return [cardOf(doc, scopeId, varietal?.name || "Varietal", varietal?.color || "#e0b84c", readings, season, unit)];
  }
  const cards = activeVarietals(doc).map((item) => cardOf(doc, item.id, item.name, item.color || "#e0b84c", readings, season, unit));
  if (readings.some((row) => row.scope === "")) {
    cards.unshift(cardOf(doc, "", "Whole field", "#e0b84c", readings, season, unit));
  }
  return cards;
}
