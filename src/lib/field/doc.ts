import { normalizeSprays } from "./agenda.ts";
import { readPlanSeason } from "./budget.ts";
import { explicitCropId } from "./crop-class.ts";
import { cellIndex, cellKey, inField, isPlanted } from "./math.ts";
import { CELL_STATES, DEFAULT_DRIP, DEFAULT_WATER, MAP_COLORS, type CellState, type Edge, type FieldCaps, type FieldDoc, type KcKey, type LaborCategory, type LaborEntry, type ProjectEntry, type ProjectStatus, type ScoutLog, type TrellisKind, type Valve, type ValveSettings, type Varietal, type WaterPrefs, type WaterRun } from "./types.ts";
import { isDateOnly, parseHours, validHeadlandFt, validRowFt } from "./units.ts";
import { emptyWeatherBook, normalizeWeatherBook, normalizeWeatherPoint } from "./weather.ts";
import { normalizeFerts, normalizeHarvests, normalizePhenology, normalizeRipeness, normalizeScouts, normalizeSeasonStages, normalizeSoils, normalizeVarietal, normalizeVigor, cleanYieldMap } from "./season.ts";
import { isLaborCategory, cleanIssueId } from "./labor.ts";
import { cleanWeatherWarn } from "./warn.ts";
import { normalizeWaterTests } from "./water-test.ts";
import { readAgeAsked, readPlantedDate, readPlantedSeason } from "./baby-block.ts";
import { cleanBlockFacts } from "./block-facts.ts";

export function fullEdge(vinesPerRow: number): Edge {
  return { start: 1, end: vinesPerRow, startLocked: false, endLocked: false };
}

/** Count-each-row becomes the same edges Move row ends would set. Anything else stays a full rectangle. */
export function edgesFromCounts(rows: number, vinesPerRow: number, rowCounts?: readonly number[]): Edge[] {
  if (
    rowCounts
    && rowCounts.length === rows
    && rowCounts.every((count) => Number.isInteger(count) && count >= 1 && count <= vinesPerRow)
  ) {
    return rowCounts.map((end) => ({ start: 1, end, startLocked: false, endLocked: false }));
  }
  return Array.from({ length: rows }, () => fullEdge(vinesPerRow));
}

export function cloneDoc(doc: FieldDoc): FieldDoc {
  return structuredClone(doc);
}

export function blankField(input: {
  id: string;
  name: string;
  rows: number;
  vinesPerRow: number;
  vineFt: number;
  rowFt: number;
  headlandFt: number;
  lat: number | null;
  lon: number | null;
  elevationFt?: number | null;
  weatherZip: string | null;
  timezone?: string;
  property?: string;
  weatherPoint?: FieldDoc["weatherPoint"];
  grapeUse?: "wine" | "table";
  newPlanting?: number;
  /** Optional per-row vine counts. Used only while creating. Not stored on the field. */
  rowCounts?: readonly number[];
  now: string;
}): FieldDoc {
  const n = input.rows * input.vinesPerRow;
  return {
    id: input.id,
    name: input.name.trim(),
    rows: input.rows,
    vinesPerRow: input.vinesPerRow,
    vineFt: input.vineFt,
    rowFt: input.rowFt,
    headlandFt: input.headlandFt,
    acresOverride: null,
    lat: input.lat,
    lon: input.lon,
    elevationFt: input.elevationFt ?? null,
    weatherZip: input.weatherZip,
    timezone: input.timezone ?? "",
    property: (input.property ?? "").trim().slice(0, 40),
    version: 0,
    deletedAt: null,
    createdAt: input.now,
    updatedAt: input.now,
    updatedBy: null,
    edges: edgesFromCounts(input.rows, input.vinesPerRow, input.rowCounts),
    states: Array.from({ length: n }, () => "vacant" as CellState),
    valveIds: Array.from({ length: n }, () => ""),
    varietalIds: Array.from({ length: n }, () => ""),
    cropIds: Array.from({ length: n }, () => ""),
    valves: [],
    varietals: [],
    phenology: [],
    ripeness: [],
    harvests: [],
    scouts: [],
    soils: [],
    fertilizers: [],
    runs: [],
    schedules: [],
    maintenance: [],
    labor: [],
    projects: [],
    sprays: [],
    vigor: [],
    water: cloneWater(DEFAULT_WATER),
    weatherPoint: input.weatherPoint ?? { kind: "grid" },
    weatherBook: emptyWeatherBook(),
    ...(input.grapeUse === "wine" || input.grapeUse === "table" ? { grapeUse: input.grapeUse } : {}),
    ...(Number.isInteger(input.newPlanting) ? { newPlanting: input.newPlanting } : {}),
  };
}

export const FIELD_NAME_MAX = 60;
export const FIELD_ROWS_MAX = 600;
export const FIELD_VINES_MAX = 600;
/** New fields and expansions stop here. Existing fields over this stay valid. */
export const FIELD_SIZE_CAP = 120;

const TRELLIS_KINDS: readonly TrellisKind[] = ["vsp", "sprawl", "quad", "lyre", "other"];

/** Known kinds stay. Anything else, including a blank, is absent. */
export function cleanTrellis(value: unknown): TrellisKind | undefined {
  return typeof value === "string" && (TRELLIS_KINDS as readonly string[]).includes(value) ? (value as TrellisKind) : undefined;
}

/** Copper and boron warning settings. Absent means both published limits stay on. */
export function cleanFieldCaps(value: unknown): FieldCaps | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as FieldCaps;
  const out: FieldCaps = {};
  for (const key of ["Cu", "B"] as const) {
    const item = raw[key];
    if (!item || typeof item !== "object") continue;
    const mode = item.mode === "own" || item.mode === "off" || item.mode === "default" ? item.mode : null;
    if (!mode) continue;
    const own = typeof item.ownGPerAc === "number" && Number.isFinite(item.ownGPerAc) && item.ownGPerAc >= 0 ? item.ownGPerAc : undefined;
    out[key] = own != null ? { mode, ownGPerAc: own } : { mode };
  }
  return out.Cu || out.B ? out : null;
}

/** Absent, blank, and unknown all read as VSP. */
export function trellisOf(doc: { trellis?: unknown } | null | undefined): TrellisKind {
  return cleanTrellis(doc?.trellis) ?? "vsp";
}

/** Varietal override, otherwise the field trellis. */
export function varietalTrellis(
  varietal: { trellisKind?: unknown } | null | undefined,
  doc: { trellis?: unknown } | null | undefined,
): TrellisKind {
  return cleanTrellis(varietal?.trellisKind) ?? trellisOf(doc);
}

/** 1–30 ft, at most one decimal. */
export function parseSpacingFt(value: unknown): { ok: true; ft: number } | { ok: false } {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : Number.NaN;
  if (!Number.isFinite(n)) return { ok: false };
  const tenths = Math.round(n * 10);
  if (Math.abs(n * 10 - tenths) > 1e-6) return { ok: false };
  const ft = tenths / 10;
  if (ft < 1 || ft > 30) return { ok: false };
  return { ok: true, ft };
}

export type Check = { ok: true } | { ok: false; reason: string };

export function fieldNameTaken(
  fields: readonly { id: string; name: string; deletedAt?: string | null; purgedAt?: string | null }[],
  name: string,
  exceptId = "",
): boolean {
  const key = name.trim().toLowerCase();
  if (!key) return false;
  return fields.some((field) => field.id !== exceptId && !field.deletedAt && !field.purgedAt && field.name.trim().toLowerCase() === key);
}

export function checkFieldShape(doc: FieldDoc): Check {
  if (!doc.id || doc.id.length > 80) return { ok: false, reason: "Field id is missing." };
  const name = doc.name.trim();
  if (!name || name.length > FIELD_NAME_MAX) return { ok: false, reason: "Name must be 1 to 60 characters." };
  if (!Number.isInteger(doc.rows) || doc.rows < 1 || doc.rows > FIELD_ROWS_MAX) {
    return { ok: false, reason: "Rows must be a whole number from 1 to 600." };
  }
  if (!Number.isInteger(doc.vinesPerRow) || doc.vinesPerRow < 1 || doc.vinesPerRow > FIELD_VINES_MAX) {
    return { ok: false, reason: "Vines in the longest row must be a whole number from 1 to 600." };
  }
  if (!parseSpacingFt(doc.vineFt).ok) {
    return { ok: false, reason: "Vine spacing must be 1 to 30 ft." };
  }
  if (!validRowFt(doc.rowFt)) return { ok: false, reason: "Row spacing must be 1 to 30 ft." };
  if (!validHeadlandFt(doc.headlandFt)) return { ok: false, reason: "Headland must be 0 to 500 ft." };
  const n = doc.rows * doc.vinesPerRow;
  if (doc.states.length !== n || doc.valveIds.length !== n || doc.varietalIds.length !== n) {
    return { ok: false, reason: "The vine grid does not match the row count." };
  }
  if (doc.cropIds != null && doc.cropIds.length !== n) {
    return { ok: false, reason: "The vine grid does not match the row count." };
  }
  if (doc.edges.length !== doc.rows) return { ok: false, reason: "Every row needs an edge." };
  for (const state of doc.states) {
    if (!(CELL_STATES as readonly string[]).includes(state)) {
      return { ok: false, reason: "A vine has an unknown state." };
    }
  }
  if (doc.lat != null && (!Number.isFinite(doc.lat) || doc.lat < -90 || doc.lat > 90)) {
    return { ok: false, reason: "Latitude must be between -90 and 90." };
  }
  if (doc.lon != null && (!Number.isFinite(doc.lon) || doc.lon < -180 || doc.lon > 180)) {
    return { ok: false, reason: "Longitude must be between -180 and 180." };
  }
  if (doc.weatherZip != null && doc.weatherZip !== "" && !/^\d{5}$/.test(doc.weatherZip)) {
    return { ok: false, reason: "ZIP must be 5 digits." };
  }
  if (doc.elevationFt != null && (!Number.isFinite(doc.elevationFt) || doc.elevationFt < -1400 || doc.elevationFt > 20000)) {
    return { ok: false, reason: "Elevation must be between -1,400 and 20,000 ft." };
  }
  if (doc.timezone && !/^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*$/.test(doc.timezone)) {
    return { ok: false, reason: "Time zone is not a place name." };
  }
  if (doc.property != null && doc.property.trim().length > 40) {
    return { ok: false, reason: "Vineyard name must be 40 characters or fewer." };
  }
  if (doc.acresOverride != null && (!Number.isFinite(doc.acresOverride) || doc.acresOverride < 0)) {
    return { ok: false, reason: "Acre override must be a positive number." };
  }
  return { ok: true };
}

const KC_KEYS: KcKey[] = ["dormant", "bud", "shoot", "bloom", "veraison", "ripening", "post"];

function cloneWater(prefs: WaterPrefs): WaterPrefs {
  return { ...prefs, kc: { ...prefs.kc } };
}

function clamp(value: number, lo: number, hi: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  if (value < lo) return lo;
  if (value > hi) return hi;
  return value;
}

/** Typed fruit-N override. Absent, blank, or unusable becomes null so the crop default stands. Not a rate. */
export function cleanFruitN(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) return null;
  return Math.round(value * 1000) / 1000;
}

function normalizeWater(raw: Partial<WaterPrefs> | null | undefined): WaterPrefs {
  const kc = { ...DEFAULT_WATER.kc };
  for (const key of KC_KEYS) {
    const value = raw?.kc?.[key];
    kc[key] = clamp(typeof value === "number" ? value : kc[key], 0, 1.5, DEFAULT_WATER.kc[key]);
  }
  const canopy = raw?.canopyPct;
  return {
    efficiency: clamp(typeof raw?.efficiency === "number" ? raw.efficiency : DEFAULT_WATER.efficiency, 0.05, 1, DEFAULT_WATER.efficiency),
    rainIn: clamp(typeof raw?.rainIn === "number" ? raw.rainIn : DEFAULT_WATER.rainIn, 0, 5, DEFAULT_WATER.rainIn),
    rainSkip: raw?.rainSkip === false ? false : true,
    canopyPct: canopy == null ? null : clamp(canopy, 0, 100, 0),
    kc,
  };
}

function normalizeSettings(raw: unknown, opened: string, noRate: boolean): ValveSettings[] {
  const rows: ValveSettings[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const row = item as Partial<ValveSettings>;
      if (typeof row.emitters !== "number" || typeof row.gph !== "number" || typeof row.from !== "string") continue;
      if (!isDateOnly(row.from) || row.emitters <= 0 || row.emitters > 100 || row.gph <= 0 || row.gph > 1000) continue;
      rows.push({ emitters: row.emitters, gph: row.gph, from: row.from });
    }
  }
  if (rows.length === 0) {
    if (noRate) return [];
    return [{ emitters: DEFAULT_DRIP.emitters, gph: DEFAULT_DRIP.gph, from: opened }];
  }
  rows.sort((a, b) => (a.from < b.from ? -1 : 1));
  return rows;
}

function normalizeValve(raw: Valve, opened: string): Valve {
  const color = (MAP_COLORS as readonly string[]).includes(raw.color) ? raw.color : MAP_COLORS[0];
  const noRate = raw.noRate === true;
  return {
    id: raw.id,
    name: typeof raw.name === "string" ? raw.name : "",
    color,
    notes: typeof raw.notes === "string" ? raw.notes : "",
    deletedAt: raw.deletedAt ?? null,
    settings: normalizeSettings(raw.settings, opened, noRate),
    cappedEmitters: typeof raw.cappedEmitters === "number" && raw.cappedEmitters >= 0 ? Math.min(100, Math.round(raw.cappedEmitters)) : 0,
    ...(noRate ? { noRate: true } : {}),
  };
}

function normalizeLabor(raw: unknown): LaborEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: LaborEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Partial<LaborEntry>;
    const hours = typeof row.hours === "number" ? parseHours(row.hours) : null;
    const crew = Number(row.crew);
    const date = typeof row.date === "string" ? row.date : "";
    const id = typeof row.id === "string" ? row.id : "";
    if (!id || !isDateOnly(date) || hours == null || !Number.isInteger(crew) || crew < 1 || crew > 200) continue;
    const category: LaborCategory = row.category === "field" || row.category === "canopy" || row.category === "irrigation" || row.category === "fertilizer" || row.category === "pest" || row.category === "plant" || row.category === "harvest" || row.category === "misc" ? row.category : "misc";
    const issueId = cleanIssueId(row.issueId);
    out.push({
      id: id.slice(0, 80),
      date,
      task: String(row.task ?? "").trim().slice(0, 80),
      crew,
      workers: String(row.workers ?? "").trim().slice(0, 200),
      hours,
      category,
      varietalId: typeof row.varietalId === "string" ? row.varietalId : "",
      valveId: category === "irrigation" && typeof row.valveId === "string" ? row.valveId : "",
      projectId: typeof row.projectId === "string" && row.projectId.trim() ? row.projectId.trim() : null,
      projectName: typeof row.projectName === "string" && row.projectName.trim() ? row.projectName.trim().slice(0, 80) : null,
      note: String(row.note ?? "").trim().slice(0, 200),
      userId: typeof row.userId === "string" ? row.userId : "",
      savedBy: typeof row.savedBy === "string" ? row.savedBy.trim().slice(0, 80) : "",
      deviceId: typeof row.deviceId === "string" ? row.deviceId.slice(0, 80) : "",
      deviceLabel: typeof row.deviceLabel === "string" ? row.deviceLabel.trim().slice(0, 80) : "",
      updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : "",
      deletedAt: typeof row.deletedAt === "string" && row.deletedAt ? row.deletedAt : null,
      ...(issueId ? { issueId } : {}),
      ...(readPlanSeason(row.planSeason) != null ? { planSeason: readPlanSeason(row.planSeason) } : {}),
    });
  }
  return out;
}

export function normalizeProject(raw: Partial<ProjectEntry> | null | undefined, now?: string): ProjectEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : "";
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 80) : "";
  if (!id || !name) return null;
  const category: LaborCategory = isLaborCategory(raw.category) ? raw.category : "field";
  const targetHours = typeof raw.targetHours === "number" && Number.isFinite(raw.targetHours) && raw.targetHours > 0
    ? Math.round(raw.targetHours * 100) / 100
    : null;
  const varietalId = typeof raw.varietalId === "string" && raw.varietalId.trim() ? raw.varietalId.trim() : null;
  const valveId = category === "irrigation" && typeof raw.valveId === "string" && raw.valveId.trim() ? raw.valveId.trim() : null;
  const notes = typeof raw.notes === "string" ? raw.notes.trim().slice(0, 240) : "";
  const status: ProjectStatus = raw.status === "done" ? "done" : raw.status === "draft" ? "draft" : "active";
  const createdAt = typeof raw.createdAt === "string" && raw.createdAt ? raw.createdAt : (now ?? new Date().toISOString());
  const updatedAt = typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : createdAt;
  const deletedAt = typeof raw.deletedAt === "string" && raw.deletedAt ? raw.deletedAt : null;
  const completedAt = status === "done"
    ? (typeof raw.completedAt === "string" && raw.completedAt ? raw.completedAt : updatedAt)
    : null;
  const startDate = typeof raw.startDate === "string" && isDateOnly(raw.startDate) ? raw.startDate : null;
  const dueDate = typeof raw.dueDate === "string" && isDateOnly(raw.dueDate) ? raw.dueDate : null;
  const people = Array.isArray(raw.people)
    ? raw.people.flatMap((item) => (typeof item === "string" && item.trim() ? [item.trim().slice(0, 40)] : [])).slice(0, 12)
    : [];
  return {
    id, name, category, targetHours, varietalId, valveId, notes, status, completedAt, createdAt, updatedAt, deletedAt,
    ...(startDate ? { startDate } : {}),
    ...(dueDate ? { dueDate } : {}),
    ...(people.length ? { people } : {}),
  };
}

/** A logged split. Bad numbers drop. Older runs simply have none. */
export function cleanRunFlow(raw: unknown): WaterRun["flow"] | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const flow = raw as { galHr?: unknown; byVarietal?: unknown };
  if (typeof flow.galHr !== "number" || !Number.isFinite(flow.galHr) || flow.galHr < 0) return undefined;
  const byVarietal: Record<string, number> = {};
  if (flow.byVarietal && typeof flow.byVarietal === "object") {
    for (const [id, value] of Object.entries(flow.byVarietal as Record<string, unknown>)) {
      const key = id.trim().slice(0, 80);
      if (!key || typeof value !== "number" || !Number.isFinite(value) || value < 0) continue;
      byVarietal[key] = value;
    }
  }
  const vines = typeof (flow as { vines?: unknown }).vines === "number" && Number.isFinite((flow as { vines: number }).vines) && (flow as { vines: number }).vines > 0
    ? Math.round((flow as { vines: number }).vines)
    : undefined;
  return { galHr: flow.galHr, byVarietal, ...(vines ? { vines } : {}) };
}

function normalizeRun(raw: WaterRun & { hours?: number }, index: number): WaterRun | null {
  const id = typeof raw.id === "string" && raw.id ? raw.id : `legacy-run-${index}`;
  const minutes =
    typeof raw.minutes === "number"
      ? raw.minutes
      : typeof raw.hours === "number"
        ? Math.round(raw.hours * 60)
        : 0;
  if (!Number.isFinite(minutes)) return null;
  const whole = Math.round(minutes);
  return {
    id,
    valveId: typeof raw.valveId === "string" ? raw.valveId : "",
    date: typeof raw.date === "string" ? raw.date : "",
    time: typeof raw.time === "string" ? raw.time : "00:00",
    minutes: Math.min(1440, Math.max(1, whole || 1)),
    status: raw.status === "skipped" ? "skipped" : "ran",
    note: typeof raw.note === "string" ? raw.note : "",
    ...(typeof raw.source === "string" && raw.source.trim() ? { source: raw.source.trim().slice(0, 80) } : {}),
    ...(readPlanSeason(raw.planSeason) != null ? { planSeason: readPlanSeason(raw.planSeason) } : {}),
    ...(cleanRunFlow(raw.flow) ? { flow: cleanRunFlow(raw.flow) } : {}),
  };
}

/** Ids already removed. A string or `{ id }` both count. Duplicates drop. */
export function normalizeDropped(raw: unknown): { id: string }[] {
  if (!Array.isArray(raw)) return [];
  const out: { id: string }[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const id = typeof item === "string"
      ? item
      : item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string"
        ? (item as { id: string }).id
        : "";
    const text = id.trim().slice(0, 80);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push({ id: text });
  }
  return out;
}

export function droppedIdSet(doc: { droppedSends?: unknown }): Set<string> {
  return new Set(normalizeDropped(doc.droppedSends).map((row) => row.id));
}

export function rememberDropped(doc: FieldDoc, ids: readonly (string | undefined)[]): void {
  const next = normalizeDropped(doc.droppedSends);
  const seen = new Set(next.map((row) => row.id));
  for (const id of ids) {
    const text = typeof id === "string" ? id.trim().slice(0, 80) : "";
    if (!text || seen.has(text)) continue;
    seen.add(text);
    next.push({ id: text });
  }
  if (next.length) doc.droppedSends = next;
  else delete doc.droppedSends;
}

/** Let a deleted send be saved again. Used only by Undo of that delete. */
export function forgetDropped(doc: FieldDoc, ids: readonly (string | undefined)[]): void {
  const drop = new Set(ids.map((id) => (typeof id === "string" ? id.trim().slice(0, 80) : "")).filter(Boolean));
  if (drop.size === 0) return;
  const next = normalizeDropped(doc.droppedSends).filter((row) => !drop.has(row.id));
  if (next.length) doc.droppedSends = next;
  else delete doc.droppedSends;
}

export function sendDropped(doc: FieldDoc, id: string, eventId?: string): boolean {
  const dropped = droppedIdSet(doc);
  if (id && dropped.has(id)) return true;
  return !!(eventId && dropped.has(eventId));
}

export function omitDropped<T extends { id: string; eventId?: string }>(rows: T[], dropped: ReadonlySet<string>): T[] {
  if (dropped.size === 0) return rows;
  return rows.filter((row) => !dropped.has(row.id) && !(row.eventId && dropped.has(row.eventId)));
}

/** Fill water fields missing from older books so the map still opens. */
export function normalizeDoc(raw: FieldDoc): FieldDoc {
  const doc = raw ?? ({} as FieldDoc);
  const opened = typeof doc.createdAt === "string" && isDateOnly(doc.createdAt.slice(0, 10)) ? doc.createdAt.slice(0, 10) : "1970-01-01";
  const valves = Array.isArray(doc.valves) ? doc.valves.map((valve) => normalizeValve(valve, opened)) : [];
  const runs = Array.isArray(doc.runs)
    ? doc.runs.flatMap((run, index) => {
        const next = normalizeRun(run as WaterRun & { hours?: number }, index);
        return next ? [next] : [];
      })
    : [];
  const elev = typeof doc.elevationFt === "number" && Number.isFinite(doc.elevationFt) ? doc.elevationFt : null;
  const zone = typeof doc.timezone === "string" ? doc.timezone.trim().slice(0, 64) : "";
  const projects = Array.isArray(doc.projects)
    ? doc.projects
        .map((item) => normalizeProject(item, typeof doc.updatedAt === "string" ? doc.updatedAt : undefined))
        .filter((item): item is ProjectEntry => item !== null)
    : [];
  const labor = normalizeLabor(doc.labor).map((entry) => {
    let projectId = entry.projectId ?? null;
    let projectName = entry.projectName ?? null;
    if (projectId && !projectName) projectName = projects.find((item) => item.id === projectId)?.name ?? null;
    if (!projectId && projectName) {
      const match = projects.find((item) => !item.deletedAt && item.name.trim().toLowerCase() === projectName!.trim().toLowerCase());
      if (match) projectId = match.id;
    }
    return { ...entry, projectId, projectName };
  });
  const next: FieldDoc = {
    ...doc,
    elevationFt: elev,
    timezone: zone,
    property: typeof doc.property === "string" ? doc.property.trim().slice(0, 40) : "",
    purgedAt: typeof doc.purgedAt === "string" && doc.purgedAt ? doc.purgedAt : null,
    valves,
    varietals: (Array.isArray(doc.varietals) ? doc.varietals : []).flatMap((item) => {
      const next = normalizeVarietal(item);
      return next ? [next] : [];
    }),
    phenology: normalizePhenology(doc.phenology),
    ripeness: normalizeRipeness(doc.ripeness),
    harvests: normalizeHarvests(doc.harvests),
    scouts: normalizeScouts(doc.scouts),
    soils: normalizeSoils(doc.soils),
    fertilizers: normalizeFerts(doc.fertilizers),
    runs,
    schedules: Array.isArray(doc.schedules) ? doc.schedules : [],
    maintenance: Array.isArray(doc.maintenance) ? doc.maintenance : [],
    labor,
    projects,
    sprays: normalizeSprays(doc.sprays),
    vigor: normalizeVigor(doc.vigor),
    water: normalizeWater(doc.water),
    weatherPoint: normalizeWeatherPoint(doc.weatherPoint),
    weatherBook: normalizeWeatherBook(doc.weatherBook),
    ...(doc.weatherWarn != null ? { weatherWarn: cleanWeatherWarn(doc.weatherWarn) } : {}),
  };
  const dropped = normalizeDropped(doc.droppedSends);
  if (dropped.length) next.droppedSends = dropped;
  else delete next.droppedSends;
  const droppedIds = new Set(dropped.map((row) => row.id));
  next.sprays = omitDropped(next.sprays, droppedIds);
  next.fertilizers = omitDropped(next.fertilizers, droppedIds);
  const stages = normalizeSeasonStages(doc.seasonStages);
  if (stages.length) next.seasonStages = stages;
  else delete next.seasonStages;
  if (typeof doc.seasonView === "number" && Number.isInteger(doc.seasonView) && doc.seasonView >= 1900 && doc.seasonView <= 2200) next.seasonView = doc.seasonView;
  else delete next.seasonView;
  const fruitN = cleanFruitN(doc.fruitNLbPerTon);
  if (fruitN == null) delete next.fruitNLbPerTon;
  else next.fruitNLbPerTon = fruitN;
  const trellis = cleanTrellis(doc.trellis);
  if (trellis) next.trellis = trellis;
  else delete next.trellis;
  const waterTests = normalizeWaterTests(doc.waterTests);
  if (waterTests.length) next.waterTests = waterTests;
  else delete next.waterTests;
  if (Array.isArray(doc.cropIds) && next.rows > 0 && next.vinesPerRow > 0) {
    const n = next.rows * next.vinesPerRow;
    next.cropIds = Array.from({ length: n }, (_, index) => explicitCropId(doc.cropIds?.[index]));
  }
  if (doc.grapeUse === "wine" || doc.grapeUse === "table") next.grapeUse = doc.grapeUse;
  else delete next.grapeUse;
  if (typeof doc.newPlanting === "number" && Number.isInteger(doc.newPlanting)) next.newPlanting = doc.newPlanting;
  else delete next.newPlanting;
  const plantedSeason = readPlantedSeason(doc.plantedSeason);
  if (plantedSeason) next.plantedSeason = plantedSeason;
  else delete next.plantedSeason;
  const plantedDate = readPlantedDate(doc.plantedDate);
  if (plantedDate) next.plantedDate = plantedDate;
  else delete next.plantedDate;
  const ageAsked = readAgeAsked(doc.ageAsked);
  if (ageAsked) next.ageAsked = ageAsked;
  else delete next.ageAsked;
  const caps = cleanFieldCaps(doc.caps);
  if (caps) next.caps = caps;
  else delete next.caps;
  const blockFacts = cleanBlockFacts(doc.blockFacts);
  if (blockFacts) next.blockFacts = blockFacts;
  else delete next.blockFacts;
  const lastYield = cleanYieldMap(doc.lastYield);
  if (lastYield) next.lastYield = lastYield;
  else delete next.lastYield;
  if (doc.yieldMigrated === true) next.yieldMigrated = true;
  else delete next.yieldMigrated;
  const record = next as Record<string, unknown>;
  if (next.weatherWarn == null) delete next.weatherWarn;
  for (const key of Object.keys(record)) {
    if (key.startsWith("isS") && key.endsWith("ample") && key.length === 8) delete record[key];
  }
  // FX-9: per-vine who/device is no longer kept. Strip only; version is not bumped.
  delete next.markSavedBy;
  delete next.markDevice;
  return next;
}

/** A new field does not inherit the sample marker. Grower property names still copy. */
export function inheritProperty(property: string | null | undefined): string {
  return property === "Sample data" ? "" : (property ?? "");
}

/** Absent and anything other than table read as wine. */
export function fieldGrapeUse(doc: { grapeUse?: unknown } | null | undefined): "wine" | "table" {
  return doc?.grapeUse === "table" ? "table" : "wine";
}

export function propertyLabel(doc: { property?: string | null }): string {
  const name = (doc.property ?? "").trim();
  return name || "Unnamed vineyard";
}

/** The field's own name. An empty name still uses the vineyard fallback. */
export function fieldLabel(doc: { name?: string | null; property?: string | null }): string {
  const name = (doc.name ?? "").trim();
  return name || propertyLabel(doc);
}

export function stateAt(doc: FieldDoc, row: number, vine: number): CellState {
  if (row < 1 || vine < 1 || row > doc.rows || vine > doc.vinesPerRow) return "vacant";
  return doc.states[cellIndex(doc.vinesPerRow, row, vine)] ?? "vacant";
}

/** Refuse an edge that would leave a live, dead, or baby vine outside the posts. */
export function proposeEdge(
  doc: FieldDoc,
  row: number,
  patch: { start?: number; end?: number; startLocked?: boolean; endLocked?: boolean },
): { ok: true; edge: Edge } | { ok: false; reason: string } {
  if (!Number.isInteger(row) || row < 1 || row > doc.rows) {
    return { ok: false, reason: "That row is outside the field." };
  }
  const current = doc.edges[row - 1];
  if (patch.start != null && current.startLocked && patch.start !== current.start) {
    return { ok: false, reason: "The start post on this row is locked." };
  }
  if (patch.end != null && current.endLocked && patch.end !== current.end) {
    return { ok: false, reason: "The end post on this row is locked." };
  }
  const start = patch.start ?? current.start;
  const end = patch.end ?? current.end;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > doc.vinesPerRow + 1) {
    return { ok: false, reason: "Posts have to sit on a vine." };
  }
  const next: Edge = {
    start,
    end,
    startLocked: patch.startLocked ?? current.startLocked,
    endLocked: patch.endLocked ?? current.endLocked,
  };
  for (let vine = 1; vine <= doc.vinesPerRow; vine += 1) {
    if (!isPlanted(stateAt(doc, row, vine))) continue;
    if (!inField(next, vine)) {
      return {
        ok: false,
        reason: `Row ${row} still has a vine at ${vine}. Move that vine before the post.`,
      };
    }
  }
  return { ok: true, edge: next };
}

export function autoEdges(doc: FieldDoc): { edges: Edge[]; changed: number[] } {
  const edges = doc.edges.map((edge) => ({ ...edge }));
  const changed: number[] = [];
  for (let r = 1; r <= doc.rows; r += 1) {
    const edge = edges[r - 1];
    if (edge.startLocked && edge.endLocked) continue;
    let first = 0;
    let last = 0;
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      if (!isPlanted(stateAt(doc, r, v))) continue;
      if (!first) first = v;
      last = v;
    }
    if (!first) continue;
    const next: Edge = { ...edge };
    if (!next.startLocked) next.start = first;
    if (!next.endLocked) next.end = last;
    if (next.start > next.end) continue;
    const check = proposeEdge(doc, r, next);
    if (!check.ok) continue;
    if (next.start !== edge.start || next.end !== edge.end) changed.push(r);
    edges[r - 1] = check.edge;
  }
  return { edges, changed };
}

export function expandField(
  doc: FieldDoc,
  spec: { top: number; bottom: number; start: number; end: number },
): { ok: true; doc: FieldDoc } | { ok: false; reason: string } {
  const { top, bottom, start, end } = spec;
  for (const n of [top, bottom, start, end]) {
    if (!Number.isInteger(n) || n < 0) return { ok: false, reason: "Add a whole number of rows or vines." };
  }
  if (top + bottom + start + end === 0) return { ok: false, reason: "Nothing to add." };
  const rows = doc.rows + top + bottom;
  const vinesPerRow = doc.vinesPerRow + start + end;
  const rowLimit = Math.max(doc.rows, FIELD_SIZE_CAP);
  const vineLimit = Math.max(doc.vinesPerRow, FIELD_SIZE_CAP);
  if (rows > rowLimit || vinesPerRow > vineLimit) {
    return { ok: false, reason: "A field stops at 120 rows and 120 vines." };
  }
  if (rows > FIELD_ROWS_MAX || vinesPerRow > FIELD_VINES_MAX) {
    return { ok: false, reason: "A field stops at 600 rows and 600 vines." };
  }
  const states: CellState[] = Array.from({ length: rows * vinesPerRow }, () => "vacant");
  const valveIds = Array.from({ length: rows * vinesPerRow }, () => "");
  const varietalIds = Array.from({ length: rows * vinesPerRow }, () => "");
  const hadCrops = doc.cropIds;
  const cropIds = hadCrops ? Array.from({ length: rows * vinesPerRow }, () => "") : undefined;
  for (let r = 1; r <= doc.rows; r += 1) {
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      const from = cellIndex(doc.vinesPerRow, r, v);
      const to = cellIndex(vinesPerRow, r + top, v + start);
      states[to] = doc.states[from];
      valveIds[to] = doc.valveIds[from];
      varietalIds[to] = doc.varietalIds[from];
      if (cropIds && hadCrops) cropIds[to] = hadCrops[from] ?? "";
    }
  }
  const edges: Edge[] = [];
  for (let i = 0; i < top; i += 1) edges.push(fullEdge(vinesPerRow));
  for (const edge of doc.edges) {
    edges.push({
      start: edge.start + start,
      end: edge.end + start,
      startLocked: edge.startLocked,
      endLocked: edge.endLocked,
    });
  }
  for (let i = 0; i < bottom; i += 1) edges.push(fullEdge(vinesPerRow));
  return {
    ok: true,
    doc: { ...doc, rows, vinesPerRow, states, valveIds, varietalIds, ...(cropIds ? { cropIds } : {}), edges },
  };
}

export function activeValves(doc: FieldDoc): Valve[] {
  return doc.valves.filter((valve) => !valve.deletedAt);
}

export function activeVarietals(doc: FieldDoc): Varietal[] {
  return doc.varietals.filter((varietal) => !varietal.deletedAt);
}

/** Fields that are not deleted or purged. Same rule Data’s Field dropdown uses. */
export function activeFields<T extends { deletedAt?: string | null; purgedAt?: string | null }>(
  fields: readonly T[],
): T[] {
  return fields.filter((field) => !field.deletedAt && !field.purgedAt);
}

export function activeProjects(doc: FieldDoc): ProjectEntry[] {
  return (doc.projects ?? []).filter((project) => !project.deletedAt && project.status === "active");
}

export function draftProjects(doc: FieldDoc): ProjectEntry[] {
  return (doc.projects ?? []).filter((project) => !project.deletedAt && project.status === "draft");
}

export function completedProjects(doc: FieldDoc): ProjectEntry[] {
  return (doc.projects ?? [])
    .filter((project) => !project.deletedAt && project.status === "done")
    .sort((a, b) => ((b.completedAt ?? b.updatedAt) > (a.completedAt ?? a.updatedAt) ? 1 : -1));
}

export function allProjects(doc: FieldDoc): ProjectEntry[] {
  return (doc.projects ?? []).filter((project) => !project.deletedAt);
}

export function openIssues(doc: FieldDoc): ScoutLog[] {
  return (doc.scouts ?? [])
    .filter((log) => !log.resolvedAt && !(log.kind === "replant" && log.replant === "done"))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

export function resolvedIssues(doc: FieldDoc): ScoutLog[] {
  return (doc.scouts ?? [])
    .filter((log) => Boolean(log.resolvedAt) || (log.kind === "replant" && log.replant === "done"))
    .sort((a, b) => ((b.resolvedAt ?? b.date) > (a.resolvedAt ?? a.date) ? 1 : -1));
}

export function valveName(doc: FieldDoc, id: string): string {
  if (!id) return "";
  return doc.valves.find((valve) => valve.id === id)?.name ?? "";
}

export function varietalName(doc: FieldDoc, id: string): string {
  if (!id) return "";
  return doc.varietals.find((varietal) => varietal.id === id)?.name ?? "";
}

export function cellIds(doc: FieldDoc, row: number, vine: number): { valveId: string; varietalId: string } {
  const index = cellIndex(doc.vinesPerRow, row, vine);
  return { valveId: doc.valveIds[index] ?? "", varietalId: doc.varietalIds[index] ?? "" };
}

export function runsForValve(doc: FieldDoc, valveId: string) {
  if (!valveId) return [];
  return doc.runs.filter((run) => run.valveId === valveId);
}

export function renumberWarning(spec: { top: number; start: number }): string | null {
  if (spec.top > 0 && spec.start > 0) {
    return "Rows and vines already on the map will be renumbered. Row 1 and vine 1 move.";
  }
  if (spec.top > 0) return "Rows already on the map will be renumbered. What is row 1 today moves down.";
  if (spec.start > 0) return "Vines already on the map will be renumbered. What is vine 1 today moves right.";
  return null;
}

export function touchList(keys: Iterable<string>): string[] {
  return [...new Set(keys)].sort();
}

export function plantedCutBy(doc: FieldDoc, row: number, edge: Edge): number[] {
  const cut: number[] = [];
  for (let vine = 1; vine <= doc.vinesPerRow; vine += 1) {
    if (isPlanted(stateAt(doc, row, vine)) && !inField(edge, vine)) cut.push(vine);
  }
  return cut;
}

export function membershipDelta(vinesPerRow: number, row: number, before: Edge, after: Edge): string[] {
  const keys: string[] = [];
  for (let vine = 1; vine <= vinesPerRow; vine += 1) {
    if (inField(before, vine) !== inField(after, vine)) keys.push(cellKey(row, vine));
  }
  return keys;
}
