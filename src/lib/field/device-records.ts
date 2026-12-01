/** Pure mapping for device Plan, lab, and stock settings. Does not touch storage. */
import { WX_MODULE_KEY, rainRecordId } from "./wx-module.ts";

export const DEVICE_BATCH = 400;

export const SNAPSHOT_IDB_KEY = "premigrate:v1";

export const DEVICE_STORES = [
  "plan-target",
  "plan-yield",
  "lab-report",
  "jar",
  "lab-legacy",
  "soil",
  "cabinet",
  "cabinet-place",
  "cabinet-order",
  "supplier",
  "location",
  "rei",
  "clearance",
  "reorder",
  "greenhouse",
  "wx-module",
] as const;

export type DeviceStore = (typeof DEVICE_STORES)[number];

export const DEVICE_KEYS: Record<DeviceStore, string> = {
  "plan-target": "fv.season.targets.v1",
  "plan-yield": "fieldview.plan.last-yield.v1",
  "lab-report": "fv.plan.evidence.v1",
  "jar": "fv.plan.evidence.v1",
  "lab-legacy": "fieldview.soil.labtests.v1",
  soil: "fv.soil.v1",
  cabinet: "fieldview.stock.cabinets.v1",
  "cabinet-place": "fieldview.stock.cabinet-place.v1",
  "cabinet-order": "fieldview.stock.cabinet-order.v1",
  supplier: "fieldview.stock.suppliers.v1",
  location: "fieldview.stock.locations.v1",
  rei: "fieldview.stock.rei.v1",
  clearance: "fieldview.stock.clearance.v1",
  reorder: "fieldview.stock.reorder.v1",
  greenhouse: "fv.greenhouse.v1",
  "wx-module": WX_MODULE_KEY,
};

export const DEVICE_KEY_LIST = [...new Set(Object.values(DEVICE_KEYS))];

export type DeviceRecord = {
  store: string;
  id: string;
  fieldId: string;
  body: any;
  updatedAt: string;
  deletedAt: string | null;
};

export type Stamp = {
  at: string;
  hash: string;
  deletedAt: string | null;
  body: any;
  fieldId: string;
};

export type StampBook = Record<string, Stamp>;

type Row = Record<string, unknown>;

export type DeviceBag = {
  targets: Record<string, number>;
  yields: Record<string, number>;
  reports: Row[];
  jars: Row[];
  legacy: Row[];
  readings: Row[];
  tests: Row[];
  notes: Row[];
  labs: Row[];
  runs: Row[];
  results: Row[];
  dismissed: string[];
  soilExtra: Row;
  cabinets: Row[];
  placement: Record<string, string>;
  order: string[];
  suppliers: Row[];
  locations: Row[];
  rei: Record<string, unknown>;
  clearance: Record<string, unknown>;
  reorder: Record<string, number | null>;
  greenhouse: Row[];
  wxSeen: boolean;
  wxThresholds: Row | null;
  wxRains: Row[];
  loose: {
    reports: unknown[];
    jars: unknown[];
    legacy: unknown[];
    cabinets: unknown[];
    suppliers: unknown[];
    locations: unknown[];
    greenhouse: unknown[];
    wx: unknown[];
  };
};

export function emptyBag(): DeviceBag {
  return {
    targets: {},
    yields: {},
    reports: [],
    jars: [],
    legacy: [],
    readings: [],
    tests: [],
    notes: [],
    labs: [],
    runs: [],
    results: [],
    dismissed: [],
    soilExtra: {},
    cabinets: [],
    placement: {},
    order: [],
    suppliers: [],
    locations: [],
    rei: {},
    clearance: {},
    reorder: {},
    greenhouse: [],
    wxSeen: false,
    wxThresholds: null,
    wxRains: [],
    loose: { reports: [], jars: [], legacy: [], cabinets: [], suppliers: [], locations: [], greenhouse: [], wx: [] },
  };
}

export function stableString(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((item) => stableString(item)).join(",")}]`;
  const row = value as Row;
  const keys = Object.keys(row).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableString(row[key])}`).join(",")}}`;
}

export function hashText(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function bodyHash(body: unknown): string {
  return hashText(stableString(body));
}

export function stampKey(store: string, id: string): string {
  return `${store}\t${id}`;
}

export function stampNewer(a: string, b: string): boolean {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  const aOk = Number.isFinite(ta);
  const bOk = Number.isFinite(tb);
  if (aOk && bOk) return ta > tb;
  if (aOk && !bOk) return true;
  if (!aOk && bOk) return false;
  return a > b;
}

export function snapshotId(deviceId: string, keys: Record<string, string | null>): string {
  return `${deviceId}:${hashText(stableString(keys))}`;
}

export function devsyncFlagKey(store: string): string {
  return `fv.devsync.${store}.v1`;
}

export function flagValue(count: number, iso: string): string {
  return `${count}|${iso}`;
}

export function readFlagStores(read: (key: string) => string | null): Set<string> {
  const flagged = new Set<string>();
  for (const store of DEVICE_STORES) {
    const raw = read(devsyncFlagKey(store));
    if (raw && raw.includes("|")) flagged.add(store);
  }
  return flagged;
}

function isRow(value: unknown): value is Row {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function numMap(value: unknown): Record<string, number> {
  if (!isRow(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "number" && Number.isFinite(item)) out[key] = item;
  }
  return out;
}

function rowsWithId(value: unknown): { rows: Row[]; loose: unknown[] } {
  const rows: Row[] = [];
  const loose: unknown[] = [];
  for (const item of asArray(value)) {
    if (isRow(item) && text(item.id)) rows.push(item);
    else loose.push(item);
  }
  return { rows, loose };
}

function fieldOfTarget(id: string): string {
  const parts = id.split("|");
  if (parts.length < 4) return "";
  return parts.slice(0, -3).join("|");
}

function fieldOfYield(id: string): string {
  const parts = id.split("|");
  if (parts.length < 3) return "";
  return parts.slice(0, -2).join("|");
}

export function parseDeviceStorage(current: Record<string, string | null>): DeviceBag {
  const bag = emptyBag();
  const read = (key: string): unknown => {
    const raw = current[key];
    if (raw == null) return null;
    try { return JSON.parse(raw) as unknown; } catch { return null; }
  };
  bag.targets = numMap(read(DEVICE_KEYS["plan-target"]));
  bag.yields = numMap(read(DEVICE_KEYS["plan-yield"]));
  const evidence = read(DEVICE_KEYS["lab-report"]);
  if (isRow(evidence)) {
    const reports = rowsWithId(evidence.reports);
    const jars = asArray(evidence.jars);
    bag.reports = reports.rows;
    bag.loose.reports = reports.loose;
    for (const jar of jars) {
      if (isRow(jar) && text(jar.fieldId)) bag.jars.push(jar);
      else bag.loose.jars.push(jar);
    }
  }
  const legacy = rowsWithId(read(DEVICE_KEYS["lab-legacy"]));
  bag.legacy = legacy.rows;
  bag.loose.legacy = legacy.loose;
  const soil = read(DEVICE_KEYS.soil);
  if (isRow(soil)) {
    const known = new Set(["readings", "tests", "notes", "labs", "runs", "results", "dismissed"]);
    bag.readings = rowsWithId(soil.readings).rows;
    bag.tests = rowsWithId(soil.tests).rows;
    bag.notes = rowsWithId(soil.notes).rows;
    bag.labs = asArray(soil.labs).filter(isRow);
    bag.runs = rowsWithId(soil.runs).rows;
    bag.results = rowsWithId(soil.results).rows;
    bag.dismissed = asArray(soil.dismissed).filter((item): item is string => typeof item === "string");
    for (const [key, value] of Object.entries(soil)) {
      if (!known.has(key)) bag.soilExtra[key] = value;
    }
  }
  const cabinets = rowsWithId(read(DEVICE_KEYS.cabinet));
  bag.cabinets = cabinets.rows;
  bag.loose.cabinets = cabinets.loose;
  const place = read(DEVICE_KEYS["cabinet-place"]);
  if (isRow(place)) {
    for (const [key, value] of Object.entries(place)) {
      if (typeof value === "string") bag.placement[key] = value;
    }
  }
  bag.order = asArray(read(DEVICE_KEYS["cabinet-order"])).filter((item): item is string => typeof item === "string");
  const suppliers = rowsWithId(read(DEVICE_KEYS.supplier));
  bag.suppliers = suppliers.rows;
  bag.loose.suppliers = suppliers.loose;
  const locations = rowsWithId(read(DEVICE_KEYS.location));
  bag.locations = locations.rows;
  bag.loose.locations = locations.loose;
  const rei = read(DEVICE_KEYS.rei);
  if (isRow(rei)) bag.rei = { ...rei };
  const clearance = read(DEVICE_KEYS.clearance);
  if (isRow(clearance)) bag.clearance = { ...clearance };
  const reorder = read(DEVICE_KEYS.reorder);
  if (isRow(reorder)) {
    for (const [key, value] of Object.entries(reorder)) {
      if (value == null || (typeof value === "number" && Number.isFinite(value))) bag.reorder[key] = value == null ? null : value;
    }
  }
  for (const site of asArray(read(DEVICE_KEYS.greenhouse))) {
    if (isRow(site) && text(site.id)) bag.greenhouse.push(site);
    else bag.loose.greenhouse.push(site);
  }
  const wx = read(DEVICE_KEYS["wx-module"]);
  if (isRow(wx)) {
    bag.wxSeen = true;
    bag.wxThresholds = isRow(wx.thresholds) ? wx.thresholds : {};
    for (const item of asArray(wx.rains)) {
      if (isRow(item)) bag.wxRains.push(item);
      else bag.loose.wx.push(item);
    }
  }
  return bag;
}

function reportBody(report: Row): Row {
  const fileData = report.fileData;
  const next: Row = {};
  for (const [key, value] of Object.entries(report)) {
    if (key !== "fileData") next[key] = value;
  }
  next.hasFile = (typeof fileData === "string" && fileData.length > 0) || report.hasFile === true;
  return next;
}

function jarId(jar: Row): string {
  return `${text(jar.fieldId)}|${text(jar.scopeId)}`;
}

function labId(lab: Row): string {
  return `lab:${text(lab.fieldId)}:${text(lab.zoneId)}`;
}

function wxRainId(row: Row): string {
  const at = text(row.at);
  const scope = text(row.scope);
  if (!at || !scope) return "";
  return rainRecordId({ at, scope });
}

function thresholdsSet(row: Row | null): boolean {
  if (!row) return false;
  return Object.values(row).some((value) => typeof value === "number" && Number.isFinite(value));
}

function pushRow(out: DeviceRecord[], store: DeviceStore, id: string, fieldId: string, body: unknown) {
  if (!id) return;
  out.push({ store, id, fieldId, body, updatedAt: "", deletedAt: null });
}

export function recordsFromBag(bag: DeviceBag, opts?: { skipYieldFields?: ReadonlySet<string> }): DeviceRecord[] {
  const out: DeviceRecord[] = [];
  for (const [id, lbPerAc] of Object.entries(bag.targets)) {
    pushRow(out, "plan-target", id, fieldOfTarget(id), { lbPerAc });
  }
  for (const [id, tonsPerAcre] of Object.entries(bag.yields)) {
    if (opts?.skipYieldFields?.has(fieldOfYield(id))) continue;
    pushRow(out, "plan-yield", id, fieldOfYield(id), { tonsPerAcre });
  }
  for (const report of bag.reports) {
    pushRow(out, "lab-report", text(report.id), text(report.fieldId), reportBody(report));
  }
  for (const jar of bag.jars) {
    pushRow(out, "jar", jarId(jar), text(jar.fieldId), jar);
  }
  for (const test of bag.legacy) {
    pushRow(out, "lab-legacy", text(test.id), text(test.blockId), test);
  }
  const lists: [DeviceStore, string, Row[]][] = [
    ["soil", "reading", bag.readings],
    ["soil", "test", bag.tests],
    ["soil", "note", bag.notes],
    ["soil", "run", bag.runs],
    ["soil", "result", bag.results],
  ];
  for (const [, kind, rows] of lists) {
    for (const row of rows) pushRow(out, "soil", `${kind}:${text(row.id)}`, text(row.fieldId), row);
  }
  for (const lab of bag.labs) pushRow(out, "soil", labId(lab), text(lab.fieldId), lab);
  if (bag.dismissed.length > 0 || Object.keys(bag.soilExtra).length > 0 || bag.readings.length || bag.tests.length || bag.notes.length || bag.labs.length || bag.runs.length || bag.results.length) {
    pushRow(out, "soil", "dismissed", "", { ids: bag.dismissed });
  }
  for (const row of bag.cabinets) pushRow(out, "cabinet", text(row.id), "", row);
  for (const [productId, cabinetId] of Object.entries(bag.placement)) {
    pushRow(out, "cabinet-place", productId, "", { cabinetId });
  }
  if (bag.order.length > 0) pushRow(out, "cabinet-order", "order", "", { ids: bag.order });
  for (const row of bag.suppliers) pushRow(out, "supplier", text(row.id), "", row);
  for (const row of bag.locations) pushRow(out, "location", text(row.id), "", row);
  for (const [productId, body] of Object.entries(bag.rei)) pushRow(out, "rei", productId, "", body);
  for (const [id, body] of Object.entries(bag.clearance)) pushRow(out, "clearance", id, id, body);
  for (const [productId, level] of Object.entries(bag.reorder)) pushRow(out, "reorder", productId, "", { level });
  for (const site of bag.greenhouse) pushRow(out, "greenhouse", text(site.id), "", site);
  if (bag.wxSeen && thresholdsSet(bag.wxThresholds)) pushRow(out, "wx-module", "thresholds", "", bag.wxThresholds);
  for (const rain of bag.wxRains) pushRow(out, "wx-module", wxRainId(rain), text(rain.scope), rain);
  return out;
}

function liveMap(records: readonly DeviceRecord[], store: string): Map<string, DeviceRecord> {
  const map = new Map<string, DeviceRecord>();
  for (const rec of records) {
    if (rec.store !== store || rec.deletedAt) continue;
    map.set(rec.id, rec);
  }
  return map;
}

function orderedRows(prev: Row[], next: Row[], idOf: (row: Row) => string): Row[] {
  const map = new Map(next.map((row) => [idOf(row), row]));
  const out: Row[] = [];
  for (const row of prev) {
    const id = idOf(row);
    const hit = map.get(id);
    if (!hit) continue;
    out.push(hit);
    map.delete(id);
  }
  for (const row of next) {
    const id = idOf(row);
    if (!map.has(id)) continue;
    out.push(row);
    map.delete(id);
  }
  return out;
}

function asBody(rec: DeviceRecord): Row {
  return isRow(rec.body) ? rec.body : {};
}

export function bagFromRecords(prev: DeviceBag, records: readonly DeviceRecord[]): DeviceBag {
  const next = emptyBag();
  next.loose = {
    reports: prev.loose.reports.slice(),
    jars: prev.loose.jars.slice(),
    legacy: prev.loose.legacy.slice(),
    cabinets: prev.loose.cabinets.slice(),
    suppliers: prev.loose.suppliers.slice(),
    locations: prev.loose.locations.slice(),
    greenhouse: prev.loose.greenhouse.slice(),
    wx: prev.loose.wx.slice(),
  };
  next.soilExtra = { ...prev.soilExtra };
  const targets = liveMap(records, "plan-target");
  const targetOrder = [...Object.keys(prev.targets), ...targets.keys()];
  for (const id of [...new Set(targetOrder)]) {
    const rec = targets.get(id);
    if (!rec) continue;
    const lb = asBody(rec).lbPerAc;
    if (typeof lb === "number" && Number.isFinite(lb)) next.targets[id] = lb;
  }
  const yields = liveMap(records, "plan-yield");
  const yieldOrder = [...Object.keys(prev.yields), ...yields.keys()];
  for (const id of [...new Set(yieldOrder)]) {
    const rec = yields.get(id);
    if (!rec) continue;
    const tons = asBody(rec).tonsPerAcre;
    if (typeof tons === "number" && Number.isFinite(tons)) next.yields[id] = tons;
  }
  const prevReports = new Map(prev.reports.map((row) => [text(row.id), row]));
  const reportRows: Row[] = [];
  for (const rec of liveMap(records, "lab-report").values()) {
    const body = { ...asBody(rec) };
    delete body.fileData;
    const old = prevReports.get(rec.id);
    if (old && typeof old.fileData === "string" && old.fileData.length > 0) {
      body.fileData = old.fileData;
      if (!Object.prototype.hasOwnProperty.call(old, "hasFile")) delete body.hasFile;
    }
    reportRows.push(body);
  }
  next.reports = orderedRows(prev.reports, reportRows, (row) => text(row.id));
  const jarRows = [...liveMap(records, "jar").values()].map((rec) => asBody(rec));
  next.jars = orderedRows(prev.jars, jarRows, jarId);
  const legacyRows = [...liveMap(records, "lab-legacy").values()].map((rec) => asBody(rec));
  next.legacy = orderedRows(prev.legacy, legacyRows, (row) => text(row.id));
  const soil = liveMap(records, "soil");
  const take = (kind: string, prevRows: Row[]): Row[] => {
    const rows: Row[] = [];
    for (const rec of soil.values()) {
      if (!rec.id.startsWith(`${kind}:`)) continue;
      rows.push(asBody(rec));
    }
    return orderedRows(prevRows, rows, (row) => text(row.id));
  };
  next.readings = take("reading", prev.readings);
  next.tests = take("test", prev.tests);
  next.notes = take("note", prev.notes);
  next.runs = take("run", prev.runs);
  next.results = take("result", prev.results);
  const labRows = [...soil.values()].filter((rec) => rec.id.startsWith("lab:")).map((rec) => asBody(rec));
  next.labs = orderedRows(prev.labs, labRows, labId);
  const dismissed = soil.get("dismissed");
  const dismissedIds = dismissed ? asBody(dismissed).ids : undefined;
  next.dismissed = Array.isArray(dismissedIds) ? dismissedIds.filter((item): item is string => typeof item === "string") : [];
  const cabinetRows = [...liveMap(records, "cabinet").values()].map((rec) => asBody(rec));
  next.cabinets = orderedRows(prev.cabinets, cabinetRows, (row) => text(row.id));
  for (const rec of liveMap(records, "cabinet-place").values()) {
    const cabinetId = asBody(rec).cabinetId;
    if (typeof cabinetId === "string") next.placement[rec.id] = cabinetId;
  }
  const order = liveMap(records, "cabinet-order").get("order");
  const orderIds = order ? asBody(order).ids : undefined;
  next.order = Array.isArray(orderIds) ? orderIds.filter((item): item is string => typeof item === "string") : [];
  next.suppliers = orderedRows(prev.suppliers, [...liveMap(records, "supplier").values()].map(asBody), (row) => text(row.id));
  next.locations = orderedRows(prev.locations, [...liveMap(records, "location").values()].map(asBody), (row) => text(row.id));
  for (const rec of liveMap(records, "rei").values()) next.rei[rec.id] = rec.body ?? {};
  for (const rec of liveMap(records, "clearance").values()) next.clearance[rec.id] = rec.body ?? {};
  for (const rec of liveMap(records, "reorder").values()) {
    const level = asBody(rec).level;
    if (level == null || (typeof level === "number" && Number.isFinite(level))) next.reorder[rec.id] = level == null ? null : level;
  }
  next.greenhouse = orderedRows(prev.greenhouse, [...liveMap(records, "greenhouse").values()].map(asBody), (row) => text(row.id));
  const wx = liveMap(records, "wx-module");
  const thresholdRec = wx.get("thresholds");
  next.wxThresholds = thresholdRec ? asBody(thresholdRec) : (prev.wxThresholds ? { ...prev.wxThresholds } : null);
  const rainRows = [...wx.values()].filter((rec) => rec.id !== "thresholds").map(asBody);
  next.wxRains = orderedRows(prev.wxRains, rainRows, (row) => wxRainId(row) || text(row.id));
  next.wxSeen = prev.wxSeen || thresholdRec != null || next.wxRains.length > 0 || next.wxThresholds != null;
  return next;
}

function canParse(raw: string): boolean {
  try { JSON.parse(raw); return true; } catch { return false; }
}

function sameJson(a: string, b: string): boolean {
  try { return stableString(JSON.parse(a)) === stableString(JSON.parse(b)); } catch { return a === b; }
}

function evidenceJson(bag: DeviceBag): string {
  return JSON.stringify({ reports: [...bag.reports, ...bag.loose.reports], jars: [...bag.jars, ...bag.loose.jars] });
}

function listJson(rows: unknown[], loose: unknown[]): string {
  return JSON.stringify([...rows, ...loose]);
}

function soilJson(bag: DeviceBag): string {
  return JSON.stringify({
    readings: bag.readings,
    tests: bag.tests,
    notes: bag.notes,
    dismissed: bag.dismissed,
    labs: bag.labs,
    runs: bag.runs,
    results: bag.results,
    ...bag.soilExtra,
  });
}

export function serializeBag(bag: DeviceBag): Record<string, string> {
  return {
    [DEVICE_KEYS["plan-target"]]: JSON.stringify(bag.targets),
    [DEVICE_KEYS["plan-yield"]]: JSON.stringify(bag.yields),
    [DEVICE_KEYS["lab-report"]]: evidenceJson(bag),
    [DEVICE_KEYS["lab-legacy"]]: listJson(bag.legacy, bag.loose.legacy),
    [DEVICE_KEYS.soil]: soilJson(bag),
    [DEVICE_KEYS.cabinet]: listJson(bag.cabinets, bag.loose.cabinets),
    [DEVICE_KEYS["cabinet-place"]]: JSON.stringify(bag.placement),
    [DEVICE_KEYS["cabinet-order"]]: JSON.stringify(bag.order),
    [DEVICE_KEYS.supplier]: listJson(bag.suppliers, bag.loose.suppliers),
    [DEVICE_KEYS.location]: listJson(bag.locations, bag.loose.locations),
    [DEVICE_KEYS.rei]: JSON.stringify(bag.rei),
    [DEVICE_KEYS.clearance]: JSON.stringify(bag.clearance),
    [DEVICE_KEYS.reorder]: JSON.stringify(bag.reorder),
    [DEVICE_KEYS.greenhouse]: listJson(bag.greenhouse, bag.loose.greenhouse),
    [DEVICE_KEYS["wx-module"]]: JSON.stringify({ thresholds: bag.wxThresholds ?? {}, rains: [...bag.wxRains, ...bag.loose.wx] }),
  };
}

function emptySerialized(key: string, value: string): boolean {
  const parsed = JSON.parse(value) as unknown;
  if (key === DEVICE_KEYS.soil && isRow(parsed)) {
    return ["readings", "tests", "notes", "labs", "runs", "results", "dismissed"].every((name) => {
      const item = parsed[name];
      return !Array.isArray(item) || item.length === 0;
    }) && Object.keys(parsed).every((name) => ["readings", "tests", "notes", "labs", "runs", "results", "dismissed"].includes(name));
  }
  if (Array.isArray(parsed)) return parsed.length === 0;
  if (isRow(parsed)) {
    if (key === DEVICE_KEYS["lab-report"]) {
      return asArray(parsed.reports).length === 0 && asArray(parsed.jars).length === 0;
    }
    if (key === DEVICE_KEYS["wx-module"]) {
      const thresholds = isRow(parsed.thresholds) ? parsed.thresholds : {};
      return asArray(parsed.rains).length === 0 && !thresholdsSet(thresholds);
    }
    return Object.keys(parsed).length === 0;
  }
  return false;
}

/** Writes that keep an existing key and never delete one. Absent empty stores stay absent. */
export function changedWrites(current: Record<string, string | null>, bag: DeviceBag): { key: string; value: string }[] {
  const proposed = serializeBag(bag);
  const writes: { key: string; value: string }[] = [];
  for (const key of DEVICE_KEY_LIST) {
    const value = proposed[key];
    if (value == null) continue;
    if (current[key] == null) {
      if (emptySerialized(key, value)) continue;
      writes.push({ key, value });
      continue;
    }
    if (!canParse(current[key] as string)) continue;
    if (sameJson(current[key] as string, value)) continue;
    writes.push({ key, value });
  }
  return writes;
}

export function mergeDeviceRecords(local: readonly DeviceRecord[], remote: readonly DeviceRecord[]): {
  records: DeviceRecord[];
  conflicts: { store: string; id: string; local: DeviceRecord; remote: DeviceRecord; kept: DeviceRecord }[];
} {
  const keys = new Set<string>();
  const localMap = new Map<string, DeviceRecord>();
  const remoteMap = new Map<string, DeviceRecord>();
  for (const rec of local) {
    const key = stampKey(rec.store, rec.id);
    keys.add(key);
    localMap.set(key, rec);
  }
  for (const rec of remote) {
    const key = stampKey(rec.store, rec.id);
    keys.add(key);
    remoteMap.set(key, rec);
  }
  const records: DeviceRecord[] = [];
  const conflicts: { store: string; id: string; local: DeviceRecord; remote: DeviceRecord; kept: DeviceRecord }[] = [];
  for (const key of keys) {
    const left = localMap.get(key);
    const right = remoteMap.get(key);
    if (left && !right) {
      records.push(left);
      continue;
    }
    if (!left && right) {
      records.push(right);
      continue;
    }
    if (!left || !right) continue;
    const remoteWins = stampNewer(right.updatedAt, left.updatedAt);
    const kept = remoteWins ? right : left;
    records.push(kept);
    if (stableString(left.body) !== stableString(right.body) || (left.deletedAt || "") !== (right.deletedAt || "")) {
      conflicts.push({ store: left.store, id: left.id, local: left, remote: right, kept });
    }
  }
  return { records, conflicts };
}

function dedupeNewest(rows: readonly DeviceRecord[]): DeviceRecord[] {
  const map = new Map<string, DeviceRecord>();
  for (const rec of rows) {
    const key = stampKey(rec.store, rec.id);
    const prev = map.get(key);
    if (!prev || stampNewer(rec.updatedAt, prev.updatedAt) || (!stampNewer(prev.updatedAt, rec.updatedAt) && rec.deletedAt && !prev.deletedAt)) {
      map.set(key, rec);
    }
  }
  return [...map.values()];
}

export function rowsForUpload(
  live: readonly DeviceRecord[],
  stamps: StampBook,
  outbox: readonly DeviceRecord[],
  flagged: ReadonlySet<string>,
  now: string,
): DeviceRecord[] {
  const send: DeviceRecord[] = [];
  const seen = new Set<string>();
  for (const rec of live) {
    const key = stampKey(rec.store, rec.id);
    seen.add(key);
    const hash = bodyHash(rec.body);
    const prev = stamps[key];
    const changed = !prev || prev.hash !== hash || !!prev.deletedAt;
    if (!changed && flagged.has(rec.store)) continue;
    if (!changed) {
      send.push({ ...rec, updatedAt: prev?.at || now, deletedAt: null });
      continue;
    }
    send.push({ ...rec, fieldId: rec.fieldId || prev?.fieldId || "", updatedAt: now, deletedAt: null });
  }
  for (const [key, prev] of Object.entries(stamps)) {
    if (seen.has(key) || prev.deletedAt) continue;
    const tab = key.indexOf("\t");
    const store = key.slice(0, tab);
    const id = key.slice(tab + 1);
    send.push({
      store,
      id,
      fieldId: prev.fieldId || "",
      body: prev.body ?? {},
      updatedAt: now,
      deletedAt: now,
    });
  }
  for (const extra of outbox) send.push(extra);
  return dedupeNewest(send);
}

/**
 * FX-10: the outbox to persist right after a local device-store write (online or offline).
 * Recomputed from live rows and stamps with the same rowsForUpload rule; it replaces the stored outbox
 * instead of appending to it, so a row deleted before it was ever sent is not revived.
 * Null when there is nothing to write (no dirty rows and the stored outbox is already empty).
 */
export function outboxAfterWrite(
  live: readonly DeviceRecord[],
  stamps: StampBook,
  stored: readonly DeviceRecord[],
  flagged: ReadonlySet<string>,
  now: string,
): DeviceRecord[] | null {
  const send = rowsForUpload(live, stamps, [], flagged, now);
  if (send.length === 0 && stored.length === 0) return null;
  return send;
}

export function commitSent(stamps: StampBook, sent: readonly DeviceRecord[]): StampBook {
  const next: StampBook = { ...stamps };
  for (const rec of sent) {
    next[stampKey(rec.store, rec.id)] = {
      at: rec.updatedAt,
      hash: bodyHash(rec.deletedAt ? {} : rec.body),
      deletedAt: rec.deletedAt,
      body: rec.body ?? {},
      fieldId: rec.fieldId,
    };
  }
  return next;
}

export function recordChunks<T>(rows: readonly T[], size = DEVICE_BATCH): T[][] {
  if (rows.length === 0) return [];
  const n = size > 0 ? Math.floor(size) : rows.length;
  const chunks: T[][] = [];
  for (let i = 0; i < rows.length; i += n) chunks.push(rows.slice(i, i + n));
  return chunks;
}

export function countByStore(records: readonly { store: string }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const rec of records) counts[rec.store] = (counts[rec.store] ?? 0) + 1;
  return counts;
}

export function storesToFlag(
  live: readonly { store: string; id: string }[],
  returned: readonly { store: string; id: string }[],
  opts: { filesOk: boolean; already: ReadonlySet<string> },
): { store: string; count: number }[] {
  const back = new Set(returned.map((rec) => stampKey(rec.store, rec.id)));
  const out: { store: string; count: number }[] = [];
  for (const store of DEVICE_STORES) {
    if (opts.already.has(store)) continue;
    if (store === "lab-report" && !opts.filesOk) continue;
    const ids = live.filter((rec) => rec.store === store).map((rec) => rec.id);
    if (!ids.every((id) => back.has(stampKey(store, id)))) continue;
    out.push({ store, count: ids.length });
  }
  return out;
}

/** The pre-migration copy is written once. A later load keeps it. */
export function takeSnapshot<T>(existing: T | null, fresh: T): T {
  return existing == null ? fresh : existing;
}

export function upsertLive(prev: DeviceBag, rec: DeviceRecord): DeviceBag {
  const rest = recordsFromBag(prev).filter((row) => !(row.store === rec.store && row.id === rec.id));
  const live = rec.deletedAt ? rest : [...rest, { ...rec, deletedAt: null }];
  return bagFromRecords(prev, live);
}

export function labFilesFromReports(reports: readonly Row[]): { reportId: string; fileName: string; data: string }[] {
  const files: { reportId: string; fileName: string; data: string }[] = [];
  for (const report of reports) {
    const data = report.fileData;
    if (typeof data !== "string" || data.length === 0) continue;
    files.push({
      reportId: text(report.id),
      fileName: text(report.fileName),
      data,
    });
  }
  return files;
}

export function snapshotKeys(current: Record<string, string | null>): Record<string, string | null> {
  const keys: Record<string, string | null> = {};
  for (const key of DEVICE_KEY_LIST) keys[key] = current[key] ?? null;
  return keys;
}

/** FX-6: keys of the rows this run sends as a change (new id, new body hash, or a delete flip). Unchanged re-sends are left out. */
export function editedKeys(send: DeviceRecord[], stamps: StampBook): Set<string> {
  const edited = new Set<string>();
  for (const row of send) {
    const key = stampKey(row.store, row.id);
    const prev = stamps[key];
    if (!prev || prev.hash !== bodyHash(row.deletedAt ? {} : row.body) || !!prev.deletedAt !== !!row.deletedAt) edited.add(key);
  }
  return edited;
}

/** FX-6: only conflicts on a record this run sent as a change get logged. The merge result itself is not filtered. */
export function conflictsToLog<T extends { store: string; id: string }>(conflicts: T[], edited: Set<string>): T[] {
  return conflicts.filter((conflict) => edited.has(stampKey(conflict.store, conflict.id)));
}

/** FX-6: a stored device-* "Needs a look" row whose server copy is strictly newer. That copy was already applied here. */
export function isFastForwardDeviceConflict(row: unknown): boolean {
  if (!row || typeof row !== "object") return false;
  const { collection, local, remote } = row as { collection?: unknown; local?: { updatedAt?: unknown } | null; remote?: { updatedAt?: unknown } | null };
  if (typeof collection !== "string" || !collection.startsWith("device-")) return false;
  const localAt = local?.updatedAt;
  const remoteAt = remote?.updatedAt;
  if (typeof localAt !== "string" || typeof remoteAt !== "string") return false;
  return stampNewer(remoteAt, localAt);
}
