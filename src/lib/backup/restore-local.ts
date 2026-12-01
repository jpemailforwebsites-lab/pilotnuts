import { DEVICE_KEY_LIST, DEVICE_KEYS, stableString, stampNewer } from "../field/device-records.ts";
import { rainRecordId } from "../field/wx-module.ts";
import { LEDGER_STORAGE_KEY } from "../stock/ledger.ts";
import { LOTS_STORAGE_KEY } from "../stock/merge.ts";
import { SEND_LOG_KEY } from "../field/send-log.ts";
import { PHONE_JOURNAL_KEY } from "../sync/phone-keep.ts";
import { WX_MODULE_KEY } from "../field/wx-module.ts";

export const BACKUP_KIND = "fieldview-backup";
export const BACKUP_VERSION = 1;
export const NOT_A_BACKUP = "This isn't a FieldView backup";

type AnyRow = Record<string, unknown>;

export type Count = { found: number; fresh: number; here: number };

export type BackupPreview =
  | { ok: true; fields: Count; sends: Count; stock: Count; reports: Count }
  | { ok: false; reason: typeof NOT_A_BACKUP };

export type RestoreCurrent = {
  fields: readonly AnyRow[];
  bases?: readonly AnyRow[];
  ops?: readonly AnyRow[];
  settings?: AnyRow | null;
  bottles?: readonly AnyRow[];
  rejected?: readonly AnyRow[];
  markUndo?: readonly AnyRow[];
  sends?: readonly AnyRow[];
  stock?: readonly AnyRow[];
  lots?: readonly AnyRow[];
  wx?: unknown;
  device?: Record<string, string | null>;
};

export type RestorePlan =
  | {
      ok: true;
      changed: boolean;
      fields: AnyRow[];
      bases: AnyRow[];
      ops: AnyRow[];
      settings: AnyRow;
      bottles: AnyRow[];
      rejected: AnyRow[];
      markUndo: AnyRow[];
      sends: AnyRow[];
      stock: AnyRow[];
      lots: AnyRow[];
      wx: unknown;
      wxChanged: boolean;
      deviceWrites: { key: string; value: string }[];
      greenhouse: unknown;
      fieldsToSync: AnyRow[];
    }
  | { ok: false; reason: typeof NOT_A_BACKUP };

function isRow(value: unknown): value is AnyRow {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function parseMaybe(value: unknown): unknown {
  if (typeof value !== "string") return value ?? null;
  try { return JSON.parse(value) as unknown; } catch { return null; }
}

function rowsOf(value: unknown): AnyRow[] {
  const parsed = parseMaybe(value);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(isRow);
}

function idOf(row: AnyRow): string {
  return typeof row.id === "string" ? row.id : "";
}

export function rowStamp(row: AnyRow): string {
  for (const key of ["updatedAt", "savedAt", "setAt"]) {
    const value = row[key];
    if (typeof value === "string" && value) return value;
  }
  return "";
}

function thresholdsSet(row: AnyRow | null): boolean {
  if (!row) return false;
  return Object.values(row).some((value) => typeof value === "number" && Number.isFinite(value));
}

export function isFieldViewBackup(data: unknown): boolean {
  if (!isRow(data)) return false;
  if (data.kind === BACKUP_KIND) return true;
  if (data.version === BACKUP_VERSION && (data.book || data.fields || data.device || data.wx || data.sends || data.stock)) return true;
  return Object.keys(data).some((key) => key.startsWith("fv.") || key.startsWith("fieldview.") || key.startsWith("idb:"));
}

function bookOf(data: AnyRow): AnyRow | null {
  if (isRow(data.book)) return data.book;
  const journal = parseMaybe(data[PHONE_JOURNAL_KEY]);
  if (isRow(journal) && isRow(journal.state)) return journal.state;
  return null;
}

function fieldsOf(data: AnyRow, book: AnyRow | null): AnyRow[] {
  if (Array.isArray(data.fields)) return rowsOf(data.fields);
  if (book && Array.isArray(book.fields)) return rowsOf(book.fields);
  return rowsOf(data["idb:fields"]);
}

function listFrom(data: AnyRow, book: AnyRow | null, name: string, key: string): AnyRow[] {
  if (Array.isArray(data[name])) return rowsOf(data[name]);
  if (book && Array.isArray(book[name])) return rowsOf(book[name]);
  if (key in data) return rowsOf(data[key]);
  return [];
}

function deviceOf(data: AnyRow): Record<string, unknown> {
  const nested = isRow(data.device) ? data.device : {};
  const out: Record<string, unknown> = {};
  for (const key of DEVICE_KEY_LIST) {
    if (key in nested) out[key] = parseMaybe(nested[key]);
    else if (key in data) out[key] = parseMaybe(data[key]);
  }
  if (out[WX_MODULE_KEY] == null && data.wx != null) out[WX_MODULE_KEY] = parseMaybe(data.wx);
  return out;
}

export type BackupParts = {
  fields: AnyRow[];
  bases: AnyRow[];
  ops: AnyRow[];
  settings: AnyRow | null;
  bottles: AnyRow[];
  rejected: AnyRow[];
  markUndo: AnyRow[];
  sends: AnyRow[];
  stock: AnyRow[];
  lots: AnyRow[];
  reports: AnyRow[];
  wx: unknown;
  device: Record<string, unknown>;
  greenhouse: unknown;
};

export function extractBackup(data: unknown): BackupParts | null {
  if (!isFieldViewBackup(data) || !isRow(data)) return null;
  const book = bookOf(data);
  const fields = fieldsOf(data, book);
  const device = deviceOf(data);
  const reports: AnyRow[] = [];
  const seen = new Set<string>();
  const add = (row: AnyRow) => {
    const id = idOf(row);
    if (!id || seen.has(id)) return;
    seen.add(id);
    reports.push(row);
  };
  for (const row of rowsOf(data.reports)) add(row);
  const evidence = device[DEVICE_KEYS["lab-report"]];
  if (isRow(evidence)) for (const row of rowsOf(evidence.reports)) add(row);
  for (const field of fields) for (const row of rowsOf(field.scouts)) add(row);
  const settings = isRow(data.settings) ? data.settings : (book && isRow(book.settings) ? book.settings : null);
  return {
    fields,
    bases: Array.isArray(data.bases) ? rowsOf(data.bases) : rowsOf(book?.bases),
    ops: Array.isArray(data.ops) ? rowsOf(data.ops) : rowsOf(book?.ops),
    settings,
    bottles: Array.isArray(data.bottles) ? rowsOf(data.bottles) : rowsOf(book?.bottles),
    rejected: Array.isArray(data.rejected) ? rowsOf(data.rejected) : rowsOf(book?.rejected),
    markUndo: Array.isArray(data.markUndo) ? rowsOf(data.markUndo) : rowsOf(book?.markUndo),
    sends: listFrom(data, book, "sends", SEND_LOG_KEY),
    stock: listFrom(data, book, "stock", LEDGER_STORAGE_KEY),
    lots: listFrom(data, book, "lots", LOTS_STORAGE_KEY),
    reports,
    wx: data.wx != null ? parseMaybe(data.wx) : device[WX_MODULE_KEY] ?? null,
    device,
    greenhouse: Array.isArray(data.greenhouse) ? data.greenhouse : null,
  };
}

export function tally(local: readonly AnyRow[], incoming: readonly AnyRow[]): Count {
  const ids = new Set(local.map(idOf).filter(Boolean));
  const seen = new Set<string>();
  let found = 0;
  let fresh = 0;
  let here = 0;
  for (const row of incoming) {
    const id = idOf(row);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    found += 1;
    if (ids.has(id)) here += 1;
    else fresh += 1;
  }
  return { found, fresh, here };
}

export function previewLine(label: string, count: Count): string {
  return `${label} · ${count.found} found · ${count.fresh} new · ${count.here} already here`;
}

export function previewBackup(file: unknown, current: unknown): BackupPreview {
  const incoming = extractBackup(file);
  if (!incoming) return { ok: false, reason: NOT_A_BACKUP };
  const local = extractBackup(current) ?? {
    fields: [], bases: [], ops: [], settings: null, bottles: [], rejected: [], markUndo: [],
    sends: [], stock: [], lots: [], reports: [], wx: null, device: {}, greenhouse: null,
  };
  return {
    ok: true,
    fields: tally(local.fields, incoming.fields),
    sends: tally(local.sends, incoming.sends),
    stock: tally(local.stock, incoming.stock),
    reports: tally(local.reports, incoming.reports),
  };
}

function mergeById(local: readonly AnyRow[], incoming: readonly AnyRow[]): { rows: AnyRow[]; fresh: number; here: number; replaced: number } {
  const map = new Map<string, AnyRow>();
  for (const row of local) {
    const id = idOf(row);
    if (id) map.set(id, row);
  }
  let fresh = 0;
  let here = 0;
  let replaced = 0;
  for (const row of incoming) {
    const id = idOf(row);
    if (!id) continue;
    const prev = map.get(id);
    if (!prev) {
      map.set(id, row);
      fresh += 1;
      continue;
    }
    here += 1;
    if (stampNewer(rowStamp(row), rowStamp(prev))) {
      map.set(id, row);
      replaced += 1;
    }
  }
  return { rows: [...map.values()], fresh, here, replaced };
}

function addOnly(local: readonly AnyRow[], incoming: readonly AnyRow[]): AnyRow[] {
  const map = new Map<string, AnyRow>();
  for (const row of local) {
    const id = idOf(row);
    if (id) map.set(id, row);
  }
  for (const row of incoming) {
    const id = idOf(row);
    if (!id || map.has(id)) continue;
    map.set(id, row);
  }
  return [...map.values()];
}

function fillSettings(local: AnyRow, incoming: AnyRow | null): AnyRow {
  const out = { ...local };
  if (!incoming) return out;
  for (const [key, value] of Object.entries(incoming)) {
    const cur = out[key];
    if ((cur == null || cur === "") && value != null && value !== "") out[key] = value;
  }
  return out;
}

function rainId(row: AnyRow): string {
  const at = typeof row.at === "string" ? row.at : "";
  const scope = typeof row.scope === "string" ? row.scope : "";
  if (!at || !scope) return idOf(row);
  return rainRecordId({ at, scope });
}

function mergeWx(local: unknown, incoming: unknown): { value: AnyRow; changed: boolean } {
  const left = isRow(local) ? local : {};
  const right = isRow(incoming) ? incoming : {};
  const localRains = rowsOf(left.rains).map((row) => ({ ...row, id: rainId(row) })).filter((row) => row.id);
  const fileRains = rowsOf(right.rains).map((row) => ({ ...row, id: rainId(row) })).filter((row) => row.id);
  const rains = mergeById(localRains, fileRains);
  const leftThresholds = isRow(left.thresholds) ? left.thresholds : {};
  const rightThresholds = isRow(right.thresholds) ? right.thresholds : {};
  const leftAt = typeof left.updatedAt === "string" ? left.updatedAt : "";
  const rightAt = typeof right.updatedAt === "string" ? right.updatedAt : "";
  let thresholds = leftThresholds;
  if (!thresholdsSet(leftThresholds) && thresholdsSet(rightThresholds)) thresholds = rightThresholds;
  else if (rightAt && stampNewer(rightAt, leftAt)) thresholds = rightThresholds;
  const value = {
    ...left,
    thresholds,
    rains: rains.rows.map((row) => {
      const next = { ...row };
      delete next.id;
      return next;
    }),
  };
  const changed = stableString({ thresholds: leftThresholds, rains: rowsOf(left.rains) }) !== stableString({ thresholds, rains: value.rains });
  return { value, changed };
}

function addMissing(local: AnyRow, incoming: AnyRow): AnyRow {
  const out = { ...local };
  for (const [key, value] of Object.entries(incoming)) {
    if (out[key] == null || out[key] === "") out[key] = value;
  }
  return out;
}

function mergeValue(local: unknown, incoming: unknown): unknown {
  if (Array.isArray(local) && Array.isArray(incoming)) {
    const localRows = local.filter(isRow);
    const incomingRows = incoming.filter(isRow);
    const keyed = localRows.length === local.length && incomingRows.length === incoming.length && incomingRows.every((row) => idOf(row));
    if (keyed) return mergeById(localRows, incomingRows).rows;
    return local.length === 0 ? incoming.slice() : local;
  }
  if (isRow(local) && isRow(incoming)) {
    if (Array.isArray(incoming.reports) || Array.isArray(local.reports)) {
      return {
        ...addMissing(local, incoming),
        reports: mergeById(rowsOf(local.reports), rowsOf(incoming.reports)).rows,
        jars: mergeById(rowsOf(local.jars), rowsOf(incoming.jars)).rows,
      };
    }
    return addMissing(local, incoming);
  }
  return local == null ? incoming : local;
}

export function planRestore(current: RestoreCurrent, file: unknown): RestorePlan {
  const incoming = extractBackup(file);
  if (!incoming) return { ok: false, reason: NOT_A_BACKUP };
  const fields = mergeById(current.fields, incoming.fields);
  const bases = mergeById(current.bases ?? [], incoming.bases);
  const ops = addOnly(current.ops ?? [], incoming.ops);
  const settings = fillSettings(current.settings ?? {}, incoming.settings);
  const bottles = mergeById(current.bottles ?? [], incoming.bottles);
  const rejected = addOnly(current.rejected ?? [], incoming.rejected);
  const markUndo = addOnly(current.markUndo ?? [], incoming.markUndo);
  const sends = mergeById(current.sends ?? [], incoming.sends);
  const stock = mergeById(current.stock ?? [], incoming.stock);
  const lots = mergeById(current.lots ?? [], incoming.lots);
  const before = new Map(current.fields.map((row) => [idOf(row), row]));
  const fieldsToSync = fields.rows.filter((row) => {
    const prev = before.get(idOf(row));
    return !prev || stableString(prev) !== stableString(row);
  });
  const deviceWrites: { key: string; value: string }[] = [];
  let wxChanged = false;
  let wx: unknown = current.wx ?? null;
  for (const key of DEVICE_KEY_LIST) {
    if (!(key in incoming.device)) continue;
    const raw = current.device?.[key] ?? null;
    if (key === WX_MODULE_KEY) {
      const merged = mergeWx(parseMaybe(raw) ?? parseMaybe(current.wx) ?? null, incoming.device[key]);
      wx = merged.value;
      wxChanged = merged.changed;
      continue;
    }
    let localValue: unknown = null;
    if (typeof raw === "string") {
      try { localValue = JSON.parse(raw) as unknown; } catch { continue; }
    }
    const next = raw == null ? incoming.device[key] : mergeValue(localValue, incoming.device[key]);
    const text = JSON.stringify(next);
    if (raw == null) {
      if (text !== "null" && text !== "[]" && text !== "{}") deviceWrites.push({ key, value: text });
      continue;
    }
    if (stableString(localValue) !== stableString(next)) deviceWrites.push({ key, value: text });
  }
  if (!wxChanged && incoming.wx != null) {
    const merged = mergeWx(parseMaybe(current.wx) ?? null, incoming.wx);
    wx = merged.value;
    wxChanged = merged.changed;
  }
  const changed = fields.fresh + fields.replaced + bases.fresh + bases.replaced + sends.fresh + sends.replaced
    + stock.fresh + stock.replaced + lots.fresh + lots.replaced + bottles.fresh + bottles.replaced > 0
    || ops.length !== (current.ops ?? []).length
    || stableString(settings) !== stableString(current.settings ?? {})
    || wxChanged
    || deviceWrites.length > 0;
  return {
    ok: true,
    changed,
    fields: fields.rows,
    bases: bases.rows,
    ops,
    settings,
    bottles: bottles.rows,
    rejected,
    markUndo,
    sends: sends.rows,
    stock: stock.rows,
    lots: lots.rows,
    wx,
    wxChanged,
    deviceWrites,
    greenhouse: incoming.greenhouse,
    fieldsToSync,
  };
}
