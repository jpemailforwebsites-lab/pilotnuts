/**
 * Plan · Water landing. Valve chips, a varietal filter, and drippers per varietal.
 * Need gallons stay in fieldWeek. This file only splits them by the drippers on each vine.
 */
import { activeValves } from "./doc.ts";
import { SQ_FT_PER_ACRE } from "./math.ts";
import { seasonOf } from "./budget.ts";
import type { FieldDoc, Valve } from "./types.ts";
import { hoursToMeet, needHoursText, runVolume, valveFlow, vinesOnValve, vinesOnValveAndVarietal } from "./water.ts";
import { GAL_PER_ACRE_INCH } from "./water-credit.ts";
import { screenVolume } from "./screen-volume.ts";

export type DripLine = {
  id: string;
  name: string;
  color: string;
  vines: number;
  emitters: number;
  gph: number;
  galHr: number;
  share: number;
  needGal: number | null;
  needHours: number | null;
  needHoursText: string;
  runGal: number | null;
  /** No varietal rate and no stored valve rate. Not a share of the water. */
  missing?: boolean;
};

/** One valve, split by each varietal's own emitters × gph, after capped drippers. */
export function dripLines(
  doc: FieldDoc,
  valve: Valve,
  date: string,
  needs: ReadonlyMap<string, number | null>,
  runHours: number | null,
): { lines: DripLine[]; galHr: number } {
  const flow = valveFlow(doc, valve, date);
  const lines = flow.lines.map((line) => {
    const varietal = doc.varietals.find((item) => item.id === line.varietalId);
    const need = needs.get(line.varietalId) ?? null;
    const hours = line.missing || need == null ? null : hoursToMeet(need, line.emitters, line.gph);
    return {
      id: line.varietalId,
      name: line.name || varietal?.name || "Varietal",
      color: varietal?.color || "#9caf88",
      vines: line.vines,
      emitters: line.emitters,
      gph: line.gph,
      galHr: line.galHr,
      share: line.missing || !(flow.galHr > 0) ? 0 : line.galHr / flow.galHr,
      needGal: need,
      needHours: hours,
      needHoursText: hours == null ? "" : needHoursText(hours),
      runGal: line.missing || runHours == null ? null : runHours * line.emitters * line.gph,
      ...(line.missing ? { missing: true } : {}),
    };
  });
  return { lines, galHr: flow.galHr };
}

export type UseValve = {
  id: string;
  name: string;
  color: string;
  gallons: number;
  inches: number;
  share: number;
  whole: boolean;
};

export type WaterUse = {
  inches: number;
  gallons: number;
  lastInches: number;
  lastGallons: number;
  phrase: string;
  valves: UseValve[];
  months: number[];
};

function vineAcres(doc: FieldDoc, vines: number): number {
  const ft = doc.vineFt * doc.rowFt * vines;
  if (!(ft > 0)) return 0;
  return ft / SQ_FT_PER_ACRE;
}

function depthIn(gallons: number, acres: number): number {
  if (!(acres > 0) || !(gallons > 0)) return 0;
  return (gallons / GAL_PER_ACRE_INCH) / acres;
}

/** Applied water for a season. A varietal gets its flow share of each valve. A valve id keeps that valve only. Inches use vine spacing, not the acre override. A deleted valve keeps the gallons logged on its runs. */
export function waterUse(doc: FieldDoc, season: number, varietalId: string | null, valveId: string | null = null): WaterUse {
  const valves = useValves(doc, season, varietalId, valveId);
  const priorValves = useValves(doc, season - 1, varietalId, valveId);
  const rows = valves.map((valve) => useValve(doc, valve, season, varietalId));
  const prior = priorValves.map((valve) => useValve(doc, valve, season - 1, varietalId));
  const gallons = rows.reduce((sum, row) => sum + row.gallons, 0);
  const lastGallons = prior.reduce((sum, row) => sum + row.gallons, 0);
  const vines = valves.reduce((sum, valve) => sum + vineCount(doc, valve, season, varietalId), 0);
  const lastVines = priorValves.reduce((sum, valve) => sum + vineCount(doc, valve, season - 1, varietalId), 0);
  const inches = depthIn(gallons, vineAcres(doc, vines));
  const lastInches = depthIn(lastGallons, vineAcres(doc, lastVines || vines));
  return {
    inches,
    gallons,
    lastInches,
    lastGallons,
    phrase: comparePhrase(inches, lastInches),
    valves: rows.filter((row) => row.gallons > 0),
    months: monthGallons(doc, season, varietalId, valveId),
  };
}

function useValves(doc: FieldDoc, season: number, varietalId: string | null, valveId: string | null): Valve[] {
  const live = new Set(activeValves(doc).map((valve) => valve.id));
  const out: Valve[] = [];
  for (const valve of doc.valves) {
    if (valveId && valve.id !== valveId) continue;
    const ran = doc.runs.some((run) => run.status === "ran" && run.valveId === valve.id && !!run.date && seasonOf(run.date, doc.lat) === season);
    if (valve.deletedAt && !ran) continue;
    if (!valve.deletedAt && !live.has(valve.id)) continue;
    if (varietalId) {
      const vines = vinesOnValveAndVarietal(doc, valve.id, varietalId);
      const logged = doc.runs.some((run) => run.valveId === valve.id && (run.flow?.byVarietal[varietalId] ?? 0) > 0);
      if (vines <= 0 && !logged) continue;
    }
    out.push(valve);
  }
  return out;
}

function useValve(doc: FieldDoc, valve: Valve, season: number, varietalId: string | null): UseValve {
  let gallons = 0;
  let valveGallons = 0;
  for (const run of doc.runs) {
    if (run.status !== "ran" || run.valveId !== valve.id || !run.date || seasonOf(run.date, doc.lat) !== season) continue;
    const total = runVolume(doc, run, "field");
    if (!(total > 0)) continue;
    valveGallons += total;
    gallons += varietalId ? runVolume(doc, run, varietalId) : total;
  }
  const share = !varietalId ? 1 : valveGallons > 0 ? gallons / valveGallons : 0;
  const vines = vineCount(doc, valve, season, varietalId);
  return {
    id: valve.id,
    name: valve.name,
    color: valve.color,
    gallons,
    inches: depthIn(gallons, vineAcres(doc, vines)),
    share,
    whole: !varietalId || share >= 0.995,
  };
}

function monthGallons(doc: FieldDoc, season: number, varietalId: string | null, valveId: string | null): number[] {
  const months = Array.from({ length: 12 }, () => 0);
  for (const valve of useValves(doc, season, varietalId, valveId)) {
    for (const run of doc.runs) {
      if (run.status !== "ran" || run.valveId !== valve.id || !run.date || seasonOf(run.date, doc.lat) !== season) continue;
      const total = runVolume(doc, run, "field");
      if (!(total > 0)) continue;
      const share = varietalId ? runVolume(doc, run, varietalId) : total;
      const month = Number(run.date.slice(5, 7)) - 1;
      if (month >= 0 && month < 12) months[month] += share;
    }
  }
  return months;
}

function valveVines(doc: FieldDoc, valveId: string): number {
  return vinesOnValve(doc, valveId).planted;
}

/** Planted vines still on the map, or the count stored when the run was logged. */
function vineCount(doc: FieldDoc, valve: Valve, season: number, varietalId: string | null): number {
  const live = varietalId ? vinesOnValveAndVarietal(doc, valve.id, varietalId) : valveVines(doc, valve.id);
  if (live > 0) return live;
  let stored = 0;
  for (const run of doc.runs) {
    if (run.valveId !== valve.id || run.status !== "ran" || !run.date || seasonOf(run.date, doc.lat) !== season) continue;
    const vines = run.flow?.vines ?? 0;
    if (vines > stored) stored = vines;
  }
  if (!varietalId || !(stored > 0)) return stored;
  const rate = doc.runs.find((run) => run.valveId === valve.id && (run.flow?.byVarietal[varietalId] ?? 0) > 0);
  const gal = rate?.flow?.galHr ?? 0;
  const part = rate?.flow?.byVarietal[varietalId] ?? 0;
  return gal > 0 ? stored * (part / gal) : stored;
}

export function comparePhrase(thisIn: number, lastIn: number): string {
  if (!(lastIn > 0) && !(thisIn > 0)) return "nothing logged yet";
  if (!(lastIn > 0)) return "no last year yet";
  const gap = lastIn - thisIn;
  if (gap > 1) return "under last year";
  if (gap > 0.05) return "a little under last year";
  if (thisIn - lastIn > 1) return "over last year";
  if (thisIn - lastIn > 0.05) return "a little over last year";
  return "level with last year";
}

export function gallonsText(gallons: number): string {
  if (!Number.isFinite(gallons) || gallons <= 0) return "0 gal";
  return screenVolume(gallons, "gal");
}
