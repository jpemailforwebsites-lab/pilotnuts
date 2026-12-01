import { seasonOf, sendSeason } from "../field/budget.ts";
import { labSeason, type LabReport } from "../field/plan-evidence.ts";

/** Plain rows read by the master server function. No SQL here, so tests can feed fixtures. */
type DocEntry = { id?: unknown; date?: unknown; planSeason?: unknown; deletedAt?: unknown };
type RunEntry = DocEntry & { status?: unknown };
type ScoutEntry = DocEntry & { season?: unknown };

export type MasterFieldRow = {
  id: string;
  lat: number | null;
  /** Tombstoned or purged on the server. */
  deleted: boolean;
  /** The app's built-in sample field (fields.is_sample), never counted. */
  sample: boolean;
  doc: {
    runs?: readonly RunEntry[] | null;
    labor?: readonly DocEntry[] | null;
    harvests?: readonly DocEntry[] | null;
    scouts?: readonly ScoutEntry[] | null;
  };
};
export type MasterSendRow = { id: string; fieldId: string; deleted: boolean; entry: { date?: string | null; planSeason?: number | null } | null };
export type MasterStageRow = { id: string; fieldId: string; deleted: boolean; season: number | null };
export type MasterStockRow = { id: string; kind: string; deleted: boolean; date: string | null };
export type MasterDeviceRow = { store: string; id: string; fieldId: string; deleted: boolean; body: unknown };
/** A server-set write time. userId null = counts for lastSync only. */
export type MasterWrite = { userId: string | null; at: string };

export type TotalsInput = {
  accounts: number;
  fields: readonly MasterFieldRow[];
  sends: readonly MasterSendRow[];
  stages: readonly MasterStageRow[];
  stock: readonly MasterStockRow[];
  device: readonly MasterDeviceRow[];
  writes: readonly MasterWrite[];
};

export type MasterByType = {
  applies: number;
  water: number;
  labor: number;
  stages: number;
  labs: number;
  harvest: number;
  scouts: number;
  stock: number;
};

export type MasterTotals = {
  accounts: number;
  active30: number;
  fields: number;
  season: number;
  recordsThisSeason: number;
  byType: MasterByType;
  lastSync: string | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function dayOf(value: unknown): string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "";
}

function storedSeason(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

/** Season of a doc entry: stored planSeason, else its date (budget.ts sendSeason). Null when it has neither. */
function entrySeason(entry: DocEntry, lat: number | null): number | null {
  const planSeason = storedSeason(entry.planSeason);
  const date = dayOf(entry.date);
  if (planSeason == null && !date) return null;
  return sendSeason({ date, planSeason }, lat);
}

function countDoc<T extends DocEntry>(
  fields: readonly MasterFieldRow[],
  pick: (field: MasterFieldRow) => readonly T[] | null | undefined,
  keep: (entry: T) => boolean,
  season: (entry: T, field: MasterFieldRow) => number | null,
  now: string,
): number {
  const seen = new Set<string>();
  for (const field of fields) {
    const current = seasonOf(now, field.lat);
    for (const entry of pick(field) ?? []) {
      if (!entry || typeof entry.id !== "string" || !entry.id || entry.deletedAt) continue;
      if (!keep(entry) || season(entry, field) !== current) continue;
      seen.add(`${field.id}\u0000${entry.id}`);
    }
  }
  return seen.size;
}

export function computeMasterTotals(input: TotalsInput, now: string): MasterTotals {
  const nowMs = Date.parse(now);
  const live = input.fields.filter((field) => !field.deleted && !field.sample);
  const byId = new Map(live.map((field) => [field.id, field]));
  const currentOf = (fieldId: string): number | null => {
    const field = byId.get(fieldId);
    return field ? seasonOf(now, field.lat) : null;
  };

  const sends = new Set<string>();
  for (const row of input.sends) {
    const field = byId.get(row.fieldId);
    if (row.deleted || !field || !row.entry) continue;
    const planSeason = storedSeason(row.entry.planSeason);
    const date = dayOf(row.entry.date);
    if (planSeason == null && !date) continue;
    if (sendSeason({ date, planSeason }, field.lat) === seasonOf(now, field.lat)) sends.add(row.id);
  }

  const stages = new Set<string>();
  for (const row of input.stages) {
    if (row.deleted || row.season == null) continue;
    if (row.season === currentOf(row.fieldId)) stages.add(row.id);
  }

  const labs = new Set<string>();
  for (const row of input.device) {
    const field = byId.get(row.fieldId);
    if (row.store !== "lab-report" || row.deleted || !field || !row.body || typeof row.body !== "object") continue;
    if (labSeason(row.body as LabReport, field.lat) === seasonOf(now, field.lat)) labs.add(row.id);
  }

  const stockSeason = seasonOf(now, null);
  const stock = new Set<string>();
  for (const row of input.stock) {
    const date = dayOf(row.date);
    if (row.kind !== "movement" || row.deleted || !date) continue;
    if (seasonOf(date, null) === stockSeason) stock.add(row.id);
  }

  const byType: MasterByType = {
    applies: sends.size,
    water: countDoc(live, (f) => f.doc.runs, (run) => run.status === "ran", (run, f) => entrySeason(run, f.lat), now),
    labor: countDoc(live, (f) => f.doc.labor, () => true, (entry, f) => entrySeason(entry, f.lat), now),
    stages: stages.size,
    labs: labs.size,
    harvest: countDoc(live, (f) => f.doc.harvests, () => true, (entry, f) => entrySeason(entry, f.lat), now),
    scouts: countDoc(live, (f) => f.doc.scouts, () => true, (log, f) => storedSeason(log.season) ?? entrySeason(log, f.lat), now),
    stock: stock.size,
  };

  const active = new Set<string>();
  let last = Number.NEGATIVE_INFINITY;
  let lastSync: string | null = null;
  for (const write of input.writes) {
    const at = Date.parse(write.at);
    if (!Number.isFinite(at)) continue;
    if (write.userId && at <= nowMs && nowMs - at <= 30 * DAY_MS) active.add(write.userId);
    if (at > last) {
      last = at;
      lastSync = new Date(at).toISOString();
    }
  }

  return {
    accounts: input.accounts,
    active30: active.size,
    fields: live.length,
    season: seasonOf(now, null),
    recordsThisSeason: Object.values(byType).reduce((sum, n) => sum + n, 0),
    byType,
    lastSync,
  };
}
