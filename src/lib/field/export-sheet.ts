/**
 * One export sheet. Spray rows, labor hours, and the nutrient table read the
 * shared ledger. Full backup and the field CSV are the existing files, unfiltered.
 */
import { sprayPhiEnd, sprayReiEnd } from "./agenda.ts";
import { seasonOf, type Nutrient } from "./budget.ts";
import { fieldToCsv, fieldToJson, hoursToCsv } from "./csv.ts";
import { appliedRead, formatLedgerAmount } from "./nutrient-ledger.ts";
import { nReport, nReportPrint } from "./n-report.ts";
import type { FieldReport } from "./report.ts";
import { creditOf, formatShownNumber, PLAN_NUTRIENTS } from "./season-plan.ts";
import { acreFigure, joinedEpa, recordClock, timeRange, usedQuantity, wentToShares } from "./send-record.ts";
import type { FieldDoc, Spray } from "./types.ts";
import { formatDay, isDateOnly, isTimeHM } from "./units.ts";
import { addDays } from "./water.ts";

export type DatePreset = "season" | "days" | "last" | "custom";
export type ReportKind = "spray" | "nutrient" | "labor" | "field" | "backup";
export type SprayFile = "csv" | "pdf";
export type ExportRange = { start: string; end: string };

const SPRAY_COLUMNS: { key: keyof SprayLine; label: string }[] = [
  { key: "date", label: "Date" },
  { key: "time", label: "Start–end time" },
  { key: "field", label: "Field" },
  { key: "scope", label: "Scope" },
  { key: "acres", label: "Acres" },
  { key: "products", label: "Products" },
  { key: "epa", label: "EPA reg no." },
  { key: "rate", label: "Rate" },
  { key: "quantity", label: "Quantity" },
  { key: "method", label: "Method" },
  { key: "wind", label: "Wind" },
  { key: "dir", label: "Direction" },
  { key: "temp", label: "Temp" },
  { key: "rei", label: "REI h" },
  { key: "phi", label: "PHI d" },
  { key: "reiUntil", label: "REI until" },
  { key: "phiClears", label: "PHI clears" },
  { key: "applicator", label: "Applicator" },
  { key: "license", label: "License" },
  { key: "note", label: "Note" },
];

export type SprayLine = {
  date: string;
  time: string;
  field: string;
  scope: string;
  acres: string;
  products: string;
  epa: string;
  rate: string;
  quantity: string;
  method: string;
  wind: string;
  dir: string;
  temp: string;
  rei: string;
  phi: string;
  reiUntil: string;
  phiClears: string;
  applicator: string;
  license: string;
  note: string;
};

export function seasonBounds(season: number, lat: number | null | undefined): ExportRange {
  if (typeof lat === "number" && lat < 0) return { start: `${season}-07-01`, end: `${season + 1}-06-30` };
  return { start: `${season}-01-01`, end: `${season}-12-31` };
}

export function exportRange(input: {
  preset: DatePreset;
  today: string;
  lat: number | null | undefined;
  custom?: ExportRange;
}): ExportRange {
  const today = input.today.slice(0, 10);
  const current = seasonOf(today, input.lat);
  if (input.preset === "days") return { start: addDays(today, -29), end: today };
  if (input.preset === "last") return seasonBounds(current - 1, input.lat);
  if (input.preset === "custom") {
    const start = input.custom?.start && isDateOnly(input.custom.start) ? input.custom.start : today;
    const end = input.custom?.end && isDateOnly(input.custom.end) ? input.custom.end : today;
    return start <= end ? { start, end } : { start: end, end: start };
  }
  return seasonBounds(current, input.lat);
}

/** Ledger season for the nutrient PDF. A season chip is that season. A split custom range uses the later one. */
export function reportSeason(preset: DatePreset, today: string, lat: number | null | undefined, range: ExportRange): number {
  const current = seasonOf(today.slice(0, 10), lat);
  if (preset === "season") return current;
  if (preset === "last") return current - 1;
  const start = seasonOf(range.start, lat);
  const end = seasonOf(range.end, lat);
  return start === end ? start : end;
}

export function exportFileName(field: string, report: ReportKind, range: ExportRange, ext: string): string {
  const slug = field.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "field";
  return `${slug}-${report}-${range.start}-${range.end}.${ext}`;
}

export function hoursLabel(hours: number): string {
  if (!Number.isFinite(hours)) return "—";
  const rounded = Math.round(hours * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${text} h`;
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function unique(values: readonly (string | undefined)[]): string[] {
  const out: string[] = [];
  for (const value of values) {
    const text = (value ?? "").trim();
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

function quantityOf(note: string | undefined): string {
  const text = usedQuantity(note);
  return text === "—" ? "" : text;
}

function shownInterval(row: Spray, key: "reiHours" | "phiDays"): number | null {
  const value = row[key];
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (row.reiPhiFromStock || value > 0) return value;
  return null;
}

function clockSpan(row: Spray): string {
  const text = timeRange(row.time, row.endTime);
  return text === "—" ? "" : text;
}

function reiUntil(row: Spray, hours: number): string {
  if (!(hours > 0) || !row.date) return "";
  const clock = isTimeHM(row.endTime ?? "") ? row.endTime! : (isTimeHM(row.time ?? "") ? row.time! : "06:00");
  const end = sprayReiEnd({ date: row.date, time: clock, reiHours: hours });
  const day = end.date === row.date ? "" : ` ${formatDay(end.date)}`;
  return `${recordClock(end.time)}${day}`.trim();
}

function phiClears(row: Spray, days: number): string {
  if (!(days > 0) || !row.date) return "";
  return formatDay(sprayPhiEnd({ date: row.date, phiDays: days }));
}

function firstNumber(rows: readonly Spray[], key: "windMph" | "tempF"): string {
  for (const row of rows) {
    const value = row[key];
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

/** Foliar sends in the date range whose credit on this scope is not zero. */
export function sprayRecords(doc: FieldDoc, scopeId: string, range: ExportRange): SprayLine[] {
  const siblings = doc.sprays.map((row) => ({ ...row, route: "foliar" as const }));
  const groups = new Map<string, Spray[]>();
  for (const row of doc.sprays) {
    if (!row.date || row.date < range.start || row.date > range.end) continue;
    if (!(creditOf(doc, { ...row, route: "foliar" }, scopeId, siblings).factor > 0)) continue;
    const key = row.eventId || row.id;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const lines: SprayLine[] = [];
  for (const list of groups.values()) {
    const went = wentToShares(doc, list);
    const hit = scopeId === "field" ? null : went.shares.find((share) => share.varietalId === scopeId);
    const acres = hit ? hit.acres : went.acres;
    const reiRow = [...list].sort((a, b) => (shownInterval(b, "reiHours") ?? -1) - (shownInterval(a, "reiHours") ?? -1))[0]!;
    const phiRow = [...list].sort((a, b) => (shownInterval(b, "phiDays") ?? -1) - (shownInterval(a, "phiDays") ?? -1))[0]!;
    const reiN = shownInterval(reiRow, "reiHours");
    const phiN = shownInterval(phiRow, "phiDays");
    lines.push({
      date: list.map((row) => row.date).sort().at(-1) ?? "",
      time: clockSpan(list.find((row) => row.time || row.endTime) ?? list[0]!),
      field: doc.name,
      scope: hit?.name || went.label,
      acres: acres > 0 ? acreFigure(acres) : "",
      products: unique(list.map((row) => row.bottleName || row.product || "Spray")).join(" + "),
      epa: joinedEpa(list),
      rate: unique(list.map((row) => row.rate)).join(" · "),
      quantity: unique(list.map((row) => quantityOf(row.note))).join(" · "),
      method: unique(list.map((row) => row.method)).join(" · "),
      wind: firstNumber(list, "windMph"),
      dir: unique(list.map((row) => row.windDir)).join(" · "),
      temp: firstNumber(list, "tempF"),
      rei: reiN == null ? "" : String(reiN),
      phi: phiN == null ? "" : String(phiN),
      reiUntil: reiN == null ? "" : reiUntil(reiRow, reiN),
      phiClears: phiN == null ? "" : phiClears(phiRow, phiN),
      applicator: unique(list.map((row) => row.applicator)).join(" · "),
      license: unique(list.map((row) => row.applicatorLicense)).join(" · "),
      note: unique(list.map((row) => row.note)).join(" · "),
    });
  }
  return lines.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.products.localeCompare(b.products));
}

export function sprayCsv(doc: FieldDoc, scopeId: string, range: ExportRange): string {
  const lines = [SPRAY_COLUMNS.map((column) => column.label).join(",")];
  for (const row of sprayRecords(doc, scopeId, range)) {
    lines.push(SPRAY_COLUMNS.map((column) => csvCell(row[column.key])).join(","));
  }
  return lines.join("\n");
}

export function sprayReport(doc: FieldDoc, scopeId: string, range: ExportRange): FieldReport {
  const rows = sprayRecords(doc, scopeId, range);
  return {
    title: `Spray records · ${doc.name}`,
    subtitle: `${formatDay(range.start)} to ${formatDay(range.end)}`,
    sections: rows.length
      ? rows.map((row) => ({
          title: row.products || "Spray",
          lines: SPRAY_COLUMNS.map((column) => ({ label: column.label, value: row[column.key] || "—" })),
        }))
      : [{ title: "Spray records", lines: [{ label: "Sends", value: "—" }] }],
  };
}

/** Order 7 nitrogen report, plus soil pounds and foliar grams from the shared ledger. */
export function nutrientReport(doc: FieldDoc, scopeId: string, season: number): FieldReport {
  const base = nReportPrint(nReport({ doc, scopeId, season }), doc.name);
  const lines = PLAN_NUTRIENTS.map((nutrient: Nutrient) => {
    const soil = appliedRead(doc, "soil", scopeId, nutrient, season);
    const foliar = appliedRead(doc, "foliar", scopeId, nutrient, season);
    const soilText = `${formatLedgerAmount(soil.amount)} lb`;
    const value = foliar.amount > 0 ? `${soilText} · ${formatShownNumber(foliar.amount)} g foliar` : soilText;
    return { label: nutrient, value };
  });
  return { ...base, sections: [...base.sections, { title: "Nutrients", lines }] };
}

export function laborHours(doc: FieldDoc, scopeId: string, range: ExportRange): number {
  return doc.labor.reduce((sum, entry) => {
    if (entry.deletedAt || !entry.date || entry.date < range.start || entry.date > range.end) return sum;
    if (scopeId !== "field" && entry.varietalId !== scopeId) return sum;
    return sum + entry.hours;
  }, 0);
}

/** Whole field is hoursToCsv for the range. A varietal keeps only that varietal's rows. */
export function laborCsv(doc: FieldDoc, scopeId: string, range: ExportRange): string {
  if (scopeId === "field") return hoursToCsv(doc, range);
  return hoursToCsv({ ...doc, labor: doc.labor.filter((entry) => entry.varietalId === scopeId) }, range);
}

export function backupJson(doc: FieldDoc): string {
  return fieldToJson(doc);
}

export function fieldCsv(doc: FieldDoc): string {
  return fieldToCsv(doc);
}
