import { explicitCropId } from "./crop-class.ts";
import { readPlanSeason, seasonOf } from "./budget.ts";
import { normalizeNutrientTags } from "./flag-walk.ts";
import { readAgeHistory, readAgeStamp, readBabyPlan, readBlockStage, readGrowthMap, readTurnedLive, yearPlantedInRange } from "./baby-block.ts";
import { cellAcres, cellIndex, inField, isPlanted, planAcres } from "./math.ts";
import {
  MAP_COLORS,
  PESTS,
  PHENO_KINDS,
  type BerryColor,
  type FertilizerEntry,
  type FieldDoc,
  type NutrientShare,
  type HarvestRecord,
  type KcKey,
  type LaborCategory,
  type PhenoEntry,
  type PhenoKind,
  type RipenessSample,
  type RipenessTargets,
  type ScoutLog,
  type SeasonStage,
  type ShadeReading,
  type SoilEntry,
  type TrellisKind,
  type Varietal,
  type VarietalStage,
  type VigorRecord,
  type WineStyle,
} from "./types.ts";
import { cleanBottleMeta, cleanNutrientVector, NUTRIENT_KEYS } from "./types.ts";
import { isDateOnly, isMonthDay, isTimeHM } from "./units.ts";
import { addDays, daySpan, vinesOnVarietal } from "./water.ts";
import { dailyGdd } from "./weather.ts";

const KC_KEYS: KcKey[] = ["dormant", "bud", "shoot", "bloom", "veraison", "ripening", "post"];

/** Jones et al. cumulative GDD, base 50°F: bud break 49, bloom 457, veraison 1,279. */
export const JONES_BUD = 49;
export const JONES_BLOOM = 457;
export const JONES_VERAISON = 1279;

export const STAGE_ORDER = [
  "dormant",
  "bud",
  "shoot",
  "bloom",
  "set",
  "veraison",
  "ripening",
  "harvest",
  "post",
  "leaf",
] as const;

export type GrowthStage = (typeof STAGE_ORDER)[number];
export type StageSource = "log" | "gdd" | "month";

export const STAGE_LABEL: Record<GrowthStage, string> = {
  dormant: "Dormant",
  bud: "Bud swell/Bud break",
  shoot: "Shoot growth",
  bloom: "Bloom",
  set: "Fruit set",
  veraison: "Veraison",
  ripening: "Ripening",
  harvest: "Harvest",
  post: "Post-harvest",
  leaf: "Leaf fall",
};

export const PHENO_LABEL: Record<PhenoKind, string> = {
  budbreak: "Bud break",
  bloom: "Bloom",
  set: "Fruit set",
  veraison: "Veraison",
  harvest: "Harvest",
};

export const SCALE_LINES = [
  "0 — none",
  "1 — trace, a few spots and hard to find",
  "2 — light, easy to find, little effect on the crop",
  "3 — moderate, many leaves or clusters",
  "4 — severe, most of the canopy or the crop",
] as const;

const MONTH_STAGE: GrowthStage[] = [
  "dormant",
  "dormant",
  "dormant",
  "bud",
  "shoot",
  "bloom",
  "set",
  "veraison",
  "ripening",
  "harvest",
  "post",
  "leaf",
  "dormant",
];

export function defaultTargets(berry: BerryColor, style: WineStyle): RipenessTargets {
  if (style === "sparkling") return { brixLo: 17, brixHi: 19, phLo: null, phHi: null, taLo: 8, taHi: 10 };
  if (berry === "white") return { brixLo: 20, brixHi: 23, phLo: 3.1, phHi: 3.4, taLo: 7, taHi: 9 };
  return { brixLo: 23, brixHi: 26, phLo: 3.4, phHi: 3.6, taLo: 6, taHi: 8 };
}

export function freshVarietal(input: {
  id: string;
  name: string;
  color: string;
  berry?: BerryColor;
  use?: "wine" | "table";
  style?: WineStyle;
}): Varietal {
  const berry: BerryColor = input.berry === "white" ? "white" : "red";
  const style: WineStyle = input.style === "sparkling" ? "sparkling" : "still";
  return {
    id: input.id,
    name: input.name.trim(),
    color: mapColor(input.color),
    berry,
    use: input.use === "table" ? "table" : "wine",
    style,
    clone: "",
    rootstock: "",
    yearPlanted: null,
    trellis: "",
    notes: "",
    deletedAt: null,
    targets: defaultTargets(berry, style),
    kc: {},
    harvestFrom: "",
    harvestTo: "",
    harvestComplete: false,
  };
}

function mapColor(color: string): string {
  return (MAP_COLORS as readonly string[]).includes(color) ? color : MAP_COLORS[0];
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function optBand(value: unknown, lo: number, hi: number): number | null {
  const n = num(value);
  if (n == null || n < lo || n > hi) return null;
  return n;
}

export function normalizeVarietal(raw: Partial<Varietal> | null | undefined): Varietal | null {
  if (!raw || typeof raw.id !== "string" || !raw.id) return null;
  const berry: BerryColor = raw.berry === "white" ? "white" : "red";
  const style: WineStyle = raw.style === "sparkling" ? "sparkling" : "still";
  const use = raw.use === "table" ? "table" : "wine";
  const targets = readTargets(raw.targets, berry, style);
  const kc: Partial<Record<KcKey, number>> = {};
  if (raw.kc && typeof raw.kc === "object") {
    for (const key of KC_KEYS) {
      const value = raw.kc[key];
      if (typeof value === "number" && value >= 0 && value <= 1.5) kc[key] = value;
    }
  }
  const from = typeof raw.harvestFrom === "string" && isMonthDay(raw.harvestFrom) ? raw.harvestFrom : "";
  const to = typeof raw.harvestTo === "string" && isMonthDay(raw.harvestTo) ? raw.harvestTo : "";
  const year = num(raw.yearPlanted);
  const plantedCap = seasonOf(new Date().toISOString().slice(0, 10), null);
  const emitters = num(raw.emitters);
  const gph = num(raw.gph);
  const trellisKind = readTrellisKind(raw.trellisKind);
  const shadeReadings = readShade(raw.shadeReadings);
  const waterSharePct = readWaterShare(raw.waterSharePct);
  const ageClass = readAgeStamp(raw.ageClass);
  const ageClassHistory = readAgeHistory(raw.ageClassHistory);
  const babyPlan = readBabyPlan(raw.babyPlan);
  const growthCheck = readGrowthMap(raw.growthCheck);
  const blockStage = readBlockStage(raw.blockStage);
  const turnedLive = readTurnedLive(raw.turnedLive);
  const yieldMap = cleanYieldMap(raw.lastYield);
  return {
    id: raw.id.slice(0, 80),
    name: typeof raw.name === "string" ? raw.name.trim().slice(0, 40) : "",
    color: mapColor(typeof raw.color === "string" ? raw.color : ""),
    berry,
    use,
    style,
    clone: text(raw.clone, 40),
    rootstock: text(raw.rootstock, 40),
    yearPlanted: year != null && yearPlantedInRange(year, plantedCap) ? year : null,
    trellis: text(raw.trellis, 40),
    notes: text(raw.notes, 500),
    deletedAt: typeof raw.deletedAt === "string" ? raw.deletedAt : null,
    targets,
    kc,
    harvestFrom: from && to ? from : "",
    harvestTo: from && to ? to : "",
    harvestComplete: raw.harvestComplete === true,
    ...(explicitCropId(raw.cropId) ? { cropId: explicitCropId(raw.cropId) } : {}),
    ...readStage(raw.stage),
    ...(emitters != null && Number.isInteger(emitters) && emitters >= 0 && emitters <= 20 ? { emitters } : {}),
    ...(gph != null && gph >= 0 && gph <= 20 ? { gph: Math.round(gph * 100) / 100 } : {}),
    ...(trellisKind ? { trellisKind } : {}),
    ...(shadeReadings ? { shadeReadings } : {}),
    ...(waterSharePct != null ? { waterSharePct } : {}),
    ...(ageClass ? { ageClass } : {}),
    ...(ageClassHistory ? { ageClassHistory } : {}),
    ...(babyPlan ? { babyPlan } : {}),
    ...(growthCheck ? { growthCheck } : {}),
    ...(blockStage ? { blockStage } : {}),
    ...(turnedLive ? { turnedLive } : {}),
    ...(yieldMap ? { lastYield: yieldMap } : {}),
  };
}

const TRELLIS_KINDS: readonly TrellisKind[] = ["vsp", "sprawl", "quad", "lyre", "other"];

/** Keep a per-season tons map. Junk keys drop. Zero is a real yield. A missing stamp is kept and is older than any dated row. */
export function cleanYieldMap(value: unknown): Record<string, { tons: number; savedAt: string }> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: Record<string, { tons: number; savedAt: string }> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (!/^\d{4}$/.test(key)) continue;
    const year = Number(key);
    if (year < 1900 || year > 2200) continue;
    let tons: unknown;
    let savedAt = "";
    if (typeof item === "number") tons = item;
    else if (item && typeof item === "object") {
      tons = (item as { tons?: unknown }).tons;
      const stamp = (item as { savedAt?: unknown }).savedAt;
      if (typeof stamp === "string") savedAt = stamp.trim().slice(0, 40);
    } else continue;
    if (typeof tons !== "number" || !Number.isFinite(tons) || tons < 0) continue;
    out[key] = { tons: Math.round(tons * 100) / 100, savedAt };
  }
  return Object.keys(out).length ? out : undefined;
}

function readTrellisKind(value: unknown): TrellisKind | undefined {
  return typeof value === "string" && (TRELLIS_KINDS as readonly string[]).includes(value) ? (value as TrellisKind) : undefined;
}

function readShade(value: unknown): ShadeReading[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: ShadeReading[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const date = typeof (item as { date?: unknown }).date === "string" ? (item as { date: string }).date.slice(0, 10) : "";
    const pct = (item as { pct?: unknown }).pct;
    if (!isDateOnly(date) || typeof pct !== "number" || !Number.isInteger(pct) || pct < 0 || pct > 100) continue;
    out.push({ date, pct });
  }
  if (!out.length) return undefined;
  out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return out;
}

/** 100 is the default, so it is stored as absent. */
function readWaterShare(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 10 || value > 99) return undefined;
  return value;
}

/** Shape only. Rail names are checked against the crop pack in ops.ts. */
function readStage(raw: VarietalStage | undefined): { stage?: VarietalStage } {
  if (!raw || typeof raw !== "object") return {};
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const season = num(raw.season);
  const setAt = typeof raw.setAt === "string" ? raw.setAt.slice(0, 40) : "";
  if (!name || name.length > 40 || season == null || !Number.isInteger(season) || season < 1900 || season > 2200 || !setAt) return {};
  const display = typeof raw.display === "string" && raw.display.length > 0 && raw.display.length <= 40 ? raw.display : undefined;
  return { stage: { name, season, setAt, setBy: raw.setBy === "migration" ? "migration" : "user", ...(display ? { display } : {}) } };
}

function readTargets(raw: RipenessTargets | undefined, berry: BerryColor, style: WineStyle): RipenessTargets {
  const base = defaultTargets(berry, style);
  if (!raw) return base;
  const brixLo = num(raw.brixLo);
  const brixHi = num(raw.brixHi);
  if (brixLo == null || brixHi == null || brixLo < 0 || brixHi > 40 || brixLo > brixHi) return base;
  let phLo = optBand(raw.phLo, 2, 5);
  let phHi = optBand(raw.phHi, 2, 5);
  if (phLo != null && phHi != null && phLo > phHi) {
    phLo = null;
    phHi = null;
  }
  let taLo = optBand(raw.taLo, 0, 30);
  let taHi = optBand(raw.taHi, 0, 30);
  if (taLo != null && taHi != null && taLo > taHi) {
    taLo = null;
    taHi = null;
  }
  return { brixLo, brixHi, phLo, phHi, taLo, taHi };
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function varietalIssues(varietal: Varietal, others: readonly Varietal[]): string | null {
  const name = varietal.name.trim();
  if (!name || name.length > 40) return "Varietal name must be 1 to 40 characters.";
  const key = name.toLowerCase();
  if (others.some((item) => !item.deletedAt && item.id !== varietal.id && item.name.trim().toLowerCase() === key)) {
    return "A varietal already uses that name.";
  }
  if (!(MAP_COLORS as readonly string[]).includes(varietal.color)) return "Pick one of the map colors.";
  if (varietal.berry !== "red" && varietal.berry !== "white") return "Color is red or white.";
  if (varietal.use !== "wine" && varietal.use !== "table") return "Use is not recognized.";
  if (varietal.style !== "still" && varietal.style !== "sparkling") return "Style is still or sparkling.";
  const band = varietal.targets;
  if (band.brixLo < 0 || band.brixHi > 40 || band.brixLo > band.brixHi) return "Brix targets sit between 0 and 40, low then high.";
  if (band.phLo != null && band.phHi != null && band.phLo > band.phHi) return "pH targets need the low before the high.";
  if (band.taLo != null && band.taHi != null && band.taLo > band.taHi) return "TA targets need the low before the high.";
  if ((varietal.harvestFrom === "") !== (varietal.harvestTo === "")) return "Set both ends of the harvest window, or leave both empty.";
  if (varietal.harvestFrom && !isMonthDay(varietal.harvestFrom)) return "Harvest window needs a real month and day.";
  if (varietal.harvestTo && !isMonthDay(varietal.harvestTo)) return "Harvest window needs a real month and day.";
  const plantedCap = seasonOf(new Date().toISOString().slice(0, 10), null);
  if (varietal.yearPlanted != null && !yearPlantedInRange(varietal.yearPlanted, plantedCap)) {
    return `Year planted is a year from 1900 to ${plantedCap}, or blank.`;
  }
  for (const keyName of KC_KEYS) {
    const value = varietal.kc[keyName];
    if (value == null) continue;
    if (value < 0 || value > 1.5) return "A Kc override must be from 0 to 1.5.";
  }
  if (varietal.notes.length > 500) return "Keep varietal notes under 500 characters.";
  if (varietal.emitters != null && (!Number.isInteger(varietal.emitters) || varietal.emitters < 0 || varietal.emitters > 20)) {
    return "Drippers per vine are a whole number from 0 to 20.";
  }
  if (varietal.gph != null && (varietal.gph < 0 || varietal.gph > 20)) return "Dripper flow is from 0 to 20 gallons per hour.";
  return null;
}

export type DayTemp = { date: string; tmaxF: number | null; tminF: number | null };

export type StageRead = {
  stage: GrowthStage;
  source: StageSource;
  label: string;
  detail: string;
};

const PHENO_RANK: Record<PhenoKind, number> = { budbreak: 1, bloom: 2, set: 3, veraison: 4, harvest: 5 };
const LOG_FLOOR: Record<PhenoKind, GrowthStage> = {
  budbreak: "bud",
  bloom: "bloom",
  set: "set",
  veraison: "veraison",
  harvest: "harvest",
};

function gddSince(days: readonly DayTemp[], start: string, end: string, modified: boolean): number | null {
  if (!isDateOnly(start) || !isDateOnly(end) || start > end) return null;
  let total = 0;
  let any = false;
  for (const day of days) {
    if (day.date < start || day.date > end) continue;
    if (day.tmaxF == null || day.tminF == null) continue;
    total += dailyGdd(day.tmaxF, day.tminF, modified);
    any = true;
  }
  return any ? total : null;
}

function monthStage(today: string): StageRead {
  const month = Number(today.slice(5, 7));
  const stage = MONTH_STAGE[month] ?? "dormant";
  return {
    stage,
    source: "month",
    label: STAGE_LABEL[stage],
    detail: "Month table. No phenology log this year and no degree days. This is not your harvest window.",
  };
}

function gddGuide(total: number): StageRead {
  let stage: GrowthStage = "ripening";
  if (total < JONES_BUD) stage = "dormant";
  else if (total < 200) stage = "bud";
  else if (total < JONES_BLOOM) stage = "shoot";
  else if (total < 700) stage = "bloom";
  else if (total < JONES_VERAISON) stage = "set";
  else if (total < 1600) stage = "veraison";
  return {
    stage,
    source: "gdd",
    label: STAGE_LABEL[stage],
    detail: `GDD guide, ${Math.round(total).toLocaleString("en-US")} so far. Jones anchors are bud break ${JONES_BUD}, bloom ${JONES_BLOOM}, veraison ${JONES_VERAISON.toLocaleString("en-US")}. Splits between those anchors are a guide, not a variety model.`,
  };
}

function windowOpen(from: string, to: string, today: string): boolean {
  if (!isMonthDay(from) || !isMonthDay(to) || !isDateOnly(today)) return false;
  const md = today.slice(5);
  if (from <= to) return md >= from && md <= to;
  return md >= from || md <= to;
}

function windowEnded(from: string, to: string, today: string): boolean {
  if (!isMonthDay(from) || !isMonthDay(to) || !isDateOnly(today)) return false;
  if (windowOpen(from, to, today)) return false;
  const md = today.slice(5);
  if (from <= to) return md > to;
  return md > to && md < from;
}

/**
 * Latest logged event this calendar year wins.
 * A pick, by itself, does not move the vine to post-harvest.
 * Post-harvest needs the harvest-complete flag, or a pick after the window has ended.
 * GDD only moves through stages that are not their own log (shoot after bud break, ripening after veraison).
 * A month table is used only when this year has no log and no degree days.
 */
export function growthStage(input: {
  logs: readonly PhenoEntry[];
  varietalId: string;
  today: string;
  days: readonly DayTemp[];
  modified: boolean;
  gddTotal: number | null;
  harvestFrom?: string;
  harvestTo?: string;
  harvestComplete?: boolean;
  picks?: readonly { date: string }[];
}): StageRead {
  const year = input.today.slice(0, 4);
  const from = input.harvestFrom ?? "";
  const to = input.harvestTo ?? "";
  const picks = (input.picks ?? []).filter((pick) => pick.date <= input.today && pick.date.slice(0, 4) === year);
  const done = input.harvestComplete === true || (windowEnded(from, to, input.today) && picks.length > 0);
  if (done) {
    const month = Number(input.today.slice(5, 7));
    if (month >= 11) {
      return {
        stage: "leaf",
        source: "month",
        label: STAGE_LABEL.leaf,
        detail: "Harvest is complete. Leaf fall is the month table after that, not a harvest window.",
      };
    }
    return {
      stage: "post",
      source: input.harvestComplete ? "log" : "month",
      label: STAGE_LABEL.post,
      detail: input.harvestComplete
        ? "Harvest complete is set for this varietal."
        : "The harvest window has ended and a pick is logged.",
    };
  }
  if (windowOpen(from, to, input.today)) {
    return {
      stage: "harvest",
      source: "log",
      label: STAGE_LABEL.harvest,
      detail: "Inside the harvest window. One pick does not finish the season.",
    };
  }
  const logs = input.logs
    .filter((entry) => entry.varietalId === input.varietalId && entry.date <= input.today && entry.date.slice(0, 4) === year)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : PHENO_RANK[b.kind] - PHENO_RANK[a.kind]));
  const latest = logs[0];
  if (!latest) {
    if (input.gddTotal == null) return monthStage(input.today);
    return gddGuide(input.gddTotal);
  }
  const floor = LOG_FLOOR[latest.kind];
  const since = gddSince(input.days, latest.date, input.today, input.modified);
  if (latest.kind === "budbreak" && latest.date < input.today && since != null && since > 0) {
    return {
      stage: "shoot",
      source: "gdd",
      label: STAGE_LABEL.shoot,
      detail: `Logged bud break ${latest.date}. ${Math.round(since)} GDD since then, so the guide is shoot growth until bloom is logged.`,
    };
  }
  if (latest.kind === "veraison" && latest.date < input.today && since != null && since > 0) {
    return {
      stage: "ripening",
      source: "gdd",
      label: STAGE_LABEL.ripening,
      detail: `Logged veraison ${latest.date}. ${Math.round(since)} GDD since then, so the guide is ripening until the harvest window.`,
    };
  }
  if (latest.kind === "harvest") {
    return {
      stage: "harvest",
      source: "log",
      label: STAGE_LABEL.harvest,
      detail: `Logged harvest ${latest.date}. The season stays on harvest until harvest complete is set or the window ends.`,
    };
  }
  return {
    stage: floor,
    source: "log",
    label: STAGE_LABEL[floor],
    detail: `From the log · ${PHENO_LABEL[latest.kind]} ${latest.date}.`,
  };
}

export function brixOf(tenths: number): number {
  return tenths / 10;
}

/** A sample that can be shown or averaged as Brix. Null Brix is skipped, never treated as 0. */
export function hasBrix(sample: RipenessSample): sample is RipenessSample & { brixTenths: number } {
  return typeof sample.brixTenths === "number" && Number.isInteger(sample.brixTenths);
}

export function tenthsFromBrix(value: number): number | null {
  if (!Number.isFinite(value) || value < 0 || value > 40) return null;
  const tenths = Math.round(value * 10);
  if (tenths < 0 || tenths > 400) return null;
  return tenths;
}

/** 10–30 when every point sits in that band. Otherwise min−1 through max+1, clamped to 0–40. */
export function brixAxis(values: readonly number[]): { lo: number; hi: number } {
  if (values.length === 0) return { lo: 10, hi: 30 };
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min >= 10 && max <= 30) return { lo: 10, hi: 30 };
  const lo = Math.max(0, Math.floor((min - 1) * 10) / 10);
  const hi = Math.min(40, Math.ceil((max + 1) * 10) / 10);
  return hi > lo ? { lo, hi } : { lo: 10, hi: 30 };
}

export type BrixAverage = {
  brix: number;
  from: string;
  to: string;
  vines: number;
};

/** Latest reading per varietal inside the 14 days ending on the newest sample. Weighted by planted vines. */
export function fieldBrixAverage(doc: FieldDoc, today: string): BrixAverage | null {
  const eligible = doc.ripeness.filter((sample) => sample.varietalId && sample.date <= today).filter(hasBrix);
  if (eligible.length === 0) return null;
  const end = eligible.reduce((max, sample) => (sample.date > max ? sample.date : max), eligible[0].date);
  const start = addDays(end, -13);
  const inWindow = eligible.filter((sample) => sample.date >= start && sample.date <= end);
  const latest = new Map<string, RipenessSample & { brixTenths: number }>();
  for (const sample of inWindow) {
    const prev = latest.get(sample.varietalId);
    if (!prev || sample.date > prev.date) latest.set(sample.varietalId, sample);
  }
  let weighted = 0;
  let vines = 0;
  let from = end;
  let to = start;
  for (const sample of latest.values()) {
    const planted = vinesOnVarietal(doc, sample.varietalId).planted;
    if (planted <= 0) continue;
    weighted += planted * brixOf(sample.brixTenths);
    vines += planted;
    if (sample.date < from) from = sample.date;
    if (sample.date > to) to = sample.date;
  }
  if (vines <= 0) return null;
  return { brix: weighted / vines, from, to, vines };
}

export type TargetProjection =
  | { kind: "need" }
  | { kind: "in" }
  | { kind: "past" }
  | { kind: "flat"; rate: number }
  | { kind: "days"; days: number; rate: number };

/** Linear trend over this varietal's samples in the last 45 days. Target is the low end of the band. */
export function daysToTarget(samples: readonly RipenessSample[], varietalId: string, targetLo: number, targetHi: number, today: string): TargetProjection {
  const start = addDays(today, -45);
  const rows = samples
    .filter((sample) => sample.varietalId === varietalId && sample.date >= start && sample.date <= today)
    .filter(hasBrix)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  if (rows.length === 0) return { kind: "need" };
  const latest = brixOf(rows[rows.length - 1].brixTenths);
  if (latest >= targetLo && latest <= targetHi) return { kind: "in" };
  if (latest > targetHi) return { kind: "past" };
  if (rows.length < 2) return { kind: "need" };
  const first = rows[0].date;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const row of rows) {
    const x = daySpan(first, row.date);
    const y = brixOf(row.brixTenths);
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const n = rows.length;
  const denom = n * sxx - sx * sx;
  if (denom === 0) return { kind: "flat", rate: 0 };
  const rate = (n * sxy - sx * sy) / denom;
  if (rate <= 0) return { kind: "flat", rate };
  const days = Math.round((targetLo - latest) / rate);
  if (days > 120) return { kind: "days", days: 120, rate };
  return { kind: "days", days: Math.max(0, days), rate };
}

export function plantedSnapshot(doc: FieldDoc, varietalId: string): { acres: number; vines: number } {
  const vines = varietalId ? vinesOnVarietal(doc, varietalId).planted : plantedInField(doc);
  if (!varietalId) return { acres: planAcres(doc), vines };
  return { acres: vines * cellAcres(doc.vineFt, doc.rowFt), vines };
}

function plantedInField(doc: FieldDoc): number {
  let vines = 0;
  for (let r = 1; r <= doc.rows; r += 1) {
    const edge = doc.edges[r - 1];
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      if (!edge || !inField(edge, v)) continue;
      if (isPlanted(doc.states[cellIndex(doc.vinesPerRow, r, v)] ?? "vacant")) vines += 1;
    }
  }
  return vines;
}

export function harvestRates(record: Pick<HarvestRecord, "tons" | "plantedAcres" | "plantedVines">): { tonsPerAcre: number | null; lbPerVine: number | null } {
  const tonsPerAcre = record.plantedAcres > 0 ? record.tons / record.plantedAcres : null;
  const lbPerVine = record.plantedVines > 0 ? (record.tons * 2000) / record.plantedVines : null;
  return { tonsPerAcre, lbPerVine };
}

export function phenoIssues(doc: FieldDoc, entry: PhenoEntry): string | null {
  if (!entry?.id || entry.id.length > 80) return "That phenology note is missing an id.";
  if (!PHENO_KINDS.includes(entry.kind)) return "Pick bud break, bloom, set, veraison, or harvest.";
  if (!isDateOnly(entry.date)) return "Pick a real date.";
  if ((entry.note ?? "").length > 200) return "Keep the note under 200 characters.";
  if (!doc.varietals.some((item) => item.id === entry.varietalId && !item.deletedAt)) return "Phenology needs a varietal.";
  return null;
}

export function sampleIssues(doc: FieldDoc, sample: RipenessSample): string | null {
  if (!sample?.id || sample.id.length > 80) return "That sample is missing an id.";
  if (!isDateOnly(sample.date)) return "Pick a real date.";
  const harvest = (sample.method ?? "").trim() === "harvest";
  if (sample.brixTenths == null) {
    if (!harvest) return "Brix is 0 to 40, stored to a tenth.";
  } else if (!Number.isInteger(sample.brixTenths) || sample.brixTenths < 0 || sample.brixTenths > 400) {
    return "Brix is 0 to 40, stored to a tenth.";
  }
  if (sample.ph != null && (sample.ph < 2 || sample.ph > 5)) return "pH must be from 2 to 5.";
  if (sample.ta != null && (sample.ta < 0 || sample.ta > 30)) return "TA must be from 0 to 30 g/L.";
  if (sample.berries != null && (!Number.isInteger(sample.berries) || sample.berries < 1 || sample.berries > 1000)) {
    return "Berry count is a whole number from 1 to 1,000, or blank.";
  }
  if ((sample.method ?? "").trim().length > 40) return "Keep the sample method under 40 characters.";
  if (sample.varietalId && !doc.varietals.some((item) => item.id === sample.varietalId && !item.deletedAt)) {
    return "That varietal is not on the field.";
  }
  return null;
}

export function harvestIssues(doc: FieldDoc, record: HarvestRecord): string | null {
  if (!record?.id || record.id.length > 80) return "That harvest record is missing an id.";
  if (!isDateOnly(record.date)) return "Pick a real date.";
  if (!Number.isFinite(record.tons) || record.tons <= 0 || record.tons > 10000) return "Tons must be above 0 and at most 10,000.";
  if (!Number.isFinite(record.plantedAcres) || record.plantedAcres < 0) return "Planted acres are missing.";
  if (!Number.isInteger(record.plantedVines) || record.plantedVines < 0) return "Planted vine count is missing.";
  if ((record.note ?? "").length > 500) return "Keep the note under 500 characters.";
  if (record.brixTenths != null && (!Number.isInteger(record.brixTenths) || record.brixTenths < 0 || record.brixTenths > 400)) {
    return "Brix is 0 to 40, stored to a tenth.";
  }
  if (record.varietalId && !doc.varietals.some((item) => item.id === record.varietalId && !item.deletedAt)) {
    return "That varietal is not on the field.";
  }
  return null;
}

const PEST_IDS = new Set<string>(PESTS.map((item) => item[0]));

export function scoutIssues(doc: FieldDoc, log: ScoutLog): string | null {
  if (!log?.id || log.id.length > 80) return "That log is missing an id.";
  if (!["watch", "disease", "frost", "replant", "event"].includes(log.kind)) return "Pick a log type.";
  if (!isDateOnly(log.date)) return "Pick a real date.";
  if ((log.note ?? "").length > 500) return "Keep the note under 500 characters.";
  if (log.scope === "varietal" && !doc.varietals.some((item) => item.id === log.varietalId && !item.deletedAt)) return "Pick a varietal.";
  if (log.scope === "valve" && !doc.valves.some((item) => item.id === log.valveId && !item.deletedAt)) return "Pick a valve.";
  if (log.scope === "vines") {
    if (!Array.isArray(log.cells) || log.cells.length === 0) return "Mark or box vines before attaching the log.";
    if (log.cells.length > 2000) return "Attach a smaller set of vines.";
    const seen = new Set<string>();
    for (const cell of log.cells) {
      if (!Number.isInteger(cell.r) || !Number.isInteger(cell.v) || cell.r < 1 || cell.v < 1 || cell.r > doc.rows || cell.v > doc.vinesPerRow) {
        return "A vine on this log is off the map.";
      }
      const key = `${cell.r}:${cell.v}`;
      if (seen.has(key)) return "The same vine is on this log twice.";
      seen.add(key);
    }
  }
  if (!Array.isArray(log.photos) || log.photos.length > 2) return "Two photos at most.";
  for (const photo of log.photos) {
    if (typeof photo !== "string" || !photo.startsWith("data:image/jpeg;base64,") || photo.length > 180_000) {
      return "A photo has to be a small JPEG.";
    }
  }
  if (log.kind === "disease") {
    if (!PEST_IDS.has(log.pest)) return "Pick a disease or pest.";
    if (log.pest === "other" && !log.pestOther.trim()) return "Name the other disease or pest.";
    if (log.pestOther.length > 80) return "Keep the other name under 80 characters.";
    if (log.severityMode === "percent") {
      if (log.incidencePct == null || log.incidencePct < 0 || log.incidencePct > 100) return "Incidence is 0 to 100%.";
      if (log.severityPct == null || log.severityPct < 0 || log.severityPct > 100) return "Severity is 0 to 100%.";
    } else if (log.severityMode === "scale") {
      if (log.scale == null || !Number.isInteger(log.scale) || log.scale < 0 || log.scale > 4) return "The scale is a whole number from 0 to 4.";
    } else return "Pick percents or the 0–4 scale.";
  }
  if (log.kind === "replant" && log.replant !== "needed" && log.replant !== "done") return "Replant is needed or done.";
  return null;
}

export function soilIssues(doc: FieldDoc, entry: SoilEntry): string | null {
  if (!entry?.id || entry.id.length > 80) return "That sample is missing an id.";
  if (entry.kind !== "soil" && entry.kind !== "petiole") return "A sample is soil or petiole.";
  if (!isDateOnly(entry.date)) return "Pick a real date.";
  if (entry.lab.length > 80) return "Keep the lab reference under 80 characters.";
  if (entry.note.length > 500) return "Keep the note under 500 characters.";
  if (entry.varietalId && !doc.varietals.some((item) => item.id === entry.varietalId && !item.deletedAt)) return "That varietal is not on the field.";
  return null;
}

export function fertIssues(doc: FieldDoc, entry: FertilizerEntry): string | null {
  if (!entry?.id || entry.id.length > 80) return "That fertilizer note is missing an id.";
  if (!isDateOnly(entry.date)) return "Pick a real date.";
  const product = entry.product?.trim() ?? "";
  if (!product || product.length > 80) return "Name the product in 80 characters or fewer.";
  if (!Number.isFinite(entry.lbNPerAcre) || entry.lbNPerAcre < 0 || entry.lbNPerAcre > 500) return "lb N/acre must be from 0 to 500.";
  if ((entry.note ?? "").length > 200) return "Keep the note under 200 characters.";
  if (entry.time && !isTimeHM(entry.time)) return "Pick a real time.";
  if (entry.endTime && !isTimeHM(entry.endTime)) return "Pick a real end time.";
  if ((entry.method ?? "").length > 80) return "Keep the method under 80 characters.";
  if ((entry.applicator ?? "").length > 80) return "Keep the applicator under 80 characters.";
  if ((entry.applicatorLicense ?? "").length > 40) return "Keep the license under 40 characters.";
  if ((entry.epa ?? "").length > 40) return "Keep the EPA number under 40 characters.";
  if ((entry.windDir ?? "").length > 16) return "Keep the wind direction under 16 characters.";
  if (entry.windMph != null && (!Number.isFinite(entry.windMph) || entry.windMph < 0 || entry.windMph > 100)) {
    return "Wind is miles per hour from 0 to 100, or blank.";
  }
  if (entry.tempF != null && (!Number.isFinite(entry.tempF) || entry.tempF < -40 || entry.tempF > 140)) {
    return "Temperature is Fahrenheit from -40 to 140, or blank.";
  }
  if (entry.reiHours != null && (!Number.isInteger(entry.reiHours) || entry.reiHours < 0 || entry.reiHours > 720)) {
    return "REI is whole hours from 0 to 720.";
  }
  if (entry.phiDays != null && (!Number.isInteger(entry.phiDays) || entry.phiDays < 0 || entry.phiDays > 120)) {
    return "PHI is whole days from 0 to 120.";
  }
  if (entry.varietalId && !doc.varietals.some((item) => item.id === entry.varietalId && !item.deletedAt)) return "That varietal is not on the field.";
  return null;
}

export function cleanPheno(entry: PhenoEntry): PhenoEntry {
  return { id: entry.id, varietalId: entry.varietalId, kind: entry.kind, date: entry.date, note: entry.note.trim() };
}

export function cleanSample(sample: RipenessSample): RipenessSample {
  const yan = typeof sample.yan === "number" && Number.isFinite(sample.yan) ? sample.yan : null;
  return {
    id: sample.id,
    date: sample.date,
    varietalId: sample.varietalId,
    brixTenths: sample.brixTenths,
    ph: sample.ph,
    ta: sample.ta,
    berries: sample.berries,
    method: sample.method.trim(),
    ...(yan != null ? { yan } : {}),
  };
}

export function cleanHarvest(record: HarvestRecord): HarvestRecord {
  const note = (record.note ?? "").trim().slice(0, 500);
  const brix = record.brixTenths;
  const brixOk = brix != null && Number.isInteger(brix) && brix >= 0 && brix <= 400;
  return {
    id: record.id,
    date: record.date,
    varietalId: record.varietalId,
    tons: Math.round(record.tons * 1000) / 1000,
    plantedAcres: record.plantedAcres,
    plantedVines: record.plantedVines,
    ...(note ? { note } : {}),
    ...(brixOk ? { brixTenths: brix } : {}),
  };
}

const ISSUE_CATS = new Set(["field", "canopy", "irrigation", "fertilizer", "pest", "plant", "harvest", "misc"]);

export function scoutIssueFields(item: Partial<ScoutLog>): Pick<ScoutLog, "title" | "category" | "severity" | "rowNum" | "vineNum" | "resolvedAt" | "resolvedNote" | "projectId"> {
  const title = typeof item.title === "string" ? item.title.trim().slice(0, 100) : "";
  const category = typeof item.category === "string" && ISSUE_CATS.has(item.category) ? item.category as LaborCategory : undefined;
  const severity = item.severity === "urgent" || item.severity === "watch" || item.severity === "low" ? item.severity : undefined;
  const rowNum = typeof item.rowNum === "number" && Number.isInteger(item.rowNum) && item.rowNum >= 1 ? item.rowNum : null;
  const vineNum = typeof item.vineNum === "number" && Number.isInteger(item.vineNum) && item.vineNum >= 1 ? item.vineNum : null;
  const resolvedAt = typeof item.resolvedAt === "string" && item.resolvedAt ? item.resolvedAt : null;
  const rawNote = typeof item.resolvedNote === "string" ? item.resolvedNote.trim().slice(0, 200) : "";
  const resolvedNote = rawNote || null;
  const projectId = typeof item.projectId === "string" && item.projectId.trim() ? item.projectId.trim() : null;
  return {
    ...(title ? { title } : {}),
    ...(category ? { category } : {}),
    ...(severity ? { severity } : {}),
    rowNum,
    vineNum,
    resolvedAt,
    resolvedNote,
    projectId,
  };
}

export function cleanScout(log: ScoutLog): ScoutLog {
  const issue = Boolean(log.title?.trim() || log.category || log.severity || log.resolvedAt);
  const next: ScoutLog = {
    ...log,
    note: log.note.trim(),
    pestOther: log.pestOther.trim(),
    cells: log.scope === "vines" ? log.cells.map((cell) => ({ r: cell.r, v: cell.v })) : [],
    photos: log.photos.slice(0, 2),
    varietalId: log.scope === "varietal" || (issue && log.varietalId) ? log.varietalId : "",
    valveId: log.scope === "valve" || (issue && log.valveId) ? log.valveId : "",
    pest: log.kind === "disease" ? log.pest : "",
    severityMode: log.kind === "disease" ? log.severityMode : "",
    incidencePct: log.kind === "disease" && log.severityMode === "percent" ? log.incidencePct : null,
    severityPct: log.kind === "disease" && log.severityMode === "percent" ? log.severityPct : null,
    scale: log.kind === "disease" && log.severityMode === "scale" ? log.scale : null,
    replant: log.kind === "replant" ? log.replant : "",
    ...scoutIssueFields(log),
  };
  if (typeof log.season === "number" && Number.isInteger(log.season) && log.season >= 1900 && log.season <= 2200) next.season = log.season;
  else delete next.season;
  const planSeason = readPlanSeason(log.planSeason);
  if (planSeason != null) next.planSeason = planSeason;
  else delete next.planSeason;
  if (log.archived === true) next.archived = true;
  else delete next.archived;
  const tags = normalizeNutrientTags(log.nutrientTags);
  if (tags) next.nutrientTags = tags;
  else delete next.nutrientTags;
  return next;
}

/** LOG-TRACE-2. Keeps the optional test-log fields that are well formed. */
function soilTestFields(raw: Partial<SoilEntry>): Partial<SoilEntry> {
  if (typeof raw.testId !== "string" || !raw.testId) return {};
  const out: Partial<SoilEntry> = { testId: raw.testId.slice(0, 80) };
  if (typeof raw.test === "string") out.test = raw.test.slice(0, 40);
  if (typeof raw.method === "string") out.method = raw.method.slice(0, 20);
  if (typeof raw.element === "string" && NUTRIENT_KEYS.includes(raw.element)) out.element = raw.element;
  if (typeof raw.value === "number" && Number.isFinite(raw.value)) out.value = raw.value;
  if (raw.route === "soil" || raw.route === "foliar") out.route = raw.route;
  if (typeof raw.capBefore === "number" && Number.isFinite(raw.capBefore)) out.capBefore = raw.capBefore;
  if (typeof raw.capAfter === "number" && Number.isFinite(raw.capAfter)) out.capAfter = raw.capAfter;
  return out;
}

export function cleanSoil(entry: SoilEntry): SoilEntry {
  return {
    id: entry.id,
    date: entry.date,
    kind: entry.kind,
    varietalId: entry.varietalId,
    lab: entry.lab.trim(),
    note: entry.note.trim(),
    ...soilTestFields(entry),
  };
}

export function cleanShares(raw: unknown): NutrientShare[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: NutrientShare[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as { varietalId?: unknown; share?: unknown; acres?: unknown; nutrients?: unknown; quantity?: unknown };
    const varietalId = typeof row.varietalId === "string" ? row.varietalId : "";
    const share = typeof row.share === "number" ? row.share : Number.NaN;
    if (!Number.isFinite(share) || share <= 0 || share > 1) continue;
    const acres = typeof row.acres === "number" && Number.isFinite(row.acres) && row.acres >= 0 ? Math.round(row.acres * 1e6) / 1e6 : undefined;
    const nutrients = cleanNutrientVector(row.nutrients);
    const quantity = typeof row.quantity === "number" && Number.isFinite(row.quantity) && row.quantity > 0 ? Math.round(row.quantity * 1e6) / 1e6 : undefined;
    out.push({
      varietalId,
      share: Math.round(share * 1e6) / 1e6,
      ...(acres != null ? { acres } : {}),
      ...(nutrients ? { nutrients } : {}),
      ...(quantity != null ? { quantity } : {}),
    });
  }
  if (out.length === 0) return undefined;
  const sum = out.reduce((total, row) => total + row.share, 0);
  if (sum > 1 + 1e-4) return undefined;
  return out;
}

export function sentAcresOf(raw: unknown): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return undefined;
  return Math.round(raw * 1e6) / 1e6;
}

function eventIdOf(raw: unknown): string | undefined {
  return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 80) : undefined;
}

function wholeHours(value: unknown, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) return undefined;
  return value;
}

/** Optional spray-record fields. Missing keys stay missing so older rows still load. */
export function cleanRecordBits(raw: object): {
  endTime?: string;
  windDir?: string;
  method?: string;
  applicatorLicense?: string;
  reiPhiFromStock?: true;
  weatherFromStation?: true;
  planSeason?: number;
  planStages?: Record<string, string>;
} {
  const row = raw as Record<string, unknown>;
  const endTime = typeof row.endTime === "string" && isTimeHM(row.endTime) ? row.endTime : "";
  const windDir = text(row.windDir, 16);
  const method = text(row.method, 80);
  const applicatorLicense = text(row.applicatorLicense, 40);
  return {
    ...(endTime ? { endTime } : {}),
    ...(windDir ? { windDir } : {}),
    ...(method ? { method } : {}),
    ...(applicatorLicense ? { applicatorLicense } : {}),
    ...(row.reiPhiFromStock === true ? { reiPhiFromStock: true as const } : {}),
    ...(row.weatherFromStation === true ? { weatherFromStation: true as const } : {}),
    ...cleanPlanStamp(row),
  };
}

function cleanPlanStamp(raw: object): { planSeason?: number; planStages?: Record<string, string> } {
  const row = raw as { planSeason?: unknown; planStages?: unknown };
  const season = typeof row.planSeason === "number" && Number.isInteger(row.planSeason) && row.planSeason >= 1900 && row.planSeason <= 2200 ? row.planSeason : undefined;
  const stages: Record<string, string> = {};
  if (row.planStages && typeof row.planStages === "object") {
    for (const [key, value] of Object.entries(row.planStages as Record<string, unknown>)) {
      if (!key || key.length > 80 || typeof value !== "string") continue;
      const stage = value.trim().slice(0, 40);
      if (stage) stages[key] = stage;
    }
  }
  return {
    ...(season != null ? { planSeason: season } : {}),
    ...(Object.keys(stages).length ? { planStages: stages } : {}),
  };
}

function cleanFertRecord(raw: object) {
  const row = raw as Record<string, unknown>;
  const bits = cleanRecordBits(raw);
  const time = typeof row.time === "string" && isTimeHM(row.time) ? row.time : "";
  const windMph = optBand(row.windMph, 0, 100);
  const tempF = optBand(row.tempF, -40, 140);
  const applicator = text(row.applicator, 80);
  const epa = text(row.epa, 40);
  const reiHours = wholeHours(row.reiHours, 720);
  const phiDays = wholeHours(row.phiDays, 120);
  return {
    ...bits,
    ...(time ? { time } : {}),
    ...(windMph != null ? { windMph } : {}),
    ...(tempF != null ? { tempF } : {}),
    ...(applicator ? { applicator } : {}),
    ...(epa ? { epa } : {}),
    ...((bits.reiPhiFromStock || (reiHours != null && reiHours > 0)) && reiHours != null ? { reiHours } : {}),
    ...((bits.reiPhiFromStock || (phiDays != null && phiDays > 0)) && phiDays != null ? { phiDays } : {}),
  };
}

export function cleanFert(entry: FertilizerEntry): FertilizerEntry {
  const nutrients = cleanNutrientVector(entry.nutrients);
  const bottle = cleanBottleMeta(entry);
  const allocations = cleanShares(entry.allocations);
  const eventId = eventIdOf(entry.eventId);
  return {
    id: entry.id,
    date: entry.date,
    product: entry.product.trim(),
    lbNPerAcre: Math.round(entry.lbNPerAcre * 100) / 100,
    varietalId: entry.varietalId,
    note: entry.note.trim(),
    ...(nutrients ? { nutrients } : {}),
    ...bottle,
    ...(allocations ? { allocations } : {}),
    ...(eventId ? { eventId } : {}),
    ...(sentAcresOf(entry.sentAcres) != null ? { sentAcres: sentAcresOf(entry.sentAcres) } : {}),
    ...cleanFertRecord(entry),
  };
}

function list<T>(raw: unknown): T[] {
  return Array.isArray(raw) ? (raw as T[]) : [];
}

export function normalizePhenology(raw: unknown): PhenoEntry[] {
  const out: PhenoEntry[] = [];
  for (const item of list<Partial<PhenoEntry>>(raw)) {
    if (!item || typeof item.id !== "string" || !PHENO_KINDS.includes(item.kind as PhenoKind)) continue;
    if (typeof item.date !== "string" || !isDateOnly(item.date)) continue;
    if (typeof item.varietalId !== "string" || !item.varietalId) continue;
    out.push({
      id: item.id.slice(0, 80),
      varietalId: item.varietalId,
      kind: item.kind as PhenoKind,
      date: item.date,
      note: text(item.note, 200),
    });
  }
  return out;
}

export function normalizeRipeness(raw: unknown): RipenessSample[] {
  const out: RipenessSample[] = [];
  for (const item of list<Partial<RipenessSample>>(raw)) {
    if (!item || typeof item.id !== "string" || typeof item.date !== "string" || !isDateOnly(item.date)) continue;
    const tenths = num(item.brixTenths);
    const method = text(item.method, 40);
    const brixOk = tenths != null && Number.isInteger(tenths) && tenths >= 0 && tenths <= 400;
    if (!brixOk && !(method === "harvest" && tenths == null)) continue;
    const berries = item.berries == null ? null : num(item.berries);
    const yan = num(item.yan);
    out.push({
      id: item.id.slice(0, 80),
      date: item.date,
      varietalId: typeof item.varietalId === "string" ? item.varietalId : "",
      brixTenths: brixOk ? tenths : null,
      ph: optBand(item.ph, 2, 5),
      ta: optBand(item.ta, 0, 30),
      berries: berries != null && Number.isInteger(berries) && berries >= 1 && berries <= 1000 ? berries : null,
      method,
      ...(yan != null ? { yan } : {}),
    });
  }
  return out;
}

export function normalizeHarvests(raw: unknown): HarvestRecord[] {
  const out: HarvestRecord[] = [];
  for (const item of list<Partial<HarvestRecord>>(raw)) {
    if (!item || typeof item.id !== "string" || typeof item.date !== "string" || !isDateOnly(item.date)) continue;
    const tons = num(item.tons);
    const acres = num(item.plantedAcres);
    const vines = num(item.plantedVines);
    if (tons == null || tons <= 0 || acres == null || acres < 0 || vines == null || !Number.isInteger(vines) || vines < 0) continue;
    const brix = num(item.brixTenths);
    const brixOk = brix != null && Number.isInteger(brix) && brix >= 0 && brix <= 400;
    out.push({
      id: item.id.slice(0, 80),
      date: item.date,
      varietalId: typeof item.varietalId === "string" ? item.varietalId : "",
      tons,
      plantedAcres: acres,
      plantedVines: vines,
      ...(typeof item.note === "string" && item.note.trim() ? { note: item.note.trim().slice(0, 500) } : {}),
      ...(brixOk ? { brixTenths: brix } : {}),
    });
  }
  return out;
}

const DISPLAY_STAGE_NAMES = new Set(["Dormant", "Budbreak", "Shoot", "Bloom", "Set", "Lag", "Veraison", "Harvest", "Post"]);

export function normalizeSeasonStages(raw: unknown): SeasonStage[] {
  if (!Array.isArray(raw)) return [];
  const out: SeasonStage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Partial<SeasonStage>;
    const season = typeof row.season === "number" ? row.season : Number.NaN;
    if (!Number.isInteger(season) || season < 1900 || season > 2200) continue;
    if (typeof row.stage !== "string" || !DISPLAY_STAGE_NAMES.has(row.stage)) continue;
    if (typeof row.setAt !== "string" || !row.setAt) continue;
    out.push({ season, stage: row.stage, setAt: row.setAt });
  }
  out.sort((a, b) => a.season - b.season || (a.setAt < b.setAt ? -1 : 1));
  const bySeason = new Map<number, SeasonStage>();
  for (const row of out) bySeason.set(row.season, row);
  return [...bySeason.values()];
}

export function normalizeScouts(raw: unknown): ScoutLog[] {
  const out: ScoutLog[] = [];
  for (const item of list<Partial<ScoutLog>>(raw)) {
    if (!item || typeof item.id !== "string" || typeof item.date !== "string" || !isDateOnly(item.date)) continue;
    if (item.kind !== "watch" && item.kind !== "disease" && item.kind !== "frost" && item.kind !== "replant" && item.kind !== "event") continue;
    const scope = item.scope === "varietal" || item.scope === "valve" || item.scope === "vines" ? item.scope : "field";
    const issue = Boolean(
      (typeof item.title === "string" && item.title.trim())
      || item.category
      || item.severity
      || (typeof item.resolvedAt === "string" && item.resolvedAt),
    );
    const cells = scope === "vines" && Array.isArray(item.cells)
      ? item.cells.flatMap((cell) => (cell && Number.isInteger(cell.r) && Number.isInteger(cell.v) ? [{ r: cell.r, v: cell.v }] : []))
      : [];
    const photos = Array.isArray(item.photos)
      ? item.photos.filter((photo) => typeof photo === "string" && photo.startsWith("data:image/jpeg;base64,") && photo.length <= 180_000).slice(0, 2)
      : [];
    const nutrientTags = Array.isArray(item.nutrientTags) ? normalizeNutrientTags(item.nutrientTags) : undefined;
    out.push({
      id: item.id.slice(0, 80),
      kind: item.kind,
      date: item.date,
      scope,
      varietalId: (scope === "varietal" || issue) && typeof item.varietalId === "string" ? item.varietalId : "",
      valveId: (scope === "valve" || issue) && typeof item.valveId === "string" ? item.valveId : "",
      cells,
      note: text(item.note, 500),
      photos,
      pest: item.kind === "disease" && typeof item.pest === "string" ? item.pest : "",
      pestOther: text(item.pestOther, 80),
      severityMode: item.severityMode === "percent" || item.severityMode === "scale" ? item.severityMode : "",
      incidencePct: optBand(item.incidencePct, 0, 100),
      severityPct: optBand(item.severityPct, 0, 100),
      scale: item.scale != null && Number.isInteger(item.scale) && item.scale >= 0 && item.scale <= 4 ? item.scale : null,
      replant: item.replant === "needed" || item.replant === "done" ? item.replant : "",
      ...scoutIssueFields(item),
      ...(typeof item.season === "number" && Number.isInteger(item.season) && item.season >= 1900 && item.season <= 2200 ? { season: item.season } : {}),
      ...(readPlanSeason(item.planSeason) != null ? { planSeason: readPlanSeason(item.planSeason) } : {}),
      ...(item.archived === true ? { archived: true } : {}),
      ...(nutrientTags ? { nutrientTags } : {}),
    });
  }
  return out;
}

export function normalizeSoils(raw: unknown): SoilEntry[] {
  const out: SoilEntry[] = [];
  for (const item of list<Partial<SoilEntry>>(raw)) {
    if (!item || typeof item.id !== "string" || typeof item.date !== "string" || !isDateOnly(item.date)) continue;
    if (item.kind !== "soil" && item.kind !== "petiole") continue;
    out.push({
      id: item.id.slice(0, 80),
      date: item.date,
      kind: item.kind,
      varietalId: typeof item.varietalId === "string" ? item.varietalId : "",
      lab: text(item.lab, 80),
      note: text(item.note, 500),
      ...soilTestFields(item),
    });
  }
  return out;
}

export function normalizeFerts(raw: unknown): FertilizerEntry[] {
  const out: FertilizerEntry[] = [];
  for (const item of list<Partial<FertilizerEntry>>(raw)) {
    if (!item || typeof item.id !== "string" || typeof item.date !== "string" || !isDateOnly(item.date)) continue;
    const lb = num(item.lbNPerAcre);
    if (lb == null || lb < 0 || lb > 500) continue;
    const product = text(item.product, 80);
    if (!product) continue;
    const nutrients = cleanNutrientVector(item.nutrients);
    const bottle = cleanBottleMeta(item);
    const allocations = cleanShares(item.allocations);
    const eventId = eventIdOf(item.eventId);
    out.push({
      id: item.id.slice(0, 80),
      date: item.date,
      product,
      lbNPerAcre: lb,
      varietalId: typeof item.varietalId === "string" ? item.varietalId : "",
      note: text(item.note, 200),
      ...(nutrients ? { nutrients } : {}),
      ...bottle,
      ...(allocations ? { allocations } : {}),
      ...(eventId ? { eventId } : {}),
      ...(sentAcresOf(item.sentAcres) != null ? { sentAcres: sentAcresOf(item.sentAcres) } : {}),
      ...cleanFertRecord(item),
    });
  }
  return out;
}

const VIGOR_CLASS = ["weak", "medium", "vigorous"] as const;
const VIGOR_READ = ["bloom", "veraison"] as const;

function vigorPhotos(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((photo) => typeof photo === "string" && photo.startsWith("data:image/jpeg;base64,") && photo.length <= 180_000).slice(0, 2)
    : [];
}

function pickVigor(item: Partial<VigorRecord> | null): VigorRecord | null {
  if (!item || typeof item.id !== "string" || !item.id) return null;
  if (typeof item.varietalId !== "string" || !item.varietalId) return null;
  if (typeof item.date !== "string" || !isDateOnly(item.date)) return null;
  if (!VIGOR_READ.includes(item.read as (typeof VIGOR_READ)[number])) return null;
  if (!VIGOR_CLASS.includes(item.vigor as (typeof VIGOR_CLASS)[number])) return null;
  const season = num(item.season);
  if (season == null || !Number.isInteger(season) || season < 1900 || season > 2200) return null;
  const savedAt = typeof item.savedAt === "string" && item.savedAt.trim() ? item.savedAt : "";
  if (!savedAt) return null;
  const tips = item.tips === "growing" || item.tips === "stopped" ? item.tips : null;
  const laterals = item.laterals === "few" || item.laterals === "many" ? item.laterals : null;
  const canopy = item.canopy === "open" || item.canopy === "closed" ? item.canopy : null;
  return {
    id: item.id.slice(0, 80),
    varietalId: item.varietalId,
    season,
    date: item.date,
    read: item.read as VigorRecord["read"],
    vigor: item.vigor as VigorRecord["vigor"],
    tips,
    laterals,
    canopy,
    photos: vigorPhotos(item.photos),
    note: text(item.note, 500),
    savedAt,
  };
}

/** Older books have no vigor list. One row per varietal, season, and read. */
export function normalizeVigor(raw: unknown): VigorRecord[] {
  const out: VigorRecord[] = [];
  for (const item of list<Partial<VigorRecord>>(raw)) {
    const cleaned = pickVigor(item);
    if (!cleaned) continue;
    const index = out.findIndex((row) => row.varietalId === cleaned.varietalId && row.season === cleaned.season && row.read === cleaned.read);
    if (index < 0) {
      out.push(cleaned);
      continue;
    }
    if (cleaned.savedAt >= out[index].savedAt) out[index] = { ...cleaned, id: out[index].id };
  }
  return out;
}

export function vigorIssues(doc: FieldDoc, record: VigorRecord): string | null {
  if (!record?.id || record.id.length > 80) return "That vigor check is missing an id.";
  if (!doc.varietals.some((item) => item.id === record.varietalId && !item.deletedAt)) return "That varietal is not on the field.";
  if (!Number.isInteger(record.season) || record.season < 1900 || record.season > 2200) return "That season is not a year.";
  if (!isDateOnly(record.date)) return "Pick a real date.";
  if (record.read !== "bloom" && record.read !== "veraison") return "A vigor check is bloom or veraison.";
  if (record.vigor !== "weak" && record.vigor !== "medium" && record.vigor !== "vigorous") return "Pick weak, medium, or vigorous.";
  if (record.tips != null && record.tips !== "growing" && record.tips !== "stopped") return "Shoot tips are growing or stopped.";
  if (record.laterals != null && record.laterals !== "few" && record.laterals !== "many") return "Laterals are few or many.";
  if (record.canopy != null && record.canopy !== "open" && record.canopy !== "closed") return "Canopy is open or closed.";
  if ((record.note ?? "").length > 500) return "Keep the note under 500 characters.";
  if (!record.savedAt || typeof record.savedAt !== "string") return "That vigor check has no save time.";
  if (!Array.isArray(record.photos) || record.photos.length > 2) return "Two photos at most.";
  for (const photo of record.photos) {
    if (typeof photo !== "string" || !photo.startsWith("data:image/jpeg;base64,") || photo.length > 180_000) return "A photo has to be a small JPEG.";
  }
  return null;
}

export function cleanVigor(record: VigorRecord): VigorRecord {
  return {
    id: record.id,
    varietalId: record.varietalId,
    season: record.season,
    date: record.date,
    read: record.read,
    vigor: record.vigor,
    tips: record.tips === "growing" || record.tips === "stopped" ? record.tips : null,
    laterals: record.laterals === "few" || record.laterals === "many" ? record.laterals : null,
    canopy: record.canopy === "open" || record.canopy === "closed" ? record.canopy : null,
    photos: record.photos.slice(0, 2),
    note: (record.note ?? "").trim(),
    savedAt: record.savedAt,
  };
}

export function dayNotes(doc: FieldDoc, date: string): string[] {
  const lines: string[] = [];
  for (const entry of doc.phenology) {
    if (entry.date !== date) continue;
    const name = doc.varietals.find((item) => item.id === entry.varietalId)?.name ?? "Varietal";
    lines.push(`${name} · ${PHENO_LABEL[entry.kind]}`);
  }
  for (const sample of doc.ripeness) {
    if (sample.date !== date || !hasBrix(sample)) continue;
    const name = sample.varietalId ? doc.varietals.find((item) => item.id === sample.varietalId)?.name ?? "Varietal" : "Block";
    lines.push(`${name} · ${brixOf(sample.brixTenths).toFixed(1)} Bx`);
  }
  for (const record of doc.harvests) {
    if (record.date !== date) continue;
    const name = record.varietalId ? doc.varietals.find((item) => item.id === record.varietalId)?.name ?? "Varietal" : "Block";
    lines.push(`${name} · pick ${record.tons} t`);
  }
  for (const log of doc.scouts) {
    if (log.date !== date) continue;
    lines.push(log.kind === "disease" ? `Disease · ${pestLabel(log)}` : log.kind === "replant" ? `Replant · ${log.replant}` : log.kind[0].toUpperCase() + log.kind.slice(1));
  }
  for (const entry of doc.soils) {
    if (entry.date !== date) continue;
    lines.push(entry.kind === "soil" ? "Soil sample" : "Petiole sample");
  }
  for (const entry of doc.fertilizers) {
    if (entry.date !== date) continue;
    lines.push(`Fertilizer · ${entry.product}`);
  }
  return lines;
}

export function pestLabel(log: Pick<ScoutLog, "pest" | "pestOther">): string {
  if (log.pest === "other") return log.pestOther || "Other";
  return PESTS.find((item) => item[0] === log.pest)?.[1] ?? log.pest;
}
