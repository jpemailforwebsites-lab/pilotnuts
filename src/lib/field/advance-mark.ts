/**
 * Budbreak and harvest marks asked when Plan advances to those stages.
 * A mark is a record. It does not move any other varietal's stage.
 */
import { seasonOf } from "./budget.ts";
import { displayIndex } from "./phenology.ts";
import { harvestRates, plantedSnapshot } from "./season.ts";
import type { FieldDoc, HarvestRecord, PhenoEntry, PhenoKind } from "./types.ts";

export function advanceSheetFor(fromStage: string, toStage: string): "budbreak" | "harvest" | null {
  const from = displayIndex(fromStage);
  const to = displayIndex(toStage);
  if (from < 0 || to <= from) return null;
  if (toStage === "Budbreak") return "budbreak";
  if (toStage === "Harvest") return "harvest";
  return null;
}

export function seasonPheno(doc: FieldDoc, varietalId: string, kind: PhenoKind, season: number): PhenoEntry | null {
  const hits = doc.phenology.filter((entry) => entry.varietalId === varietalId && entry.kind === kind && seasonOf(entry.date, doc.lat) === season);
  return hits.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0] ?? null;
}

export function seasonHarvest(doc: FieldDoc, varietalId: string, season: number): HarvestRecord | null {
  const hits = doc.harvests.filter((record) => record.varietalId === varietalId && seasonOf(record.date, doc.lat) === season);
  return hits.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0] ?? null;
}

/** One budbreak per varietal per season. A same-season entry keeps its id. */
export function budbreakEntry(doc: FieldDoc, varietalId: string, season: number, date: string, id: string): PhenoEntry {
  const existing = seasonPheno(doc, varietalId, "budbreak", season);
  return { id: existing?.id || id, varietalId, kind: "budbreak", date, note: existing?.note ?? "" };
}

export type BudbreakPlan = {
  entries: PhenoEntry[];
  /** The only varietal whose stage moves. */
  stageVarietalId: string;
};

export function budbreakPlan(
  doc: FieldDoc,
  advancedId: string,
  marks: readonly { varietalId: string; date: string }[],
  season: number,
  ids: readonly string[],
): BudbreakPlan {
  return {
    stageVarietalId: advancedId,
    entries: marks.map((mark, index) => budbreakEntry(doc, mark.varietalId, season, mark.date, ids[index] || `budbreak-${index}`)),
  };
}

export function advanceWithoutDate(advancedId: string): BudbreakPlan {
  return { stageVarietalId: advancedId, entries: [] };
}

export function harvestRecord(
  doc: FieldDoc,
  varietalId: string,
  season: number,
  date: string,
  tons: number,
  id: string,
  extra?: { brixTenths?: number | null; note?: string },
): HarvestRecord {
  const existing = seasonHarvest(doc, varietalId, season);
  const fresh = plantedSnapshot(doc, varietalId);
  const noteSource = extra && "note" in extra ? extra.note : existing?.note;
  const note = (noteSource ?? "").trim().slice(0, 500);
  const brix = extra && "brixTenths" in extra ? extra.brixTenths : existing?.brixTenths;
  const brixOk = brix != null && Number.isInteger(brix) && brix >= 0 && brix <= 400;
  return {
    id: existing?.id || id,
    date,
    varietalId,
    tons,
    plantedAcres: existing ? existing.plantedAcres : fresh.acres,
    plantedVines: existing ? existing.plantedVines : Math.round(fresh.vines),
    ...(note ? { note } : {}),
    ...(brixOk ? { brixTenths: brix } : {}),
  };
}

export type HarvestPlan = {
  records: HarvestRecord[];
  stageVarietalId: string;
};

/** Skip is simply absent from `marks`. An existing pick keeps its stored acre and vine snapshot. */
export function harvestPlan(
  doc: FieldDoc,
  advancedId: string,
  marks: readonly { varietalId: string; date: string; tons: number; brixTenths?: number | null; note?: string }[],
  season: number,
  ids: readonly string[],
): HarvestPlan {
  return {
    stageVarietalId: advancedId,
    records: marks.map((mark, index) => harvestRecord(
      doc,
      mark.varietalId,
      season,
      mark.date,
      mark.tons,
      ids[index] || `harvest-${index}`,
      mark,
    )),
  };
}

/** Same hint as the harvest list: pounds per vine over 15. */
export function heavyPickHint(record: Pick<HarvestRecord, "tons" | "plantedAcres" | "plantedVines">): string {
  const rates = harvestRates(record);
  return rates.lbPerVine != null && rates.lbPerVine > 15 ? "check entry" : "";
}
