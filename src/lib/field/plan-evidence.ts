/**
 * Plan-owned evidence. A jar records texture only.
 * It does not change a nutrient budget by itself.
 * The rows are still read from this phone. A signed-in editor copies them up.
 */
import { classifyUSDA } from "./soil-texture.ts";
import { noteDeviceWrite } from "./device-queue.ts";
import { seasonOf } from "./budget.ts";
import { putLabFile } from "./lab-files.ts";

/** Readers still use this device key. A signed-in editor also copies each row up. */
const KEY = "fv.plan.evidence.v1";

export type LabResult = {
  nutrient: string;
  value: string;
  unit: string;
  /** Set on a soil row when the grower picks a method. Older rows omit it and use the report method. */
  method?: string;
  /** Optional sample / vine id. Absent on older rows. Never used to merge stored readings. */
  sampleId?: string;
  /** Printed sufficiency range from the PDF, when the lab printed one. */
  rangeText?: string;
};

export type LabReport = {
  id: string;
  fieldId: string;
  scopeId: string;
  kind: "soil" | "tissue";
  tissue: "petiole" | "blade" | "";
  /** Blank when the report does not name bloom or veraison. Older rows omit it. */
  timing?: "bloom" | "veraison" | "";
  /** Plan season this report belongs to. Absent on older rows. */
  season?: number;
  /** ISO time of the last Edit save. Absent until a report is edited. */
  editedAt?: string;
  date: string;
  lab: string;
  method: string;
  depth: string;
  fileName: string;
  fileData: string;
  /** IDB key for the original file. Absent when there is no local file. */
  fileId?: string;
  /** True when the file lives on the server and not in this copy. */
  hasFile?: boolean;
  results: LabResult[];
  savedAt: string;
  /** Lab sample id, such as R26P14. Absent on older rows. */
  sampleId?: string;
  /** Vine the sample was taken from. Absent when Spot was left empty. */
  spotRow?: number;
  spotVine?: number;
  archived?: boolean;
  archivedAt?: string;
};

/** Entered lab name, or "Lab report {year}" when the name was left blank. */
export function reportTitle(report: { lab?: string; date?: string }): string {
  const name = report.lab?.trim() ?? "";
  if (name) return name;
  const year = (report.date ?? "").slice(0, 4);
  return /^\d{4}$/.test(year) ? `Lab report ${year}` : "Lab report";
}

/** Exact tissue rule from Plan's latestPetiole (plan-basis.ts): counts only petiole or blade. */
export function isPlanPetiole(report: { kind: string; tissue?: string }): boolean {
  return report.kind === "tissue" && (report.tissue === "petiole" || report.tissue === "blade");
}

export type JarDraft = {
  fieldId: string;
  scopeId: string;
  unit: "%" | "cm" | "in" | "mm";
  sand: string;
  silt: string;
  clay: string;
  note: string;
  started: string;
  clear: boolean;
  status: "waiting" | "saved";
  texture?: string;
  sandPct?: number;
  siltPct?: number;
  clayPct?: number;
  savedAt?: string;
};

type Book = { reports: LabReport[]; jars: JarDraft[] };

let evidenceVersion = 0;
let cachedBook: Book | null = null;
let cachedVersion = -1;
let cachedRaw: string | null = null;
const scopeCache = new Map<string, { version: number; reports: LabReport[] }>();

function empty(): Book {
  return { reports: [], jars: [] };
}

function invalidateEvidence() {
  evidenceVersion += 1;
  cachedBook = null;
  cachedVersion = -1;
  cachedRaw = null;
  scopeCache.clear();
}

function peekRaw(): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function read(): Book {
  const raw = peekRaw();
  if (cachedBook && cachedVersion === evidenceVersion && cachedRaw === raw) return cachedBook;
  if (cachedRaw !== raw) scopeCache.clear();
  if (typeof localStorage === "undefined") return empty();
  try {
    const parsed = JSON.parse(raw || "null") as Book | null;
    if (!parsed || !Array.isArray(parsed.reports) || !Array.isArray(parsed.jars)) {
      cachedBook = empty();
    } else {
      const needsMove = parsed.reports.some((row) => row.fileData);
      const book = needsMove ? stripFiles(parsed) : parsed;
      cachedBook = book;
      cachedVersion = evidenceVersion;
      if (needsMove) {
        const next = JSON.stringify(book);
        try {
          localStorage.setItem(KEY, next);
          cachedRaw = next;
        } catch {
          cachedRaw = raw;
        }
      } else {
        cachedRaw = raw;
      }
      return cachedBook;
    }
    cachedVersion = evidenceVersion;
    cachedRaw = raw;
    return cachedBook;
  } catch {
    cachedBook = empty();
    cachedVersion = evidenceVersion;
    cachedRaw = raw;
    return cachedBook;
  }
}

function stripFiles(book: Book): Book {
  return {
    ...book,
    reports: book.reports.map((row) => {
      if (!row.fileData) return row;
      const fileId = row.fileId || row.id;
      void putLabFile(fileId, row.fileData);
      return { ...row, fileId, fileData: "", hasFile: true };
    }),
  };
}

function write(book: Book): { ok: true } | { ok: false; reason: string } {
  if (typeof localStorage === "undefined") return { ok: true };
  const stripped = stripFiles(book);
  try {
    localStorage.setItem(KEY, JSON.stringify(stripped));
  } catch (err) {
    const quota = err instanceof DOMException && (err.name === "QuotaExceededError" || err.code === 22);
    return { ok: false, reason: quota ? "Storage full, report not saved" : "Could not save the report" };
  }
  invalidateEvidence();
  noteDeviceWrite();
  if (typeof window !== "undefined") window.dispatchEvent(new Event("fv-plan-evidence"));
  return { ok: true };
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) invalidateEvidence();
  });
  window.addEventListener("fv-plan-evidence", () => {
    invalidateEvidence();
  });
}

/** Test-only: force the next read to hit storage. */
export function __resetEvidenceCacheForTests(): void {
  invalidateEvidence();
}

/** The report's season: the stored Season chip, else the season of its sample date, else null. */
export function labSeason(report: LabReport, lat?: number | null): number | null {
  if (typeof report.season === "number" && Number.isInteger(report.season)) return report.season;
  const day = (report.date ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return seasonOf(day, lat);
}

function resultValueKey(value: string): string {
  const text = value.trim();
  if (!text) return "";
  const num = Number(text);
  return Number.isFinite(num) ? String(num) : text.toLowerCase();
}

function contentResults(report: LabReport, includeRange: boolean) {
  return (report.results ?? [])
    .map((row) => ({
      nutrient: (row.nutrient ?? "").trim().toLowerCase(),
      value: resultValueKey(row.value ?? ""),
      unit: (row.unit ?? "").trim().toLowerCase(),
      method: (row.method ?? "").trim(),
      rangeText: includeRange ? (row.rangeText ?? "").trim() : "",
    }))
    .sort((a, b) => a.nutrient.localeCompare(b.nutrient) || a.value.localeCompare(b.value) || a.unit.localeCompare(b.unit) || a.method.localeCompare(b.method) || a.rangeText.localeCompare(b.rangeText));
}

function contentKey(report: LabReport, lat: number | null | undefined, includeRange: boolean): string {
  return JSON.stringify({
    fieldId: report.fieldId,
    scopeId: report.scopeId,
    kind: report.kind,
    tissue: report.tissue,
    timing: report.timing ?? "",
    season: labSeason(report, lat),
    sampleId: (report.sampleId ?? "").trim(),
    spotRow: report.spotRow ?? null,
    spotVine: report.spotVine ?? null,
    results: contentResults(report, includeRange),
  });
}

/**
 * Two reports with the same key are the same lab report.
 * The printed range is part of the content. Leaves out id, savedAt, editedAt, the sample date, lab name, report method, depth and the file.
 */
export function labContentKey(report: LabReport, lat?: number | null): string {
  return contentKey(report, lat, true);
}

/** Same sample, ignoring a missing printed range, so a rangeless copy can be filled in. */
function labIdentityKey(report: LabReport, lat?: number | null): string {
  return contentKey(report, lat, false);
}

function printedRangeCount(report: LabReport): number {
  return (report.results ?? []).reduce((count, row) => count + (row.rangeText?.trim() ? 1 : 0), 0);
}

/** Read-time only. Same sample collapses to the copy with printed ranges, else the oldest savedAt. Storage is not changed. */
function collapse(reports: LabReport[]): LabReport[] {
  const byKey = new Map<string, LabReport>();
  for (const row of reports) {
    const key = labIdentityKey(row);
    const have = byKey.get(key);
    if (!have) {
      byKey.set(key, row);
      continue;
    }
    const rowRanges = printedRangeCount(row);
    const haveRanges = printedRangeCount(have);
    if (rowRanges > haveRanges || (rowRanges === haveRanges && row.savedAt < have.savedAt)) byKey.set(key, row);
  }
  return [...byKey.values()];
}

export function reportsFor(fieldId: string, scopeId: string): LabReport[] {
  const raw = peekRaw();
  const key = `${fieldId}\0${scopeId}`;
  const hit = scopeCache.get(key);
  if (hit && hit.version === evidenceVersion && cachedRaw === raw) return hit.reports.slice();
  const reports = collapse(read().reports.filter((row) => row.fieldId === fieldId && (scopeId === "field" || row.scopeId === scopeId || row.scopeId === "field")));
  scopeCache.set(key, { version: evidenceVersion, reports });
  return reports.slice();
}

export function allReports(): LabReport[] {
  const raw = peekRaw();
  const key = "*";
  const hit = scopeCache.get(key);
  if (hit && hit.version === evidenceVersion && cachedRaw === raw) return hit.reports.slice();
  const reports = collapse(read().reports);
  scopeCache.set(key, { version: evidenceVersion, reports });
  return reports.slice();
}

function duplicateIn(rows: LabReport[], report: LabReport, lat?: number | null): LabReport | null {
  const key = labIdentityKey(report, lat);
  const stored = rows.find((row) => row.id === report.id);
  // An edit that keeps the values: any other match is an older copy of this same report.
  if (stored && labIdentityKey(stored, lat) === key) return null;
  return rows.find((row) => row.id !== report.id && labIdentityKey(row, lat) === key) ?? null;
}

/** Fill empty printed ranges on the stored row. A rangeless copy must not stay rangeless. */
function mergePrintedRanges(stored: LabReport, incoming: LabReport): LabReport {
  const byKey = new Map(incoming.results.map((row) => [row.nutrient.trim().toLowerCase(), row.rangeText?.trim() || ""]));
  let changed = false;
  const results = stored.results.map((row) => {
    const printed = byKey.get(row.nutrient.trim().toLowerCase());
    if (!printed || row.rangeText?.trim()) return row;
    changed = true;
    return { ...row, rangeText: printed };
  });
  return changed ? { ...stored, results } : stored;
}

/** The saved report, under another id, that this report would duplicate. Null when there is none. */
export function labDuplicateOf(report: LabReport, lat?: number | null): LabReport | null {
  return duplicateIn(read().reports, report, lat);
}

/** True when an Edit changed none of the report's fields. The form writes nothing then. */
/** FX-10: the row an Edit saves. savedAt stays the first save's time; editedAt is this edit. keepFile marks an unchanged server-only file. */
export function labEditOf(draft: LabReport, stored: LabReport, now: string, keepFile: boolean): LabReport {
  return { ...draft, ...(keepFile ? { hasFile: true } : {}), savedAt: stored.savedAt || draft.savedAt, editedAt: now };
}

export function labEditUnchanged(edited: LabReport, stored: LabReport, lat?: number | null): boolean {
  return (
    labContentKey(edited, lat) === labContentKey(stored, lat) &&
    (edited.date ?? "") === (stored.date ?? "") &&
    (edited.lab ?? "").trim() === (stored.lab ?? "").trim() &&
    (edited.method ?? "").trim() === (stored.method ?? "").trim() &&
    (edited.depth ?? "").trim() === (stored.depth ?? "").trim() &&
    (edited.fileName ?? "") === (stored.fileName ?? "") &&
    (edited.fileData ?? "") === (stored.fileData ?? "")
  );
}

/** Upserts by id. A new id whose values are already saved keeps that id and copies any printed range it lacked. */
export function saveReport(report: LabReport, lat?: number | null): { ok: true; id: string; merged: boolean } | { ok: false; reason: string } {
  const book = read();
  const existing = duplicateIn(book.reports, report, lat);
  if (existing) {
    const merged = mergePrintedRanges(existing, report);
    if (merged !== existing) {
      book.reports = book.reports.map((row) => row.id === existing.id ? merged : row);
      const written = write(book);
      if (!written.ok) return { ok: false, reason: written.reason };
    }
    return { ok: true, id: existing.id, merged: true };
  }
  book.reports = [report, ...book.reports.filter((row) => row.id !== report.id)];
  const written = write(book);
  if (!written.ok) return { ok: false, reason: written.reason };
  return { ok: true, id: report.id, merged: false };
}

/** Removes one saved lab report. Jars and every other store stay. False when the id is not there. */
export function deleteReport(id: string): boolean {
  const text = id.trim();
  if (!text) return false;
  const book = read();
  if (!book.reports.some((row) => row.id === text)) return false;
  const written = write({ ...book, reports: book.reports.filter((row) => row.id !== text) });
  return written.ok;
}

export function archiveReport(id: string): boolean {
  const book = read();
  const row = book.reports.find((report) => report.id === id);
  if (!row) return false;
  row.archived = true;
  row.archivedAt = new Date().toISOString();
  write(book);
  return true;
}

function dayParts(iso: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

export function labAge(date: string, today: string): { years: number; months: number; due: boolean } {
  const start = dayParts(date);
  const end = dayParts(today);
  if (!start || !end) return { years: 0, months: 0, due: false };
  let months = (end.y - start.y) * 12 + (end.m - start.m);
  months = Math.max(0, months);
  return { years: Math.floor(months / 12), months: months % 12, due: months >= 36 };
}

export function ageText(age: { years: number; months: number }): string {
  if (age.years === 0) return `${age.months} mo`;
  return `${age.years} yr ${age.months} mo`;
}

export function listenEvidence(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener("fv-plan-evidence", onChange);
  return () => window.removeEventListener("fv-plan-evidence", onChange);
}

export function jarDraft(fieldId: string, scopeId: string): JarDraft | null {
  return read().jars.find((row) => row.fieldId === fieldId && row.scopeId === scopeId) ?? null;
}

export function saveJarDraft(draft: JarDraft) {
  const book = read();
  book.jars = [draft, ...book.jars.filter((row) => !(row.fieldId === draft.fieldId && row.scopeId === draft.scopeId))];
  write(book);
}

/** Removes the jar for this field and scope. Returns the same record, or null when there was none. */
export function deleteJarDraft(fieldId: string, scopeId: string): JarDraft | null {
  const book = read();
  const draft = book.jars.find((row) => row.fieldId === fieldId && row.scopeId === scopeId) ?? null;
  if (!draft) return null;
  write({ ...book, jars: book.jars.filter((row) => !(row.fieldId === fieldId && row.scopeId === scopeId)) });
  return draft;
}

export function layerPercents(sand: string, silt: string, clay: string): { ok: true; sand: number; silt: number; clay: number; texture: string } | { ok: false; reason: string } {
  const values = [sand, silt, clay].map((item) => Number(item));
  if (values.some((item) => !Number.isFinite(item) || item < 0)) return { ok: false, reason: "Each layer needs a number that is zero or more." };
  const total = values[0] + values[1] + values[2];
  if (!(total > 0)) return { ok: false, reason: "The layers need a total above zero." };
  const pct = values.map((item) => (item / total) * 100);
  const texture = classifyUSDA(pct[0], pct[1], pct[2]);
  if (!texture || texture === "Unknown") return { ok: false, reason: "Those thicknesses do not land in a USDA class." };
  return { ok: true, sand: pct[0], silt: pct[1], clay: pct[2], texture };
}

/** The jar record a finished entry writes. One record per field and scope. Status is saved. */
export function jarTextureRecord(input: {
  fieldId: string;
  scopeId: string;
  unit: JarDraft["unit"];
  sand: string;
  silt: string;
  clay: string;
  note: string;
  today: string;
}): { ok: true; draft: JarDraft } | { ok: false; reason: string } {
  const parsed = layerPercents(input.sand, input.silt, input.clay);
  if (!parsed.ok) return parsed;
  return {
    ok: true,
    draft: {
      fieldId: input.fieldId,
      scopeId: input.scopeId,
      unit: input.unit,
      sand: input.sand,
      silt: input.silt,
      clay: input.clay,
      note: input.note,
      started: input.today,
      clear: true,
      status: "saved",
      texture: parsed.texture,
      sandPct: parsed.sand,
      siltPct: parsed.silt,
      clayPct: parsed.clay,
      savedAt: input.today,
    },
  };
}
