import type { FieldDoc, Varietal } from "./types.ts";
import { cellIndex } from "./math.ts";
import { seasonOf } from "./budget.ts";

/** A block is one of these. Replants never get their own class. */
export type AgeCls = "baby1" | "baby2" | "mature";
export type AgeStamp = { cls: AgeCls; from: number };
export const BABY_STAGES = ["Dormant", "Budbreak", "Grow", "Post"] as const;
export type BabyStage = (typeof BABY_STAGES)[number];

/** OSU EC1639 p8, low end of each range. Oz of N per vine. */
export const BABY_N_OZ: Record<"baby1" | "baby2", number> = { baby1: 0.5, baby2: 1 };
/** OSU EC1639 p8, top of each range. */
export const BABY_N_TOP: Record<"baby1" | "baby2", number> = { baby1: 1, baby2: 1.5 };

export type GrowthMark = "y" | "n" | null;
export type GrowthCheck = {
  clustersDropped: boolean;
  green: GrowthMark;
  internodes: GrowthMark;
  wire: GrowthMark;
  /** Keep or Raise, once that choice was saved. Absent when all three were Yes, or not yet saved. */
  choice?: "keep" | "raise";
};
export type BlockStage = { season: number; stage: BabyStage; setAt: string };
export type TurnedLive = { season: number; n: number };

const AGE: readonly AgeCls[] = ["baby1", "baby2", "mature"];

export function isBaby(cls: AgeCls): cls is "baby1" | "baby2" {
  return cls === "baby1" || cls === "baby2";
}

export function isBabyStage(value: string): value is BabyStage {
  return (BABY_STAGES as readonly string[]).includes(value);
}

/** How a saved choice reads in a later season. Seasons before `from` are not this stamp. */
export function classAt(stamp: AgeStamp, season: number): AgeCls | null {
  if (season < stamp.from) return null;
  if (stamp.cls === "mature") return "mature";
  if (stamp.cls === "baby2") return season === stamp.from ? "baby2" : "mature";
  if (season === stamp.from) return "baby1";
  if (season === stamp.from + 1) return "baby2";
  return "mature";
}

/** Missing ageClass is mature. yearPlanted does not choose the class, and nothing is written back. */
export function effectiveAge(varietal: Varietal, season: number): AgeCls {
  const stamp = varietal.ageClass;
  if (!stamp) return "mature";
  if (season < stamp.from) {
    const prior = [...(varietal.ageClassHistory ?? [])].reverse().find((item) => item.from <= season);
    if (prior) return classAt(prior, season) ?? "mature";
    return "mature";
  }
  return classAt(stamp, season) ?? "mature";
}

/** Editor default only. The same classAt rule steps a planted year: this season is Year 1, last season is Year 2, earlier is Producing. */
export function ageFromPlantedYear(year: number | null, season: number): AgeCls {
  if (year == null || !Number.isInteger(year) || year > season) return classAt({ cls: "mature", from: season }, season) ?? "mature";
  return classAt({ cls: "baby1", from: year }, season) ?? "mature";
}

/** Year planted is 1900 through the season being viewed, or blank. */
export function yearPlantedInRange(year: number, season: number): boolean {
  return Number.isInteger(year) && year >= 1900 && year <= season;
}

/** Saving a class keeps the previous stamp so earlier seasons stay put. */
export function withAge(varietal: Varietal, cls: AgeCls, season: number): Varietal {
  const prev = varietal.ageClass;
  const history = [...(varietal.ageClassHistory ?? [])];
  if (prev && prev.from !== season && !history.some((item) => item.from === prev.from && item.cls === prev.cls)) history.push(prev);
  const next: Varietal = { ...varietal, ageClass: { cls, from: season } };
  if (history.length) next.ageClassHistory = history;
  else delete next.ageClassHistory;
  return next;
}

export function babyOz(varietal: Varietal, season: number, cls: "baby1" | "baby2"): number {
  const stored = varietal.babyPlan?.[String(season)]?.ozPerVine;
  if (typeof stored === "number" && Number.isFinite(stored) && stored >= 0) return stored;
  return BABY_N_OZ[cls];
}

export function withOz(varietal: Varietal, season: number, ozPerVine: number): Varietal {
  return { ...varietal, babyPlan: { ...(varietal.babyPlan ?? {}), [String(season)]: { ozPerVine } } };
}

/** Elemental pounds. Oz per vine times the block's vines. */
export function babyLb(oz: number, vines: number): number {
  return (oz * vines) / 16;
}

/** Product pounds. 15.5% N is the label, not a rate. */
export function productLb(oz: number, vines: number, percent: number): number | null {
  if (!(percent > 0) || !(vines > 0)) return null;
  return babyLb(oz, vines) / (percent / 100);
}

export function oneDecimal(n: number): string {
  const rounded = Math.round((n + Number.EPSILON) * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Oz per vine on Apply. Under 1 oz shows two decimals and a real amount never prints as 0. */
export function ozVineText(n: number): string {
  if (!Number.isFinite(n) || Math.abs(n) < 5e-7) return "0";
  const abs = Math.abs(n);
  if (abs >= 1) return oneDecimal(abs);
  const hundredths = Math.round((abs + Number.EPSILON) * 100) / 100;
  if (hundredths > 0) return hundredths.toFixed(2);
  const fine = abs.toPrecision(2).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  return fine === "0" ? abs.toExponential(1) : fine;
}

/** Elemental ounces of N per vine from product pounds and a label percent. */
export function ozNPerVine(lbProduct: number, percent: number, vines: number): number {
  if (!(vines > 0) || !(percent > 0) || !Number.isFinite(lbProduct) || lbProduct <= 0) return 0;
  return (lbProduct * (percent / 100) * 16) / vines;
}

/** Compact Plan line once a Grow check is saved. Null while any mark is still open. */
export function growAnswerLine(check: GrowthCheck | undefined, oz: number): string | null {
  if (!check || growthOpen(check)) return null;
  if (check.choice === "keep") return `Grow check · answered · kept ${oneDecimal(oz)} oz`;
  if (check.choice === "raise") return `Grow check · answered · raised to ${oneDecimal(oz)} oz`;
  return "Grow check · answered";
}

const MATURE_ORDER = ["Dormant", "Budbreak", "Shoot", "Bloom", "Set", "Lag", "Veraison", "Harvest", "Post"];

/** Data's stage list. A baby block is the 4-stage rail. Mature, including the season after Year 2, is the 9. */
export function stageRail(varietal: Varietal, season: number): readonly string[] {
  return isBaby(effectiveAge(varietal, season)) ? BABY_STAGES : MATURE_ORDER;
}

export function stageOrder(stage: string): number {
  if (stage === "Grow") return MATURE_ORDER.indexOf("Shoot");
  const index = MATURE_ORDER.indexOf(stage);
  return index < 0 ? 99 : index;
}

export function mapFieldToBaby(stage: string | null | undefined): BabyStage {
  if (stage === "Budbreak") return "Budbreak";
  if (stage === "Post") return "Post";
  if (stage === "Dormant" || !stage) return "Dormant";
  if (stage === "Grow" || stage === "Shoot") return "Grow";
  return "Grow";
}

export function babyToField(stage: BabyStage): "Dormant" | "Budbreak" | "Shoot" | "Post" {
  if (stage === "Grow") return "Shoot";
  return stage;
}

export function blockStageOf(varietal: Varietal, season: number, fieldStage: string | null): BabyStage {
  const saved = varietal.blockStage;
  if (saved && saved.season === season && isBabyStage(saved.stage)) return saved.stage;
  return mapFieldToBaby(fieldStage);
}

export function babyMemo(kind: "n" | "pk" | "other", stage: string): string {
  if (kind === "pk") return "Skip · set before planting";
  if (kind === "other") return "Skip · Ca · Mg · S · Zn · B · Mn · Cu · Fe";
  if (stage === "Budbreak" || stage === "Grow" || stage === "Shoot") return "Baby · Good time";
  return "";
}

export function growthOpen(check: GrowthCheck | undefined): boolean {
  if (!check) return true;
  return check.green == null || check.internodes == null || check.wire == null;
}

export function growthNo(check: GrowthCheck | undefined): boolean {
  if (!check) return false;
  return check.green === "n" || check.internodes === "n" || check.wire === "n";
}

export function readAgeStamp(raw: unknown): AgeStamp | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const cls = (raw as { cls?: unknown }).cls;
  const from = (raw as { from?: unknown }).from;
  if (typeof cls !== "string" || !AGE.includes(cls as AgeCls)) return undefined;
  if (typeof from !== "number" || !Number.isInteger(from) || from < 1900 || from > 2200) return undefined;
  return { cls: cls as AgeCls, from };
}

export function readAgeHistory(raw: unknown): AgeStamp[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.map(readAgeStamp).filter((item): item is AgeStamp => !!item);
  return out.length ? out : undefined;
}

export function readBabyPlan(raw: unknown): Varietal["babyPlan"] {
  if (!raw || typeof raw !== "object") return undefined;
  const out: NonNullable<Varietal["babyPlan"]> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}$/.test(key) || !value || typeof value !== "object") continue;
    const oz = (value as { ozPerVine?: unknown }).ozPerVine;
    if (oz == null) out[key] = { ozPerVine: null };
    else if (typeof oz === "number" && Number.isFinite(oz) && oz >= 0 && oz <= 20) out[key] = { ozPerVine: oz };
  }
  return Object.keys(out).length ? out : undefined;
}

export function readGrowthMap(raw: unknown): Varietal["growthCheck"] {
  if (!raw || typeof raw !== "object") return undefined;
  const out: NonNullable<Varietal["growthCheck"]> = {};
  const mark = (value: unknown): GrowthMark | undefined => (value === "y" || value === "n" || value === null ? value : undefined);
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}$/.test(key) || !value || typeof value !== "object") continue;
    const row = value as { clustersDropped?: unknown; green?: unknown; internodes?: unknown; wire?: unknown; choice?: unknown };
    const green = mark(row.green);
    const internodes = mark(row.internodes);
    const wire = mark(row.wire);
    if (green === undefined || internodes === undefined || wire === undefined) continue;
    const choice = row.choice === "keep" || row.choice === "raise" ? row.choice : undefined;
    out[key] = { clustersDropped: row.clustersDropped === true, green, internodes, wire, ...(choice ? { choice } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
}

export function readBlockStage(raw: unknown): BlockStage | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const season = (raw as { season?: unknown }).season;
  const stage = (raw as { stage?: unknown }).stage;
  const setAt = (raw as { setAt?: unknown }).setAt;
  if (typeof season !== "number" || !Number.isInteger(season) || season < 1900 || season > 2200) return undefined;
  if (typeof stage !== "string" || !isBabyStage(stage)) return undefined;
  if (typeof setAt !== "string" || !setAt) return undefined;
  return { season, stage, setAt: setAt.slice(0, 40) };
}

export function readCellYears(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d+$/.test(key)) continue;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1900 || value > 2200) continue;
    out[key] = value;
  }
  return Object.keys(out).length ? out : undefined;
}

export function readTurnedLive(raw: unknown): TurnedLive | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const season = (raw as { season?: unknown }).season;
  const n = (raw as { n?: unknown }).n;
  if (typeof season !== "number" || !Number.isInteger(season)) return undefined;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1) return undefined;
  return { season, n };
}

export function readPlantedSeason(raw: unknown): Record<string, number> | undefined {
  return readCellYears(raw);
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function readPlantedDate(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d+$/.test(key)) continue;
    if (typeof value !== "string" || !DATE_ONLY.test(value)) continue;
    out[key] = value;
  }
  return Object.keys(out).length ? out : undefined;
}

/** "Nov 12, 2026". The year stays even when it is this year. */
export function plantedLabel(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  if (!months[month - 1] || !day || !year) return iso;
  return `${months[month - 1]} ${day}, ${year}`;
}

/** The block's plan stage in a season. Baby blocks keep Grow; mature blocks keep the field stage. */
export function blockPlanStage(varietal: Varietal, season: number, fieldStageName: string | null): string {
  if (isBaby(effectiveAge(varietal, season))) return blockStageOf(varietal, season, fieldStageName);
  return fieldStageName || "Dormant";
}

/** Same stage, with Grow read as Shoot, for timing tags that use the nine-stage rail. */
export function blockTimingStage(varietal: Varietal, season: number, fieldStageName: string | null): "Dormant" | "Budbreak" | "Shoot" | "Post" | string {
  const name = blockPlanStage(varietal, season, fieldStageName);
  return name === "Grow" ? "Shoot" : name;
}

export function replantIndexes(doc: FieldDoc, varietalId: string, plantedSeason: number): number[] {
  const out: number[] = [];
  const planted = doc.plantedSeason ?? {};
  for (let index = 0; index < doc.states.length; index += 1) {
    if (doc.varietalIds[index] !== varietalId) continue;
    if (doc.states[index] !== "baby") continue;
    if (planted[String(index)] !== plantedSeason) continue;
    out.push(index);
  }
  return out;
}

export function indexCell(vinesPerRow: number, index: number): { r: number; v: number } {
  return { r: Math.floor(index / vinesPerRow) + 1, v: (index % vinesPerRow) + 1 };
}

export function paintIndex(vinesPerRow: number, r: number, v: number): number {
  return cellIndex(vinesPerRow, r, v);
}

export function ageLabel(cls: AgeCls): string {
  if (cls === "baby1") return "Year 1";
  if (cls === "baby2") return "Year 2";
  return "Producing";
}

export function babyYear(cls: "baby1" | "baby2"): 1 | 2 {
  return cls === "baby1" ? 1 : 2;
}

export function withGrowth(varietal: Varietal, season: number, check: GrowthCheck): Varietal {
  return { ...varietal, growthCheck: { ...(varietal.growthCheck ?? {}), [String(season)]: check } };
}

export function growthOf(varietal: Varietal, season: number): GrowthCheck | undefined {
  return varietal.growthCheck?.[String(season)];
}

export function ozFromLb(lb: number, vines: number): number {
  if (!(vines > 0) || !Number.isFinite(lb)) return 0;
  return (lb * 16) / vines;
}

/** Hand paint. Young stores the planted day and the season of that day. A hand Live, Dead, Empty, or Black drops both. Stunted leaves both. An automatic Live keeps them. */
export function stampPlanted(doc: FieldDoc, cells: { r: number; v: number; state: string; plantedOn?: string; keepPlanted?: boolean }[], season: number | null): void {
  const map = { ...(doc.plantedSeason ?? {}) };
  const dates = { ...(doc.plantedDate ?? {}) };
  for (const cell of cells) {
    if (!Number.isInteger(cell.r) || !Number.isInteger(cell.v)) continue;
    const index = cellIndex(doc.vinesPerRow, cell.r, cell.v);
    if (index < 0 || index >= doc.states.length) continue;
    const key = String(index);
    const dated = typeof cell.plantedOn === "string" && DATE_ONLY.test(cell.plantedOn) ? cell.plantedOn : "";
    if (dated) {
      dates[key] = dated;
      map[key] = seasonOf(dated, doc.lat);
      continue;
    }
    if (cell.state === "baby") {
      if (!dates[key] && season != null && Number.isInteger(season)) map[key] = season;
      continue;
    }
    if (cell.keepPlanted) continue;
    if (cell.state === "stunted") continue;
    if (cell.state === "live" || cell.state === "dead" || cell.state === "vacant" || cell.state === "black") {
      delete map[key];
      delete dates[key];
    }
  }
  if (Object.keys(map).length) doc.plantedSeason = map;
  else delete doc.plantedSeason;
  if (Object.keys(dates).length) doc.plantedDate = dates;
  else delete doc.plantedDate;
}

export function readAgeAsked(raw: unknown): Record<string, true> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, true> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key || key.length > 80) continue;
    if (value === true) out[key] = true;
  }
  return Object.keys(out).length ? out : undefined;
}

export function nextBaby(stage: BabyStage): BabyStage | null {
  const index = BABY_STAGES.indexOf(stage);
  if (index < 0 || index >= BABY_STAGES.length - 1) return null;
  return BABY_STAGES[index + 1]!;
}

export function prevBaby(stage: BabyStage): BabyStage | null {
  const index = BABY_STAGES.indexOf(stage);
  if (index <= 0) return null;
  return BABY_STAGES[index - 1]!;
}

/** Replants painted Young in the previous season, on a block that is mature this season. */
export function replantsTurning(doc: FieldDoc, season: number): { varietalId: string; indexes: number[] }[] {
  const out: { varietalId: string; indexes: number[] }[] = [];
  for (const varietal of doc.varietals) {
    if (varietal.deletedAt) continue;
    if (effectiveAge(varietal, season) !== "mature") continue;
    const indexes = replantIndexes(doc, varietal.id, season - 1);
    if (indexes.length) out.push({ varietalId: varietal.id, indexes });
  }
  return out;
}

export function withTurned(varietal: Varietal, season: number, n: number): Varietal {
  return { ...varietal, turnedLive: { season, n } };
}

/** Cells that stay on the young water rate: painted Young, and still Young. */
export function plantedYoungCells(doc: FieldDoc, season: number): { r: number; v: number }[] {
  const out: { r: number; v: number }[] = [];
  const planted = doc.plantedSeason ?? {};
  const seen = new Set<string>();
  for (let index = 0; index < doc.states.length; index += 1) {
    if (doc.states[index] !== "baby") continue;
    const varietalId = doc.varietalIds[index] ?? "";
    const varietal = doc.varietals.find((item) => item.id === varietalId && !item.deletedAt);
    if (varietal && isBaby(effectiveAge(varietal, season))) continue;
    const key = String(index);
    const year = planted[key];
    if (year == null) continue;
    const cell = indexCell(doc.vinesPerRow, index);
    const mark = `${cell.r}:${cell.v}`;
    if (seen.has(mark)) continue;
    seen.add(mark);
    out.push(cell);
  }
  return out;
}

/** Whole-field Now: the earliest block, with Grow read as Shoot. */
export function earliestNow(doc: FieldDoc, season: number, fieldStageName: string | null): "Dormant" | "Budbreak" | "Shoot" | "Post" | string {
  let best: string | null = null;
  let bestOrder = 99;
  const varietals = doc.varietals.filter((item) => !item.deletedAt);
  const seen = new Set(doc.varietalIds.filter(Boolean));
  for (const varietal of varietals) {
    if (!seen.has(varietal.id)) continue;
    const cls = effectiveAge(varietal, season);
    const name = isBaby(cls) ? babyToField(blockStageOf(varietal, season, fieldStageName)) : (fieldStageName || "Dormant");
    const order = stageOrder(name);
    if (order < bestOrder) {
      bestOrder = order;
      best = name;
    }
  }
  return best || fieldStageName || "Dormant";
}
