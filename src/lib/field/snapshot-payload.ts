import { scopeSummary, seasonTable, planBasisLine, PLAN_NUTRIENTS } from "./season-plan.ts";
import { appliedRead } from "./nutrient-ledger.ts";
import { labSeason, reportsFor, type LabReport } from "./plan-evidence.ts";
import { seasonPicks, seasonTons } from "./harvest-picks.ts";
import { type Nutrient } from "./budget.ts";
import type { FieldDoc, RipenessSample } from "./types.ts";

function linkedSample(doc: FieldDoc, harvestId: string, date: string, varietalId: string): RipenessSample | undefined {
  const byId = doc.ripeness.find((s) => s.id === `ripe-${harvestId}`);
  if (byId) return byId;
  return doc.ripeness.find(
    (s) => s.date === date && (s.varietalId || "") === varietalId && s.method === "harvest"
  );
}

export function buildSnapshotPayload(doc: FieldDoc, varietalId: string | null, season: number) {
  const scopeId = varietalId || "field";
  const summary = scopeSummary(doc, scopeId);
  const table = seasonTable(doc, scopeId, season);
  const soil: Record<string, { planned: number | null; applied: number; left: number | null }> = {};
  const foliar: Record<string, { planned: number | null; applied: number; left: number | null }> = {};
  for (const nutrient of PLAN_NUTRIENTS) {
    const row = table.find((r) => r.nutrient === nutrient);
    const soilApplied = appliedRead(doc, "soil", scopeId, nutrient as Nutrient, season).amount;
    const foliarApplied = appliedRead(doc, "foliar", scopeId, nutrient as Nutrient, season).amount;
    soil[nutrient] = { planned: row?.plannedLb ?? null, applied: soilApplied, left: row?.leftLb ?? null };
    foliar[nutrient] = { planned: null, applied: foliarApplied, left: null };
  }
  const labReports = reportsFor(doc.id, scopeId).filter((r) => labSeason(r, doc.lat) === season);
  const newestLab = (kind: LabReport["kind"]): string | null => {
    let best: LabReport | null = null;
    for (const r of labReports) {
      if (r.kind !== kind) continue;
      if (!best || r.date > best.date || (r.date === best.date && r.savedAt > best.savedAt)) best = r;
    }
    return best?.id ?? null;
  };
  const soilLab = newestLab("soil");
  const tissueLab = newestLab("tissue");
  const labs = labReports
    .map((r) => ({ id: r.id, kind: r.kind, tissue: r.tissue, timing: r.timing ?? "", date: r.date }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id.localeCompare(b.id)));
  const varietal = varietalId ? doc.varietals.find((v) => v.id === varietalId) : null;
  const yieldKey = String(season);
  const pickScope = varietalId || "field";
  const picks = seasonPicks(doc, pickScope, season).map((p) => {
    const sample = linkedSample(doc, p.id, p.date, p.varietalId);
    return {
      id: p.id,
      date: p.date,
      varietalId: p.varietalId,
      tons: p.tons,
      brixTenths: p.brixTenths ?? null,
      yan: sample?.yan ?? null,
      ph: sample?.ph ?? null,
      ta: sample?.ta ?? null,
    };
  });
  const only = picks.length === 1 ? picks[0]! : null;
  let harvest: {
    tons: number;
    picks: typeof picks;
    brixTenths: number | null;
    yan: number | null;
    ph: number | null;
    ta: number | null;
  } | null = null;
  if (picks.length) {
    harvest = {
      tons: seasonTons(doc, pickScope, season) ?? 0,
      picks,
      brixTenths: only ? only.brixTenths : null,
      yan: only ? only.yan : null,
      ph: only ? only.ph : null,
      ta: only ? only.ta : null,
    };
  }
  const vigorNewest = new Map<string, { varietalId: string; read: string; vigor: string; savedAt: string }>();
  for (const row of doc.vigor ?? []) {
    if (row.season !== season) continue;
    if (varietalId && row.varietalId !== varietalId) continue;
    const key = `${row.varietalId}|${row.read}`;
    const have = vigorNewest.get(key);
    if (!have || row.savedAt >= have.savedAt) vigorNewest.set(key, { varietalId: row.varietalId, read: row.read, vigor: row.vigor, savedAt: row.savedAt });
  }
  const vigorRows = [...vigorNewest.values()]
    .sort((a, b) => (a.varietalId === b.varietalId ? a.read.localeCompare(b.read) : a.varietalId.localeCompare(b.varietalId)))
    .map((row) => ({ varietalId: row.varietalId, read: row.read, vigor: row.vigor }));
  return {
    soil,
    foliar,
    planBasis: table[0] ? planBasisLine(table[0], "soil", summary.acres) : "",
    labIds: { soil: soilLab, tissue: tissueLab },
    labs,
    acres: summary.acres,
    vineCount: summary.vines,
    yearPlanted: varietal?.yearPlanted ?? null,
    rootstock: varietal?.rootstock ?? null,
    lastYield: varietal?.lastYield?.[yieldKey]?.tons ?? doc.lastYield?.[yieldKey]?.tons ?? null,
    harvest,
    vigor: vigorRows,
  };
}
