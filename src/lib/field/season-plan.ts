/**
 * One season reading for Plan, Apply, and Data.
 * Field owns area. Applications keep the mass recorded at commit time.
 * A whole-field record counts once for the field. Its stored shares, or a display-only estimate, give each varietal its part.
 * Uptake references are not fertilizer allowances.
 */
import { ELEMENT_NAME } from "./soil-status.ts";
import { labelShareAcres, seasonOf, sendSeason, type Nutrient } from "./budget.ts";
import { ageLabel, BABY_N_OZ, babyLb, babyOz, effectiveAge, isBaby } from "./baby-block.ts";
import { noteDeviceWrite } from "./device-queue.ts";
import { isFastForwardDeviceConflict } from "./device-records.ts";
import { NUTRIENT_KEYS } from "./types.ts";
import { cellAcres, cellIndex, displayAcres, formatFixed, isFieldSpace, isPlanted, planAcres, plantedAcres } from "./math.ts";
import { activeValves, activeVarietals } from "./doc.ts";
import { FRUIT_N_LB_PER_SHORT_TON } from "./crop-pack.ts";
import { classifyPublished, GRAPE_PACK } from "./crop-pack.ts";
import { GRAMS_PER_LB, K2O_TO_K, P2O5_TO_P } from "./grape-metrics.ts";
import { bloomDiagnostic } from "./grape-metrics.ts";
import { reportsFor, jarDraft, labSeason, type LabReport } from "./plan-evidence.ts";
import { analyzeSample, getStatus } from "../lab-analyzer/engine.ts";
import { planEvidenceReports } from "../lab-analyzer/plan-chips.ts";
import { reportToSheet } from "../lab-analyzer/from-report.ts";
import { displayRange, rangeBounds } from "../lab-analyzer/ranges.ts";
import {
  SALTY_WARNING,
  SODIC_WARNING,
  UNMATCHED_BASIS,
  classifySoil,
  depthFeet,
  ecCompareLine,
  nitrateLbPerAc,
  nitrateLine,
  readSoilMethod,
  soilPpm,
  type SoilLevel,
} from "./soil-class.ts";
import { harvestRates } from "./season.ts";
import { youngCells } from "./vine-age.ts";
import { foliarWindow } from "./foliar-windows.ts";
import type { FertilizerEntry, FieldDoc, NutrientShare, NutrientVector, Spray } from "./types.ts";

export const PLAN_NUTRIENTS = NUTRIENT_KEYS;

/** Elemental lb/ac vine uptake. Iron has no supported reference. Not a fertilizer rate. */
export const UPTAKE_LB_PER_AC: Record<Nutrient, number | null> = {
  N: 12,
  P: 3,
  K: 25,
  Ca: 27,
  Mg: 4,
  S: 1.4,
  Zn: 0.04375,
  B: 0.02125,
  Mn: 0.075,
  Fe: null,
  Cu: 0.013125,
};

/** Provisional external nitrogen addition for wine grapes when nothing better is recorded. */
export const PROVISIONAL_N_LB_PER_AC = 10;
/** Medium vigor midpoint of the CDFA drip range 10–25. Locked by Jordin Nov 26. */
export const MEDIUM_VIGOR_N_LB_AC = 17.5;

export const LASH_STAGES = ["Dormant", "Budbreak", "Shoot", "Bloom", "Set", "Lag", "Veraison", "Harvest", "Post"] as const;
export type LashStage = (typeof LASH_STAGES)[number];

/** [tone, note, source] or [tone, note, source, grape use]. The 4th cue limits the line to that use. */
export type PaceCue = readonly [string, string, string] | readonly [string, string, string, "wine" | "table"];

export type PaceNutrient = {
  /** % of season uptake in 4 source windows: [Budbreak+Shoot, Bloom+Set+Lag, Veraison+Harvest, Post]. Dormant has no bar. */
  lash: readonly [number, number, number, number] | null;
  tap: string;
  soil: Partial<Record<LashStage, PaceCue>>;
  foliar: Partial<Record<LashStage, PaceCue>>;
};

/**
 * lash = % of season uptake in 4 source windows. Do not rescale.
 * lash source (code comment only, never shown): OSU EM 9658 https://extension.oregonstate.edu/catalog/em-9658-wine-grape-tissue-nutrient-guidelines-oregon . P sums to 96 as printed.
 */
export const PACE: Record<Nutrient, PaceNutrient> = {
  N: {
    lash: [53, 30, 5, 12],
    tap: "Most N went in before bloom, some after harvest.",
    soil: { Dormant: ["off", "N would wash out", "AWRI · UC"], Budbreak: ["early", "roots not active yet", "WSU · AWRI · UC"], Shoot: ["good", "", "WSU · AWRI · UC"], Bloom: ["good", "", "WSU"], Set: ["good", "", "WSU · UC"], Lag: ["good", "", "AWRI · CDFA"], Veraison: ["late", "ripening starts", "AWRI · UC · TAMU · Netafim"], Harvest: ["late", "wait for after harvest", "AWRI · UC · Netafim"], Post: ["good", "while leaves are green", "AWRI · UC"] },
    foliar: { Dormant: ["off", "no leaves to take it up", ""], Veraison: ["good", "urea spray can lift juice N", "Hannam", "wine"] },
  },
  P: {
    lash: [45, 46, 1, 4],
    tap: "P went in before and after bloom, almost none after veraison.",
    soil: { Dormant: ["good", "", "CDFA"], Budbreak: ["early", "cold soil", "WSU"], Shoot: ["good", "", "WSU"], Bloom: ["good", "", "WSU"], Set: ["good", "", "WSU"], Lag: ["good", "", "WSU"], Veraison: ["good", "last window", "WSU"], Post: ["good", "", "INTA"] },
    foliar: { Dormant: ["off", "no leaves to take it up", ""], Shoot: ["good", "", "WSU"], Bloom: ["good", "", "WSU"], Set: ["good", "", "WSU"], Lag: ["good", "", "WSU"], Veraison: ["good", "", "WSU"] },
  },
  K: {
    lash: [26, 53, 21, 0],
    tap: "Most K went in from bloom to veraison.",
    soil: { Budbreak: ["early", "wait for 3–4 leaves", "WSU"], Shoot: ["good", "", "WSU"], Bloom: ["good", "last window", "WSU"], Veraison: ["late", "after veraison", "WSU"], Harvest: ["late", "after veraison", "WSU"] },
    foliar: { Dormant: ["off", "no leaves to take it up", ""] },
  },
  Ca: {
    lash: [28, 58, 14, 0],
    tap: "Most Ca went in from bloom to veraison.",
    soil: { Budbreak: ["good", "", "WSU"], Shoot: ["good", "", "WSU"] },
    foliar: { Dormant: ["off", "no leaves to take it up", ""], Shoot: ["good", "", "WSU"] },
  },
  Mg: {
    lash: [21, 55, 24, 0],
    tap: "Most Mg went in from bloom to veraison.",
    soil: { Budbreak: ["good", "", "WSU"], Shoot: ["good", "", "WSU"], Bloom: ["good", "", "WSU"] },
    foliar: { Dormant: ["off", "no leaves to take it up", ""], Shoot: ["good", "", "WSU"], Bloom: ["good", "", "WSU"], Set: ["good", "foliar works", "WSU"] },
  },
  S: {
    lash: [40, 51, 9, 0],
    tap: "S went in early, mostly before veraison.",
    soil: { Shoot: ["good", "", "WSU"], Bloom: ["good", "", "WSU"] },
    foliar: { Dormant: ["off", "no leaves to take it up", ""], Shoot: ["good", "", "WSU"], Bloom: ["good", "", "WSU"] },
  },
  Zn: {
    lash: [16, 57, 27, 0],
    tap: "Most Zn went in from bloom to veraison.",
    soil: {},
    foliar: { Dormant: ["off", "no leaves to take it up", ""], Shoot: ["good", "2 weeks before bloom", "WSU"], Bloom: ["good", "around bloom", "WSU"], Set: ["good", "2 weeks after bloom", "WSU"] },
  },
  B: {
    lash: [45, 45, 10, 0],
    tap: "B went in early, mostly before veraison.",
    soil: { Dormant: ["good", "soluble B, before budbreak", "WSU"] },
    foliar: { Dormant: ["off", "no leaves to take it up", ""], Shoot: ["good", "2 weeks before bloom", "WSU"], Bloom: ["good", "as flowers open", "WSU"] },
  },
  Mn: {
    lash: [29, 54, 17, 0],
    tap: "Most Mn went in from bloom to veraison.",
    soil: {},
    foliar: { Dormant: ["off", "no leaves to take it up", ""], Shoot: ["good", "before bloom", "WSU"], Bloom: ["good", "around bloom", "WSU"] },
  },
  Fe: {
    lash: null,
    tap: "Newest leaves yellow between green veins. Lab iron numbers aren't used.",
    soil: {},
    foliar: { Dormant: ["off", "no leaves to take it up", ""], Shoot: ["good", "2 weeks before bloom", "WSU"], Set: ["good", "2 weeks after bloom", "WSU"] },
  },
  Cu: {
    lash: [26, 43, 31, 0],
    tap: "Cu went in all season, most after bloom.",
    soil: {},
    foliar: { Dormant: ["off", "no leaves to take it up", ""], Bloom: ["good", "late bloom", "WSU"], Set: ["good", "fruit set", "WSU"] },
  },
};

const PACE_WINDOWS: readonly (readonly LashStage[])[] = [
  ["Budbreak", "Shoot"],
  ["Bloom", "Set", "Lag"],
  ["Veraison", "Harvest"],
  ["Post"],
];

export type PaceWindow = { share: number; stages: readonly LashStage[] };

/** Four source windows as blocks. A share is not split across its stages. Dormant is never included. Null when there is no study. */
export function paceBars(nutrient: Nutrient): PaceWindow[] | null {
  const lash = PACE[nutrient].lash;
  if (!lash) return null;
  return lash.map((share, index) => ({ share, stages: PACE_WINDOWS[index]! }));
}

const CARD_HEADER: Partial<Record<LashStage, readonly string[]>> = {
  Bloom: ["Petiole test now · before any sprays"],
  Veraison: ["Leaf test now"],
  Harvest: ["Juice N test before picking", "wine"],
};

const CARD_TIPS: Partial<Record<LashStage, Partial<Record<Nutrient, readonly string[]>>>> = {
  Shoot: { K: ["Spring fever, wait"] },
  Set: { Zn: ["Scout shot berries"], B: ["Scout shot berries"] },
  Lag: { P: ["Scout red basal leaves"], K: ["Scout leaf edges"], Mg: ["Scout basal leaves"] },
  Veraison: { Mg: ["Scout basal leaves"] },
  Harvest: { K: ["Map weak K spots"], Mg: ["Map, don't treat"] },
};

const MICROS: readonly Nutrient[] = ["S", "Mn", "Cu", "Fe"];
const SEASON_NUTRIENTS = new Set<Nutrient>(["N", "P", "K", "Mg"]);

const TARGET_KEY = "fv.season.targets.v1";
const YIELD_ENTRY_KEY = "fieldview.plan.last-yield.v1";

export type CropKind = "wine" | "table" | "mixed";

export type ScopeSummary = {
  id: string;
  name: string;
  color: string | null;
  acres: number;
  override: boolean;
  crop: CropKind;
  cropLabel: string;
  vines: number;
  valves: string[];
};

export type SeasonRow = {
  nutrient: Nutrient;
  uptakeLbPerAc: number | null;
  uptakeLb: number | null;
  plannedLb: number | null;
  appliedLb: number;
  leftLb: number | null;
  overLb: number | null;
  uncertain: boolean;
  additionNote: string;
  /** How this row's Planned was chosen. Apply reads plannedLb; this is the source. */
  plan: PlanFact;
  /**
   * Soil N held at 0 because the latest vigor class this season is vigorous.
   * Present only while that hold applies. wasLb is the planned value before the hold.
   * recordId is the vigor row Undo deletes; it is null on the whole-field sum.
   */
  nHold?: { wasLb: number | null; names: string[]; recordId: string | null };
};

type AppRow = {
  id: string;
  date: string;
  route: "soil" | "foliar";
  varietalId: string;
  allocations?: NutrientShare[];
  nutrients?: NutrientVector;
  eventId?: string;
  planSeason?: number;
};

function targetMap(): Record<string, number> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = JSON.parse(localStorage.getItem(TARGET_KEY) || "{}") as Record<string, number>;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function targetKey(fieldId: string, season: number, scopeId: string, nutrient: Nutrient): string {
  return `${fieldId}|${season}|${scopeId}|${nutrient}`;
}

export function seasonTarget(fieldId: string, season: number, scopeId: string, nutrient: Nutrient): number | null {
  const value = targetMap()[targetKey(fieldId, season, scopeId, nutrient)];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

export function saveSeasonTarget(fieldId: string, season: number, scopeId: string, nutrient: Nutrient, lbPerAc: number | null) {
  if (typeof localStorage === "undefined") return;
  const all = targetMap();
  const key = targetKey(fieldId, season, scopeId, nutrient);
  if (lbPerAc == null) delete all[key];
  else all[key] = lbPerAc;
  localStorage.setItem(TARGET_KEY, JSON.stringify(all));
  noteDeviceWrite();
}

function yieldEntryMap(): Record<string, number> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = JSON.parse(localStorage.getItem(YIELD_ENTRY_KEY) || "{}") as Record<string, number>;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

/** Grower-typed last-season tons/ac. Zero counts. A missing key is not zero. */
export function seasonYieldEntry(fieldId: string, season: number, scopeId: string): number | null {
  const value = yieldEntryMap()[`${fieldId}|${season}|${scopeId}`];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/** "4.5" and "4,5" are 4.5. Hours range does not fit a yield, so this is not parseHoursText. */
export function parseYieldText(raw: string): { ok: true; tons: number } | { ok: false; reason: string } {
  const text = raw.trim().replace(",", ".");
  if (!text) return { ok: false, reason: "Type tons per acre." };
  if (!/^\d+(\.\d+)?$/.test(text)) return { ok: false, reason: "Use a number like 4.5." };
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return { ok: false, reason: "Yield cannot be negative." };
  return { ok: true, tons: Math.round(value * 100) / 100 };
}

/**
 * The yield box keeps what is typed while it is focused or dirty.
 * A stored value replaces the text only when the box is idle.
 */
export function yieldBoxText(box: { text: string; focused: boolean; dirty: boolean }, entered: number | null): string {
  if (box.focused || box.dirty) return box.text;
  return entered == null ? "" : String(entered);
}

const MIGRATED_YIELD_KEY = "fieldview.plan.yield-migrated.v1";

export function readMigratedYieldIds(): Set<string> {
  if (typeof localStorage === "undefined") return new Set();
  try {
    const raw = JSON.parse(localStorage.getItem(MIGRATED_YIELD_KEY) || "[]") as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((item): item is string => typeof item === "string" && item.length > 0) : []);
  } catch {
    return new Set();
  }
}

export function markYieldFieldMigrated(fieldId: string): void {
  if (typeof localStorage === "undefined" || !fieldId) return;
  const ids = readMigratedYieldIds();
  ids.add(fieldId);
  localStorage.setItem(MIGRATED_YIELD_KEY, JSON.stringify([...ids]));
}

/** Once, after the book is open, and only for a confirmed editor or admin. A null role is not editor. */
export function shouldMigrateYield(input: {
  hydrated: boolean;
  role: string | null;
  yieldMigrated?: boolean;
  alreadyMarked: boolean;
  deleted?: boolean;
  sample?: boolean;
}): boolean {
  if (!input.hydrated) return false;
  if (input.role !== "editor" && input.role !== "admin") return false;
  if (input.deleted || input.sample) return false;
  if (input.yieldMigrated === true || input.alreadyMarked) return false;
  return true;
}

/** Drop open "Needs a look" rows for the old yield key. Newest is already on the field. */
export function dropYieldLookConflicts(): number {
  if (typeof localStorage === "undefined") return 0;
  const key = "farm.outbox.conflicts.v1";
  let rows: { collection?: string }[] = [];
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "[]") as unknown;
    rows = Array.isArray(raw) ? raw as { collection?: string }[] : [];
  } catch {
    return 0;
  }
  const next = rows.filter((row) => row?.collection !== "device-plan-yield");
  const dropped = rows.length - next.length;
  if (dropped > 0) localStorage.setItem(key, JSON.stringify(next));
  return dropped;
}

/** FX-6, once per browser: drop device-* "Needs a look" rows whose server copy is newer. That copy is already applied here. */
export function sweepFastForwardDeviceConflicts(flag = "farm.outbox.conflicts.fx6"): number {
  if (typeof localStorage === "undefined") return 0;
  const key = "farm.outbox.conflicts.v1";
  try {
    if (localStorage.getItem(flag) === "1") return 0;
    let rows: unknown[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem(key) || "[]") as unknown;
      rows = Array.isArray(raw) ? raw : [];
    } catch {
      localStorage.setItem(flag, "1");
      return 0;
    }
    const next = rows.filter((row) => !isFastForwardDeviceConflict(row));
    const dropped = rows.length - next.length;
    if (dropped > 0) localStorage.setItem(key, JSON.stringify(next));
    localStorage.setItem(flag, "1");
    return dropped;
  } catch {
    return 0;
  }
}

function yieldMapOf(doc: FieldDoc, scopeId: string): Record<string, { tons: number; savedAt: string }> | undefined {
  if (scopeId === "field") return doc.lastYield;
  return activeVarietals(doc).find((item) => item.id === scopeId)?.lastYield;
}

function finiteTons(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Typed tons/ac for this plan season. Harvest is not consulted.
 *  The field doc and the old device key are both read. Newest savedAt wins.
 *  A bare device number has no stamp, so a dated row beats it. Nothing is written back. */
export function typedYieldTons(doc: FieldDoc, scopeId: string, season: number): number | null {
  const candidates: { tons: number; savedAt: string }[] = [];
  const row = yieldMapOf(doc, scopeId)?.[String(season)];
  const docTons = finiteTons(row?.tons);
  if (docTons != null) candidates.push({ tons: docTons, savedAt: typeof row?.savedAt === "string" ? row.savedAt : "" });
  const pushLegacy = (id: string) => {
    const tons = seasonYieldEntry(doc.id, season, id);
    if (tons == null) return;
    candidates.push({ tons, savedAt: "" });
  };
  pushLegacy(scopeId);
  if (scopeId === "field") pushLegacy("");
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0));
  return candidates[0]!.tons;
}

export function withSeasonYield(doc: FieldDoc, scopeId: string, season: number, tons: number | null, savedAt: string): FieldDoc {
  const key = String(season);
  const next = structuredClone(doc);
  const apply = (map: Record<string, { tons: number; savedAt: string }> | undefined) => {
    const copy = { ...(map ?? {}) };
    if (tons == null || !Number.isFinite(tons) || tons < 0) delete copy[key];
    else copy[key] = { tons: Math.round(tons * 100) / 100, savedAt };
    return Object.keys(copy).length ? copy : undefined;
  };
  const onField = scopeId === "field" || !next.varietals.some((item) => item.id === scopeId && !item.deletedAt);
  if (onField) {
    const map = apply(next.lastYield);
    if (map) next.lastYield = map;
    else delete next.lastYield;
  } else {
    next.varietals = next.varietals.map((item) => {
      if (item.id !== scopeId) return item;
      const map = apply(item.lastYield);
      if (!map) {
        const copy = { ...item };
        delete copy.lastYield;
        return copy;
      }
      return { ...item, lastYield: map };
    });
  }
  next.yieldMigrated = true;
  return next;
}

export type YieldStamp = { key: string; tons: number; savedAt: string };

/** Copy the old device key onto the field once. Newest savedAt wins. Does not delete the old key. */
export function migrateYieldDoc(doc: FieldDoc, legacy: Record<string, number>, stamps: readonly YieldStamp[], now: string): FieldDoc {
  if (doc.yieldMigrated) return doc;
  const prefix = `${doc.id}|`;
  const keys = new Set<string>();
  for (const key of Object.keys(legacy)) if (key.startsWith(prefix)) keys.add(key);
  for (const stamp of stamps) if (stamp.key.startsWith(prefix)) keys.add(stamp.key);
  let next = doc;
  for (const key of keys) {
    const parts = key.split("|");
    if (parts.length < 3) continue;
    const season = Number(parts[parts.length - 2]);
    const scopeId = parts[parts.length - 1] ?? "";
    if (!Number.isInteger(season)) continue;
    const candidates: { tons: number; savedAt: string }[] = [];
    const legacyTons = legacy[key];
    if (typeof legacyTons === "number" && Number.isFinite(legacyTons) && legacyTons >= 0) candidates.push({ tons: legacyTons, savedAt: "" });
    for (const stamp of stamps) {
      if (stamp.key !== key || typeof stamp.tons !== "number" || !Number.isFinite(stamp.tons) || stamp.tons < 0) continue;
      candidates.push({ tons: stamp.tons, savedAt: stamp.savedAt || "" });
    }
    candidates.sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0));
    const winner = candidates[0];
    if (!winner) continue;
    next = withSeasonYield(next, scopeId, season, winner.tons, winner.savedAt || now);
  }
  if (next === doc) return { ...doc, yieldMigrated: true };
  return { ...next, yieldMigrated: true };
}

export function saveSeasonYieldEntry(fieldId: string, season: number, scopeId: string, tonsPerAcre: number | null) {
  if (typeof localStorage === "undefined") return;
  const all = yieldEntryMap();
  const key = `${fieldId}|${season}|${scopeId}`;
  if (tonsPerAcre == null || !Number.isFinite(tonsPerAcre) || tonsPerAcre < 0) delete all[key];
  else all[key] = tonsPerAcre;
  localStorage.setItem(YIELD_ENTRY_KEY, JSON.stringify(all));
  noteDeviceWrite();
}

/** Northern season is the calendar year. Hidden south of the equator, where seasonOf starts in July. */
export function seasonRunsNote(lat: number | null | undefined): string | null {
  if (typeof lat === "number" && lat < 0) return null;
  return "Season runs Jan 1 – Dec 31.";
}

export function lastYieldPrompt(name: string): string {
  return `Enter last season's tons/ac for ${name}`;
}

export function formatPlanLb(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (Math.abs(n) < 5e-7) return "0";
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 1 : abs >= 1 ? 2 : 6;
  return n.toFixed(digits).replace(/\.?0+$/, "");
}

/** Export and reports. Full per-acre value, two decimals. 0.36 / 0.14 is 2.57, not 2.5. */
export function exportPerAcre(applied: number, acres: number): string {
  const perAcre = acres > 0 ? applied / acres : 0;
  return `${perAcre.toFixed(2)} lb/ac`;
}

/** The line under a Plan nutrient. Apply uses this same wording. */
export function planBasisLine(row: SeasonRow, route: "soil" | "foliar", _acres: number): string {
  if (route === "foliar") return "";
  if (row.nHold) {
    if (row.nHold.recordId) return "Vigor says vigorous · soil N held";
    return `Vigor says vigorous on ${row.nHold.names.join(", ")} · soil N held there`;
  }
  return row.plan?.basis || row.additionNote || "";
}

/** Season Left. Planned minus Applied. Unresolved history does not blank a set plan. */
export function planLeft(planned: number | null, applied: number): { left: number | null; over: number | null } {
  if (planned == null || !Number.isFinite(planned) || !Number.isFinite(applied)) return { left: null, over: null };
  const diff = planned - applied;
  if (diff < -1e-9) return { left: 0, over: -diff };
  return { left: Math.max(0, diff), over: null };
}

/** Stored use and crop tags are not a profile. Every varietal is planned as wine. */
function cropOfVarietal(_cropId: string | undefined, _use: string): CropKind {
  return "wine";
}

export function scopeCrop(doc: FieldDoc, scopeId: string): CropKind {
  const list = activeVarietals(doc).filter((item) => scopeId === "field" || item.id === scopeId);
  for (const item of list) cropOfVarietal(item.cropId, item.use);
  return "wine";
}

function cropLabel(_crop: CropKind): string {
  return "Wine grapes";
}

function assignedKeys(doc: FieldDoc, varietalId: string): string[] {
  const keys: string[] = [];
  for (let r = 1; r <= doc.rows; r += 1) {
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      const index = cellIndex(doc.vinesPerRow, r, v);
      if ((doc.varietalIds[index] ?? "") !== varietalId) continue;
      if (!isFieldSpace(doc, r, v)) continue;
      keys.push(`${r}:${v}`);
    }
  }
  return keys;
}

function valveNames(doc: FieldDoc, scopeId: string): string[] {
  const names: string[] = [];
  for (const valve of activeValves(doc)) {
    let hit = scopeId === "field";
    if (!hit) {
      for (let r = 1; r <= doc.rows && !hit; r += 1) {
        for (let v = 1; v <= doc.vinesPerRow; v += 1) {
          const index = cellIndex(doc.vinesPerRow, r, v);
          if ((doc.varietalIds[index] ?? "") === scopeId && (doc.valveIds[index] ?? "") === valve.id && isFieldSpace(doc, r, v)) {
            hit = true;
            break;
          }
        }
      }
    }
    if (hit) names.push(valve.name);
  }
  return names;
}

export function scopeSummary(doc: FieldDoc, scopeId: string): ScopeSummary {
  const shown = displayAcres(doc);
  if (scopeId === "field") {
    const acres = labelShareAcres(doc, "field");
    let vines = 0;
    for (let r = 1; r <= doc.rows; r += 1) {
      for (let v = 1; v <= doc.vinesPerRow; v += 1) {
        if (!isFieldSpace(doc, r, v)) continue;
        const state = doc.states[cellIndex(doc.vinesPerRow, r, v)] ?? "vacant";
        if (isPlanted(state)) vines += 1;
      }
    }
    const crop = scopeCrop(doc, "field");
    return {
      id: "field",
      name: doc.name || "Whole field",
      color: null,
      acres,
      override: shown.override,
      crop,
      cropLabel: cropLabel(crop),
      vines,
      valves: valveNames(doc, "field"),
    };
  }
  const varietal = activeVarietals(doc).find((item) => item.id === scopeId) ?? null;
  const keys = assignedKeys(doc, scopeId);
  let vines = 0;
  for (const key of keys) {
    const [r, v] = key.split(":").map(Number);
    const state = doc.states[cellIndex(doc.vinesPerRow, r, v)] ?? "vacant";
    if (isPlanted(state)) vines += 1;
  }
  if (vines === 0 && keys.length === 0) {
    for (let r = 1; r <= doc.rows; r += 1) {
      for (let v = 1; v <= doc.vinesPerRow; v += 1) {
        if (!isFieldSpace(doc, r, v)) continue;
        const state = doc.states[cellIndex(doc.vinesPerRow, r, v)] ?? "vacant";
        if (isPlanted(state)) vines += 1;
      }
    }
  }
  const acres = keys.length === 0 && vines > 0 ? shown.acres : labelShareAcres(doc, scopeId);
  const crop = scopeCrop(doc, scopeId);
  return {
    id: scopeId,
    name: varietal?.name || "Varietal",
    color: varietal?.color ?? null,
    acres,
    override: shown.override,
    crop,
    cropLabel: cropLabel(crop),
    vines,
    valves: valveNames(doc, scopeId),
  };
}

/** Fraction of a record's full mass for this scope. "unresolved" is not guessed from today's acres. */
export function recordShare(row: { varietalId: string; allocations?: NutrientShare[] }, scopeId: string): number | "unresolved" {
  const allocations = row.allocations ?? [];
  if (allocations.length > 0) {
    if (scopeId === "field") return 1;
    const hits = allocations.filter((item) => item.varietalId === scopeId);
    if (hits.length !== 1) return 0;
    return hits[0].share;
  }
  if (!row.varietalId) return scopeId === "field" ? 1 : "unresolved";
  if (scopeId === "field" || row.varietalId === scopeId) return 1;
  return 0;
}

function partsOf(total: number, weights: readonly number[]): number[] {
  if (weights.length === 0) return [];
  const out: number[] = [];
  let used = 0;
  for (let i = 0; i < weights.length - 1; i += 1) {
    const part = total * weights[i]!;
    out.push(part);
    used += part;
  }
  out.push(total - used);
  return out;
}

/** Active varietals by current Field acres, plus Unassigned so the shares add to 1. */
export function acreShares(doc: FieldDoc): { varietalId: string; acres: number; share: number }[] {
  const fieldAcres = scopeSummary(doc, "field").acres;
  if (!(fieldAcres > 0)) return [];
  const rows = activeVarietals(doc).flatMap((item) => {
    const acres = scopeSummary(doc, item.id).acres;
    return acres > 0 ? [{ varietalId: item.id, acres }] : [];
  });
  let used = rows.reduce((sum, row) => sum + row.acres, 0);
  if (used > fieldAcres) {
    const scale = fieldAcres / used;
    for (const row of rows) row.acres *= scale;
    used = fieldAcres;
  }
  const left = fieldAcres - used;
  if (left > 1e-6 || rows.length === 0) rows.push({ varietalId: "", acres: Math.max(left, rows.length === 0 ? fieldAcres : 0) });
  const weights = rows.map((row) => row.acres / fieldAcres);
  const shares = partsOf(1, weights);
  return rows.map((row, index) => ({ varietalId: row.varietalId, acres: row.acres, share: shares[index] ?? 0 })).filter((row) => row.share > 1e-9);
}

/** Snapshot a whole-field send. Acres and amounts are frozen on the record. */
export function wholeFieldAllocations(doc: FieldDoc, nutrients: NutrientVector, quantity: number): NutrientShare[] {
  const parts = acreShares(doc);
  if (parts.length === 0) return [];
  const weights = parts.map((part) => part.share);
  const columns = parts.map(() => ({}) as NutrientVector);
  for (const key of Object.keys(nutrients) as Nutrient[]) {
    const split = partsOf(nutrients[key] ?? 0, weights);
    split.forEach((part, index) => {
      if (part > 0) columns[index]![key] = part;
    });
  }
  const quantities = partsOf(quantity > 0 ? quantity : 0, weights);
  return parts.map((part, index) => ({
    varietalId: part.varietalId,
    share: part.share,
    acres: part.acres,
    ...(Object.keys(columns[index] ?? {}).length ? { nutrients: columns[index] } : {}),
    ...(quantities[index]! > 0 ? { quantity: quantities[index] } : {}),
  }));
}

export function wateredAcres(doc: FieldDoc): number {
  return plantedAcres(doc);
}

export function fertigationAllocations(doc: FieldDoc, nutrients: NutrientVector, quantity: number): NutrientShare[] {
  const counts = new Map<string, number>();
  for (let r = 1; r <= doc.rows; r += 1) {
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      if (!isFieldSpace(doc, r, v)) continue;
      const i = cellIndex(doc.vinesPerRow, r, v);
      const state = doc.states[i] ?? "vacant";
      if (!isPlanted(state)) continue;
      const vid = doc.varietalIds[i] || "";
      counts.set(vid, (counts.get(vid) ?? 0) + 1);
    }
  }
  const total = [...counts.values()].reduce((s, n) => s + n, 0);
  if (!(total > 0)) return [];
  const cellAc = cellAcres(doc.vineFt, doc.rowFt);
  const parts = [...counts.entries()].map(([varietalId, n]) => ({ varietalId, acres: n * cellAc, share: n / total }));
  const weights = parts.map((p) => p.share);
  const columns = parts.map(() => ({}) as NutrientVector);
  for (const key of Object.keys(nutrients) as Nutrient[]) {
    const split = partsOf(nutrients[key] ?? 0, weights);
    split.forEach((part, index) => { if (part > 0) columns[index]![key] = part; });
  }
  const quantities = partsOf(quantity > 0 ? quantity : 0, weights);
  return parts.map((part, index) => ({
    varietalId: part.varietalId,
    share: part.share,
    acres: part.acres,
    ...(Object.keys(columns[index] ?? {}).length ? { nutrients: columns[index] } : {}),
    ...(quantities[index]! > 0 ? { quantity: quantities[index] } : {}),
  })).filter((row) => row.share > 1e-9);
}

/** Whole field uses the one field estimate (grid plus lane, or the typed number). */
export function applyBudgetAcres(doc: FieldDoc, method: string, whole: boolean, nothingUnchecked: boolean): number {
  if (whole) return planAcres(doc);
  if (method === "fertigation" && nothingUnchecked) {
    const wa = wateredAcres(doc);
    if (wa > 0) return wa;
  }
  return scopeSummary(doc, "field").acres;
}

export type ScopeCredit = { factor: number; estimated: boolean; fromWhole: boolean };

/** Words on a varietal log. A stored share is the send. Only a guessed one says est. split. */
export function shareLogNote(credit: ScopeCredit, scopeId: string): string {
  const parts: string[] = [];
  if (scopeId !== "field" && credit.fromWhole) parts.push("from Whole field send");
  if (credit.estimated) parts.push("est. split");
  return parts.join(" · ");
}

type CreditRow = { id?: string; eventId?: string; varietalId: string; allocations?: NutrientShare[]; route?: "soil" | "foliar" };

/** A varietal row is dropped when the same send already has a whole-field record. */
function coveredByWhole(row: CreditRow, siblings: readonly CreditRow[] | undefined): boolean {
  if (!row.varietalId || !row.eventId || !siblings) return false;
  return siblings.some((other) => other !== row && other.eventId === row.eventId && !other.varietalId && (!row.route || !other.route || other.route === row.route));
}

/**
 * How much of a record belongs on this scope.
 * Stored shares win. A whole-field record with none is estimated from today's acres and marked estimated.
 */
export function creditOf(doc: FieldDoc, row: CreditRow, scopeId: string, siblings?: readonly CreditRow[]): ScopeCredit {
  if (coveredByWhole(row, siblings)) return { factor: 0, estimated: false, fromWhole: false };
  const allocations = row.allocations ?? [];
  const whole = !row.varietalId;
  if (allocations.length > 0) {
    if (scopeId === "field") return { factor: 1, estimated: false, fromWhole: whole };
    const hits = allocations.filter((item) => item.varietalId === scopeId);
    return { factor: hits.length === 1 ? hits[0]!.share : 0, estimated: false, fromWhole: whole };
  }
  if (row.varietalId) {
    const factor = scopeId === "field" || scopeId === row.varietalId ? 1 : 0;
    return { factor, estimated: false, fromWhole: false };
  }
  if (scopeId === "field") return { factor: 1, estimated: false, fromWhole: true };
  const share = acreShares(doc).find((part) => part.varietalId === scopeId)?.share ?? 0;
  return { factor: share, estimated: share > 0, fromWhole: true };
}

/** Varietal credit uses the stored share amount when the send wrote one. */
export function scopedNutrient(row: { nutrients?: NutrientVector; allocations?: NutrientShare[] }, scopeId: string, nutrient: Nutrient, factor: number): number {
  if (!(factor > 0)) return 0;
  if (scopeId !== "field") {
    const stored = row.allocations?.find((item) => item.varietalId === scopeId)?.nutrients?.[nutrient];
    if (typeof stored === "number") return stored;
  }
  return (row.nutrients?.[nutrient] ?? 0) * factor;
}

function appRows(doc: FieldDoc): AppRow[] {
  const soil: AppRow[] = doc.fertilizers.map((row) => ({
    id: row.id,
    date: row.date,
    route: "soil",
    varietalId: row.varietalId,
    allocations: row.allocations,
    nutrients: row.nutrients,
    eventId: row.eventId,
    planSeason: row.planSeason,
  }));
  const foliar: AppRow[] = doc.sprays.map((row) => ({
    id: row.id,
    date: row.date,
    route: "foliar",
    varietalId: row.varietalId,
    allocations: row.allocations,
    nutrients: row.nutrients,
    eventId: row.eventId,
    planSeason: row.planSeason,
  }));
  return [...soil, ...foliar];
}

function toElementalLb(row: AppRow, nutrient: Nutrient): number | null {
  if (!row.nutrients) return null;
  const raw = row.nutrients[nutrient] ?? 0;
  if (!(raw > 0)) return 0;
  return row.route === "foliar" ? raw / GRAMS_PER_LB : raw;
}

export function appliedElemental(doc: FieldDoc, scopeId: string, nutrient: Nutrient, season: number): { lb: number; uncertain: boolean } {
  if (nutrient === "Fe") return { lb: 0, uncertain: false };
  let lb = 0;
  let uncertain = false;
  const seen = new Set<string>();
  const rows = appRows(doc).filter((row) => row.route === "soil");
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    if (!row.date || sendSeason(row, doc.lat) !== season) continue;
    const credit = creditOf(doc, row, scopeId, rows);
    const mass = toElementalLb(row, nutrient);
    if (!(credit.factor > 0)) continue;
    if (mass == null) {
      uncertain = true;
      continue;
    }
    // A whole-field send spreads over the field acres. Return the field rate times this scope's acres
    // so Plan and Data show the same lb/ac as Apply.
    if (!row.varietalId && scopeId !== "field") {
      const full = row.nutrients?.[nutrient] ?? 0;
      const fieldAcres = scopeSummary(doc, "field").acres;
      const scopeAcres = scopeSummary(doc, scopeId).acres;
      if (full > 0 && Number.isFinite(fieldAcres) && fieldAcres > 0 && Number.isFinite(scopeAcres) && scopeAcres > 0) {
        lb += (full / fieldAcres) * scopeAcres;
        continue;
      }
    }
    lb += scopedNutrient(row, scopeId, nutrient, credit.factor);
  }
  if (nutrient === "B") lb += foliarBoronLb(doc, scopeId, season);
  return { lb, uncertain };
}

/** Low-petiole boron is a foliar rate. Those spray grams count as boron pounds. Nothing else does. */
export function foliarBoronLb(doc: FieldDoc, scopeId: string, season: number): number {
  if (scopeId === "field") return wholeFieldFoliarBoronLb(doc, season);
  if (!boronTissueLow(doc, scopeId, season)) return 0;
  return creditedFoliarBoronLb(doc, scopeId, season);
}

/**
 * Whole field is the sum of each varietal's own credit, plus open ground when the
 * field's own petiole is Low. A varietal test is not dropped just because the field blend is not.
 */
function wholeFieldFoliarBoronLb(doc: FieldDoc, season: number): number {
  let lb = 0;
  for (const item of activeVarietals(doc)) lb += foliarBoronLb(doc, item.id, season);
  if (fieldOwnBoronTissueLow(doc, season)) lb += creditedFoliarBoronLb(doc, "", season);
  return lb;
}

function creditedFoliarBoronLb(doc: FieldDoc, scopeId: string, season: number): number {
  let lb = 0;
  const rows = appRows(doc).filter((row) => row.route === "foliar");
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row.id || seen.has(row.id)) continue;
    seen.add(row.id);
    if (!row.date || sendSeason(row, doc.lat) !== season) continue;
    const credit = creditOf(doc, row, scopeId, rows);
    if (!(credit.factor > 0)) continue;
    const grams = scopedNutrient(row, scopeId, "B", credit.factor);
    if (grams > 0) lb += grams / GRAMS_PER_LB;
  }
  return lb;
}

function fieldOwnBoronTissueLow(doc: FieldDoc, season: number): boolean {
  const fact = additionPerAcre(doc, scopeSummary(doc, "field"), "B", season);
  return fact.level === "Low" && fact.from === "tissue";
}

function boronTissueLow(doc: FieldDoc, scopeId: string, season: number): boolean {
  const scope = scopeSummary(doc, scopeId);
  const fact = additionPerAcre(doc, scope, "B", season);
  return fact.level === "Low" && fact.from === "tissue";
}

/**
 * Wine-grape Planned, one table. Own target, then a classified test, then the crop estimate.
 * Removal is WSU AJEV 2026. N is FRUIT_N_LB_PER_SHORT_TON, which the N report already reads.
 * EXPORT_LB_PER_TON is the CDFA harvest-export pack and is not this table.
 */
export const WSU_REMOVAL_LB_PER_US_TON = {
  N: FRUIT_N_LB_PER_SHORT_TON.value,
  P: 0.6,
  K: 6,
  Mg: 0.2,
} as const;

/** UC/CDFA · OSU EM111E · Iowa PM1688. Elemental lb per US ton. Base is 0; soil class scales it. */
export const PK_REMOVAL_LB_PER_TON = { P: 0.56, K: 4.9 } as const;
/** Olsen P / ammonium acetate K cutoffs for the season budget. Not the display bands. */
export const PK_SOIL_CLASS = {
  P: { low: 6, high: 8 },
  K: { low: 100, high: 220 },
} as const;
/** Build-up to the low edge, in oxide lb per ppm short. Converted to elemental with the app factors. */
export const PK_BUILD_OXIDE_PER_PPM = { P: 22.5, K: 2 } as const;

export const PLAN_LINKS = {
  wsuRemoval: { label: "WSU AJEV 2026, removal per ton", href: "https://www.ajevonline.org/content/77/1/0770009" },
  wsuGuide: { label: "WSU EM111E, vineyard nutrient management", href: "https://pubs.extension.wsu.edu/product/vineyard-nutrient-management-in-washington-state-replaces-pnw622-publication/" },
  williams: { label: "Williams, UC Davis, maintenance is fruit removal", href: "https://ucanr.edu/sites/default/files/2018-08/288481.pdf" },
  peacock: { label: "UCCE Peacock & Christensen, boron", href: "https://ucanr.edu/sites/default/files/2011-03/82032.pdf" },
} as const;

export type PlanLevel = "Low" | "Fine" | "High";
export type PlanSource = "own" | "test" | "estimate";
export type PlanLine = { label: string; text: string };
export type PlanLink = { label: string; href: string };

export type PlanFact = {
  lbPerAc: number | null;
  source: PlanSource;
  level: PlanLevel | null;
  from: "tissue" | "soil" | null;
  basis: string;
  sentence: string;
  confirmPetiole: boolean;
  yieldTons: number | null;
  yieldLabel: string;
  removalPerTon: number | null;
  equation: string | null;
  would: PlanLine[];
  firm: ("petiole" | "soil" | "yield")[];
  links: PlanLink[];
  /** Set when young vines are mixed into a removal plan. Otherwise null. */
  youngMix: {
    matureVines: number;
    youngVines: number;
    ozPerVine: number;
    removalLbPerAc: number;
  } | null;
  /** Present only when mature N is exactly 0 and the young-vine allowance made the planned rate > 0. */
  youngOnly: { youngVines: number } | null;
  /** Zinc is lb/ac. Manganese stays lb/100 gal unless a stored spray volume converts it. */
  unit?: "lb/ac" | "lb/100 gal";
};

const MICRO_NUTRIENTS = new Set<Nutrient>(["Zn", "B", "Mn", "Fe", "Cu"]);
/** Boron, iron, and copper still print as ounces. Zinc and manganese plans are product lb/ac. */
function microShowsOunces(nutrient: Nutrient): boolean {
  return MICRO_NUTRIENTS.has(nutrient) && nutrient !== "Zn" && nutrient !== "Mn";
}

/** Display rounding only. At least 1 is one decimal. Below 1 is two significant digits. Trailing zeros drop. */
export function formatShownNumber(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (abs < 5e-7) return "0";
  if (abs >= 1) {
    const tenths = Math.round((abs + Number.EPSILON) * 10) / 10;
    const text = tenths.toFixed(1);
    return sign + (text.endsWith(".0") ? text.slice(0, -2) : text);
  }
  const rounded = Number(abs.toPrecision(2));
  if (!(rounded > 0)) return "0";
  if (rounded >= 1) return sign + String(Math.round(rounded));
  return sign + rounded.toFixed(6).replace(/\.?0+$/, "");
}

/** Soil macros are lb/ac. Soil micros are oz/ac. A real 0 has no unit. Display only. */
export function formatPlanShown(n: number | null | undefined, nutrient: Nutrient): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (Math.abs(n) < 5e-7) return "0";
  const value = microShowsOunces(nutrient) ? n * 16 : n;
  if (Math.abs(value) < 5e-4) return "0";
  return formatShownNumber(value);
}

/**
 * Display only. A row is Met when Planned is set, the Left the row would print is 0,
 * and the formatted Applied does not read higher than the formatted Planned.
 * Float dust (0.000001) counts. A blank or zero plan never does. Over-plan is not Met.
 */
export function shownMet(
  plannedRate: number | null | undefined,
  leftRate: number | null | undefined,
  nutrient: Nutrient,
  appliedRate?: number | null,
): boolean {
  if (plannedRate == null || !(plannedRate > 1e-9)) return false;
  if (leftRate == null || !Number.isFinite(leftRate)) return false;
  if (formatPlanShown(Math.max(0, leftRate), nutrient) !== "0") return false;
  if (appliedRate != null && Number.isFinite(appliedRate) && formattedExceeds(formatPlanShown(appliedRate, nutrient), formatPlanShown(plannedRate, nutrient))) return false;
  return true;
}

/** True when an over amount would print as more than 0 at two decimal places. Display only. */
export function overPrints(n: number | null | undefined): boolean {
  if (n == null || !Number.isFinite(n) || !(Math.abs(n) > 1e-9)) return false;
  const hundredths = Math.round((Math.abs(n) + Number.EPSILON) * 100) / 100;
  return hundredths > 0;
}

/** True when the formatted Applied reads higher than the formatted Planned. Display only. */
export function formattedExceeds(appliedText: string, plannedText: string): boolean {
  const applied = Number(appliedText.replace(/,/g, ""));
  const planned = Number(plannedText.replace(/,/g, ""));
  if (!Number.isFinite(applied) || !Number.isFinite(planned) || planned <= 0) return false;
  return applied > planned;
}

export function planShownUnit(nutrient: Nutrient, n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || Math.abs(n) < 5e-7) return "";
  if (nutrient === "Zn" || nutrient === "Mn") return "lb/ac";
  return microShowsOunces(nutrient) ? "oz/ac" : "lb/ac";
}

const QUIET_DOSE = "Vine use is a reference, not a dose.";
const QUIET_LABEL = "A Low petiole or leaf reading turns this into the label rate for your product.";

/** Iron stays a symptom line. A Low reading never becomes a product rate. */
export function planQuietLine(nutrient: Nutrient): string {
  if (MICRO_NUTRIENTS.has(nutrient) && nutrient !== "Fe") return `${QUIET_DOSE} ${QUIET_LABEL}`;
  return QUIET_DOSE;
}

/** Reference under Vine uses. Iron has no sourced figure. */
export function vineUseLine(nutrient: Nutrient): string {
  const uptake = UPTAKE_LB_PER_AC[nutrient];
  if (uptake == null) return "no vine-use figure";
  if (MICRO_NUTRIENTS.has(nutrient)) return `about ${formatShownNumber(uptake * 16)} oz/ac a season`;
  return `about ${formatPlanShown(uptake, nutrient)} lb/ac a season`;
}

/** Scope total for Plan and Apply expands. The pounds stay pounds; this only prints them. */
export function formatScopeTotal(totalLb: number | null | undefined, nutrient: Nutrient, acres: number): string {
  if (totalLb == null || !Number.isFinite(totalLb) || !(acres > 0)) return "—";
  const acresText = formatFixed(acres, acres >= 10 ? 1 : 2);
  if (Math.abs(totalLb) < 5e-7) return `0 on ${acresText} ac`;
  const unit = microShowsOunces(nutrient) ? "oz" : "lb";
  return `${formatPlanShown(totalLb, nutrient)} ${unit} on ${acresText} ac`;
}

/** Split of formatScopeTotal, so a met row can stack the amount over the acres. */
export function metParts(totalLb: number | null | undefined, nutrient: Nutrient, acres: number): { amount: string; place: string } | null {
  const text = formatScopeTotal(totalLb, nutrient, acres);
  const at = text.lastIndexOf(" on ");
  if (at <= 0) return null;
  return { amount: text.slice(0, at), place: `on ${text.slice(at + 4)}` };
}

/** Plan line when young vines are mixed into a removal rate. The last figure is the Planned rate. */
export function planMixLine(nutrient: Nutrient, fact: PlanFact, plannedLbPerAc: number | null): string | null {
  const mix = fact.youngMix;
  if (!mix || !fact.equation) return null;
  if (plannedLbPerAc == null || !Number.isFinite(plannedLbPerAc)) return null;
  const tail = " lb/ac";
  const head = fact.equation.endsWith(tail) ? fact.equation.slice(0, -tail.length) : fact.equation;
  const planned = formatPlanShown(plannedLbPerAc, nutrient);
  if (nutrient === "N") {
    return `${head} on ${mix.matureVines} vines · ${mix.youngVines} young at ${mix.ozPerVine} oz · ${planned} lb/ac`;
  }
  if (nutrient === "P" || nutrient === "K" || nutrient === "Mg") {
    return `${head} on ${mix.matureVines} vines · ${mix.youngVines} young get none · ${planned} lb/ac`;
  }
  return null;
}

/** Exact approved copy. Singular only for 1. */
export function youngOnlyLine(n: number): string {
  return n === 1
    ? `Young vines only · ${n} young vine, paced to growth goals`
    : `Young vines only · ${n} young vines, paced to growth goals`;
}

function oneDecimal(n: number): string {
  return (Math.round((n + Number.EPSILON) * 10) / 10).toFixed(1);
}

function removalOf(nutrient: Nutrient): number | null {
  if (nutrient === "N" || nutrient === "P" || nutrient === "K" || nutrient === "Mg") return WSU_REMOVAL_LB_PER_US_TON[nutrient];
  return null;
}

function removalRate(nutrient: Nutrient, tons: number | null): number | null {
  const perTon = removalOf(nutrient);
  if (perTon == null || tons == null || !(tons >= 0)) return null;
  return perTon * tons;
}

function says(from: "tissue" | "soil" | null, rest: string): string {
  const who = from === "soil" ? "Soil says" : "Petiole says";
  return `${who} ${rest}`;
}

function linksFor(nutrient: Nutrient): PlanLink[] {
  const out: PlanLink[] = [];
  if (nutrient === "N" || nutrient === "P" || nutrient === "K" || nutrient === "Mg") {
    out.push(PLAN_LINKS.wsuRemoval, PLAN_LINKS.williams);
  }
  if (nutrient === "P" || nutrient === "K" || nutrient === "B" || nutrient === "S" || nutrient === "Zn" || nutrient === "Cu") {
    out.push(PLAN_LINKS.wsuGuide);
  }
  if (nutrient === "B") out.push(PLAN_LINKS.peacock);
  return out;
}

export function firmFor(nutrient: Nutrient): ("petiole" | "soil" | "yield")[] {
  if (nutrient === "Fe") return ["soil", "yield"];
  if (MICRO_NUTRIENTS.has(nutrient) || nutrient === "K") return ["petiole", "soil", "yield"];
  return ["soil", "yield"];
}

/** The planned lb/ac for one nutrient. Tests call this with a class; the table fills the class from saved reports. */
export function planFact(input: {
  nutrient: Nutrient;
  crop: CropKind;
  own: number | null;
  level: PlanLevel | null;
  from: "tissue" | "soil" | null;
  yieldTons: number | null;
  yieldLabel: string;
  /** False when the tons are the provisional starting point, not a harvest or a typed yield. */
  yieldKnown?: boolean;
  /** Olsen P or ammonium acetate K ppm. Present only when the method matches; Mehlich stays unmatched. */
  soilPpm?: number | null;
  /** Stored spray volume, gallons per acre. Absent means manganese stays lb/100 gal. */
  galPerAc?: number | null;
}): PlanFact {
  const nutrient = input.nutrient;
  const perTon = removalOf(nutrient);
  const removed = removalRate(nutrient, input.yieldTons);
  const equation = removed == null || input.yieldTons == null || perTon == null
    ? null
    : `${formatPlanLb(input.yieldTons)} × ${oneDecimal(perTon)} = ${formatPlanShown(removed, nutrient)} lb/ac`;
  const base = {
    yieldTons: input.yieldTons,
    yieldLabel: input.yieldLabel,
    removalPerTon: perTon,
    equation,
    would: wouldFor(nutrient),
    firm: firmFor(nutrient),
    links: linksFor(nutrient),
    confirmPetiole: false,
    from: input.from,
    level: input.level,
    youngMix: null,
    youngOnly: null,
  };
  if (input.own != null) {
    return {
      ...base,
      lbPerAc: input.own,
      source: "own",
      level: null,
      from: null,
      basis: "Your target",
      sentence: "Your target replaces the crop estimate and any test for this season.",
      confirmPetiole: false,
    };
  }
  return wineFact(nutrient, input.level, input.from, removed, base, input.yieldKnown ?? input.yieldTons != null, input.soilPpm ?? null, input.yieldTons, input.galPerAc ?? null);
}

function pkSoilClass(nutrient: "P" | "K", ppm: number): PlanLevel {
  const band = PK_SOIL_CLASS[nutrient];
  if (ppm < band.low) return "Low";
  if (ppm > band.high) return "High";
  return "Fine";
}

/** One P/K class and budget for every screen. Low always gets the oxide build-up, plus removal when a yield exists. */
export function pkSoilClassAndBudget(nutrient: "P" | "K", ppm: number, yieldTons: number | null): { lbPerAc: number; level: PlanLevel; basis: string } {
  const level = pkSoilClass(nutrient, ppm);
  const removal = yieldTons != null ? PK_REMOVAL_LB_PER_TON[nutrient] * yieldTons : 0;
  if (level === "High") return { lbPerAc: 0, level, basis: "Soil says high · ×0" };
  if (level === "Fine") return { lbPerAc: removal, level, basis: yieldTons != null ? "Soil says optimum · removal × yield" : "Soil says optimum" };
  const short = Math.max(0, PK_SOIL_CLASS[nutrient].low - ppm);
  const build = short * PK_BUILD_OXIDE_PER_PPM[nutrient];
  const lb = Math.round((removal + build) * 1000) / 1000;
  return { lbPerAc: lb, level, basis: yieldTons != null ? "Soil says Low · removal + build-up" : "Soil says Low · build-up" };
}

function wineFact(
  nutrient: Nutrient,
  level: PlanLevel | null,
  from: "tissue" | "soil" | null,
  removed: number | null,
  base: Omit<PlanFact, "lbPerAc" | "source" | "basis" | "sentence" | "confirmPetiole" | "level" | "from"> & { level: PlanLevel | null; from: "tissue" | "soil" | null },
  yieldKnown = false,
  soilPpm: number | null = null,
  yieldTons: number | null = null,
  galPerAc: number | null = null,
): PlanFact {
  const upkeep = (source: PlanSource, lb: number | null, basis: string, sentence: string, confirm = false): PlanFact => ({
    ...base, lbPerAc: lb, source, level: source === "test" ? level : null, from: source === "test" ? from : null, basis, sentence, confirmPetiole: confirm,
  });
  if (nutrient === "N") {
    // A bloom petiole is final. Soil and the crop estimate only run when there is no tissue class.
    if (from === "tissue" && level === "High") {
      return { ...base, lbPerAc: 0, source: "test", from, level, basis: "Petiole says High · no N planned", sentence: "A high petiole means no more nitrogen this season.", confirmPetiole: false };
    }
    if (from === "tissue" && level === "Low") {
      return upkeep("test", 20, "Petiole says Low · 20 lb/ac", "A low petiole uses 20 lb/ac, the midpoint of the 10–25 lb range.");
    }
    if (from === "tissue" && level === "Fine") {
      const removal = yieldKnown && removed != null ? removed : 0;
      return upkeep("test", removal, "Petiole says enough · fruit removal", "A fine petiole keeps fruit removal only.");
    }
    // WSU EM111E p21: fruit removal is the minimum each year.
    // OSU Monitoring vineyard nutrition: no N to vigorous vines even if tissue reads low. That hold stays in nitrogenHold.
    if (level === "High") {
      const basis = from === "soil" ? says(from, "high") : "Petiole says High · no N planned";
      return { ...base, lbPerAc: 0, source: "test", basis, sentence: "A high reading means no more nitrogen this season.", confirmPetiole: false };
    }
    const removal = yieldKnown && removed != null ? removed : null;
    if (level === "Fine" && removal != null) {
      return upkeep("test", removal, says(from, "· fruit removal"), "A fine reading uses fruit removal, not the starter.");
    }
    if (level === "Low") {
      const labN = 20;
      if (removal != null && removal > labN) {
        return upkeep("test", removal, from === "soil" ? "Soil says Low · fruit removal" : "Petiole says Low · fruit removal", "A low reading uses fruit removal when that is above the lab rate.");
      }
      const basis = from === "soil" ? "Soil says Low · 20 lb/ac" : "Petiole says Low · 20 lb/ac";
      return upkeep("test", labN, basis, "A low reading uses 20 lb/ac, the midpoint of the 10–25 lb range.");
    }
    if (removal != null && level == null) {
      return upkeep("estimate", removal, "Crop says · fruit removal", "Crop says: put back the nitrogen the fruit carries away.");
    }
    return upkeep("estimate", PROVISIONAL_N_LB_PER_AC, `Crop says · starter ${PROVISIONAL_N_LB_PER_AC} lb/ac`, "Crop says: start at 10 lb/ac until a test or your own target replaces it.");
  }
  if (nutrient === "P" || nutrient === "K" || nutrient === "Mg") {
    const name = nutrient === "P" ? "phosphorus" : nutrient === "K" ? "potassium" : "magnesium";
    // Petiole before soil or crop. A Low tissue rate is not replaced by a high soil test or fruit removal.
    if (from === "tissue" && level === "Low" && nutrient === "P") return upkeep("test", 15, "Petiole says Low · 15 lb/ac", "A low petiole uses the low end of the WSU range, 15–20 lb/ac.");
    if (from === "tissue" && level === "Low" && nutrient === "K") return upkeep("test", 100, "Petiole says Low · 100 lb/ac", "A low petiole uses the low end of the WSU range, 100–150 lb/ac.");
    if (from === "tissue" && level === "Low" && nutrient === "Mg") {
      return { ...upkeep("estimate", 0, "No sourced rate", "No sourced magnesium rate for a low petiole. Set your own if you want one."), level: "Low", from };
    }
    // High soil K stays 0 when the petiole is not Low.
    if (nutrient === "K" && soilPpm != null && pkSoilClass("K", soilPpm) === "High") {
      return { ...upkeep("test", 0, "Soil says high · ×0", "uptake problem, not supply"), level: "High", from: "soil" };
    }
    // Soil alone sets P and K. High is ×0 even with a Fine petiole. A Low petiole still overrides (checked above).
    if ((nutrient === "P" || nutrient === "K") && soilPpm != null && (pkSoilClass(nutrient, soilPpm) === "High" || (from !== "tissue" && (yieldKnown || pkSoilClass(nutrient, soilPpm) === "Low")))) {
      const { lbPerAc, level: cls, basis } = pkSoilClassAndBudget(nutrient, soilPpm, yieldKnown && yieldTons != null ? yieldTons : null);
      const sentence = cls === "High"
        ? `Soil is rich in ${name}. The plan calls for it, but a high reading multiplies by 0.`
        : cls === "Low"
          ? `Low soil: build-up to ${nutrient === "P" ? "P 6" : "K 100"}${yieldKnown ? ", plus fruit removal." : "."}`
          : `Optimum soil: fruit removal × yield.`;
      return { ...upkeep("test", lbPerAc, basis, sentence), level: cls, from: "soil" };
    }
    if (level === "High") return upkeep("test", 0, says(from, "high"), `A high reading means no more ${name} this season.`);
    if (level === "Low" && nutrient === "P" && from === "soil") {
      return { ...upkeep("test", removed, "Soil says Low · confirm with a petiole", "Soil is low. Keep fruit removal until a petiole confirms it."), confirmPetiole: true, level: "Low", from: "soil" };
    }
    if (level === "Low" && nutrient === "P") return upkeep("test", 15, "Petiole says Low · 15 lb/ac", "A low petiole uses the low end of the WSU range, 15–20 lb/ac.");
    if (level === "Low" && nutrient === "K" && from === "soil") {
      return { ...upkeep("test", removed, "Soil says Low · confirm with a petiole", "Soil is low. Keep fruit removal until a petiole confirms it."), confirmPetiole: true, level: "Low", from: "soil" };
    }
    if (level === "Low" && nutrient === "Mg") {
      return { ...upkeep("estimate", 0, "No sourced rate", "No sourced magnesium rate for a low petiole. Set your own if you want one."), level: "Low", from };
    }
    if (level === "Fine") return upkeep("test", removed, says(from, "enough · upkeep"), `A fine reading keeps fruit removal. Put back the ${name} the fruit carries away.`);
    return upkeep("estimate", removed, "Crop says · fruit upkeep", `Crop says: put back the ${name} the fruit carries away.`);
  }
  if (nutrient === "Ca") return zeroUnless("Calcium is covered by soil and pH. Add it only when you set a target.", "Skip", level, from, base);
  if (nutrient === "S") return zeroUnless("Sulfur is rarely needed on established vines. No rate until you set one.", "Skip", level, from, base);
  if (nutrient === "B") {
    if (level === "Low" && from === "tissue") return upkeep("test", 1, "Petiole says Low · 1 lb/ac", "A low petiole is 1 lb B/ac, which is 16 oz/ac.");
    if (level === "Low") return upkeep("test", 0, "No sourced rate", "No sourced boron rate for a soil reading. A low petiole is 1 lb/ac.");
    if (level === "High" || level === "Fine") return upkeep("test", 0, says(from, level === "High" ? "high" : "enough"), "Boron stays at none unless a petiole reads Low.");
    return upkeep("estimate", 0, "Skip", "Boron is added only when a petiole reads Low.");
  }
  if (nutrient === "Fe") {
    if (level === "Low") return upkeep("test", 0, "No sourced rate", "No sourced iron rate. Use the product label, or set your own.");
    return upkeep("estimate", 0, "Skip", "Crop says: no iron rate.");
  }
  // Neutral Zn is a per-acre product rate. The note names the test that set it.
  if (level === "Low" && nutrient === "Zn") {
    const who = from === "tissue" ? "Petiole" : "Soil";
    return { ...upkeep("test", 4.5, `${who} says Low · neutral Zn 4.5 lb/ac`, "Established vines: foliar. Neutral Zn 50–52% at 4–5 lb product/ac (UC), planned at 4.5. Or zinc sulfate 36% at 1.0 lb per 100 gal (WSU)."), unit: "lb/ac" };
  }
  // Manganese is per 100 gal until the field has a stored spray volume.
  if (level === "Low" && nutrient === "Mn") {
    const who = from === "tissue" ? "Petiole" : "Soil";
    if (galPerAc != null && galPerAc > 0) {
      const lb = 2.5 * (galPerAc / 100);
      return { ...upkeep("test", lb, `${who} says Low · manganese sulfate ${lb.toFixed(1)} lb/ac`, "Converted from 2.5 lb/100 gal with the field's spray volume."), unit: "lb/ac" };
    }
    return { ...upkeep("test", 2.5, `${who} says Low · manganese sulfate 2.5 lb/100 gal`, "Established vines: foliar. Manganese sulfate at 2–3 lb product per 100 gal around bloom, planned at 2.5 lb/100 gal. The number of sprays is not sourced."), unit: "lb/100 gal" };
  }
  const microSentence: Partial<Record<Nutrient, string>> = {
    Zn: "Crop says: zinc is added only when a tissue test reads Low.",
    Mn: "Crop says: manganese is added only when a tissue test reads Low.",
    Cu: "Crop says: copper is added only when a tissue test reads Low.",
  };
  if (level === "Low") {
    return { ...upkeep("estimate", 0, "No sourced rate", "No sourced rate. Use the product label, or set your own."), level: "Low", from };
  }
  if (level === "High" || level === "Fine") return upkeep("test", 0, says(from, level === "High" ? "high" : "enough"), microSentence[nutrient] || "No addition.");
  return upkeep("estimate", 0, "Skip", microSentence[nutrient] || "No addition until a test reads Low.");
}

function zeroUnless(sentence: string, basis: string, level: PlanLevel | null, from: "tissue" | "soil" | null, base: Omit<PlanFact, "lbPerAc" | "source" | "basis" | "sentence" | "confirmPetiole">): PlanFact {
  if (level === "Low") {
    return { ...base, lbPerAc: 0, source: "estimate", level, from, basis: says(from, "Low · set my own"), sentence: "No sourced rate. Set your own if you want one.", confirmPetiole: false };
  }
  if (level === "High" || level === "Fine") {
    return { ...base, lbPerAc: 0, source: "test", basis: says(from, level === "High" ? "high" : "enough"), sentence, confirmPetiole: false };
  }
  return { ...base, lbPerAc: 0, source: "estimate", level: null, from: null, basis, sentence, confirmPetiole: false };
}

function wouldFor(nutrient: Nutrient): PlanLine[] {
  if (nutrient === "N") return [
    { label: "Fine petiole", text: "fruit removal, 2.8 lb N per ton" },
    { label: "High test", text: "0" },
    { label: "Low petiole", text: `the higher of starter ${PROVISIONAL_N_LB_PER_AC} or fruit removal` },
  ];
  if (nutrient === "P") return [
    { label: "Low petiole", text: "15 lb/ac · WSU range 15–20" },
    { label: "High test", text: "0" },
  ];
  if (nutrient === "K") return [
    { label: "Low petiole", text: "100 lb/ac · WSU range 100–150" },
    { label: "High test", text: "0 · extra K raises wine pH" },
  ];
  if (nutrient === "Mg") return [
    { label: "Low petiole", text: "no number · use the label rate or set my own" },
    { label: "High test", text: "0" },
  ];
  if (nutrient === "B") return [
    { label: "Low petiole", text: "1 lb B/ac · 16 oz/ac" },
    { label: "High test", text: "0" },
  ];
  if (nutrient === "Ca" || nutrient === "S") {
    return [{ label: "Low test", text: "no number · set my own" }];
  }
  if (nutrient === "Fe") return [];
  if (nutrient === "Zn" || nutrient === "Mn" || nutrient === "Cu") {
    return [{ label: "Low tissue", text: "no number · product label rate, or set my own" }];
  }
  return [];
}

type RecordedYield = { tonsPerAcre: number; year: number };
type YieldHit = { tons: number | null; label: string; prompt: string | null; year: number | null; explicit: boolean };

function harvestRecordYield(doc: FieldDoc, scopeId: string, season: number): RecordedYield | null {
  const rows = doc.harvests.filter((row) => {
    if (!row.date || !(row.plantedAcres > 0) || !(row.tons >= 0)) return false;
    if (seasonOf(row.date, doc.lat) >= season) return false;
    return scopeId === "field" ? !row.varietalId : row.varietalId === scopeId;
  });
  let best = -1;
  for (const row of rows) best = Math.max(best, seasonOf(row.date, doc.lat));
  if (best < 0) return null;
  let tons = 0;
  let acres = 0;
  for (const row of rows) {
    if (seasonOf(row.date, doc.lat) !== best) continue;
    const rate = harvestRates(row);
    if (rate.tonsPerAcre == null) continue;
    tons += row.tons;
    acres += row.plantedAcres;
  }
  return acres > 0 ? { tonsPerAcre: tons / acres, year: best } : null;
}

function laborTextTons(text: string): { perAcre: number | null; total: number | null } {
  const perAc = text.match(/(\d+(?:\.\d+)?)\s*(?:t|tons?)\s*\/\s*ac\b/i);
  if (perAc) {
    const n = Number(perAc[1]);
    return { perAcre: Number.isFinite(n) && n >= 0 ? n : null, total: null };
  }
  const total = text.match(/(\d+(?:\.\d+)?)\s*(?:t|tons?)\b/i);
  if (!total) return { perAcre: null, total: null };
  const n = Number(total[1]);
  return { perAcre: null, total: Number.isFinite(n) && n >= 0 ? n : null };
}

function laborHarvestYield(doc: FieldDoc, scopeId: string, season: number, acres: number): RecordedYield | null {
  const rows = doc.labor.filter((row) => {
    if (row.deletedAt || row.category !== "harvest" || !row.date) return false;
    if (seasonOf(row.date, doc.lat) >= season) return false;
    return scopeId === "field" ? !row.varietalId : row.varietalId === scopeId;
  });
  if (rows.length === 0) return null;
  let best = -1;
  for (const row of rows) best = Math.max(best, seasonOf(row.date, doc.lat));
  const seasonRows = rows.filter((row) => seasonOf(row.date, doc.lat) === best);
  const dated = seasonRows.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  for (const row of dated) {
    const parsed = laborTextTons(`${row.task ?? ""} ${row.note ?? ""}`);
    if (parsed.perAcre != null) return { tonsPerAcre: parsed.perAcre, year: best };
  }
  let total = 0;
  let any = false;
  for (const row of seasonRows) {
    const parsed = laborTextTons(`${row.task ?? ""} ${row.note ?? ""}`);
    if (parsed.total == null) continue;
    total += parsed.total;
    any = true;
  }
  if (!any || !(acres > 0)) return null;
  return { tonsPerAcre: total / acres, year: best };
}

/** This scope only. A whole-field pick does not fill a varietal, and one varietal does not fill another. */
function ownRecorded(doc: FieldDoc, scope: ScopeSummary, season: number): RecordedYield | null {
  const harvest = harvestRecordYield(doc, scope.id, season);
  const labor = laborHarvestYield(doc, scope.id, season, scope.acres);
  if (harvest && labor) return labor.year > harvest.year ? labor : harvest;
  return harvest ?? labor;
}

function enteredHit(tons: number): YieldHit {
  return { tons, label: `${formatPlanLb(tons)} t/ac · your estimate`, prompt: null, year: null, explicit: true };
}

function recordedHit(row: RecordedYield): YieldHit {
  return { tons: row.tonsPerAcre, label: `from ${row.year} harvest`, prompt: null, year: row.year, explicit: true };
}

function provisionalHit(scope: ScopeSummary, prompt: string | null): YieldHit {
  // QF-6: never invent a yield. Missing stays missing; no provisional number.
  return { tons: null, label: "not saved", prompt, year: null, explicit: false };
}

function scopeYield(doc: FieldDoc, scope: ScopeSummary, season: number): YieldHit {
  if (scope.id === "field" && activeVarietals(doc).length > 0) return blendVarietalYield(doc, season);
  const recorded = ownRecorded(doc, scope, season);
  if (recorded) return recordedHit(recorded);
  const entered = typedYieldTons(doc, scope.id, season);
  if (entered != null) return enteredHit(entered);
  const varietal = scope.id !== "field" && activeVarietals(doc).some((item) => item.id === scope.id);
  const prompt = varietal && scope.crop === "wine" ? lastYieldPrompt(scope.name || "Varietal") : null;
  return provisionalHit(scope, prompt);
}

function blendVarietalYield(doc: FieldDoc, season: number): YieldHit {
  const parts = activeVarietals(doc).map((item) => {
    const scope = scopeSummary(doc, item.id);
    const acres = Number.isFinite(scope.acres) && scope.acres > 0 ? scope.acres : 0;
    return { acres, reading: scopeYield(doc, scope, season) };
  });
  const weighted = parts.filter((part) => part.acres > 0);
  const prompts = parts.map((part) => part.reading.prompt).filter((text): text is string => !!text);
  const prompt = prompts.length ? prompts.join(" · ") : null;
  const complete = weighted.length > 0 && weighted.every((part) => part.reading.explicit && part.reading.tons != null);
  if (!complete) return provisionalHit(scopeSummary(doc, "field"), prompt);
  let sum = 0;
  let acres = 0;
  for (const part of weighted) {
    sum += part.reading.tons! * part.acres;
    acres += part.acres;
  }
  const tons = acres > 0 ? sum / acres : null;
  const years = weighted.map((part) => part.reading.year);
  const oneYear = years.every((year) => year != null && year === years[0]);
  const allHarvest = weighted.every((part) => part.reading.label.startsWith("from "));
  const label = allHarvest && oneYear && years[0] != null
    ? `from ${years[0]} harvest`
    : `${formatPlanLb(tons)} t/ac · acre-weighted`;
  return { tons, label, prompt: null, year: oneYear ? years[0] ?? null : null, explicit: true };
}

function planYield(doc: FieldDoc, scope: ScopeSummary, season: number): { tons: number | null; label: string; prompt: string | null; explicit: boolean } {
  const hit = scopeYield(doc, scope, season);
  return { tons: hit.tons, label: hit.label, prompt: hit.prompt, explicit: hit.explicit };
}

/** Whether the yield sheet should offer a tons/ac box. Harvest and harvest labor already count. */
export function planYieldLine(doc: FieldDoc, scopeId: string, season: number): { label: string; prompt: string | null; entered: number | null; canEnter: boolean } {
  const scope = scopeSummary(doc, scopeId);
  const reading = scopeYield(doc, scope, season);
  const varietal = scopeId !== "field" && activeVarietals(doc).some((item) => item.id === scopeId);
  const bareField = scopeId === "field" && activeVarietals(doc).length === 0;
  return {
    label: reading.label,
    prompt: reading.prompt,
    entered: typedYieldTons(doc, scopeId, season),
    canEnter: ownRecorded(doc, scope, season) == null && (varietal || bareField),
  };
}

/** Varietals in this scope that are still on the 3 t/ac starting point. */
export function missingYields(doc: FieldDoc, scope: string | readonly string[], season: number): { id: string; name: string }[] {
  const ids = typeof scope === "string"
    ? scope === "field" ? activeVarietals(doc).map((item) => item.id) : [scope]
    : [...scope];
  const out: { id: string; name: string }[] = [];
  for (const id of ids) {
    const summary = scopeSummary(doc, id);
    const line = planYieldLine(doc, id, season);
    if (!line.prompt) continue;
    out.push({ id, name: summary.name || "Varietal" });
  }
  return out;
}

export function yieldAskLabel(missing: readonly { name: string }[]): string | null {
  if (missing.length === 0) return null;
  if (missing.length === 1) return `Add last season's yield · ${missing[0]!.name}`;
  return `Add last season's yield · ${missing.length} varietals`;
}

const NUTRIENT_NAME: Record<string, Nutrient> = {
  n: "N", nitrogen: "N", "no3-n": "N", "no3 n": "N", "nitrate-n": "N", "nitrate n": "N", nitrate: "N",
  "total n": "N", "total-n": "N", "total nitrogen": "N", "total-nitrogen": "N",
  p: "P", phosphorus: "P", k: "K", potassium: "K", ca: "Ca", calcium: "Ca", mg: "Mg", magnesium: "Mg",
  s: "S", sulfur: "S", sulphur: "S", zn: "Zn", zinc: "Zn", b: "B", boron: "B", mn: "Mn", manganese: "Mn",
  fe: "Fe", iron: "Fe", cu: "Cu", copper: "Cu",
};

function nutrientOf(name: string): Nutrient | null {
  return NUTRIENT_NAME[name.trim().toLowerCase().replace(/\s+/g, " ")] ?? null;
}

function mapCap(cat: string | null): PlanLevel | null {
  if (cat === "VL" || cat === "L") return "Low";
  if (cat === "M") return "Fine";
  if (cat === "H" || cat === "VH" || cat === "Excess" || cat === "above_maintenance") return "High";
  return null;
}

function statusToLevel(status: "LOW" | "OK" | "HIGH"): PlanLevel {
  if (status === "LOW") return "Low";
  if (status === "HIGH") return "High";
  return "Fine";
}

/** Levels merged from soil, bloom, and veraison.
 * A Low is never erased by a later High or Fine. On an equal Low, tissue wins over soil.
 * A printed range uses the upload-screen analyzer. Rangeless soil nitrogen does too when it is Low, so that plans 20 lb/ac.
 * Iron, percent-N, and other nutrients with no printed range stay on the older classifiers.
 */
function newestLabLevels(
  reports: readonly LabReport[],
  season: number,
  lat: number | null,
): { nutrient: Nutrient; from: "tissue" | "soil"; level: PlanLevel }[] {
  const evidence = planEvidenceReports(reports as LabReport[], season, lat);
  const slots = [evidence.bloom, evidence.veraison, evidence.soil].filter((r): r is LabReport => r != null);
  if (!slots.length) return [];
  const byNutrient = new Map<Nutrient, { level: PlanLevel; from: "tissue" | "soil"; savedAt: string }>();
  const take = (
    existing: { level: PlanLevel; from: "tissue" | "soil"; savedAt: string } | undefined,
    next: { level: PlanLevel; from: "tissue" | "soil"; savedAt: string },
  ): boolean => {
    if (!existing) return true;
    // Petiole before soil. A low soil test must not keep the plan on 20 after a bloom petiole is saved.
    if (next.from === "tissue" && existing.from === "soil") return true;
    if (existing.from === "tissue" && next.from === "soil") return false;
    if (next.level === "Low" && existing.level !== "Low") return true;
    if (existing.level === "Low" && next.level !== "Low") return false;
    return next.savedAt > existing.savedAt;
  };
  for (const report of slots) {
    const printed = new Set<Nutrient>();
    for (const result of report.results) {
      if (!rangeBounds(result.rangeText || "")) continue;
      const nutrient = nutrientOf(result.nutrient);
      if (nutrient) printed.add(nutrient);
    }
    const analysis = analyzeSample(reportToSheet(report));
    const from: "tissue" | "soil" = report.kind === "soil" ? "soil" : "tissue";
    const savedAt = report.savedAt || report.editedAt || "";
    for (const row of analysis.allNutrients) {
      if (!NUTRIENT_KEYS.includes(row.key as Nutrient)) continue;
      const nutrient = row.key as Nutrient;
      const status = getStatus(row);
      const ranged = printed.has(nutrient);
      const soilLow = nutrient === "N" && from === "soil" && status === "LOW";
      if (!ranged && !soilLow) continue;
      const next = { level: statusToLevel(status), from, savedAt };
      if (take(byNutrient.get(nutrient), next)) byNutrient.set(nutrient, next);
    }
  }
  return [...byNutrient.entries()].map(([nutrient, { level, from }]) => ({ nutrient, from, level }));
}

/** Newest printed ranges first. Older published classifiers fill only the nutrients that report did not print a range for. */
export function classesFromReports(reports: readonly LabReport[], season: number, lat: number | null): { nutrient: Nutrient; from: "tissue" | "soil"; level: PlanLevel }[] {
  const out: { nutrient: Nutrient; from: "tissue" | "soil"; level: PlanLevel }[] = [];
  const seen = new Set<string>();
  for (const row of newestLabLevels(reports, season, lat)) {
    const key = `${row.from}:${row.nutrient}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  const ranked = reports.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  for (const report of ranked) {
    if (report.kind === "tissue" && labSeason(report, lat) !== season) continue;
    if (report.kind === "tissue" && report.timing && report.timing !== "bloom") continue;
    if (report.kind === "tissue" && !report.timing) continue;
    for (const result of report.results) {
      const nutrient = nutrientOf(result.nutrient);
      if (!nutrient) continue;
      const key = `${report.kind}:${nutrient}`;
      if (seen.has(key)) continue;
      const raw = result.nutrient.trim().toLowerCase().replace(/\s+/g, " ");
      const nitrateN = raw === "no3-n" || raw === "no3 n" || raw === "nitrate-n" || raw === "nitrate n";
      const value = Number(result.value);
      if (!Number.isFinite(value)) continue;
      const unit = result.unit.trim().toLowerCase();
      let level: PlanLevel | null = null;
      if (report.kind === "tissue") {
        if (nutrient === "N" && (unit === "%" || unit === "percent" || unit === "pct")) {
          if (value < 1.0) level = "Low";
          else if (value <= 2.5) level = "Fine";
          else level = "High";
        } else if (nutrient === "Mg" && (unit === "%" || unit === "percent" || unit === "pct")) {
          if (value < 0.35) level = "Low";
          else if (value <= 0.5) level = "Fine";
          else level = "High";
        } else if ((nutrient === "P" || nutrient === "K") && (unit === "%" || unit === "percent" || unit === "pct")) {
          const band = bloomDiagnostic({ analyte: nutrient, value, window: "bloom", unit: "percent" }).band;
          if (band === "Deficient" || band === "Questionable") level = "Low";
          else if (band === "Adequate") level = "Fine";
          else if (band === "Excessive") level = "High";
        } else if (unit === "ppm" && (nutrient === "N" || nitrateN || nutrient === "Zn" || nutrient === "Mn" || nutrient === "B")) {
          level = mapCap(classifyPublished(GRAPE_PACK, nutrient === "N" || nitrateN ? "N" : nutrient, value));
        }
      } else if (report.kind === "soil") {
        const judged = classifySoil({
          nutrient,
          value,
          unit: result.unit,
          method: result.method?.trim() || report.method,
        });
        if (judged.level) level = judged.level;
        else if (judged.reason !== "kit") level = soilDisplayLevel(nutrient, value, unit);
      }
      if (!level) continue;
      seen.add(key);
      out.push({ nutrient, from: report.kind === "soil" ? "soil" : "tissue", level });
    }
  }
  return out;
}

function noteOn(fact: PlanFact, note: string): PlanFact {
  if (!note || fact.sentence.includes(note)) return fact;
  return { ...fact, sentence: fact.sentence ? `${fact.sentence} ${note}` : note };
}

const TISSUE_PERCENT = new Set<Nutrient>(["N", "P", "K"]);
const TISSUE_PPM = new Set<Nutrient>(["Zn", "Mn", "B"]);
const SOIL_DISPLAY_MICRO = new Set<Nutrient>(["Zn", "Mn", "B", "Fe", "Cu"]);

/** Same bands the lab chip prints when a soil micro has no matched method. Iron is in that chip and not in classifySoil. */
function soilDisplayLevel(nutrient: Nutrient, ppm: number, unit: string): PlanLevel | null {
  if (!SOIL_DISPLAY_MICRO.has(nutrient)) return null;
  if (unit !== "ppm" && unit !== "mg/kg" && unit !== "") return null;
  const bounds = rangeBounds(displayRange(nutrient, "soil", "Soil"));
  if (!bounds) return null;
  if (ppm < bounds.lo) return "Low";
  if (ppm > bounds.hi) return "High";
  return "Fine";
}

function tissueUnitOk(nutrient: Nutrient, unit: string): boolean {
  const text = unit.trim().toLowerCase();
  if (TISSUE_PERCENT.has(nutrient)) return text === "%" || text === "percent" || text === "pct";
  if (TISSUE_PPM.has(nutrient)) return text === "ppm";
  return false;
}

/** A saved petiole that this row does not use. A usable bloom for the same nutrient hides it. */
export function unusedPetioleLine(reports: readonly LabReport[], season: number, lat: number | null, nutrient: Nutrient): string | null {
  if (classesFromReports(reports, season, lat).some((row) => row.nutrient === nutrient && row.from === "tissue")) return null;
  const reasons = new Set<"veraison" | "no stage" | "unit">();
  for (const report of reports) {
    if (report.kind !== "tissue" || !report.date || seasonOf(report.date, lat) !== season) continue;
    const results = report.results.filter((result) => nutrientOf(result.nutrient) === nutrient);
    if (results.length === 0) continue;
    const timing = report.timing ?? "";
    if (timing === "veraison") reasons.add("veraison");
    else if (!timing) reasons.add("no stage");
    else if (timing === "bloom" && (TISSUE_PERCENT.has(nutrient) || TISSUE_PPM.has(nutrient))) {
      if (!results.some((result) => tissueUnitOk(nutrient, result.unit))) reasons.add("unit");
    }
  }
  if (reasons.size === 0) return null;
  const named = (["veraison", "no stage", "unit"] as const).filter((reason) => reasons.has(reason));
  return `Petiole saved · not used (${named.join(" / ")})`;
}

function reportsInScope(doc: FieldDoc, scopeId: string): LabReport[] {
  return reportsFor(doc.id, scopeId).filter((row) => scopeId === "field"
    ? row.scopeId === "field" || row.scopeId === ""
    : row.scopeId === scopeId || row.scopeId === "field" || row.scopeId === "");
}

function textureOf(doc: FieldDoc, scopeId: string): { present: boolean; sandPct: number | null } {
  const scopes = scopeId === "field" ? ["field"] : [scopeId, "field"];
  let present = false;
  let sandPct: number | null = null;
  for (const id of scopes) {
    const jar = jarDraft(doc.id, id);
    if (jar?.status === "saved" && jar.texture?.trim()) {
      present = true;
      if (sandPct == null && typeof jar.sandPct === "number" && Number.isFinite(jar.sandPct)) sandPct = jar.sandPct;
    }
  }
  for (const report of reportsInScope(doc, scopeId)) {
    if (report.kind !== "soil") continue;
    for (const result of report.results) {
      const name = result.nutrient.trim().toLowerCase();
      if (name === "texture" && result.value.trim()) present = true;
      if (name === "sand" && (result.unit.trim() === "%" || result.unit.trim().toLowerCase() === "percent")) {
        const n = Number(result.value);
        if (Number.isFinite(n)) sandPct = n;
      }
    }
  }
  return { present, sandPct };
}

type SoilHit = { date: string; index: number; level: SoilLevel | null; reason: "kit" | "unmatched" | "excluded" | "samples-differ" | null };

type LabValueRow = { element?: string; amount?: number; unit?: string };
type LabStoreRow = { blockId?: string; source?: string; kind?: string; date?: string; values?: LabValueRow[] };

/** fieldview.soil.labtests.v1. Readings in fv.soil.v1 are not used. */
function readStoredLabTests(): LabStoreRow[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem("fieldview.soil.labtests.v1") || "[]") as unknown;
    return Array.isArray(raw) ? raw as LabStoreRow[] : [];
  } catch {
    return [];
  }
}

function soilLabs(doc: FieldDoc): LabStoreRow[] {
  return readStoredLabTests().filter((row) => row.blockId === doc.id && row.kind === "soil" && row.source === "Lab");
}

/** Newest soil result per nutrient, plus the salt and nitrate lines. Kit rows are ignored. */
export function soilPicture(doc: FieldDoc, scopeId: string, only?: readonly LabReport[]): {
  level: Partial<Record<Nutrient, SoilLevel>>;
  unmatched: Partial<Record<Nutrient, true>>;
  nitrate: string | null;
  warnings: string[];
} {
  const hits = new Map<Nutrient, SoilHit>();
  const byNutrient = new Map<Nutrient, { date: string; value: number; unit: string; method: string; sampleId?: string }[]>();
  let index = 0;
  const consider = (date: string, nutrient: Nutrient, value: number, unit: string, method: string, sampleId?: string) => {
    const list = byNutrient.get(nutrient) ?? [];
    list.push({ date, value, unit, method, sampleId });
    byNutrient.set(nutrient, list);
    index += 1;
  };
  const rankedReports = (only ?? reportsInScope(doc, scopeId)).filter((row) => row.kind === "soil");
  for (const report of rankedReports) {
    for (const result of report.results) {
      const nutrient = nutrientOf(result.nutrient);
      if (!nutrient) continue;
      const value = Number(result.value);
      if (!Number.isFinite(value)) continue;
      consider(report.date || "", nutrient, value, result.unit, result.method?.trim() || report.method, result.sampleId);
    }
  }
  if (!only) {
    for (const test of soilLabs(doc)) {
      for (const result of test.values ?? []) {
        if (!result.unit?.trim() || !result.element) continue;
        const nutrient = nutrientOf(result.element);
        if (!nutrient) continue;
        if (typeof result.amount !== "number" || !Number.isFinite(result.amount)) continue;
        consider(test.date || "", nutrient, result.amount, result.unit, "");
      }
    }
  }
  for (const [nutrient, rows] of byNutrient) {
    if (nutrient === "N" || nutrient === "Fe") continue;
    // A home kit never averages with, or hides, a lab result for the same nutrient.
    const labRows = rows.filter((row) => readSoilMethod(row.method) !== "kit");
    const pool = labRows.length > 0 ? labRows : rows;
    const newestDate = pool.reduce((a, b) => a.date > b.date ? a : b).date;
    const same = pool.filter((r) => r.date === newestDate);
    let chosen: { value: number; unit: string; method: string } | null = null;
    let level: SoilLevel | null = null;
    let reason: SoilHit["reason"] = null;
    if (same.length === 1) {
      chosen = same[0];
    } else if (nutrient === "P" || nutrient === "K") {
      const cautious = (() => { try { return localStorage.getItem("fv.plan.cautious") === "1"; } catch { return false; } })();
      const nums = same.map((r) => r.value);
      const v = cautious ? Math.min(...nums) : nums.reduce((a, b) => a + b, 0) / nums.length;
      chosen = { value: v, unit: same[0].unit, method: same[0].method };
    } else if (nutrient === "B" || (nutrient as string) === "Cl" || (nutrient as string) === "Na") {
      chosen = same.reduce((a, b) => a.value > b.value ? a : b);
    } else {
      const tags = new Set(same.map((r) => classifySoil({ nutrient, value: r.value, unit: r.unit, method: r.method }).level));
      if (tags.size > 1) {
        reason = "samples-differ";
      } else {
        chosen = same[0];
      }
    }
    if (chosen) {
      const judged = classifySoil({ nutrient, value: chosen.value, unit: chosen.unit, method: chosen.method });
      level = judged.level;
      reason = judged.level ? null : judged.reason;
    }
    if (level || reason) hits.set(nutrient, { date: newestDate, index, level, reason });
  }
  const level: Partial<Record<Nutrient, SoilLevel>> = {};
  const unmatched: Partial<Record<Nutrient, true>> = {};
  for (const [nutrient, hit] of hits) {
    if (hit.level) level[nutrient] = hit.level;
    else if (hit.reason === "unmatched") unmatched[nutrient] = true;
  }
  return { level, unmatched, nitrate: nitrateNote(doc, scopeId), warnings: soilWarnings(doc, scopeId) };
}

function nitrateNote(doc: FieldDoc, scopeId: string): string | null {
  const found: { no3: { date: string; ppm: number; depth: string } | null; nh4: { date: string; ppm: number; depth: string } | null } = { no3: null, nh4: null };
  const take = (kind: "no3" | "nh4", date: string, ppm: number, unit: string, depth: string) => {
    const u = unit.trim().toLowerCase().replace(/\s+/g, "");
    if (u !== "ppm" && u !== "mg/kg") return;
    const slot = found[kind];
    if (slot && date < slot.date) return;
    found[kind] = { date, ppm, depth };
  };
  for (const report of reportsInScope(doc, scopeId)) {
    if (report.kind !== "soil") continue;
    if (readSoilMethod(report.method) === "kit") continue;
    for (const result of report.results) {
      const kind = nitrateKind(result.nutrient);
      if (!kind) continue;
      if (result.method && readSoilMethod(result.method) === "kit") continue;
      const value = Number(result.value);
      if (!Number.isFinite(value)) continue;
      take(kind, report.date || "", value, result.unit, report.depth || "");
    }
  }
  if (!found.no3 || !found.nh4) return null;
  const newer = found.no3.date >= found.nh4.date ? found.no3 : found.nh4;
  const feet = depthFeet(newer.depth) ?? depthFeet(found.no3.depth) ?? depthFeet(found.nh4.depth);
  if (feet == null) return null;
  const lb = nitrateLbPerAc(found.no3.ppm, found.nh4.ppm, feet, textureOf(doc, scopeId).sandPct);
  return lb == null ? null : nitrateLine(lb);
}

function nitrateKind(name: string): "no3" | "nh4" | null {
  const text = name.trim().toLowerCase().replace(/\s+/g, " ");
  if (text === "no3-n" || text === "no3 n" || text === "nitrate-n" || text === "nitrate n" || text === "no3") return "no3";
  if (text === "nh4-n" || text === "nh4 n" || text === "ammonium-n" || text === "ammonium n" || text === "nh4") return "nh4";
  return null;
}

function soilWarnings(doc: FieldDoc, scopeId: string): string[] {
  let cl: number | null = null;
  let pasteEc: number | null = null;
  let sar: number | null = null;
  let esp: number | null = null;
  const ecNotes: string[] = [];
  const takeNumber = (name: string, value: number, unit: string, method: string) => {
    const text = `${name} ${method}`.toLowerCase();
    if (/^(cl|chloride)$/.test(name.trim().toLowerCase()) && unit.trim().toLowerCase().replace(/\s+/g, "") === "ppm") {
      cl = cl == null ? value : Math.max(cl, value);
    }
    if (/^ec\b|conductivity|ece/.test(name.trim().toLowerCase()) || method.toLowerCase().includes("saturated")) {
      const u = unit.trim().toLowerCase().replace(/\s+/g, "");
      if (u === "ds/m" || u === "mmho/cm" || u === "ms/cm") {
        const ratio = text.includes("2:1") || text.includes("2 to 1") ? "2:1" : text.includes("1:1") || text.includes("1 to 1") ? "1:1" : null;
        if (ratio) ecNotes.push(ecCompareLine(value, ratio));
        else pasteEc = pasteEc == null ? value : Math.max(pasteEc, value);
      }
    }
    if (name.trim().toLowerCase() === "sar") sar = sar == null ? value : Math.max(sar, value);
    if (name.trim().toLowerCase() === "esp") esp = esp == null ? value : Math.max(esp, value);
  };
  for (const report of reportsInScope(doc, scopeId)) {
    if (report.kind !== "soil") continue;
    for (const result of report.results) {
      const value = Number(result.value);
      if (!Number.isFinite(value)) continue;
      takeNumber(result.nutrient, value, result.unit, `${result.method ?? ""} ${report.method}`);
    }
  }
  const warnings: string[] = [];
  if ((cl != null && cl >= 350) || (pasteEc != null && pasteEc > 1.5)) warnings.push(SALTY_WARNING);
  if ((sar != null && sar > 13) || (esp != null && esp > 15)) warnings.push(SODIC_WARNING);
  for (const note of ecNotes) if (!warnings.includes(note)) warnings.push(note);
  return warnings;
}

export function planSoilWarnings(doc: FieldDoc, scopeId: string): string[] {
  return soilPicture(doc, scopeId).warnings;
}

function readPlanClass(doc: FieldDoc, scopeId: string, season: number, nutrient: Nutrient): { level: PlanLevel; from: "tissue" | "soil" } | null {
  const found = classesFromReports(reportsInScope(doc, scopeId), season, doc.lat).filter((row) => row.nutrient === nutrient);
  return found.find((row) => row.from === "tissue") ?? null;
}

function reportsExact(doc: FieldDoc, scopeId: string): LabReport[] {
  return reportsFor(doc.id, scopeId).filter((row) => scopeId === "field"
    ? row.scopeId === "field" || row.scopeId === ""
    : row.scopeId === scopeId);
}

type ClassPick = {
  level: PlanLevel | null;
  from: "tissue" | "soil" | null;
  basisPatch: string | null;
  soilHigh: boolean;
};

/** One scope's own test. Field reports are not mixed in here. */
function classPick(doc: FieldDoc, scopeId: string, season: number, nutrient: Nutrient): ClassPick {
  const reports = reportsExact(doc, scopeId);
  const classes = classesFromReports(reports, season, doc.lat);
  const tissue = classes.find((row) => row.nutrient === nutrient && row.from === "tissue") ?? null;
  const printedSoil = classes.find((row) => row.nutrient === nutrient && row.from === "soil") ?? null;
  const picture = soilPicture(doc, scopeId, reports);
  const soil = printedSoil?.level ?? picture.level[nutrient] ?? null;
  let level: PlanLevel | null = tissue?.level ?? null;
  let from: "tissue" | "soil" | null = tissue ? "tissue" : null;
  let basisPatch: string | null = null;
  if (!tissue && soil) {
    level = soil;
    from = "soil";
  } else if (!tissue && picture.unmatched[nutrient]) {
    basisPatch = UNMATCHED_BASIS;
  }
  return { level, from, basisPatch, soilHigh: soil === "High" };
}

function soilPpmForPlan(doc: FieldDoc, scopeId: string, nutrient: Nutrient): number | null {
  if (nutrient !== "P" && nutrient !== "K") return null;
  const want = nutrient === "P" ? "Olsen" : "Ammonium acetate";
  for (const report of reportsExact(doc, scopeId)) {
    if (report.kind !== "soil") continue;
    for (const result of report.results) {
      if (nutrientOf(result.nutrient) !== nutrient) continue;
      const value = Number(result.value);
      if (!Number.isFinite(value)) continue;
      const method = readSoilMethod((result.method ?? "").trim() || report.method);
      if (method !== want) continue;
      const ppm = soilPpm(nutrient, value, result.unit);
      if (ppm != null) return ppm;
    }
  }
  return null;
}

function finishFact(doc: FieldDoc, scope: ScopeSummary, nutrient: Nutrient, season: number, own: number | null, pick: ClassPick | null, crop: CropKind): PlanFact {
  const yieldRow = planYield(doc, scope, season);
  const use = pick ?? { level: null, from: null, basisPatch: null, soilHigh: false };
  let fact = planFact({
    nutrient,
    crop,
    own,
    level: use.level,
    from: use.from,
    yieldTons: yieldRow.tons,
    yieldLabel: yieldRow.label,
    yieldKnown: yieldRow.explicit,
    soilPpm: soilPpmForPlan(doc, scope.id, nutrient),
    galPerAc: doc.sprayGalPerAc ?? null,
  });
  if (own != null && own > 0 && use.soilHigh) {
    fact = { ...fact, basis: "Your target · Soil says high · your target still applies" };
  } else if (own == null && use.soilHigh && (nutrient === "K" || nutrient === "P") && !(use.from === "tissue" && use.level === "Low")) {
    const name = nutrient === "K" ? "potassium" : "phosphorus";
    fact = { ...fact, lbPerAc: 0, source: "test", level: "High", from: "soil", basis: "Soil says high · ×0", sentence: `Soil is rich in ${name}. The plan calls for it, but a high reading multiplies by 0.` };
  } else if (own == null && use.basisPatch) {
    fact = { ...fact, basis: use.basisPatch };
  }
  const unused = unusedPetioleLine(reportsExact(doc, scope.id), season, doc.lat, nutrient);
  if (unused) fact = noteOn(fact, unused);
  return fact;
}

function additionPerAcre(doc: FieldDoc, scope: ScopeSummary, nutrient: Nutrient, season: number, cropOverride?: CropKind): PlanFact {
  const crop = cropOverride ?? scope.crop;
  if (scope.id !== "field") {
    const ownTarget = seasonTarget(doc.id, season, scope.id, nutrient);
    const ownPick = classPick(doc, scope.id, season, nutrient);
    if (ownTarget != null) {
      const fieldHigh = classPick(doc, "field", season, nutrient).soilHigh;
      return finishFact(doc, scope, nutrient, season, ownTarget, { ...ownPick, soilHigh: ownPick.soilHigh || fieldHigh }, crop);
    }
    // This scope's petiole or soil class goes straight through. A field target or the crop default must not replace it.
    if (ownPick.level || ownPick.basisPatch) return finishFact(doc, scope, nutrient, season, null, ownPick, crop);
    const fieldTarget = seasonTarget(doc.id, season, "field", nutrient);
    const fieldPick = classPick(doc, "field", season, nutrient);
    if (fieldTarget != null) return finishFact(doc, scope, nutrient, season, fieldTarget, fieldPick, crop);
    if (fieldPick.level || fieldPick.basisPatch) return finishFact(doc, scope, nutrient, season, null, fieldPick, crop);
    return finishFact(doc, scope, nutrient, season, null, null, crop);
  }
  const own = seasonTarget(doc.id, season, scope.id, nutrient);
  return finishFact(doc, scope, nutrient, season, own, classPick(doc, "field", season, nutrient), crop);
}

function plannedFromAddition(acres: number | null, addition: { lbPerAc: number | null }): number | null {
  return addition.lbPerAc == null || acres == null ? null : addition.lbPerAc * acres;
}

/** Baby blocks ignore yield. N stays the per-vine baby rate. Other removal rows are 0 unless an own target is set. */
function babyPlannedLb(doc: FieldDoc, varietalId: string, scope: ScopeSummary, nutrient: Nutrient, season: number): number | null {
  const varietal = activeVarietals(doc).find((item) => item.id === varietalId);
  if (!varietal) return null;
  const age = effectiveAge(varietal, season);
  if (!isBaby(age)) return null;
  if (seasonTarget(doc.id, season, varietalId, nutrient) != null) return null;
  if (nutrient !== "N" && removalOf(nutrient) == null) return null;
  return nutrient === "N" ? babyLb(babyOz(varietal, season, age), scope.vines) : 0;
}

/** Young replant cells inside a mature block. No class is stored, so they use baby1. */
function youngInScope(doc: FieldDoc, scopeId: string, season: number): { vines: number; acres: number } {
  const acre = cellAcres(doc.vineFt, doc.rowFt);
  let vines = 0;
  for (const spot of youngCells(doc, season)) {
    const index = cellIndex(doc.vinesPerRow, spot.r, spot.v);
    if (index < 0 || index >= doc.states.length) continue;
    const varietalId = doc.varietalIds[index] ?? "";
    const varietal = activeVarietals(doc).find((item) => item.id === varietalId);
    if (varietal && isBaby(effectiveAge(varietal, season))) continue;
    if (scopeId !== "field" && varietalId !== scopeId) continue;
    vines += 1;
  }
  return { vines, acres: vines * acre };
}

/** Young vines mixed into a removal rate. Starter rows, own targets, and an all-young block stay null. */
function removalYoungMix(doc: FieldDoc, scopeId: string, nutrient: Nutrient, season: number, acres: number | null, addition: PlanFact): PlanFact["youngMix"] {
  if (addition.source === "own" || addition.basis === "Mixed") return null;
  const removed = removalRate(nutrient, addition.yieldTons);
  const rate = addition.lbPerAc;
  if (rate == null || removed == null || Math.abs(rate - removed) >= 1e-6) return null;
  if (acres == null || !(acres > 0)) return null;
  const young = youngInScope(doc, scopeId, season);
  if (young.vines <= 0 || young.acres <= 0 || young.acres >= acres + 1e-9) return null;
  const matureVines = scopeSummary(doc, scopeId).vines - young.vines;
  if (matureVines <= 0) return null;
  return { matureVines, youngVines: young.vines, ozPerVine: BABY_N_OZ.baby1, removalLbPerAc: removed };
}

function withoutYoungYield(doc: FieldDoc, scopeId: string, nutrient: Nutrient, season: number, acres: number | null, plannedLb: number | null, addition: PlanFact): { plannedLb: number | null; youngVines: number; allowance: number } {
  const plain = (planned: number | null) => ({ plannedLb: planned, youngVines: 0, allowance: 0 });
  if (plannedLb == null || acres == null || !(acres > 0)) return plain(plannedLb);
  const young = youngInScope(doc, scopeId, season);
  if (young.vines <= 0 || young.acres <= 0 || young.acres >= acres + 1e-9) return plain(plannedLb);
  const rate = addition.lbPerAc;
  const removed = removalRate(nutrient, addition.yieldTons);
  const removalUsed = rate != null && removed != null && Math.abs(rate - removed) < 1e-6;
  if (!removalUsed && nutrient !== "N") return plain(plannedLb);
  if (rate == null && nutrient !== "N") return plain(plannedLb);
  const matureAcres = Math.max(0, acres - young.acres);
  const mature = rate == null ? 0 : rate * matureAcres;
  const allowance = nutrient === "N" ? babyLb(BABY_N_OZ.baby1, young.vines) : 0;
  return { plannedLb: mature + allowance, youngVines: nutrient === "N" ? young.vines : 0, allowance };
}

function stampYoungOnly(fact: PlanFact, nutrient: Nutrient, youngVines: number, allowance: number): PlanFact {
  const matureZero = (fact.lbPerAc ?? 0) === 0;
  if (nutrient === "N" && matureZero && allowance > 0 && youngVines >= 1 && !fact.youngMix) {
    return { ...fact, youngOnly: { youngVines } };
  }
  return { ...fact, youngOnly: null };
}

/** Latest vigor class this season. A later savedAt wins; a veraison read does not outrank a newer bloom class. */
function latestVigor(doc: FieldDoc, varietalId: string, season: number): { id: string; vigor: "weak" | "medium" | "vigorous" } | null {
  let found: { id: string; vigor: "weak" | "medium" | "vigorous"; savedAt: string } | null = null;
  for (const row of doc.vigor ?? []) {
    if (row.varietalId !== varietalId || row.season !== season) continue;
    if (row.vigor !== "weak" && row.vigor !== "medium" && row.vigor !== "vigorous") continue;
    if (!found || row.savedAt > found.savedAt) found = { id: row.id, vigor: row.vigor, savedAt: row.savedAt };
  }
  return found ? { id: found.id, vigor: found.vigor } : null;
}

/**
 * CDFA vigorous row is 0 lb N/ac. Only soil N moves.
 * Whole field drops by each held varietal's own prior Planned. Open acres stay in the field total.
 */
function nitrogenHold(doc: FieldDoc, scopeId: string, season: number): { drop: number; names: string[]; recordId: string | null; wasLb: number | null } | null {
  const varietals = scopeId === "field" ? activeVarietals(doc) : activeVarietals(doc).filter((item) => item.id === scopeId);
  const held: { name: string; id: string; prior: number | null }[] = [];
  for (const item of varietals) {
    const latest = latestVigor(doc, item.id, season);
    if (latest?.vigor !== "vigorous") continue;
    const scope = scopeSummary(doc, item.id);
    const acres = Number.isFinite(scope.acres) && scope.acres >= 0 ? scope.acres : null;
    const prior = plannedFromAddition(acres, additionPerAcre(doc, scope, "N", season));
    held.push({ name: item.name || "Varietal", id: latest.id, prior });
  }
  if (held.length === 0) return null;
  return {
    drop: held.reduce((sum, item) => sum + (item.prior ?? 0), 0),
    names: held.map((item) => item.name),
    recordId: scopeId === "field" ? null : held[0]!.id,
    wasLb: scopeId === "field" ? null : held[0]!.prior,
  };
}

function blendField(doc: FieldDoc, nutrient: Nutrient, season: number, acres: number | null): { plannedLb: number | null; fact: PlanFact } {
  const fieldScope = scopeSummary(doc, "field");
  const fieldFact = additionPerAcre(doc, fieldScope, nutrient, season);
  const parts = activeVarietals(doc).map((item) => {
    const scope = scopeSummary(doc, item.id);
    const partAcres = Number.isFinite(scope.acres) && scope.acres >= 0 ? scope.acres : 0;
    const fact = additionPerAcre(doc, scope, nutrient, season);
    const baby = babyPlannedLb(doc, item.id, scope, nutrient, season);
    const cut = baby != null
      ? { plannedLb: baby, youngVines: 0, allowance: 0 }
      : withoutYoungYield(doc, item.id, nutrient, season, partAcres, plannedFromAddition(partAcres, fact), fact);
    const prior = cut.plannedLb;
    const latest = nutrient === "N" ? latestVigor(doc, item.id, season) : null;
    const vigorous = latest?.vigor === "vigorous";
    const medium = latest?.vigor === "medium" && fact.source !== "own" && fact.level !== "High";
    const lb = vigorous ? 0 : medium ? MEDIUM_VIGOR_N_LB_AC * partAcres : prior;
    const mediumFact = medium
      ? { ...fact, lbPerAc: MEDIUM_VIGOR_N_LB_AC, basis: "Vigor says medium · 17.5 lb/ac", source: "estimate" as const, sentence: "Vigor says medium · 17.5 lb/ac", level: null, from: null }
      : fact;
    const youngMix = baby != null ? null : removalYoungMix(doc, item.id, nutrient, season, partAcres, fact);
    const matureZero = (mediumFact.lbPerAc ?? 0) === 0;
    const pure = nutrient === "N" && !vigorous && baby == null && youngMix == null && matureZero && cut.allowance > 0 && cut.youngVines >= 1;
    return {
      acres: partAcres,
      fact: mediumFact,
      lb,
      vigorous,
      pure,
      youngVines: cut.youngVines,
    };
  });
  const assigned = parts.reduce((sum, part) => sum + part.acres, 0);
  const open = Math.max(0, (acres ?? 0) - assigned);
  const openFact = additionPerAcre(doc, fieldScope, nutrient, season, "wine");
  let sum = 0;
  let any = false;
  const wineRates: number[] = [];
  for (const part of parts) {
    if (part.lb == null) continue;
    sum += part.lb;
    any = true;
    if (!part.vigorous && part.fact.lbPerAc != null) wineRates.push(part.fact.lbPerAc);
  }
  let openPure = false;
  let openYoungCounted = 0;
  let openPositive = false;
  if (open > 1e-9 && openFact.lbPerAc != null) {
    const fieldYoung = youngInScope(doc, "field", season);
    let covered = 0;
    for (const item of activeVarietals(doc)) covered += youngInScope(doc, item.id, season).vines;
    const openYoungVines = Math.max(0, fieldYoung.vines - covered);
    const openYoungAcres = openYoungVines * cellAcres(doc.vineFt, doc.rowFt);
    const openMature = Math.max(0, open - openYoungAcres);
    const rate = openFact.lbPerAc;
    const removed = removalRate(nutrient, openFact.yieldTons);
    const removalUsed = removed != null && Math.abs(rate - removed) < 1e-6;
    const youngN = nutrient === "N" ? babyLb(BABY_N_OZ.baby1, openYoungVines) : 0;
    const openLb = removalUsed || nutrient === "N" ? rate * openMature + youngN : rate * open;
    sum += openLb;
    any = true;
    wineRates.push(rate);
    openPure = nutrient === "N" && rate === 0 && youngN > 0 && openYoungVines >= 1 && !removalUsed;
    if (openPure) openYoungCounted = openYoungVines;
    openPositive = openLb > 1e-9;
  }
  const partBlocks = parts.some((part) => part.vigorous || ((part.lb ?? 0) > 1e-9 && !part.pure));
  const openBlocks = openPositive && !openPure;
  const youngVines = parts.reduce((total, part) => total + (part.pure && (part.lb ?? 0) > 1e-9 ? part.youngVines : 0), 0) + openYoungCounted;
  const youngOnly = !partBlocks && !openBlocks && youngVines >= 1 ? { youngVines } : null;
  if (!any && parts.length === 0 && fieldFact.lbPerAc != null && acres != null) {
    const cut = withoutYoungYield(doc, "field", nutrient, season, acres, fieldFact.lbPerAc * acres, fieldFact);
    const youngMix = removalYoungMix(doc, "field", nutrient, season, acres, fieldFact);
    const fact = youngMix ? { ...fieldFact, youngMix } : fieldFact;
    return { plannedLb: cut.plannedLb, fact: stampYoungOnly(fact, nutrient, cut.youngVines, cut.allowance) };
  }
  if (!any) return { plannedLb: null, fact: fieldFact };
  const uniform = wineRates.length > 0 && wineRates.every((rate) => Math.abs(rate - wineRates[0]!) < 1e-6) && !parts.some((part) => part.vigorous);
  const perAcre = acres != null && acres > 0 ? sum / acres : uniform ? wineRates[0]! : null;
  if (uniform) {
    const youngMix = parts.length === 0 ? removalYoungMix(doc, "field", nutrient, season, acres, fieldFact) : null;
    const fact = youngMix
      ? { ...fieldFact, lbPerAc: perAcre, youngMix, youngOnly: null }
      : { ...fieldFact, lbPerAc: perAcre, youngOnly };
    return { plannedLb: sum, fact };
  }
  const sentence = noteOn({ ...openFact, sentence: openFact.sentence }, "Whole field adds up the varietal plans.").sentence;
  const fact = { ...openFact, lbPerAc: perAcre, basis: "Mixed", sentence, source: "estimate" as const, youngOnly: null };
  return { plannedLb: sum, fact };
}

export function seasonTable(doc: FieldDoc, scopeId: string, season: number): SeasonRow[] {
  const scope = scopeSummary(doc, scopeId);
  const acres = Number.isFinite(scope.acres) && scope.acres >= 0 ? scope.acres : null;
  return PLAN_NUTRIENTS.map((nutrient) => {
    const uptakeLbPerAc = UPTAKE_LB_PER_AC[nutrient];
    const uptakeLb = uptakeLbPerAc == null || acres == null ? null : uptakeLbPerAc * acres;
    const hold = nutrient === "N" ? nitrogenHold(doc, scopeId, season) : null;
    let addition: PlanFact;
    let plannedLb: number | null;
    if (scopeId === "field") {
      const blended = blendField(doc, nutrient, season, acres);
      addition = blended.fact;
      plannedLb = blended.plannedLb;
    } else {
      addition = additionPerAcre(doc, scope, nutrient, season);
      plannedLb = plannedFromAddition(acres, addition);
      const varietal = activeVarietals(doc).find((item) => item.id === scopeId);
      const baby = varietal ? babyPlannedLb(doc, varietal.id, scope, nutrient, season) : null;
      let youngVines = 0;
      let allowance = 0;
      if (baby != null) {
        plannedLb = baby;
        const label = ageLabel(varietal ? effectiveAge(varietal, season) : "mature");
        const perAcre = acres != null && acres > 0 && plannedLb != null ? plannedLb / acres : null;
        addition = { ...addition, basis: label, source: "estimate", lbPerAc: perAcre, sentence: label };
      } else {
        const cut = withoutYoungYield(doc, scopeId, nutrient, season, acres, plannedLb, addition);
        plannedLb = cut.plannedLb;
        youngVines = cut.youngVines;
        allowance = cut.allowance;
        if (!hold) {
          const youngMix = removalYoungMix(doc, scopeId, nutrient, season, acres, addition);
          if (youngMix) addition = { ...addition, youngMix };
        }
      }
      if (hold) plannedLb = 0;
      else if (nutrient === "N") {
        const latest = latestVigor(doc, scopeId, season);
        if (latest?.vigor === "medium" && addition.source !== "own" && addition.level !== "High") {
          const rate = MEDIUM_VIGOR_N_LB_AC;
          plannedLb = acres != null ? rate * acres : null;
          addition = { ...addition, lbPerAc: rate, basis: "Vigor says medium · 17.5 lb/ac", source: "estimate", sentence: "Vigor says medium · 17.5 lb/ac", level: null, from: null };
        }
      }
      addition = baby != null || hold
        ? { ...addition, youngOnly: null }
        : stampYoungOnly(addition, nutrient, youngVines, allowance);
    }
    const applied = appliedElemental(doc, scopeId, nutrient, season);
    const remain = planLeft(plannedLb, applied.lb);
    const row: SeasonRow = {
      nutrient,
      uptakeLbPerAc,
      uptakeLb,
      plannedLb,
      appliedLb: applied.lb,
      leftLb: remain.left,
      overLb: remain.over,
      uncertain: applied.uncertain,
      additionNote: addition.basis,
      plan: addition,
    };
    if (hold) row.nHold = { wasLb: hold.wasLb, names: hold.names, recordId: hold.recordId };
    return row;
  });
}

export type StageNeed = "needed" | "skip" | null;

/** One word for a plan row. Null keeps today's text when vigor holds soil N. */
export function needOf(row: SeasonRow): StageNeed {
  if (row.nHold) return null;
  if ((row.plan.lbPerAc != null && row.plan.lbPerAc > 0) || row.plan.level === "Low") return "needed";
  return "skip";
}

export type TimingTone = "good" | "early" | "late" | "off";
export type TimingWord = "Good time" | "Spray now" | "Early" | "Late" | "Leaves off";

export type TimingTag = {
  tone: TimingTone;
  word: TimingWord;
  trail: string;
  source: string;
};

/** One Apply subline. A tag replaces `line`. `source` is the phrase the unfold keeps. */
export type RowCue = { line: string; tag: TimingTag | null; source: string };

/**
 * A foliar cue counts only for a Low tissue test, or for N when the cue itself is limited to this grape use.
 * A soil-test Low never calls. No cue means no call.
 */
export function foliarCall(row: SeasonRow, nutrient: Nutrient, stage: LashStage, crop: CropKind): boolean {
  const cue = PACE[nutrient].foliar[stage];
  if (!cue || !tagOk(cue[3], crop)) return false;
  if (row.plan.level === "Low" && row.plan.from === "tissue") return true;
  return nutrient === "N" && cue[3] === "wine";
}

export function timingLine(tag: TimingTag): string {
  const head = tag.trail ? `${tag.word} · ${tag.trail}` : tag.word;
  return tag.source ? `${head} · ${tag.source}` : head;
}

/** Plan subline. No timing tag. Whole field is Needed when any wine varietal is. */
export function planCue(doc: FieldDoc, scope: string | readonly string[], season: number, nutrient: Nutrient): RowCue {
  const rows = scopeNutrientRows(doc, scope, season, nutrient);
  const line = phraseOf(rows, resultLine);
  return { line, tag: null, source: line };
}

/** Apply subline. Soil tags a Needed row. Foliar tags only when foliarCall passes. */
export function applyCue(
  doc: FieldDoc,
  scope: string | readonly string[],
  season: number,
  nutrient: Nutrient,
  route: "soil" | "foliar",
  stage: string,
): RowCue {
  const rows = scopeNutrientRows(doc, scope, season, nutrient);
  const at = asStage(stage);
  const crop = cropForScope(doc, scope);
  const need = combineNeed(rows);
  const line = phraseOf(rows, resultLine);
  const held = rows.some((row) => row.nHold);
  if (need === null) {
    if (route === "foliar" && !held) return { line: "Skip", tag: null, source: "Skip" };
    return { line, tag: null, source: line };
  }
  if (!at) return { line: need === "skip" ? "Skip" : line, tag: null, source: line };
  if (route === "foliar") {
    const cue = paceCue(nutrient, "foliar", at, crop);
    const called = rows.some((row) => needOf(row) === "needed" && foliarCall(row, nutrient, at, crop));
    const tissue = rows.some((row) => needOf(row) === "needed" && row.plan.level === "Low" && row.plan.from === "tissue");
    if (called && cue) {
      const source = phraseOf(rows.filter((row) => needOf(row) === "needed"), resultLine);
      return { line: "", tag: asTag(cue, "foliar"), source };
    }
    if (tissue && !cue) {
      const source = phraseOf(rows.filter((row) => needOf(row) === "needed" && row.plan.level === "Low" && row.plan.from === "tissue"), resultLine);
      return { line: source, tag: null, source };
    }
    return { line: "Skip", tag: null, source: "Skip" };
  }
  if (need !== "needed") return { line: "Skip", tag: null, source: phraseOf(rows, (row) => row.plan.basis || row.additionNote || "Skip") };
  const cue = paceCue(nutrient, "soil", at, crop);
  const source = phraseOf(rows.filter((row) => needOf(row) === "needed"), resultLine);
  if (!cue) {
    const next = nextCueStage(nutrient, at, crop, rows);
    const memo = next ? `Needed · next ${next}` : "Needed";
    return { line: memo, tag: null, source };
  }
  return { line: "", tag: asTag(cue, "soil"), source };
}

/**
 * Soft lines above Send. Now stage only. Foliar "leaves off" is one line for any loaded nutrient.
 * Early and late on foliar still need foliarCall. Nothing here disables Send.
 */
export function sendPaceNotes(
  doc: FieldDoc,
  scope: string | readonly string[],
  season: number,
  route: "soil" | "foliar",
  stage: string,
  pending: Partial<Record<Nutrient, number>>,
): string[] {
  const at = asStage(stage);
  if (!at) return [];
  const crop = cropForScope(doc, scope);
  const notes: string[] = [];
  let foliarOff = false;
  for (const nutrient of PLAN_NUTRIENTS) {
    if (!((pending[nutrient] ?? 0) > 0)) continue;
    const cue = paceCue(nutrient, route, at, crop);
    if (!cue || (cue[0] !== "early" && cue[0] !== "late" && cue[0] !== "off")) continue;
    if (route === "foliar" && cue[0] === "off") {
      if (foliarOff) continue;
      foliarOff = true;
      notes.push(cue[1] ? `Leaves off · ${cue[1]}` : "Leaves off");
      continue;
    }
    const rows = scopeNutrientRows(doc, scope, season, nutrient);
    if (combineNeed(rows) !== "needed") continue;
    if (route === "foliar" && !rows.some((row) => foliarCall(row, nutrient, at, crop))) continue;
    if (cue[0] === "off") notes.push(cue[1] ? `Leaves off · ${cue[1]}` : "Leaves off");
    else notes.push(cue[1] ? `${cue[0] === "early" ? "Early" : "Late"} for ${nutrient} · ${cue[1]}` : `${cue[0] === "early" ? "Early" : "Late"} for ${nutrient}`);
  }
  return notes;
}

export type CardRow = {
  key: string;
  nutrient: Nutrient | null;
  name: string;
  priority: number;
  memo: string;
  lead: string;
  accent: "good" | "spray" | null;
  /** Second line trail. Null hides it. Empty still shows Foliar · Spray now. */
  foliar: string | null;
  tip: string | null;
  source: string | null;
  micros: string[];
  own: boolean;
  /** Heat strip for this card row. Null keeps the memo on one line. */
  strip: StripModel | null;
};

export type StageCard = { header: string | null; rows: CardRow[]; focus: number };

/** Season nutrients draw a strip whenever a plan is set. Build nutrients only while a Low test still has pounds left. */
const STRIP_SEASON = new Set<Nutrient>(["N", "P", "K", "Mg"]);
const STRIP_BUILD = new Set<Nutrient>(["Ca", "S", "Zn", "B", "Mn", "Cu", "Fe"]);

export type StripModel = {
  n: Nutrient;
  fill: number;
  over: number;
  covered: boolean;
  hatch: boolean;
  build: boolean;
  /** Planned is met, including float dust that prints as 0 left. Display only. */
  met: boolean;
};

/** Per-acre Left, from the row's own plan rate. Display only. */
export function rateMet(row: SeasonRow): boolean {
  const rate = row.plan.lbPerAc;
  if (rate == null || !(rate > 1e-9) || row.plannedLb == null || !(row.plannedLb > 1e-9) || row.leftLb == null) return false;
  const acres = row.plannedLb / rate;
  if (!(acres > 0)) return false;
  const appliedRate = row.appliedLb != null ? row.appliedLb / acres : null;
  if (shownMet(rate, row.leftLb / acres, row.nutrient, appliedRate)) return true;
  return row.leftLb <= 1e-9 && (row.overLb ?? 0) > 0 && !overPrints(row.overLb);
}

/**
 * One picture of a nutrient row. Null means no strip.
 * Fill and over are season totals, never pounds per stage.
 * A season strip hatches when pounds are still owed and this stage is not a good time.
 * On foliar, a window entry replaces that timing: Open is clear, Caution or Avoid hatches.
 * A stage with no window keeps the old foliar column. Soil and Plan are unchanged.
 * A soil early, late, or off cue stays wrong-time even if a foliar spray is also open.
 */
export function stripModel(row: SeasonRow, stage: string, use: CropKind, route: "plan" | "soil" | "foliar" = "plan", cold = false): StripModel | null {
  const planned = row.plannedLb;
  if (planned == null || !(planned > 1e-9) || !paceBars(row.nutrient)) return null;
  const season = STRIP_SEASON.has(row.nutrient);
  const owed = (row.leftLb ?? 0) > 1e-9;
  const buildOpen = STRIP_BUILD.has(row.nutrient) && row.plan.level === "Low";
  if (!season && !buildOpen) return null;
  const overLb = row.overLb ?? 0;
  const met = rateMet(row);
  const fill = met ? 1 : clamp01(row.appliedLb / planned);
  const over = season && overPrints(overLb) ? Math.min(overLb / planned, 0.35) : 0;
  const covered = season && !owed && !overPrints(overLb);
  const at = asStage(stage);
  const win = route === "foliar" && at ? foliarWindow(row.nutrient, at, cold) : null;
  const hatch = win?.state
    ? win.state !== "Open"
    : season && owed && !met && !stripOpen(row, stage, use, route);
  return { n: row.nutrient, fill, over, covered, hatch, build: !season && buildOpen, met };
}

/** Plan and the stage card. Covered reads Skip. A real over reads over plan, never Skip. */
export function rowMemo(row: SeasonRow, line: string): string {
  if ((row.plannedLb ?? 0) > 1e-9 && overPrints(row.overLb)) return "over plan";
  if ((row.plannedLb ?? 0) > 1e-9 && row.leftLb != null && row.leftLb <= 1e-9 && !overPrints(row.overLb)) return "Skip";
  return line;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value >= 1 ? 1 : value;
}

function stripOpen(row: SeasonRow, stage: string, use: CropKind, route: "plan" | "soil" | "foliar"): boolean {
  if (route === "soil") return soilGood(row, stage, use);
  if (route === "foliar") return foliarNow(row, stage, use);
  return stripNow(row, stage, use);
}

function soilGood(row: SeasonRow, stage: string, use: CropKind): boolean {
  const at = asStage(stage);
  if (!at) return false;
  const soil = PACE[row.nutrient].soil[at];
  return !!soil && tagOk(soil[3], use) && soil[0] === "good";
}

function foliarNow(row: SeasonRow, stage: string, use: CropKind): boolean {
  const at = asStage(stage);
  if (!at) return false;
  const foliar = PACE[row.nutrient].foliar[at];
  return !!foliar && foliar[0] === "good" && foliarCall(row, row.nutrient, at, use);
}

function stripNow(row: SeasonRow, stage: string, use: CropKind): boolean {
  const at = asStage(stage);
  if (!at) return false;
  const soil = PACE[row.nutrient].soil[at];
  if (soil && tagOk(soil[3], use)) {
    if (soil[0] === "good") return true;
    if (soil[0] === "early" || soil[0] === "late" || soil[0] === "off") return false;
  }
  const foliar = PACE[row.nutrient].foliar[at];
  return !!foliar && foliar[0] === "good" && foliarCall(row, row.nutrient, at, use);
}

function dressCard(card: CardRow, row: SeasonRow, stage: LashStage, crop: CropKind): CardRow {
  const strip = stripModel(row, stage, crop);
  if (rateMet(row)) return { ...card, memo: "Met", lead: "Met", accent: null, own: false, tip: null, foliar: null, strip };
  const memo = rowMemo(row, card.memo);
  if (memo === card.memo) return { ...card, strip };
  if (memo === "over plan") return { ...card, memo, lead: "over plan", accent: null, own: false, tip: null, foliar: null, strip };
  return { ...card, memo, lead: "Skip", accent: null, own: false, foliar: null, strip };
}

/** The stage-card memo for one Plan row, including the foliar second line when a spray is called. */
export function stageLine(doc: FieldDoc, scopeId: string, season: number, stage: string, nutrient: Nutrient): { memo: string; foliar: string | null } | null {
  const at = asStage(stage);
  if (!at) return null;
  const fieldRow = seasonTable(doc, scopeId, season).find((row) => row.nutrient === nutrient);
  if (!fieldRow) return null;
  const crop = scopeCrop(doc, scopeId);
  const wines = scopeId === "field" ? activeVarietals(doc).filter((item) => scopeCrop(doc, item.id) === "wine") : [];
  const rows = wines.length
    ? wines.map((item) => seasonTable(doc, item.id, season).find((row) => row.nutrient === nutrient)!)
    : [fieldRow];
  const card = dressCard(cardRow(at, crop, nutrient, combineNeed(rows), rows, fieldRow), fieldRow, at, crop);
  return { memo: card.memo, foliar: card.foliar };
}

/** Grams per acre already sent as foliar this season. Null when none. */
export function foliarSentLine(doc: FieldDoc, scopeId: string, season: number, nutrient: Nutrient): string | null {
  const rows = appRows(doc).filter((row) => row.route === "foliar");
  const seen = new Set<string>();
  const events = new Set<string>();
  let grams = 0;
  for (const row of rows) {
    if (!row.id || seen.has(row.id)) continue;
    seen.add(row.id);
    if (!row.date || sendSeason(row, doc.lat) !== season) continue;
    const credit = creditOf(doc, row, scopeId, rows);
    const mass = scopedNutrient(row, scopeId, nutrient, credit.factor);
    if (!(mass > 0)) continue;
    grams += mass;
    events.add(row.eventId || row.id);
  }
  const acres = scopeSummary(doc, scopeId).acres;
  if (!(grams > 0) || !(acres > 0)) return null;
  const sprays = events.size > 1 ? ` · ${events.size} sprays` : "";
  return `Foliar · ${formatShownNumber(grams / acres)} g/ac sent${sprays}`;
}

export function stageCard(doc: FieldDoc, season: number, stage: string): StageCard | null {
  if (!asStage(stage)) return null;
  const at = stage as LashStage;
  const crop = scopeCrop(doc, "field");
  const tables = new Map<string, SeasonRow[]>();
  const tableFor = (scopeId: string) => {
    const hit = tables.get(scopeId);
    if (hit) return hit;
    const next = seasonTable(doc, scopeId, season);
    tables.set(scopeId, next);
    return next;
  };
  const wines = activeVarietals(doc).filter((item) => scopeCrop(doc, item.id) === "wine");
  const built: CardRow[] = [];
  const collapsed: Nutrient[] = [];
  for (const nutrient of PLAN_NUTRIENTS) {
    const fieldRow = tableFor("field").find((row) => row.nutrient === nutrient)!;
    const rows = wines.length ? wines.map((item) => tableFor(item.id).find((row) => row.nutrient === nutrient)!) : [fieldRow];
    const need = combineNeed(rows);
    if (MICROS.includes(nutrient) && need !== "needed") {
      collapsed.push(nutrient);
      continue;
    }
    built.push(dressCard(cardRow(at, crop, nutrient, need, rows, fieldRow), fieldRow, at, crop));
  }
  if (collapsed.length) {
    built.push({
      key: "micros",
      nutrient: null,
      name: "Micros",
      priority: 6,
      memo: "nothing due",
      lead: "nothing due",
      accent: null,
      foliar: null,
      tip: null,
      source: null,
      micros: collapsed,
      own: false,
      strip: null,
    });
  }
  const order = new Map(PLAN_NUTRIENTS.map((nutrient, index) => [nutrient, index]));
  built.sort((a, b) => a.priority - b.priority || (order.get(a.nutrient ?? "Cu") ?? 99) - (order.get(b.nutrient ?? "Cu") ?? 99));
  const head = CARD_HEADER[at];
  const header = head && tagOk(head[1], crop) ? head[0]! : null;
  return { header, rows: built, focus: built.filter((row) => row.priority <= 2).length };
}

function tagOk(tag: string | undefined, crop: CropKind): boolean {
  if (tag !== "wine" && tag !== "table") return true;
  return crop === "mixed" || crop === tag;
}

function asStage(stage: string): LashStage | null {
  return (LASH_STAGES as readonly string[]).includes(stage) ? stage as LashStage : null;
}

function paceCue(nutrient: Nutrient, route: "soil" | "foliar", stage: LashStage, crop: CropKind): PaceCue | null {
  const cue = PACE[nutrient][route][stage];
  return cue && tagOk(cue[3], crop) ? cue : null;
}

function asTag(cue: PaceCue, route: "soil" | "foliar"): TimingTag {
  const tone: TimingTone = cue[0] === "early" || cue[0] === "late" || cue[0] === "off" ? cue[0] : "good";
  const word: TimingWord = tone === "good" ? (route === "foliar" ? "Spray now" : "Good time") : tone === "early" ? "Early" : tone === "late" ? "Late" : "Leaves off";
  return { tone, word, trail: cue[1] ?? "", source: cue[2] ?? "" };
}

function combineNeed(rows: readonly SeasonRow[]): StageNeed {
  const needs = rows.map(needOf);
  if (needs.some((item) => item === "needed")) return "needed";
  if (needs.every((item) => item === null)) return null;
  return "skip";
}

function resultLine(row: SeasonRow): string {
  if (row.nHold) {
    if (row.nHold.recordId) return "Vigor says vigorous · soil N held";
    return `Vigor says vigorous on ${row.nHold.names.join(", ")} · soil N held there`;
  }
  const need = needOf(row);
  if (need === null) return row.plan.basis || row.additionNote || "";
  if (need === "skip") return "Skip";
  const rate = row.plan.lbPerAc;
  if (!(rate != null && rate > 0) && row.plan.level === "Low") {
    return row.plan.from === "soil" ? "Needed · Soil says Low" : "Needed · Petiole says Low";
  }
  return row.plan.basis || row.additionNote || "";
}

function phraseOf(rows: readonly SeasonRow[], pick: (row: SeasonRow) => string): string {
  const phrases = [...new Set(rows.map(pick).map((item) => item.trim()).filter(Boolean))];
  if (phrases.length === 0) return "";
  if (phrases.length === 1) return phrases[0]!;
  return "Mixed";
}

function scopeNutrientRows(doc: FieldDoc, scope: string | readonly string[], season: number, nutrient: Nutrient): SeasonRow[] {
  return scopeIdsForNeed(doc, scope).map((id) => seasonTable(doc, id, season).find((row) => row.nutrient === nutrient)!);
}

function scopeIdsForNeed(doc: FieldDoc, scope: string | readonly string[]): string[] {
  if (typeof scope === "string") {
    if (scope !== "field") return [scope];
    const wines = activeVarietals(doc).filter((item) => scopeCrop(doc, item.id) === "wine").map((item) => item.id);
    return wines.length ? wines : ["field"];
  }
  const wines = scope.filter((id) => scopeCrop(doc, id) === "wine");
  if (wines.length) return [...wines];
  return scope.length ? [...scope] : ["field"];
}

function cropForScope(doc: FieldDoc, scope: string | readonly string[]): CropKind {
  if (typeof scope === "string") return scopeCrop(doc, scope);
  const kinds = new Set(scope.map((id) => scopeCrop(doc, id)));
  if (kinds.size > 1) return "mixed";
  return [...kinds][0] ?? "wine";
}

function tipNow(stage: LashStage, nutrient: Nutrient, crop: CropKind): string | null {
  const tip = CARD_TIPS[stage]?.[nutrient];
  if (!tip || !tagOk(tip[1], crop)) return null;
  return tip[0] ?? null;
}

function nextCueStage(nutrient: Nutrient, stage: LashStage, crop: CropKind, rows: readonly SeasonRow[]): LashStage | null {
  const start = LASH_STAGES.indexOf(stage);
  for (let step = 1; step < LASH_STAGES.length; step += 1) {
    const name = LASH_STAGES[(start + step) % LASH_STAGES.length]!;
    const soil = PACE[nutrient].soil[name];
    if (soil && soil[0] === "good" && tagOk(soil[3], crop)) return name;
    if (rows.some((row) => foliarCall(row, nutrient, name, crop))) {
      const foliar = PACE[nutrient].foliar[name];
      if (foliar && foliar[0] === "good") return name;
    }
  }
  return null;
}

function memoFrom(tag: TimingTag): Pick<CardRow, "lead" | "accent" | "memo" | "source"> {
  if (tag.word === "Good time" || tag.word === "Spray now") {
    return {
      lead: "Needed",
      accent: tag.word === "Spray now" ? "spray" : "good",
      memo: tag.trail ? `Needed · ${tag.word} · ${tag.trail}` : `Needed · ${tag.word}`,
      source: tag.source || null,
    };
  }
  return {
    lead: tag.word,
    accent: null,
    memo: tag.trail ? `${tag.word} · ${tag.trail}` : tag.word,
    source: tag.source || null,
  };
}

function cardRow(stage: LashStage, crop: CropKind, nutrient: Nutrient, need: StageNeed, rows: SeasonRow[], fieldRow: SeasonRow): CardRow {
  const tip = tipNow(stage, nutrient, crop);
  const soilCue = paceCue(nutrient, "soil", stage, crop);
  const foliarCue = paceCue(nutrient, "foliar", stage, crop);
  const soilTag = need === "needed" && soilCue ? asTag(soilCue, "soil") : null;
  const foliarOn = need === "needed" && rows.some((row) => foliarCall(row, nutrient, stage, crop));
  const foliarTag = foliarOn && foliarCue ? asTag(foliarCue, "foliar") : null;
  const spray = foliarTag?.word === "Spray now" ? foliarTag : null;
  const base = { key: nutrient, nutrient, name: "", priority: 5, micros: [] as string[], own: false, tip, source: null as string | null, accent: null as CardRow["accent"], foliar: null as string | null, memo: "Skip", lead: "Skip", strip: null as StripModel | null };
  if (need === null) {
    const text = tip || fieldRow.plan.basis || fieldRow.additionNote || "";
    return { ...base, priority: tip ? 4 : 3, own: true, memo: text, lead: "", tip: null, source: null };
  }
  const attach = (tag: TimingTag | null) => (spray && tag?.word !== "Spray now" ? spray.trail : null);
  if (!SEASON_NUTRIENTS.has(nutrient)) {
    const tag = soilTag ?? foliarTag;
    if (need === "needed" && tag) {
      return { ...base, priority: tag.tone === "good" ? 2 : 1, ...memoFrom(tag), foliar: attach(tag), tip };
    }
    if (need === "needed") {
      const next = nextCueStage(nutrient, stage, crop, rows);
      return { ...base, priority: 3, lead: "Needed", memo: next ? `Needed · next ${next}` : "Needed", tip };
    }
    if (tip) return { ...base, priority: 4, memo: `Skip · ${tip}`, tip: null };
    return base;
  }
  if (need === "needed" && soilTag) {
    return { ...base, priority: soilTag.tone === "good" ? 2 : 1, ...memoFrom(soilTag), foliar: attach(soilTag), tip };
  }
  if (need === "needed" && foliarTag) {
    return { ...base, priority: foliarTag.tone === "good" ? 2 : 1, ...memoFrom(foliarTag), tip };
  }
  if (need === "needed") {
    const next = nextCueStage(nutrient, stage, crop, rows);
    return { ...base, priority: 3, lead: "Needed", memo: next ? `Needed · next ${next}` : "Needed", tip };
  }
  if (tip) return { ...base, priority: 4, memo: `Skip · ${tip}`, tip: null };
  return base;
}

export function eventRecorded(doc: FieldDoc, eventId: string): boolean {
  if (!eventId) return false;
  return doc.fertilizers.some((row) => row.eventId === eventId) || doc.sprays.some((row) => row.eventId === eventId);
}

const TO_GAL: Record<string, number> = { gal: 1, qt: 0.25, L: 0.2641720524, ml: 0.0002641720524, "fl oz": 1 / 128 };
const TO_LB: Record<string, number> = { lb: 1, kg: 2.2046226218, oz: 1 / 16, g: 1 / GRAMS_PER_LB };

export type PkBasis = "elemental" | "oxide" | "unknown";

export function productMassLb(form: "liquid" | "dry", unit: string, amount: number, densityLbPerGal: number | null): { lb: number | null; reason: string | null } {
  if (!(amount > 0)) return { lb: 0, reason: null };
  if (form === "dry") {
    const factor = TO_LB[unit];
    if (!factor) return { lb: null, reason: `No conversion for ${unit}.` };
    return { lb: amount * factor, reason: null };
  }
  const gallons = TO_GAL[unit];
  if (!gallons) return { lb: null, reason: `No conversion for ${unit}.` };
  if (densityLbPerGal == null || !(densityLbPerGal > 0)) {
    return { lb: null, reason: "Liquid mass needs the product density. Water is not assumed." };
  }
  return { lb: amount * gallons * densityLbPerGal, reason: null };
}

/** Elemental nutrient mass for one product quantity. Foliar results are grams. Soil results are pounds. */
export function nutrientEffect(input: {
  form: "liquid" | "dry";
  unit: string;
  amount: number;
  density: number | null;
  analysis: Partial<Record<Nutrient, number>>;
  pkBasis: PkBasis;
  route: "soil" | "foliar";
  /**
   * Metallic copper equivalent, when the label prints one.
   * It replaces analysis Cu. Copper hydroxide percent is not copper percent.
   */
  mceCu?: number | null;
}): { nutrients: NutrientVector; unresolved: string[] } {
  const mass = productMassLb(input.form, input.unit, input.amount, input.density);
  const unresolved: string[] = [];
  const nutrients: NutrientVector = {};
  if (mass.lb == null) {
    return { nutrients, unresolved: [mass.reason || "Nutrient mass is unavailable."] };
  }
  const mce = input.mceCu != null && input.mceCu > 0 && input.mceCu <= 100 ? input.mceCu : null;
  for (const nutrient of PLAN_NUTRIENTS) {
    const pct = input.analysis[nutrient] ?? 0;
    if (pct === 0) continue;
    if (!(pct > 0) || pct > 100) {
      return { nutrients: {}, unresolved: ["Analysis percents are 0 to 100. Nothing was recorded."] };
    }
  }
  for (const nutrient of PLAN_NUTRIENTS) {
    if (nutrient === "Cu" && mce != null) continue;
    const pct = input.analysis[nutrient] ?? 0;
    if (!(pct > 0)) continue;
    let elemental = mass.lb * (pct / 100);
    if (nutrient === "P" || nutrient === "K") {
      if (input.pkBasis === "unknown") {
        unresolved.push(`${nutrient} stays off the plan until the label basis is elemental or oxide.`);
        continue;
      }
      if (input.pkBasis === "oxide") elemental *= nutrient === "P" ? P2O5_TO_P : K2O_TO_K;
    }
    const stored = input.route === "foliar" ? elemental * GRAMS_PER_LB : elemental;
    if (stored > 0) nutrients[nutrient] = Math.round(stored * 1e6) / 1e6;
  }
  if (mce != null && mass.lb > 0) {
    const elemental = mass.lb * (mce / 100);
    const stored = input.route === "foliar" ? elemental * GRAMS_PER_LB : elemental;
    if (stored > 0) nutrients.Cu = Math.round(stored * 1e6) / 1e6;
  }
  return { nutrients, unresolved };
}

export function allocationFor(doc: FieldDoc, varietalIds: readonly string[]): { ok: true; shares?: NutrientShare[] } | { ok: false; reason: string } {
  if (varietalIds.length === 0) return { ok: true };
  const shares: NutrientShare[] = [];
  let total = 0;
  for (const id of varietalIds) {
    const acres = scopeSummary(doc, id).acres;
    if (!(acres > 0)) return { ok: false, reason: "A selected varietal has no mapped area, so its share cannot be recorded." };
    shares.push({ varietalId: id, share: acres, acres });
    total += acres;
  }
  return { ok: true, shares: shares.map((row) => ({ varietalId: row.varietalId, share: row.share / total, acres: row.share })) };
}

/** One id for the send writer and the Send screen. Existing stored ids are not rewritten. */
export function sendRecordId(eventId: string, productId: string, varietalId: string): string {
  const who = (varietalId || "field").slice(-14);
  return `${eventId.slice(0, 8)}-${(productId || "product").slice(0, 24)}-${who}`.slice(0, 48);
}

/** A whole-field send writes one log per varietal, each at the same lb/ac. */
function perVarietalSend(
  input: {
    eventId: string;
    doc: FieldDoc;
    route: "soil" | "foliar";
    date: string;
    lines: { id: string; productId: string; product: string; nutrients: NutrientVector; containers: number; reiHours: number; phiDays: number; quantity?: number }[];
    planSeason?: number;
    planStages?: Record<string, string>;
  },
  targets: readonly string[],
): { ok: true; fertilizers: FertilizerEntry[]; sprays: Spray[] } | { ok: false; reason: string } {
  const acres = targets.map((id) => scopeSummary(input.doc, id).acres);
  const sentAcresList = acres.map((n) => (n > 0 ? Math.round(n * 1e6) / 1e6 : 0));
  const total = acres.reduce((sum, n) => sum + n, 0);
  // A whole-field send spreads over the varietals' acres only. Every log gets the same lb/ac.
  const weights = acres.map((n) => (total > 0 ? n / total : 0));
  const splitAmount = (amount: number) => partsOf(amount, weights);
  const fertilizers: FertilizerEntry[] = [];
  const sprays: Spray[] = [];
  const exists = (id: string) =>
    input.doc.fertilizers.some((row) => row.id === id) || input.doc.sprays.some((row) => row.id === id);
  for (const line of input.lines) {
    if (!targets.some((vid) => !exists(sendRecordId(input.eventId, line.productId, vid)))) continue;
    const nLb = input.route === "soil" ? (line.nutrients.N ?? 0) : (line.nutrients.N ?? 0) / GRAMS_PER_LB;
    const rate = total > 0 ? nLb / total : 0;
    if (rate > 500) return { ok: false, reason: "lb N/acre must be from 0 to 500. Nothing was recorded." };
  }
  for (const line of input.lines) {
    const nLb = input.route === "soil" ? (line.nutrients.N ?? 0) : (line.nutrients.N ?? 0) / GRAMS_PER_LB;
    const rate = total > 0 ? nLb / total : 0;
    const lbNPerAcre = Math.round(rate * 100) / 100;
    const columns = targets.map(() => ({}) as NutrientVector);
    for (const key of Object.keys(line.nutrients) as Nutrient[]) {
      const split = splitAmount(line.nutrients[key] ?? 0);
      split.forEach((part, index) => {
        if (part > 0) columns[index]![key] = part;
      });
    }
    const containers = splitAmount(line.containers);
    const planSeason = typeof input.planSeason === "number" && Number.isInteger(input.planSeason) ? input.planSeason : undefined;
    const planStages = input.planStages && Object.keys(input.planStages).length ? input.planStages : undefined;
    targets.forEach((vid, index) => {
      const id = sendRecordId(input.eventId, line.productId, vid);
      if (exists(id)) return;
      const sentAcres = sentAcresList[index]! > 0 ? sentAcresList[index] : undefined;
      const nutrients = columns[index]!;
      if (input.route === "soil") {
        fertilizers.push({
          id,
          date: input.date,
          product: line.product.slice(0, 80),
          lbNPerAcre,
          varietalId: vid,
          note: "",
          nutrients,
          bottleId: line.productId,
          bottleName: line.product.slice(0, 80),
          containers: containers[index] ?? 0,
          ...(sentAcres != null ? { sentAcres } : {}),
          ...(planSeason != null ? { planSeason } : {}),
          ...(planStages ? { planStages } : {}),
          eventId: input.eventId,
        });
      } else {
        sprays.push({
          id,
          date: input.date,
          time: "06:00",
          product: line.product.slice(0, 80),
          target: "Recorded",
          phiDays: Math.max(0, Math.min(120, Math.round(line.phiDays))),
          reiHours: Math.max(0, Math.min(720, Math.round(line.reiHours))),
          varietalId: vid,
          note: "",
          nutrients,
          bottleId: line.productId,
          bottleName: line.product.slice(0, 80),
          containers: containers[index] ?? 0,
          ...(sentAcres != null ? { sentAcres } : {}),
          ...(planSeason != null ? { planSeason } : {}),
          ...(planStages ? { planStages } : {}),
          eventId: input.eventId,
        });
      }
    });
  }
  return { ok: true, fertilizers, sprays };
}

export function buildApplicationRecords(input: {
  eventId: string;
  doc: FieldDoc;
  route: "soil" | "foliar";
  date: string;
  varietalIds: readonly string[];
  lines: { id: string; productId: string; product: string; nutrients: NutrientVector; containers: number; reiHours: number; phiDays: number; quantity?: number }[];
  planSeason?: number;
  planStages?: Record<string, string>;
}): { ok: true; fertilizers: FertilizerEntry[]; sprays: Spray[] } | { ok: false; reason: string } {
  // A whole-field send writes one log per varietal, each at the same lb/ac.
  const wholeField = input.varietalIds.length === 0;
  const varietals = wholeField
    ? activeVarietals(input.doc).filter((item) => scopeSummary(input.doc, item.id).acres > 0).map((item) => item.id)
    : [];
  if (wholeField && varietals.length > 0) return perVarietalSend(input, varietals);
  const allocation = input.varietalIds.length === 0 ? { ok: true as const, shares: undefined } : allocationFor(input.doc, input.varietalIds);
  if (!allocation.ok) return allocation;
  const scopeVarietal = input.varietalIds.length === 1 ? input.varietalIds[0]! : "";
  const receiveAcres = input.varietalIds.length === 0
    ? scopeSummary(input.doc, "field").acres
    : input.varietalIds.reduce((sum, id) => sum + scopeSummary(input.doc, id).acres, 0);
  const fertilizers: FertilizerEntry[] = [];
  const sprays: Spray[] = [];
  for (const line of input.lines) {
    const id = sendRecordId(input.eventId, line.productId, scopeVarietal);
    if (input.doc.fertilizers.some((row) => row.id === id) || input.doc.sprays.some((row) => row.id === id)) continue;
    const nLb = input.route === "soil" ? (line.nutrients.N ?? 0) : (line.nutrients.N ?? 0) / GRAMS_PER_LB;
    const rate = receiveAcres > 0 ? nLb / receiveAcres : 0;
    if (rate > 500) return { ok: false, reason: "lb N/acre must be from 0 to 500. Nothing was recorded." };
  }
  for (const line of input.lines) {
    const id = sendRecordId(input.eventId, line.productId, scopeVarietal);
    if (input.doc.fertilizers.some((row) => row.id === id) || input.doc.sprays.some((row) => row.id === id)) continue;
    const shares = input.varietalIds.length === 0
      ? wholeFieldAllocations(input.doc, line.nutrients, line.quantity ?? line.containers)
      : allocation.shares;
    const nLb = input.route === "soil" ? (line.nutrients.N ?? 0) : (line.nutrients.N ?? 0) / GRAMS_PER_LB;
    const rate = receiveAcres > 0 ? nLb / receiveAcres : 0;
    const lbNPerAcre = Math.round(rate * 100) / 100;
    const storedShares = shares && shares.length > 0 ? shares : undefined;
    const sentAcres = receiveAcres > 0 ? Math.round(receiveAcres * 1e6) / 1e6 : undefined;
    const planSeason = typeof input.planSeason === "number" && Number.isInteger(input.planSeason) ? input.planSeason : undefined;
    const planStages = input.planStages && Object.keys(input.planStages).length ? input.planStages : undefined;
    if (input.route === "soil") {
      fertilizers.push({
        id,
        date: input.date,
        product: line.product.slice(0, 80),
        lbNPerAcre,
        varietalId: scopeVarietal,
        note: "",
        nutrients: line.nutrients,
        bottleId: line.productId,
        bottleName: line.product.slice(0, 80),
        containers: line.containers,
        ...(storedShares ? { allocations: storedShares } : {}),
        ...(sentAcres != null ? { sentAcres } : {}),
        ...(planSeason != null ? { planSeason } : {}),
        ...(planStages ? { planStages } : {}),
        eventId: input.eventId,
      });
    } else {
      sprays.push({
        id,
        date: input.date,
        time: "06:00",
        product: line.product.slice(0, 80),
        target: "Recorded",
        phiDays: Math.max(0, Math.min(120, Math.round(line.phiDays))),
        reiHours: Math.max(0, Math.min(720, Math.round(line.reiHours))),
        varietalId: scopeVarietal,
        note: "",
        nutrients: line.nutrients,
        bottleId: line.productId,
        bottleName: line.product.slice(0, 80),
        containers: line.containers,
        ...(storedShares ? { allocations: storedShares } : {}),
        ...(sentAcres != null ? { sentAcres } : {}),
        ...(planSeason != null ? { planSeason } : {}),
        ...(planStages ? { planStages } : {}),
        eventId: input.eventId,
      });
    }
  }
  return { ok: true, fertilizers, sprays };
}

/** FX-7: second one-time sweep for rows left by overlapping device runs. Same rule as FX-6. */
export const FX7_SWEEP_FLAG = "farm.outbox.conflicts.fx7";

/** Warnings for nutrients that would exceed remaining budget on a share. Names the nutrient. Does not block Send. */
export function collectOverWarnings(
  doc: FieldDoc,
  season: number,
  lines: readonly { effect: { nutrients: Partial<Record<Nutrient, number>> } }[],
  shares: readonly { varietalId: string; share: number; name: string }[],
): string[] {
  const overs = new Map<Nutrient, string[]>();
  for (const share of shares) {
    if (!share.varietalId) continue;
    const table = seasonTable(doc, share.varietalId, season);
    for (const nutrient of PLAN_NUTRIENTS) {
      let add = 0;
      for (const line of lines) {
        add += (line.effect.nutrients[nutrient] ?? 0) * share.share;
      }
      if (!(add > 1e-9)) continue;
      const row = table.find((item) => item.nutrient === nutrient);
      if ((row?.leftLb ?? 0) - add < -1e-6) {
        const list = overs.get(nutrient) ?? [];
        if (!list.includes(share.name)) list.push(share.name);
        overs.set(nutrient, list);
      }
    }
  }
  const warnings: string[] = [];
  for (const [nutrient, names] of overs) {
    if (names.length === 0) continue;
    const display = ELEMENT_NAME[nutrient] || nutrient;
    const where = names.length > 1 ? `on ${names.join(" and ")}` : `on ${names[0]}`;
    warnings.push(`${display} is Over ${where}`);
  }
  return warnings;
}

