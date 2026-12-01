/**
 * Phenology display rail (RESTORE-LIVE-PARITY).
 *
 * Reconstructed from the published lasa22 bundle (field-app-C3DRuDo3-b2.js, built 2026-11-06T13:32Z),
 * minified `ex`..`kx`. The 9-name display rail maps onto the 6-stage grape crop rail (rail.ts).
 * Display picks ("Looking at") never move the season; only Advance on Plan does.
 */
import { GRAPE_RAIL, paceOf } from "./rail.ts";
import { setStage, stageOf } from "./budget-stage.ts";
import { seasonOf } from "./budget.ts";
import type { FieldDoc, Op, SeasonStage } from "./types.ts";

export const DISPLAY_STAGES = ["Dormant", "Budbreak", "Shoot", "Bloom", "Set", "Lag", "Veraison", "Harvest", "Post"] as const;
export type DisplayStage = (typeof DISPLAY_STAGES)[number];

/** Display stage -> crop-rail stage. */
const TO_RAIL: Record<DisplayStage, string> = {
  Dormant: "Dormant",
  Budbreak: "Budbreak",
  Shoot: "Budbreak",
  Bloom: "Bloom",
  Set: "Set",
  Lag: "Set",
  Veraison: "Veraison",
  Harvest: "Veraison",
  Post: "Post",
};

/** Sample-data stages per example varietal name (shipped with the sample book). */
const SAMPLE_STAGES: Record<string, DisplayStage> = { Cabernet: "Veraison", "Petite Syrah": "Lag", Carignan: "Set", "Petite Verdot": "Bloom" };

export const PHENO_DISPLAY_KEY = "fv.pheno.display.v1";
const RAIL_ORDER = ["Dormant", "Budbreak", "Bloom", "Set", "Veraison", "Post"];

export function isDisplayStage(value: unknown): value is DisplayStage {
  return typeof value === "string" && (DISPLAY_STAGES as readonly string[]).includes(value);
}

export function displayIndex(stage: string | null | undefined): number {
  return (DISPLAY_STAGES as readonly string[]).indexOf(stage ?? "");
}

export function railStageFor(stage: string | null | undefined): string {
  return isDisplayStage(stage) ? TO_RAIL[stage] : "Dormant";
}

export function nextDisplayStage(stage: string | null | undefined): DisplayStage | null {
  const index = displayIndex(stage);
  return index < 0 || index >= DISPLAY_STAGES.length - 1 ? null : DISPLAY_STAGES[index + 1];
}

/** Tap on a rail cell: tapping Now or the current look clears the look. */
export function lookAt(season: string, looking: string | null, tapped: string): { season: string; looking: string | null } {
  if (!isDisplayStage(tapped)) return { season, looking };
  return { season, looking: tapped === season || tapped === looking ? null : tapped };
}

export function advanceFrom(stage: string | null | undefined): { season: string; changed: boolean } {
  const next = nextDisplayStage(stage);
  return next ? { season: next, changed: true } : { season: isDisplayStage(stage) ? stage : "Dormant", changed: false };
}

/** The rail shows on Apply always, on Data only when expanded. */
export function railVisible(page: string, expanded: boolean): boolean {
  return page !== "data" || expanded;
}

export function noDots(): { id: string; stage: string; color: string; dim?: boolean }[] {
  return [];
}

/** Earliest display stage among the list. Empty -> Dormant. */
export function earliestStage(stages: readonly (string | null | undefined)[]): DisplayStage {
  let out: DisplayStage = "Dormant";
  let best: number = DISPLAY_STAGES.length;
  for (const stage of stages) {
    const index = displayIndex(stage);
    if (index >= 0 && index < best) {
      best = index;
      out = DISPLAY_STAGES[index];
    }
  }
  return out;
}

/** "Now" for a scope: one picked varietal uses its own stage; whole field uses the block's saved display or the earliest. */
export function nowFor(varietals: readonly { id: string; stage: string }[], picked: readonly string[], blockStage: string | null): string {
  if (picked.length === 1) {
    const hit = varietals.find((item) => item.id === picked[0]);
    if (hit && isDisplayStage(hit.stage)) return hit.stage;
  }
  if (picked.length === 0 && isDisplayStage(blockStage)) return blockStage;
  return earliestStage((picked.length ? varietals.filter((item) => picked.includes(item.id)) : varietals).map((item) => item.stage));
}

function round1(n: number): number {
  return Math.round((n + Number.EPSILON) * 10) / 10;
}

/** Pace within one crop-rail stage only (not cumulative). */
export function stageOnlyPace(stage: string, nutrient: string): number | null {
  const rail = railStageFor(stage);
  const index = RAIL_ORDER.indexOf(rail);
  if (index < 0) return null;
  const end = paceOf(GRAPE_RAIL, rail, nutrient);
  if (end == null) return null;
  const start = index === 0 ? 0 : (paceOf(GRAPE_RAIL, RAIL_ORDER[index - 1], nutrient) ?? 0);
  return Math.max(0, end - start);
}

/** Cap/left while browsing a stage. Past/now stages are cumulative; a future stage shows only its own slice. */
export function pacedView(input: {
  applied: number;
  seasonCap: number;
  seasonExpected: number | null;
  seasonLeft: number;
  now: string;
  looking: string | null;
  nutrient: string;
  renderedStage?: string | null;
}): { applied: number; expected: number | null; cap: number; left: number } {
  const atNow = !input.looking || input.looking === input.now;
  const rendered = input.renderedStage ? railStageFor(input.renderedStage) : railStageFor(input.now);
  if (atNow && rendered === railStageFor(input.now)) {
    return { applied: input.applied, expected: input.seasonExpected, cap: input.seasonCap, left: input.seasonLeft };
  }
  const stage = atNow ? input.now : (input.looking as string);
  const future = !atNow && displayIndex(stage) > displayIndex(input.now);
  const pace = future ? stageOnlyPace(stage, input.nutrient) : paceOf(GRAPE_RAIL, stage, input.nutrient);
  if (pace == null) return { applied: input.applied, expected: null, cap: input.seasonCap, left: input.seasonLeft };
  const cap = round1(input.seasonCap * pace);
  const left = future ? cap : Math.max(0, round1(cap - input.applied));
  return { applied: input.applied, expected: cap, cap, left };
}

type DisplayMap = Record<string, string>;

function readDisplay(): DisplayMap {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = JSON.parse(localStorage.getItem(PHENO_DISPLAY_KEY) || "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function writeDisplay(map: DisplayMap) {
  if (typeof localStorage !== "undefined") localStorage.setItem(PHENO_DISPLAY_KEY, JSON.stringify(map));
}

export function blockDisplayStage(blockId: string): DisplayStage | null {
  const value = readDisplay()[`block:${blockId}`];
  return isDisplayStage(value) ? value : null;
}

export function saveBlockDisplayStage(blockId: string, stage: string) {
  if (!isDisplayStage(stage)) return;
  const map = readDisplay();
  map[`block:${blockId}`] = stage;
  writeDisplay(map);
}

export function saveVarietalDisplayStage(varietalId: string, stage: string) {
  if (!isDisplayStage(stage)) return;
  const map = readDisplay();
  map[varietalId] = stage;
  writeDisplay(map);
}

/** The varietal.patch op for an advance (crop-rail stage). */
export function advanceOp(doc: FieldDoc, varietalId: string, displayStage: string, today: string, nowIso: string): Op | null {
  return setStage(doc, varietalId, displayStage, today, nowIso);
}

/** A varietal's display stage: the saved display pick when it agrees with the crop rail, else the rail stage. */
export function varietalDisplayStage(doc: FieldDoc, varietalId: string): string {
  const varietal = doc.varietals.find((item) => item.id === varietalId);
  const stored = varietal?.stage;
  if (stored?.display && isDisplayStage(stored.display) && railStageFor(stored.display) === stored.name) return stored.display;
  const rail = stageOf(doc, varietalId);
  const saved = readDisplay()[varietalId];
  if ((isDisplayStage(saved) && railStageFor(saved) === rail) || (isDisplayStage(saved) && doc.property === "Sample data" && rail === "Dormant")) return saved;
  const sample = varietal && doc.property === "Sample data" ? SAMPLE_STAGES[varietal.name] : null;
  if (sample && !saved && (rail === "Dormant" || !varietal?.stage)) return sample;
  return isDisplayStage(rail) ? rail : "Dormant";
}

function liveVarietals(doc: FieldDoc) {
  return doc.varietals.filter((item) => !item.deletedAt);
}

/** Saved marks only. The newest write for a season wins. */
export function seasonMarks(doc: FieldDoc): SeasonStage[] {
  const raw = doc.seasonStages;
  if (!Array.isArray(raw)) return [];
  const out: SeasonStage[] = [];
  for (const item of raw) {
    if (!item || !Number.isInteger(item.season) || !isDisplayStage(item.stage)) continue;
    out.push({ season: item.season, stage: item.stage, setAt: item.setAt });
  }
  return out.sort((a, b) => a.season - b.season);
}

export function markedStage(doc: FieldDoc, season: number): DisplayStage | null {
  const hit = seasonMarks(doc).find((item) => item.season === season);
  return hit && isDisplayStage(hit.stage) ? hit.stage : null;
}

/**
 * One stage for the field when nobody has saved a season mark.
 * Every page uses the earliest varietal stage, so Plan and Apply cannot disagree.
 * A field with no stage at all returns null.
 */
export function inferredFieldStage(doc: FieldDoc): DisplayStage | null {
  const ready = liveVarietals(doc).filter((item) => item.stage?.name || doc.property === "Sample data");
  if (ready.length === 0) return null;
  return earliestStage(ready.map((item) => varietalDisplayStage(doc, item.id)));
}

/**
 * The stage Plan, Apply, and Data show for a season.
 * A saved mark wins. A season after the last saved mark starts at Dormant.
 * Otherwise the field falls back to one inferred stage.
 */
export function fieldStage(doc: FieldDoc, season: number): DisplayStage | null {
  const marked = markedStage(doc, season);
  if (marked) return marked;
  const marks = seasonMarks(doc);
  // A year the chip is viewing that has no mark shows Dormant, as it did when the chip wrote a Dormant mark.
  if (marks.length > 0 && (season > marks[marks.length - 1]!.season || season === doc.seasonView)) return "Dormant";
  return inferredFieldStage(doc);
}

/**
 * The next mature advance. Post moves to Dormant in the following season.
 * Every earlier step stays in this season. Null only when the stage is unknown past the rail.
 */
export function matureAdvanceTarget(stage: DisplayStage | null, season: number): { stage: DisplayStage; season: number } | null {
  if (stage === "Post") return { stage: "Dormant", season: season + 1 };
  if (stage == null) return { stage: "Dormant", season };
  const at = displayIndex(stage);
  if (at >= 0 && at < DISPLAY_STAGES.length - 1) return { stage: DISPLAY_STAGES[at + 1]!, season };
  return null;
}

export function viewSeason(doc: FieldDoc, today: string): number {
  const saved = doc.seasonView;
  if (typeof saved === "number" && Number.isInteger(saved) && saved >= 1900 && saved <= 2200) return saved;
  return seasonOf(today, doc.lat);
}

export function stageSetOp(doc: FieldDoc, season: number, stage: DisplayStage, setAt: string): Op {
  return { id: crypto.randomUUID(), fieldId: doc.id, type: "stage.set", season, stage, setAt, baseVersion: doc.version };
}

export function seasonViewOp(doc: FieldDoc, season: number): Op {
  return { id: crypto.randomUUID(), fieldId: doc.id, type: "season.view", season, baseVersion: doc.version };
}

export function stageLabel(stage: string): string {
  return stage === "Post" ? "Post-harvest" : stage;
}

/** Same @color phenology set Apply already uses. Grow shares the shoot icon. */
export function stageIconSrc(stage: string): string {
  const name = stage === "Grow" ? "shoot" : stage === "Post-harvest" ? "post" : stage.toLowerCase();
  return `/icons/phenology/${name}@color.png`;
}

/* "Looking at" is shared across pages for this session only. */
let looking: DisplayStage | null = null;
const listeners = new Set<() => void>();

export function lookingStage(): DisplayStage | null {
  return looking;
}

export function setLookingStage(stage: string | null) {
  looking = isDisplayStage(stage) ? stage : null;
  for (const fn of listeners) fn();
}

export function listenLooking(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export const RAIL_TOP: readonly DisplayStage[] = DISPLAY_STAGES.slice(0, 5);
export const RAIL_BOTTOM: readonly DisplayStage[] = DISPLAY_STAGES.slice(5);

/** Plan's season control: last year, this year, next year, plus whatever year is already open. Newest first. */
export function planSeasonYears(current: number, open?: number | null): number[] {
  const years = [current - 1, current, current + 1];
  if (typeof open === "number" && Number.isInteger(open)) years.push(open);
  return [...new Set(years)].filter((year) => Number.isFinite(year)).sort((a, b) => b - a);
}

/** Data offers every year Plan does, and any older season that already has a record. Newest first. */
export function dataSeasonYears(current: number, recorded: readonly number[]): number[] {
  const found = new Set(planSeasonYears(current));
  for (const year of recorded) {
    if (Number.isInteger(year) && year >= 1900 && year <= 2200) found.add(year);
  }
  return [...found].sort((a, b) => b - a);
}

/** Stage-check header. A selected block uses its name. Whole field only when nothing is selected. */
export function stageScopeLabel(name: string | null | undefined): string {
  const trimmed = (name ?? "").trim();
  return trimmed || "Whole field";
}
