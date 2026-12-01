/**
 * Theory line for Plan. Crop, acres, stage, and send count come from the field.
 * Nothing here is a fertilizer rate.
 */
import { mapBudgetGroups, seasonOf, sendSeason } from "./budget.ts";
import { activeVarietals } from "./doc.ts";
import { planAcres } from "./math.ts";
import { fieldStage } from "./phenology.ts";
import { creditOf, scopeCrop, typedYieldTons, type CropKind } from "./season-plan.ts";
import { reportTitle, isPlanPetiole } from "./plan-evidence.ts";
import { seasonTons } from "./harvest-picks.ts";
import { NUTRIENT_KEYS, type FieldDoc, type NutrientKey, type VigorPrompt } from "./types.ts";
import { blockStageOf, effectiveAge, isBaby } from "./baby-block.ts";
import { vigorScopeChip } from "./vigor.ts";

export type TheoryGap = "crop" | "acres" | "stage";

export type TheoryLine = {
  crop: CropKind | null;
  cropLabel: string;
  acres: number;
  stage: string | null;
  /** Set on the whole-field line when blocks are not on the same stage. Dots, never the word Stage. */
  stageDots?: { id: string; name: string; color: string; stage: string }[];
  sends: number;
  missing: TheoryGap[];
};

function cropLabel(_crop: CropKind): string {
  return "Wine grapes";
}

/** Plan acres. The field is planted vines × cell area, or the typed acreage when nothing is marked. A varietal is its own planted vines × cell area. */
export function theoryAcres(doc: FieldDoc, scopeId: string): number {
  if (scopeId === "field") return planAcres(doc);
  return mapBudgetGroups(doc).find((group) => group.id === `varietal:${scopeId}`)?.acres ?? 0;
}

function shownStage(doc: FieldDoc, scopeId: string, season: number): string {
  const field = fieldStage(doc, season);
  if (scopeId === "field") return field ?? "Dormant";
  const varietal = doc.varietals.find((item) => item.id === scopeId && !item.deletedAt);
  if (!varietal) return field ?? "Dormant";
  if (isBaby(effectiveAge(varietal, season))) return blockStageOf(varietal, season, field);
  return field ?? "Dormant";
}

/** Whole field uses one name when every block agrees, otherwise the varietal dots. A new block is Dormant. */
function stageName(doc: FieldDoc, scopeId: string, season: number): { stage: string | null; stageDots?: TheoryLine["stageDots"] } {
  if (scopeId !== "field") return { stage: shownStage(doc, scopeId, season) };
  const live = activeVarietals(doc);
  if (live.length === 0) return { stage: shownStage(doc, "field", season) };
  const rows = live.map((item) => ({
    id: item.id,
    name: item.name,
    color: item.color,
    stage: shownStage(doc, item.id, season),
  }));
  const first = rows[0]?.stage ?? "Dormant";
  if (rows.every((row) => row.stage === first)) return { stage: first };
  return { stage: null, stageDots: rows };
}

/** Application events this season that already belong to the scope. Same grouping as Data. */
export function theorySends(doc: FieldDoc, scopeId: string, season: number): number {
  const rows = [
    ...doc.fertilizers.map((row) => ({ id: row.id, date: row.date, planSeason: row.planSeason, varietalId: row.varietalId, allocations: row.allocations, eventId: row.eventId, route: "soil" as const })),
    ...doc.sprays.map((row) => ({ id: row.id, date: row.date, planSeason: row.planSeason, varietalId: row.varietalId, allocations: row.allocations, eventId: row.eventId, route: "foliar" as const })),
  ];
  const seen = new Set<string>();
  let count = 0;
  for (const row of rows) {
    const key = `${row.route}:${row.eventId || row.id}`;
    if (seen.has(key)) continue;
    if (!row.date || sendSeason(row, doc.lat) !== season) continue;
    const siblings = rows.filter((item) => item.route === row.route);
    const credit = creditOf(doc, row, scopeId, siblings);
    if (!(credit.factor > 0)) continue;
    seen.add(key);
    count += 1;
  }
  return count;
}

export function theoryLine(doc: FieldDoc, scopeId: string, season: number): TheoryLine {
  const crop = scopeCrop(doc, scopeId);
  const acres = theoryAcres(doc, scopeId);
  const named = stageName(doc, scopeId, season);
  const missing: TheoryGap[] = [];
  if (!(acres > 0)) missing.push("acres");
  if (!named.stage && !(named.stageDots && named.stageDots.length > 0)) missing.push("stage");
  return {
    crop,
    cropLabel: cropLabel(crop),
    acres,
    stage: named.stage,
    ...(named.stageDots ? { stageDots: named.stageDots } : {}),
    sends: theorySends(doc, scopeId, season),
    missing,
  };
}

export type PlanVarietalPart = {
  id: string;
  name: string;
  acres: number;
  target: string;
};

function brixText(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** One chip per varietal. Field acres on the row are the sum of these chips. */
export function planVarietalParts(doc: FieldDoc): { parts: PlanVarietalPart[]; fieldAcres: number } {
  const parts = activeVarietals(doc).map((item) => ({
    id: item.id,
    name: item.name,
    acres: theoryAcres(doc, item.id),
    target: `${brixText(item.targets.brixLo)}–${brixText(item.targets.brixHi)} Bx`,
  }));
  const varietalAcres = parts.reduce((sum, part) => sum + part.acres, 0);
  const fieldAcres = theoryAcres(doc, "field");
  const open = Math.round((fieldAcres - varietalAcres) * 1000) / 1000;
  if (open > 0.0005) parts.push({ id: "", name: "Open rows", acres: open, target: "No varietal" });
  const shown = parts.reduce((sum, part) => sum + part.acres, 0);
  return { parts, fieldAcres: shown };
}

export type ChipState = "done" | "due" | "missing" | "stale";
export type ChipId = "soil" | "yield" | "petiole" | "vigor";

/** A lab row the chip can see. Device evidence stays out of the field doc (F1). */
export type ChipReport = {
  scopeId: string;
  kind: "soil" | "tissue";
  tissue?: "petiole" | "blade" | "";
  date: string;
  /** Used only when the sample/report date is blank. */
  savedAt?: string;
  depth?: string;
  results?: readonly { nutrient: string; value?: string }[];
  texture?: string;
  timing?: "bloom" | "veraison" | "";
  lab?: string;
};

export type TestChipSettings = {
  /** Null until a retest interval is cited (U4). Stale never fires while this is null. */
  soilRetestYears: number | null;
  labReports?: readonly ChipReport[];
  /** Needed only when a day count is set. Stage timing does not use it. */
  today?: string;
  vigorPrompt?: VigorPrompt | null;
};

export type TestChip = {
  id: ChipId;
  group: "carried" | "season";
  name: string;
  sub: string;
  state: ChipState;
};

export type SoilFact = {
  present: boolean;
  year: string;
  date: string;
  depth: string;
  values: number;
  seasonsOld: number | null;
  nutrients: string[];
  texture: string | null;
  textureFrom: "lab" | "jar" | null;
  state: ChipState;
  title: string;
};

export type PlanStrip = { action: "Rate" | "Fix" | "Add"; label: string };

const NUTRIENT_WORD: Record<NutrientKey, string> = {
  N: "Nitrogen", P: "Phosphorus", K: "Potassium", Ca: "Calcium", Mg: "Magnesium",
  S: "Sulfur", Zn: "Zinc", B: "Boron", Mn: "Manganese", Fe: "Iron", Cu: "Copper",
};

function scopeHit(recordScope: string, scopeId: string): boolean {
  const id = recordScope || "field";
  if (scopeId === "field") return true;
  return id === scopeId || id === "field";
}

function nutrientCode(raw: string): NutrientKey | null {
  const text = raw.trim();
  if ((NUTRIENT_KEYS as readonly string[]).includes(text)) return text as NutrientKey;
  const hit = NUTRIENT_KEYS.find((key) => NUTRIENT_WORD[key].toLowerCase() === text.toLowerCase());
  return hit ?? null;
}

function seasonsOld(date: string, season: number, lat: number | null | undefined): number | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
  const then = seasonOf(date, lat);
  if (!Number.isFinite(then)) return null;
  return Math.max(0, season - then);
}

function soilState(present: boolean, age: number | null, retestYears: number | null): ChipState {
  if (!present) return "missing";
  if (retestYears != null && retestYears >= 0 && age != null && age >= retestYears) return "stale";
  return "done";
}

type SoilHit = {
  date: string;
  depth: string;
  values: number;
  nutrients: NutrientKey[];
  texture: string | null;
  title: string;
};

function ageDate(date: string, savedAt?: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(date)) return date.slice(0, 10);
  const saved = (savedAt ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}/.test(saved) ? saved : "";
}

function soilHits(doc: FieldDoc, scopeId: string, reports: readonly ChipReport[]): SoilHit[] {
  const hits: SoilHit[] = [];
  for (const row of doc.soils) {
    if (row.kind !== "soil" || !scopeHit(row.varietalId, scopeId) || !row.date) continue;
    const code = row.element ? nutrientCode(row.element) : null;
    hits.push({
      date: row.date,
      depth: "",
      values: typeof row.value === "number" && Number.isFinite(row.value) ? 1 : 0,
      nutrients: code ? [code] : [],
      texture: null,
      title: reportTitle({ lab: row.lab, date: row.date }),
    });
  }
  for (const row of reports) {
    const dated = ageDate(row.date, row.savedAt);
    if (row.kind !== "soil" || !scopeHit(row.scopeId, scopeId) || !dated) continue;
    const nutrients: NutrientKey[] = [];
    let values = 0;
    let texture = row.texture?.trim() || null;
    for (const result of row.results ?? []) {
      if (result.nutrient.trim().toLowerCase() === "texture" && result.value?.trim()) {
        texture = result.value.trim();
        continue;
      }
      const code = nutrientCode(result.nutrient);
      if (!code) continue;
      if (result.value != null && result.value.trim() === "") continue;
      values += 1;
      if (!nutrients.includes(code)) nutrients.push(code);
    }
    hits.push({ date: dated, depth: row.depth?.trim() || "", values, nutrients, texture, title: reportTitle({ lab: row.lab, date: dated }) });
  }
  return hits.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** Varietal-first total tons for the season being viewed (FX-11): seasonTons, the rule dosing and snapshots use. */
function tonsInSeason(doc: FieldDoc, scopeId: string, season: number): number | null {
  return seasonTons(doc, scopeId, season);
}

/** Yield chip for the plan. A harvest in the season being viewed replaces "not saved". */
export function planYieldChip(doc: FieldDoc, scopeId: string, season: number, settings: TestChipSettings): TestChip {
  const current = tonsInSeason(doc, scopeId, season);
  if (current != null) {
    return { id: "yield", group: "carried", name: `Yield ${season}`, sub: tonsText(current), state: "done" };
  }
  // Same varietal-first rule as this season, so a Whole field pick plus varietal picks is not added twice.
  const prior = tonsInSeason(doc, scopeId, season - 1);
  if (prior != null) {
    return { id: "yield", group: "carried", name: `Yield ${season - 1}`, sub: tonsText(prior), state: "done" };
  }
  return testChips(doc, scopeId, season, settings).find((chip) => chip.id === "yield")!;
}

function tonsText(tons: number): string {
  const rounded = Math.round((tons + Number.EPSILON) * 100) / 100;
  const text = Math.abs(rounded) < 5e-7 ? "0" : rounded.toFixed(2).replace(/\.?0+$/, "");
  return `${text} t`;
}

function yieldTons(doc: FieldDoc, scopeId: string, season: number): number | null {
  let tons = 0;
  let any = false;
  for (const row of doc.harvests) {
    if (!row.date || seasonOf(row.date, doc.lat) !== season - 1) continue;
    if (scopeId !== "field" && row.varietalId !== scopeId) continue;
    if (!(row.tons >= 0) || !Number.isFinite(row.tons)) continue;
    tons += row.tons;
    any = true;
  }
  return any ? tons : null;
}

function sampleDate(date: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  if (!months[month - 1] || !(day > 0)) return date;
  return `${months[month - 1]} ${day}`;
}

function petioleSub(timing: string | undefined, date: string): string {
  if (timing === "bloom") return "Bloom";
  if (timing === "veraison") return "Veraison";
  return sampleDate(date);
}

function latestPetiole(doc: FieldDoc, scopeId: string, season: number, reports: readonly ChipReport[]): { sub: string } | null {
  const found: { date: string; sub: string }[] = [];
  for (const row of doc.soils) {
    if (row.kind !== "petiole" || !row.date || !scopeHit(row.varietalId, scopeId)) continue;
    if (seasonOf(row.date, doc.lat) !== season) continue;
    found.push({ date: row.date, sub: petioleSub(undefined, row.date) });
  }
  for (const row of reports) {
    if (!isPlanPetiole(row) || !row.date || !scopeHit(row.scopeId, scopeId)) continue;
    if (seasonOf(row.date, doc.lat) !== season) continue;
    found.push({ date: row.date, sub: petioleSub(row.timing, row.date) });
  }
  found.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return found[0] ?? null;
}

export function soilFact(doc: FieldDoc, scopeId: string, season: number, settings: TestChipSettings): SoilFact {
  const hit = soilHits(doc, scopeId, settings.labReports ?? [])[0] ?? null;
  const age = hit ? seasonsOld(hit.date, season, doc.lat) : null;
  const state = soilState(!!hit, age, settings.soilRetestYears);
  const texture = hit?.texture || null;
  const textureFrom = hit?.texture ? "lab" as const : null;
  return {
    present: !!hit,
    year: hit ? hit.date.slice(0, 4) : "",
    date: hit?.date ?? "",
    depth: hit?.depth ?? "",
    values: hit?.values ?? 0,
    seasonsOld: age,
    nutrients: hit?.nutrients ?? [],
    texture: texture || null,
    textureFrom,
    state,
    title: hit?.title ?? "",
  };
}

/** Four test chips. Soil and yield are carried in. Petiole and vigor are this season. */
export function testChips(doc: FieldDoc, scopeId: string, season: number, settings: TestChipSettings): TestChip[] {
  const soil = soilFact(doc, scopeId, season, settings);
  const harvested = yieldTons(doc, scopeId, season);
  const typed = harvested == null ? typedYieldTons(doc, scopeId, season) : null;
  const tons = harvested ?? typed;
  const petiole = latestPetiole(doc, scopeId, season, settings.labReports ?? []);
  const vigor = vigorScopeChip(doc, scopeId, season, settings, settings.today);
  return [
    {
      id: "soil",
      group: "carried",
      name: "Soil",
      sub: soil.present ? soil.year : "no report",
      state: soil.state,
    },
    {
      id: "yield",
      group: "carried",
      name: `Yield ${season - 1}`,
      sub: tons == null ? "not saved" : tonsText(tons),
      state: tons == null ? "missing" : "done",
    },
    {
      id: "petiole",
      group: "season",
      name: "Petiole",
      sub: petiole ? petiole.sub : "at bloom",
      state: petiole ? "done" : "missing",
    },
    {
      id: "vigor",
      group: "season",
      name: "Vigor",
      sub: vigor.sub,
      state: vigor.state,
    },
  ];
}

/** One next step. Due vigor, then a theory gap, then a missing soil. Hidden when none of those are open. */
export function nextStrip(input: {
  scopeId: string;
  vigor: { id: string; name: string; state: ChipState }[];
  theoryMissing: TheoryGap[];
  soil: ChipState;
}): PlanStrip | null {
  const due = input.scopeId === "field"
    ? input.vigor.find((item) => item.state === "due")
    : input.vigor.find((item) => item.id === input.scopeId && item.state === "due");
  if (due) return { action: "Rate", label: `Vigor · ${due.name}` };
  const gap = input.theoryMissing[0];
  if (gap) return { action: "Fix", label: `Theory · ${gap}` };
  if (input.soil === "missing") return { action: "Add", label: "Soil" };
  return null;
}
