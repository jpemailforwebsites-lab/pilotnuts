import { mapBudgetGroups, seasonOf, type BudgetKind } from "./budget.ts";
import { activeVarietals } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { railForDoc, railStageName, reopenedWindows, routeOpen, stageIndex, suggestStage, type RailLog, type Route, type StageShare } from "./rail.ts";
import type { GddReport } from "./weather.ts";
import type { FieldDoc, Op } from "./types.ts";

/** Legacy per-field stage. Read only by the P8 migration below (P7.2). */

const KEY = "fv.budgetStage.v1";

type Saved = Record<string, Partial<Record<BudgetKind, string>>>;

function readAll(): Saved {
  if (typeof window === "undefined") return {};
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || "{}") as Saved;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

/* ONE_RAIL B1: the stage lives on the varietal in the field doc (P7). */

/** A varietal's stage on its crop rail. Unset or unknown reads as the first stage (P8.1c). */
export function stageOf(doc: FieldDoc, varietalId: string): string {
  const pack = railForDoc(doc);
  const varietal = doc.varietals.find((item) => item.id === varietalId);
  return railStageName(pack, varietal?.stage?.name) ?? pack.stages[0].name;
}

/** The varietal.patch op that moves one varietal to a stage. Only Plan sends it (P2.1). */
export function setStage(doc: FieldDoc, varietalId: string, name: string, today: string, nowIso: string): Op | null {
  const railName = railStageName(railForDoc(doc), name);
  const varietal = activeVarietals(doc).find((item) => item.id === varietalId);
  if (!railName || !varietal) return null;
  const stage: { name: string; season: number; setAt: string; setBy: "user"; display?: string } = {
    name: railName,
    season: seasonOf(today, doc.lat),
    setAt: nowIso,
    setBy: "user",
  };
  if (name !== railName) stage.display = name;
  return {
    id: crypto.randomUUID(),
    fieldId: doc.id,
    type: "varietal.patch",
    baseVersion: doc.version,
    stageMove: true,
    varietal: { ...varietal, stage },
  };
}

/**
 * P8: one saved per-field value (foliar as-is, else soil mapped) copied to every active
 * varietal with no stage. A set stage is never overwritten. Re-running is a no-op.
 */
export function planStageMigration(doc: FieldDoc, saved: Partial<Record<BudgetKind, string>> | undefined, today: string, nowIso: string): Op[] {
  const pack = railForDoc(doc);
  const name = railStageName(pack, saved?.foliar) ?? railStageName(pack, saved?.soil);
  if (!name) return [];
  return activeVarietals(doc)
    .filter((item) => !item.stage)
    .map((item) => ({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "varietal.patch" as const,
      baseVersion: doc.version,
      varietal: { ...item, stage: { name, season: seasonOf(today, doc.lat), setAt: nowIso, setBy: "migration" as const } },
    }));
}

/** Reads fv.budgetStage.v1 once per field; drops the field's entry after every op saved (P8.3). */
export function runStageMigration(doc: FieldDoc, commit: (op: Op) => { ok: boolean }, today: string, nowIso: string): void {
  if (typeof window === "undefined") return;
  const all = readAll();
  const saved = all[doc.id];
  if (!saved) return;
  const ops = planStageMigration(doc, saved, today, nowIso);
  const allSaved = ops.every((op) => commit(op).ok);
  const pack = railForDoc(doc);
  const usable = railStageName(pack, saved.foliar) ?? railStageName(pack, saved.soil);
  if (!allSaved || (!usable && activeVarietals(doc).some((item) => !item.stage))) return;
  delete all[doc.id];
  window.localStorage.setItem(KEY, JSON.stringify(all));
}

/** Each varietal's stage and acres, for pace across a view (Section 9a). */
export function stageShares(doc: FieldDoc, varietalIds: readonly string[]): StageShare[] {
  const groups = mapBudgetGroups(doc);
  return varietalIds.map((id) => ({ stage: stageOf(doc, id), acres: groups.find((group) => group.id === `varietal:${id}`)?.acres ?? 0 }));
}

/** Stage names for a view: one name per varietal, never one field stage (U9). */
export function stagesText(doc: FieldDoc, varietalIds: readonly string[]): string {
  return [...new Set(varietalIds.map((id) => stageOf(doc, id)))].join(" · ");
}

/* ONE_RAIL B3: gate windows read the varietal's stage and its pheno logs (G-WIN, X1). */

/** A varietal's pheno logs in the season of a date (G-SEASON). */
export function varietalLogs(doc: FieldDoc, varietalId: string, date: string): RailLog[] {
  const season = seasonOf(date, doc.lat);
  return doc.phenology
    .filter((entry) => entry.varietalId === varietalId && seasonOf(entry.date, doc.lat) === season)
    .map((entry) => ({ kind: entry.kind, date: entry.date }));
}

/** May this route apply this nutrient to this varietal on this date? */
export function routeOpenFor(doc: FieldDoc, varietalId: string, route: Route, nutrient: string, date: string): boolean {
  return routeOpen(railForDoc(doc), route, nutrient, stageOf(doc, varietalId), varietalLogs(doc, varietalId, date), date);
}

/**
 * Gate windows an op would reopen, by label, for a confirm before it saves (Gauge note 1):
 * a stage set back, or a bloom, set or veraison log deleted or edited. Moving forward and
 * adding a log never reopen anything.
 */
export function reopenedByOp(doc: FieldDoc, op: Op, today: string): string[] {
  if (op.fieldId !== doc.id) return [];
  if (op.type !== "pheno.upsert" && op.type !== "pheno.delete" && op.type !== "varietal.patch") return [];
  const result = applyOp(doc, op);
  if (!result.ok) return [];
  const pack = railForDoc(doc);
  const names = new Set<string>();
  for (const varietal of activeVarietals(doc)) {
    const before = { stage: stageOf(doc, varietal.id), logs: varietalLogs(doc, varietal.id, today) };
    const after = { stage: stageOf(result.doc, varietal.id), logs: varietalLogs(result.doc, varietal.id, today) };
    if (stageIndex(pack, after.stage) > stageIndex(pack, before.stage)) continue;
    for (const name of reopenedWindows(pack, before, after, today)) names.add(name);
  }
  return [...names];
}

/* ONE_RAIL B4: the Data page's suggestion for one varietal. Never written anywhere (P1.3). */

/** GDD counts only from Apr 1, base 50 F, plain, as the thresholds were fit (Appendix D). */
export function suggestFor(doc: FieldDoc, varietalId: string, today: string, gdd: GddReport | null): { stage: string; from: "season" | "log" | "gdd" } | null {
  const varietal = activeVarietals(doc).find((item) => item.id === varietalId);
  if (!varietal) return null;
  return suggestStage(railForDoc(doc), {
    stage: stageOf(doc, varietalId),
    stageSeason: varietal.stage?.season ?? null,
    season: seasonOf(today, doc.lat),
    cultivar: varietal.name,
    logs: varietalLogs(doc, varietalId, today),
    gdd: gdd && gdd.mode === "apr1" ? gdd.plain : null,
  });
}
