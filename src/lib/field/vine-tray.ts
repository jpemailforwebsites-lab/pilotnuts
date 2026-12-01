import { cellIndex } from "./math.ts";
import { isFlagWalkLog, flagWalkTitle } from "./flag-walk.ts";
import { isBoardIssue } from "./labor.ts";
import type { FieldDoc, ScoutLog, WaterRun } from "./types.ts";
import { formatDay } from "./units.ts";
import { runsForWaterSeason } from "./water.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function monthYearLabel(iso: string): string {
  const [year, month] = iso.slice(0, 10).split("-").map(Number);
  if (!MONTHS[month - 1] || !year) return iso;
  return `${MONTHS[month - 1]} ${year}`;
}

export type VineHistory =
  | { kind: "replant"; title: "Replanted"; line: string }
  | { kind: "original"; title: "Original block planting"; line: string; body: string };

/** Shown date is the short day. The stored planted day stays ISO. */
export function vineHistory(plantedIso: string, blockYear: number | null): VineHistory {
  if (/^\d{4}-\d{2}-\d{2}$/.test(plantedIso)) {
    const when = formatDay(plantedIso);
    const line = blockYear ? `${when} · Replaced dead ${blockYear} vine` : `${when} · Replanted`;
    return { kind: "replant", title: "Replanted", line };
  }
  const line = blockYear ? `${blockYear} · Same as Block` : "Same as Block";
  return { kind: "original", title: "Original block planting", line, body: "This vine's history matches the block." };
}

export function plantedIsoAt(doc: FieldDoc, r: number, v: number): string {
  return doc.plantedDate?.[String(cellIndex(doc.vinesPerRow, r, v))] ?? "";
}

export function blockYearOf(doc: FieldDoc, varietalId: string): number | null {
  if (!varietalId) return null;
  const year = doc.varietals.find((item) => item.id === varietalId && !item.deletedAt)?.yearPlanted;
  if (year != null && Number.isInteger(year) && year >= 1800 && year <= 2200) return year;
  return null;
}

export type VineReportCard = { id: string; name: string; date: string };

export function vineReportCards(doc: FieldDoc, r: number, v: number): VineReportCard[] {
  return doc.scouts.flatMap((log) => {
    if (!isFlagWalkLog(log) || !onVine(log, r, v)) return [];
    return [{ id: log.id, name: flagWalkTitle(log.note), date: log.date.slice(0, 10) }];
  });
}

export function reportTitle(name: string): string {
  return /report$/i.test(name.trim()) ? name.trim() : `${name.trim()} report`;
}

export function flagCardCopy(name: string, dateLabel: string, member: boolean): { title: string; body: string } {
  return {
    title: member ? "Flagged in this report" : "Not in this report",
    body: `${name} · ${dateLabel}. Flags show only while this report is open.`,
  };
}

function onVine(log: ScoutLog, r: number, v: number): boolean {
  if (log.rowNum === r && log.vineNum === v) return true;
  return log.cells?.some((cell) => cell.r === r && cell.v === v) ?? false;
}

function issueOpen(log: ScoutLog): boolean {
  if (log.resolvedAt) return false;
  if (log.kind === "replant" && log.replant === "done") return false;
  return true;
}

export function vineIssues(doc: FieldDoc, r: number, v: number): ScoutLog[] {
  return doc.scouts.filter((log) => isBoardIssue(log) && onVine(log, r, v));
}

export function openVineIssues(doc: FieldDoc, r: number, v: number): ScoutLog[] {
  return vineIssues(doc, r, v).filter(issueOpen);
}

/** Today, 3d, 2w, or the date. A future or unreadable date stays a date. */
export function issueAgeLabel(date: string, today: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{4}-\d{2}-\d{2}$/.test(today) || date > today) return formatDay(date);
  if (date === today) return "Today";
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000);
  if (!Number.isFinite(days) || days < 1) return formatDay(date);
  if (days < 7) return `${days}d`;
  if (days < 28) return `${Math.floor(days / 7)}w`;
  return formatDay(date);
}

/** Yellow circles: open board issues only. Flag walks never mark the map. */
export function openIssueKeys(doc: FieldDoc): string[] {
  const keys = new Set<string>();
  for (const log of doc.scouts) {
    if (!isBoardIssue(log) || !issueOpen(log)) continue;
    for (const cell of log.cells ?? []) keys.add(`${cell.r}:${cell.v}`);
    if (log.rowNum && log.vineNum) keys.add(`${log.rowNum}:${log.vineNum}`);
  }
  return [...keys];
}

export function vineIssueLog(input: {
  id: string;
  title: string;
  note: string;
  date: string;
  row: number;
  vine: number;
  varietalId: string;
  valveId: string;
}): ScoutLog {
  return {
    id: input.id,
    kind: "event",
    date: input.date,
    scope: "vines",
    varietalId: input.varietalId,
    valveId: input.valveId,
    cells: [{ r: input.row, v: input.vine }],
    note: input.note,
    photos: [],
    pest: "",
    pestOther: "",
    severityMode: "",
    incidencePct: null,
    severityPct: null,
    scale: null,
    replant: "",
    title: input.title,
    rowNum: input.row,
    vineNum: input.vine,
    resolvedAt: null,
  };
}

export function vineWaterSummary(
  runs: readonly WaterRun[],
  season: number,
  start: string,
  end: string,
  valveId: string,
): { count: number; last: string | null } {
  if (!valveId) return { count: 0, last: null };
  const rows = runsForWaterSeason(runs, season, start, end, valveId);
  const last = rows.map((run) => run.date).filter(Boolean).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))[0] ?? null;
  return { count: rows.length, last };
}
