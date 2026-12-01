import { cellIndex, countCells, isFieldSpace, isPlanted, parseCellKey } from "./math.ts";
import type { FieldDoc, KcKey, Schedule, Valve, ValveSettings, Varietal, WaterPrefs, WaterRun } from "./types.ts";
import { DEFAULT_DRIP } from "./types.ts";
import { isDateOnly, isMonthDay } from "./units.ts";
import { readPlanSeason } from "./budget.ts";

/** gal/hr × this / ft² = in/hr. Spec constant, not derived from the ET factor. */
export const IN_PER_GAL_FT2 = 1.6046;
/** in × ft² × this = gallons. Used for ET demand only. */
export const GAL_PER_IN_FT2 = 0.6234;
export const MM_PER_IN = 25.4;
export const CANOPY_KC_PER_PCT = 0.017;

export const KC_BANDS: Record<KcKey, { label: string; low: number; high: number }> = {
  dormant: { label: "Dormant", low: 0.1, high: 0.2 },
  bud: { label: "Bud break", low: 0.2, high: 0.3 },
  shoot: { label: "Shoot growth", low: 0.3, high: 0.5 },
  bloom: { label: "Bloom / set", low: 0.5, high: 0.7 },
  veraison: { label: "Veraison", low: 0.7, high: 0.8 },
  ripening: { label: "Ripening", low: 0.6, high: 0.7 },
  post: { label: "Post-harvest", low: 0.3, high: 0.4 },
};

export type WeatherDay = {
  date: string;
  et0Mm: number | null;
  precipMm: number | null;
};

/** Stored rate on this date. Null when a noRate valve has no row. Older valves with no row still get the stored default. */
export function rateOn(valve: Pick<Valve, "settings" | "noRate">, date: string): ValveSettings | null {
  const rows = (valve.settings ?? []).filter((row) => row && isDateOnly(row.from));
  const eligible = rows.filter((row) => row.from <= date).sort((a, b) => (a.from < b.from ? 1 : -1));
  if (eligible[0]) return eligible[0];
  const earliest = [...rows].sort((a, b) => (a.from < b.from ? -1 : 1));
  if (earliest[0]) return earliest[0];
  if (valve.noRate) return null;
  return DEFAULT_DRIP;
}

export function settingsOn(valve: Pick<Valve, "settings" | "noRate">, date: string): ValveSettings {
  return rateOn(valve, date) ?? DEFAULT_DRIP;
}

export type VineCensus = { live: number; dead: number; baby: number; stunted: number; planted: number };

function census(doc: FieldDoc, match: (index: number) => boolean): VineCensus {
  const c = countCells(doc, match); return { live: c.live, dead: c.dead, baby: c.young, stunted: c.stunted, planted: c.vines };
}

/** In-field planted vines on a valve. A valve with no cells painted covers the whole field, so it counts the same vines Field and Home show. */
export function vinesOnValve(doc: FieldDoc, valveId: string): VineCensus {
  if (!valveId) return { live: 0, dead: 0, baby: 0, stunted: 0, planted: 0 };
  const direct = census(doc, (index) => doc.valveIds[index] === valveId);
  if (direct.planted > 0) return direct;
  const any = doc.valveIds.some((id) => id === valveId);
  if (any) return direct;
  return census(doc, () => true);
}

export function vinesOnVarietal(doc: FieldDoc, varietalId: string): VineCensus {
  if (!varietalId) return { live: 0, dead: 0, baby: 0, stunted: 0, planted: 0 };
  const direct = census(doc, (index) => doc.varietalIds[index] === varietalId);
  if (direct.planted > 0) return direct;
  const any = doc.varietalIds.some((id) => id === varietalId);
  if (any) return direct;
  return census(doc, () => true);
}

export function vinesOnValveAndVarietal(doc: FieldDoc, valveId: string, varietalId: string): number {
  if (!valveId || !varietalId) return 0;
  return census(doc, (index) => doc.valveIds[index] === valveId && doc.varietalIds[index] === varietalId).planted;
}

/** Nominal gal/hr. Dead vines count because the drippers still flow. Capped emitters do not. */
export function nominalGph(doc: FieldDoc, valve: Valve, date: string): number {
  return valveGalHr(doc, valve.id, date);
}

export type FlowLine = {
  varietalId: string;
  name: string;
  vines: number;
  emitters: number;
  gph: number;
  galHr: number;
  /** Varietal has no drippers and the valve has no stored row. Left out of gallons. */
  missing?: boolean;
};

/** Gal/hr from each vine's own rate, after capped drippers. A missing rate is not a line of flow. */
export function valveFlow(doc: FieldDoc, valve: Valve, date: string): VineCensus & { galHr: number; lines: FlowLine[] } {
  const census = vinesOnValve(doc, valve.id);
  const lines: FlowLine[] = [];
  let galHr = 0;
  for (const varietal of doc.varietals) {
    if (varietal.deletedAt) continue;
    let vines = 0;
    let part = 0;
    let emitters = 0;
    let gph = 0;
    let missing = false;
    for (let i = 0; i < doc.valveIds.length; i += 1) {
      if (doc.valveIds[i] !== valve.id || doc.varietalIds[i] !== varietal.id) continue;
      if (!isPlanted(doc.states[i] ?? "vacant")) continue;
      vines += 1;
      const drip = cellDrip(doc, i, date);
      emitters = drip.emitters;
      gph = drip.gph;
      if (drip.missing) missing = true;
      else part += drip.galHr;
    }
    if (vines <= 0) continue;
    lines.push({ varietalId: varietal.id, name: varietal.name, vines, emitters, gph, galHr: part, ...(missing ? { missing: true } : {}) });
    galHr += part;
  }
  for (let i = 0; i < doc.valveIds.length; i += 1) {
    if (doc.valveIds[i] !== valve.id || doc.varietalIds[i]) continue;
    if (!isPlanted(doc.states[i] ?? "vacant")) continue;
    const drip = cellDrip(doc, i, date);
    if (!drip.missing) galHr += drip.galHr;
  }
  return { ...census, galHr, lines };
}

/** Next planned run. The app does not open the valve. */
export function nextRun(
  schedules: readonly Schedule[],
  valveId: string,
  today: string,
  nowTime: string,
): { date: string; time: string; minutes: number } | null {
  const mine = schedules.filter((item) => item.valveId === valveId);
  let best: { date: string; time: string; minutes: number } | null = null;
  for (let i = 0; i < 120; i += 1) {
    const date = addDays(today, i);
    for (const schedule of mine) {
      if (!scheduleOn(schedule, date)) continue;
      if (i === 0 && schedule.startTime <= nowTime) continue;
      if (!best || date < best.date || (date === best.date && schedule.startTime < best.time)) {
        best = { date, time: schedule.startTime, minutes: schedule.minutes };
      }
    }
    if (best && best.date === date) break;
  }
  return best;
}

const RUN_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Next planned runs, soonest first. Today's run is included only when it is still ahead of now. */
export function comingRuns(
  schedules: readonly Schedule[],
  valveId: string,
  today: string,
  nowTime: string,
  limit = 3,
): { date: string; time: string; minutes: number }[] {
  const mine = schedules.filter((item) => item.valveId === valveId);
  const out: { date: string; time: string; minutes: number }[] = [];
  for (let i = 0; i < 120 && out.length < limit; i += 1) {
    const date = addDays(today, i);
    const day = mine
      .filter((schedule) => scheduleOn(schedule, date) && !(i === 0 && schedule.startTime <= nowTime))
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    for (const schedule of day) {
      out.push({ date, time: schedule.startTime, minutes: schedule.minutes });
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** "Mon and Thu", or "Every 3 days". */
export function scheduleCadence(schedule: Schedule): string {
  if (schedule.mode === "every") return `Every ${schedule.everyN} ${schedule.everyN === 1 ? "day" : "days"}`;
  const names = [...schedule.weekdays]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map((day) => RUN_DAYS[day] ?? "");
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Planned minutes for this valve, date and time. Null when nothing is scheduled then. */
export function plannedMinutesAt(schedules: readonly Schedule[], valveId: string, date: string, time: string): number | null {
  const key = timeKey(time);
  let minutes: number | null = null;
  for (const schedule of schedules) {
    if (schedule.valveId !== valveId || !scheduleOn(schedule, date)) continue;
    if (timeKey(schedule.startTime) !== key) continue;
    minutes = schedule.minutes;
  }
  return minutes;
}

function hourMinute(minutes: number, withM: boolean): string {
  const whole = Math.max(0, Math.round(minutes));
  const h = Math.floor(whole / 60);
  const m = String(whole % 60).padStart(2, "0");
  return withM ? `${h} h ${m} m` : `${h} h ${m}`;
}

/** "2 h 42 m". "1 h 00 m" when the minutes are zero. */
export function runLengthText(minutes: number): string {
  return hourMinute(minutes, true);
}

/** "Ran short · 1 h 00 of 1 h 21". */
export function ranShortText(actual: number, planned: number): string {
  return `Ran short · ${hourMinute(actual, false)} of ${hourMinute(planned, false)}`;
}

/** Device name when one is stored. Otherwise "Skipped". */
export function skipFace(name: string | null | undefined): string {
  const text = (name ?? "").trim();
  return text ? `Skipped by ${text}` : "Skipped";
}

const WEEK_MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** "THIS WEEK", "NOV 2 – 8", or "OCT 26 – NOV 1". */
export function weekSpanLabel(start: string, end: string, current: boolean): string {
  if (current) return "THIS WEEK";
  const sm = WEEK_MONTHS[Number(start.slice(5, 7)) - 1] ?? "";
  const em = WEEK_MONTHS[Number(end.slice(5, 7)) - 1] ?? "";
  const sd = Number(start.slice(8, 10));
  const ed = Number(end.slice(8, 10));
  if (sm === em) return `${sm} ${sd} – ${ed}`;
  return `${sm} ${sd} – ${em} ${ed}`;
}

export function applicationInHr(gph: number, areaFt2: number): number | null {
  if (!Number.isFinite(gph) || !Number.isFinite(areaFt2) || areaFt2 <= 0) return null;
  return (gph * IN_PER_GAL_FT2) / areaFt2;
}

export function perVineInHr(emitters: number, gph: number, vineFt: number, rowFt: number): number | null {
  const area = vineFt * rowFt;
  if (!Number.isFinite(emitters) || !Number.isFinite(gph) || area <= 0) return null;
  return (emitters * gph * IN_PER_GAL_FT2) / area;
}

export function valveAreaFt2(doc: FieldDoc, valveId: string): number {
  return vinesOnValve(doc, valveId).planted * doc.vineFt * doc.rowFt;
}

export function valveApplicationInHr(doc: FieldDoc, valve: Valve, date: string): number | null {
  return applicationInHr(nominalGph(doc, valve, date), valveAreaFt2(doc, valve.id));
}

/** Gallons one vine received on this run. A logged split wins. Otherwise the valve's stored rate. A missing rate is zero. */
export function runGalPerVine(valve: Valve, run: WaterRun, vines?: number): number {
  if (run.status !== "ran") return 0;
  if (run.flow && Number.isFinite(run.flow.galHr) && vines && vines > 0) return (run.flow.galHr * (run.minutes / 60)) / vines;
  const settings = rateOn(valve, run.date);
  if (!settings) return 0;
  const capped = Math.max(0, Math.min(settings.emitters, valve.cappedEmitters ?? 0));
  const flowing = Math.max(0, settings.emitters - capped);
  return flowing * settings.gph * (run.minutes / 60);
}

/** Valve gallons for a run. A logged split wins, so deleting the valve does not rewrite a closed season. */
export function runGallons(doc: FieldDoc, valve: Valve | undefined, run: WaterRun): number {
  if (run.status !== "ran") return 0;
  if (run.flow && Number.isFinite(run.flow.galHr)) return run.flow.galHr * (run.minutes / 60);
  if (!valve) return 0;
  return nominalGph(doc, valve, run.date) * (run.minutes / 60);
}

/** Gallons of one run for a scope. "field" is the whole valve. A varietal is its logged share, or today's map when the run has no split. */
export function runVolume(doc: FieldDoc, run: WaterRun, scopeId: string): number {
  if (run.status !== "ran") return 0;
  const hours = run.minutes / 60;
  if (run.flow && Number.isFinite(run.flow.galHr)) {
    if (scopeId === "field") return run.flow.galHr * hours;
    if (!scopeId) {
      const assigned = Object.values(run.flow.byVarietal).reduce((sum, rate) => sum + (Number.isFinite(rate) ? rate : 0), 0);
      return Math.max(0, run.flow.galHr - assigned) * hours;
    }
    return (run.flow.byVarietal[scopeId] ?? 0) * hours;
  }
  const valve = doc.valves.find((item) => item.id === run.valveId);
  if (!valve) return 0;
  const total = nominalGph(doc, valve, run.date) * hours;
  if (!(total > 0)) return 0;
  if (scopeId === "field") return total;
  const flow = valveFlow(doc, valve, run.date);
  if (!(flow.galHr > 0)) return 0;
  if (!scopeId) {
    const assigned = flow.lines.reduce((sum, line) => sum + line.galHr, 0);
    const rest = flow.galHr - assigned;
    return rest > 0 ? total * (rest / flow.galHr) : 0;
  }
  const line = flow.lines.find((item) => item.varietalId === scopeId);
  if (!line || line.missing || !(line.galHr > 0)) return 0;
  return total * (line.galHr / flow.galHr);
}

/** Gal/hr to store on a run so a later map change cannot rewrite it. */
export function snapshotFlow(doc: FieldDoc, valve: Valve, date: string): NonNullable<WaterRun["flow"]> {
  const flow = valveFlow(doc, valve, date);
  const byVarietal: Record<string, number> = {};
  for (const line of flow.lines) {
    if (line.galHr > 0) byVarietal[line.varietalId] = line.galHr;
  }
  return { galHr: nominalGph(doc, valve, date), byVarietal, vines: vinesOnValve(doc, valve.id).planted };
}

export function sumGalPerVine(doc: FieldDoc, valveId: string, runs: readonly WaterRun[]): number {
  const valve = doc.valves.find((item) => item.id === valveId);
  const planted = vinesOnValve(doc, valveId).planted;
  if (!valve || !(planted > 0)) return 0;
  let total = 0;
  for (const run of runs) {
    if (run.valveId !== valveId) continue;
    total += runGalPerVine(valve, run, planted);
  }
  return total;
}

/** Weighted gal/vine. Dead vines count in the water and in the planted denominator. */
export function varietalGalPerVine(doc: FieldDoc, varietalId: string, runs: readonly WaterRun[]): number | null {
  const planted = vinesOnVarietal(doc, varietalId).planted;
  if (planted === 0) return null;
  const varietal = doc.varietals.find((item) => item.id === varietalId);
  let weighted = 0;
  for (const run of runs) {
    if (run.status !== "ran") continue;
    const valve = doc.valves.find((item) => item.id === run.valveId);
    if (!valve) continue;
    const n = vinesOnValveAndVarietal(doc, run.valveId, varietalId);
    if (n <= 0) continue;
    if (varietal && (varietal.emitters != null || varietal.gph != null)) {
      const settings = settingsOn(valve, run.date);
      const emitters = varietal.emitters ?? settings.emitters;
      const gph = varietal.gph ?? settings.gph;
      weighted += n * emitters * gph * (run.minutes / 60);
    } else {
      weighted += n * runGalPerVine(valve, run);
    }
  }
  return weighted / planted;
}

/** "2 × 1.0 gal/hr". Emitter stays the stored field name. */
export function dripRateText(emitters: number, gph: number): string {
  const count = Number.isInteger(emitters) ? String(emitters) : String(Math.round(emitters * 10) / 10);
  return `${count} × ${(Math.round(gph * 10) / 10).toFixed(1)} gal/hr`;
}

export type DripPair =
  | { ok: true; clear: true }
  | { ok: true; emitters: number; gph: number }
  | { ok: false; reason: string };

/** Both blank clears the varietal rate. One blank keeps the saved rate and says so. */
export function readDripPair(emittersText: string, gphText: string): DripPair {
  const emittersRaw = emittersText.trim();
  const gphRaw = gphText.trim();
  if (!emittersRaw && !gphRaw) return { ok: true, clear: true };
  if (!emittersRaw || !gphRaw) return { ok: false, reason: "Enter both drippers and gal/hr." };
  if (!/^\d+$/.test(emittersRaw)) return { ok: false, reason: "Enter both drippers and gal/hr." };
  const emitters = Number(emittersRaw);
  const gph = Number(gphRaw);
  const gphOk = Number.isFinite(gph) && gph >= 0.1 && gph <= 20;
  if (!Number.isInteger(emitters) || emitters < 1 || emitters > 20 || !gphOk) {
    return { ok: false, reason: "Drippers are 1 to 20. Gal/hr is 0.1 to 20." };
  }
  return { ok: true, emitters, gph: Math.round(gph * 10) / 10 };
}

/** Whole percent typed for shade at noon. */
export function parseShadePct(value: string): { ok: true; pct: number } | { ok: false; reason: string } {
  const n = Number(value.trim().replace(/%$/, ""));
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > 100) return { ok: false, reason: "Use 0 to 100%." };
  return { ok: true, pct: n };
}

/** Whole percent of full water need. 100 is allowed and stored as absent. */
export function parseWaterSharePct(value: string): { ok: true; pct: number | null } | { ok: false; reason: string } {
  const n = Number(value.trim().replace(/%$/, ""));
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 10 || n > 100) return { ok: false, reason: "Use 10 to 100%." };
  return { ok: true, pct: n === 100 ? null : n };
}

export function latestShade(readings: readonly { date: string; pct: number }[] | undefined): { date: string; pct: number } | null {
  const rows = (readings ?? []).filter((row) => row && typeof row.date === "string");
  if (!rows.length) return null;
  return [...rows].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0] ?? null;
}

/** Dated valve settings that take a legacy varietal override. An unset half stays on that valve. */
export function movedValveSettings(varietal: Pick<Varietal, "emitters" | "gph">, valve: Valve, date: string): ValveSettings | null {
  if (varietal.emitters == null && varietal.gph == null) return null;
  const current = settingsOn(valve, date);
  return {
    emitters: varietal.emitters ?? current.emitters,
    gph: varietal.gph ?? current.gph,
    from: date,
  };
}

/** Dripper rate (emitters and gph) for a varietal on a given date. A missing valve rate is not filled with 2 × 1.0. */
export function varietalDripper(doc: FieldDoc, varietal: Varietal, date: string): { emitters: number; gph: number; galHrPerVine: number } {
  let fallbackEmitters: number | null = null;
  let fallbackGph: number | null = null;
  for (let i = 0; i < doc.varietalIds.length; i += 1) {
    if (doc.varietalIds[i] !== varietal.id) continue;
    const vId = doc.valveIds[i];
    if (!vId) continue;
    const valve = doc.valves.find((item) => item.id === vId && !item.deletedAt);
    if (valve) {
      const stored = rateOn(valve, date);
      if (stored) {
        fallbackEmitters = stored.emitters;
        fallbackGph = stored.gph;
      }
      break;
    }
  }
  const emitters = varietal.emitters ?? fallbackEmitters ?? 0;
  const gph = varietal.gph ?? fallbackGph ?? 0;
  return { emitters, gph, galHrPerVine: emitters > 0 && gph > 0 ? emitters * gph : 0 };
}

/** What a valve row says when the varietal has not stored its own drippers. */
export function varietalRateFace(varietal: Pick<Varietal, "emitters" | "gph">, valve: Valve, date: string): string {
  if (varietal.emitters != null && varietal.gph != null) return dripRateText(varietal.emitters, varietal.gph);
  if (rateOn(valve, date)) return "valve rate · set on varietal";
  return "Set emitters";
}

/** A run counts only after its start time. A later time today does not count yet. */
export function runHasPassed(date: string, time: string, today: string, nowTime: string): boolean {
  if (date < today) return true;
  if (date > today) return false;
  return timeKey(time) <= timeKey(nowTime);
}

/** "06:00" and "6:00" are the same slot. */
export function timeKey(time: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(time.trim());
  if (!match) return time.trim();
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

/** Automatically generated scheduled irrigation runs in [start, end]. A manual run for the same valve, date and time replaces that slot. */
export function scheduledRunsInRange(
  doc: FieldDoc,
  start: string,
  end: string,
  valveId?: string,
): (WaterRun & { auto?: boolean })[] {
  const days = eachDate(start, end);
  if (days.length === 0) return [];
  const manualSlots = new Set<string>();
  for (const run of doc.runs) {
    if (valveId && run.valveId !== valveId) continue;
    manualSlots.add(`${run.valveId}|${run.date.slice(0, 10)}|${timeKey(run.time)}`);
  }
  const out: (WaterRun & { auto?: boolean })[] = [];
  for (const date of days) {
    for (const schedule of doc.schedules) {
      if (!schedule.active) continue;
      if (valveId && schedule.valveId !== valveId) continue;
      if (!scheduleOn(schedule, date)) continue;
      if (manualSlots.has(`${schedule.valveId}|${date}|${timeKey(schedule.startTime)}`)) continue;
      out.push({
        id: `auto-${schedule.id}-${date}`,
        valveId: schedule.valveId,
        date,
        time: schedule.startTime,
        minutes: schedule.minutes,
        status: "ran",
        note: schedule.reason ? `Scheduled · ${schedule.reason}` : "Scheduled (auto)",
        auto: true,
      });
    }
  }
  return out;
}

/** Combined manual (out-of-schedule / skipped) runs + automatic scheduled runs in [start, end]. */
export function effectiveRunsInRange(
  doc: FieldDoc,
  start: string,
  end: string,
  valveId?: string,
): (WaterRun & { auto?: boolean })[] {
  const manual = runsInRange(doc.runs, start, end, valveId).map((run) => ({ ...run, auto: false as const }));
  const scheduled = scheduledRunsInRange(doc, start, end, valveId);
  return [...manual, ...scheduled].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.time.localeCompare(b.time)));
}

export function seasonStart(today: string, mmdd: string): string {
  const start = isMonthDay(mmdd) ? mmdd : "01-01";
  const year = Number(today.slice(0, 4));
  const thisYear = `${today.slice(0, 4)}-${start}`;
  if (today >= thisYear) return thisYear;
  return `${year - 1}-${start}`;
}

/** Plan water window. The live season still ends today. Any other season is its full window. */
export function planWaterBounds(season: number, today: string, mmdd: string): { start: string; end: string } {
  const startMd = isMonthDay(mmdd) ? mmdd : "01-01";
  const start = `${season}-${startMd}`;
  const end = addDays(`${season + 1}-${startMd}`, -1);
  if (isDateOnly(today) && today >= start && today <= end) return { start, end: today };
  return { start, end };
}

/**
 * Runs that belong to a plan season. A stored plan season wins.
 * A run with no stored season stays in the date window, which is its calendar year.
 */
export function runsForWaterSeason(
  runs: readonly WaterRun[],
  season: number,
  start: string,
  end: string,
  valveId?: string,
): WaterRun[] {
  return runs.filter((run) => {
    if (valveId && run.valveId !== valveId) return false;
    const stored = readPlanSeason(run.planSeason);
    if (stored != null) return stored === season;
    return !!run.date && run.date >= start && run.date <= end;
  });
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  const month = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const day = String(utc.getUTCDate()).padStart(2, "0");
  return `${utc.getUTCFullYear()}-${month}-${day}`;
}

export function eachDate(start: string, end: string): string[] {
  if (!isDateOnly(start) || !isDateOnly(end) || start > end) return [];
  const out: string[] = [];
  let cursor = start;
  while (cursor <= end && out.length < 800) {
    out.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return out;
}

export function daySpan(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

export function weekdayUTC(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function monthInRange(month: number, from: number, to: number): boolean {
  if (from <= to) return month >= from && month <= to;
  return month >= from || month <= to;
}

export function scheduleOn(schedule: Schedule, date: string): boolean {
  if (!schedule.active || !isDateOnly(date)) return false;
  const month = Number(date.slice(5, 7));
  if (!monthInRange(month, schedule.monthFrom, schedule.monthTo)) return false;
  if (schedule.mode === "weekdays") return schedule.weekdays.includes(weekdayUTC(date));
  if (!isDateOnly(schedule.anchor) || date < schedule.anchor) return false;
  if (!Number.isInteger(schedule.everyN) || schedule.everyN < 1) return false;
  return daySpan(schedule.anchor, date) % schedule.everyN === 0;
}

export function runsInRange(runs: readonly WaterRun[], start: string, end: string, valveId?: string): WaterRun[] {
  return runs.filter((run) => {
    if (valveId && run.valveId !== valveId) return false;
    return run.date >= start && run.date <= end;
  });
}

export function plannedMinutes(schedules: readonly Schedule[], valveId: string, start: string, end: string): number {
  let total = 0;
  for (const date of eachDate(start, end)) {
    for (const schedule of schedules) {
      if (schedule.valveId !== valveId) continue;
      if (scheduleOn(schedule, date)) total += schedule.minutes;
    }
  }
  return total;
}

export function appliedMinutes(runs: readonly WaterRun[], valveId: string, start: string, end: string): number {
  let total = 0;
  for (const run of runs) {
    if (run.valveId !== valveId || run.status !== "ran") continue;
    if (run.date < start || run.date > end) continue;
    total += run.minutes;
  }
  return total;
}

/** Month bands for the field water book and non-grape packs. Grape crop share is cropShare() in water-kc.ts. */
export function stageForMonth(month: number): KcKey {
  if (month === 12 || month === 1 || month === 2) return "dormant";
  if (month === 3) return "bud";
  if (month === 4) return "shoot";
  if (month === 5 || month === 6) return "bloom";
  if (month === 7) return "veraison";
  if (month === 8 || month === 9) return "ripening";
  return "post";
}

export function kcFor(prefs: WaterPrefs, date: string): number {
  if (prefs.canopyPct != null && Number.isFinite(prefs.canopyPct)) return CANOPY_KC_PER_PCT * prefs.canopyPct;
  const month = Number(date.slice(5, 7));
  return prefs.kc[stageForMonth(month)] ?? 0;
}

/** Field Kc, unless this varietal overrides the stage. Canopy still wins for the whole field. */
export function kcForVarietal(
  prefs: WaterPrefs,
  date: string,
  varietal: { kc?: Partial<Record<KcKey, number>> } | null | undefined,
): number {
  if (prefs.canopyPct != null && Number.isFinite(prefs.canopyPct)) return CANOPY_KC_PER_PCT * prefs.canopyPct;
  const key = stageForMonth(Number(date.slice(5, 7)));
  const override = varietal?.kc?.[key];
  if (typeof override === "number" && Number.isFinite(override)) return override;
  return prefs.kc[key] ?? 0;
}

export function etcIn(et0Mm: number, kc: number): number {
  return (et0Mm / MM_PER_IN) * kc;
}

/** Percent typed on Field setup. Stored as the existing 0–1 efficiency. */
export function parseEfficiencyPct(value: string): { ok: true; efficiency: number } | { ok: false; reason: string } {
  const n = Number(value.trim().replace(/%$/, ""));
  if (!Number.isFinite(n)) return { ok: false, reason: "Use 50 to 100%." };
  const tenths = Math.round(n * 10);
  if (Math.abs(n * 10 - tenths) > 1e-6 || tenths < 500 || tenths > 1000) {
    return { ok: false, reason: "Use 50 to 100%." };
  }
  return { ok: true, efficiency: tenths / 1000 };
}

export function galPerVineDay(et0Mm: number, kc: number, vineFt: number, rowFt: number, efficiency: number): number | null {
  if (!Number.isFinite(efficiency) || efficiency <= 0) return null;
  return (etcIn(et0Mm, kc) * GAL_PER_IN_FT2 * vineFt * rowFt) / efficiency;
}

/** Hours of this emitter rate that meet one day's gal/vine. */
export function hoursToMeet(galPerVine: number, emitters: number, gph: number): number | null {
  const rate = emitters * gph;
  if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(galPerVine)) return null;
  return galPerVine / rate;
}

export function demandGalPerVine(doc: FieldDoc, prefs: WaterPrefs, days: readonly WeatherDay[]): number {
  let total = 0;
  for (const day of days) {
    if (day.et0Mm == null || !Number.isFinite(day.et0Mm)) continue;
    const gal = galPerVineDay(day.et0Mm, kcFor(prefs, day.date), doc.vineFt, doc.rowFt, prefs.efficiency);
    if (gal != null) total += gal;
  }
  return total;
}

export function demandGalPerVineVarietal(
  doc: FieldDoc,
  prefs: WaterPrefs,
  days: readonly WeatherDay[],
  varietal: { kc?: Partial<Record<KcKey, number>> } | null,
): number {
  let total = 0;
  for (const day of days) {
    if (day.et0Mm == null || !Number.isFinite(day.et0Mm)) continue;
    const gal = galPerVineDay(day.et0Mm, kcForVarietal(prefs, day.date, varietal), doc.vineFt, doc.rowFt, prefs.efficiency);
    if (gal != null) total += gal;
  }
  return total;
}

export function parseOpenMeteo(raw: unknown): WeatherDay[] {
  if (!raw || typeof raw !== "object") return [];
  const daily = (raw as { daily?: { time?: unknown; et0_fao_evapotranspiration?: unknown; precipitation_sum?: unknown } }).daily;
  if (!daily || !Array.isArray(daily.time)) return [];
  const et0 = Array.isArray(daily.et0_fao_evapotranspiration) ? daily.et0_fao_evapotranspiration : [];
  const rain = Array.isArray(daily.precipitation_sum) ? daily.precipitation_sum : [];
  const days: WeatherDay[] = [];
  daily.time.forEach((date, index) => {
    if (typeof date !== "string" || !isDateOnly(date)) return;
    days.push({
      date,
      et0Mm: typeof et0[index] === "number" ? et0[index] : null,
      precipMm: typeof rain[index] === "number" ? rain[index] : null,
    });
  });
  return days;
}

export function precipInches(mm: number): number {
  return mm / MM_PER_IN;
}

export function rainPeak(
  days: readonly WeatherDay[],
  today: string,
): { inches: number; date: string; kind: "recorded" | "forecast" } | null {
  const yesterday = isDateOnly(today) ? addDays(today, -1) : today;
  let best: { inches: number; date: string; kind: "recorded" | "forecast" } | null = null;
  for (const day of days) {
    if (day.date < yesterday) continue;
    if (day.precipMm == null || !Number.isFinite(day.precipMm)) continue;
    const inches = precipInches(day.precipMm);
    if (best && inches <= best.inches) continue;
    best = { inches, date: day.date, kind: day.date > today ? "forecast" : "recorded" };
  }
  return best;
}

export async function fetchFieldWeather(lat: number, lon: number, timeZone: string, from?: string): Promise<WeatherDay[]> {
  const tz = timeZone || "America/Phoenix";
  const forecastUrl = new URL("https://api.open-meteo.com/v1/forecast");
  forecastUrl.searchParams.set("latitude", String(lat));
  forecastUrl.searchParams.set("longitude", String(lon));
  forecastUrl.searchParams.set("daily", "et0_fao_evapotranspiration,precipitation_sum");
  forecastUrl.searchParams.set("past_days", "7");
  forecastUrl.searchParams.set("forecast_days", "3");
  forecastUrl.searchParams.set("timezone", tz);
  const response = await fetch(forecastUrl);
  if (!response.ok) throw new Error("Weather did not answer.");
  const forecast = parseOpenMeteo(await response.json());
  if (!from || !isDateOnly(from) || forecast.length === 0 || from >= forecast[0].date) return forecast;
  const end = addDays(forecast[0].date, -1);
  if (from > end) return forecast;
  const archiveUrl = new URL("https://archive-api.open-meteo.com/v1/archive");
  archiveUrl.searchParams.set("latitude", String(lat));
  archiveUrl.searchParams.set("longitude", String(lon));
  archiveUrl.searchParams.set("daily", "et0_fao_evapotranspiration,precipitation_sum");
  archiveUrl.searchParams.set("start_date", from);
  archiveUrl.searchParams.set("end_date", end);
  archiveUrl.searchParams.set("timezone", tz);
  const older = await fetch(archiveUrl);
  if (!older.ok) return forecast;
  const past = parseOpenMeteo(await older.json());
  const byDate = new Map<string, WeatherDay>();
  for (const day of past) byDate.set(day.date, day);
  for (const day of forecast) byDate.set(day.date, day);
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

export type FlowTyped = { emitters: number; gph: number; capped?: number };

export function cellDrip(doc: FieldDoc, index: number, date: string, typed?: FlowTyped) {
  const valve = doc.valves.find((item) => item.id === doc.valveIds[index] && !item.deletedAt);
  const varietal = doc.varietals.find((item) => item.id === doc.varietalIds[index] && !item.deletedAt);
  const stored = typed ?? (valve ? rateOn(valve, date) : DEFAULT_DRIP);
  const emittersIn = varietal?.emitters ?? stored?.emitters;
  const gphIn = varietal?.gph ?? stored?.gph;
  const name = valve?.name ?? "No valve";
  const over = varietal && (varietal.emitters != null || varietal.gph != null) ? ` · ${varietal.name}` : "";
  if (emittersIn == null || gphIn == null || !(emittersIn > 0) || !(gphIn > 0)) {
    return { emitters: 0, gph: 0, galHr: 0, valveId: valve?.id ?? "", name, label: name, missing: true as const };
  }
  const capped = typed ? typed.capped ?? 0 : valve?.cappedEmitters ?? 0;
  const emitters = Math.max(0, emittersIn - Math.max(0, Math.min(emittersIn, capped)));
  return { emitters, gph: gphIn, galHr: emitters * gphIn, valveId: valve?.id ?? "", name, label: name + over, missing: false as const };
}

export const gpm1 = (galHr: number): number => Math.round((galHr / 60) * 10) / 10;
export type FlowPart = { id: string; name: string; spaces: number; galHr: number; gpm: number };
export type FlowRate = { valveId: string; label: string; emitters: number; gph: number; galHr: number };
/** valves in doc order; noValve = no-valve spaces at DEFAULT_DRIP (or null). valveGpm = sum of rounded valve lines (Info total,
 *  no-valve spaces left out); gpm = every space incl. no valve (Build "Flow needed"). */
export type Flow = { spaces: number; emitters: number; galHr: number; gpm: number; valveGpm: number; valves: FlowPart[]; noValve: FlowPart | null; rates: FlowRate[] };
export function flowOf(doc: FieldDoc, date: string, pick?: Iterable<string> | ((index: number) => boolean), typed?: FlowTyped): Flow {
  let has = (_i: number) => true;
  if (typeof pick === "function") has = pick;
  else if (pick) {
    const set = new Set<number>();
    for (const k of pick) { const p = parseCellKey(k); if (p && p.r >= 1 && p.r <= doc.rows && p.v >= 1 && p.v <= doc.vinesPerRow) set.add(cellIndex(doc.vinesPerRow, p.r, p.v)); }
    has = (i) => set.has(i);
  }
  const parts = new Map<string, FlowPart>();
  const rates = new Map<string, FlowRate>();
  const f: Flow = { spaces: 0, emitters: 0, galHr: 0, gpm: 0, valveGpm: 0, valves: [], noValve: null, rates: [] };
  for (let r = 1; r <= doc.rows; r += 1) {
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      const i = cellIndex(doc.vinesPerRow, r, v);
      if (!has(i) || !isFieldSpace(doc, r, v)) continue;
      const d = cellDrip(doc, i, date, typed);
      f.spaces += 1; f.emitters += d.emitters; f.galHr += d.galHr;
      const part = parts.get(d.valveId) ?? { id: d.valveId, name: d.name, spaces: 0, galHr: 0, gpm: 0 };
      part.spaces += 1; part.galHr += d.galHr; parts.set(d.valveId, part);
      const key = `${d.label}|${d.emitters}|${d.gph}`;
      if (!rates.has(key)) rates.set(key, { valveId: d.valveId, label: d.label, emitters: d.emitters, gph: d.gph, galHr: d.galHr });
    }
  }
  for (const p of parts.values()) p.gpm = gpm1(p.galHr);
  f.valves = doc.valves.filter((x) => parts.has(x.id)).map((x) => parts.get(x.id)!);
  f.noValve = parts.get("") ?? null;
  f.gpm = gpm1(f.galHr);
  f.valveGpm = Math.round(f.valves.reduce((s, p) => s + p.gpm, 0) * 10) / 10;
  const rank = (id: string) => (id ? doc.valves.findIndex((x) => x.id === id) : doc.valves.length);
  f.rates = [...rates.values()].sort((a, b) => rank(a.valveId) - rank(b.valveId));
  return f;
}
/** Whole-valve gal/hr (Data > Valves, valve detail, Water valve page, Info). */
export const valveGalHr = (doc: FieldDoc, valveId: string, date: string, typed?: FlowTyped): number =>
  flowOf(doc, date, (i) => doc.valveIds[i] === valveId, typed).galHr;
export const samePerVine = (rates: FlowRate[]): boolean => rates.every((x) => x.emitters === rates[0].emitters && x.gph === rates[0].gph);
/** Info: "Per vine: 2 x 1.0 gph = 2.0 gal/hr", or one "<valve>: ... per vine" line each when rates differ. */
export function perVineLines(rates: FlowRate[]): string[] {
  const text = (x: FlowRate) => `${x.emitters} x ${x.gph.toFixed(1)} gph = ${x.galHr.toFixed(1)} gal/hr`;
  if (rates.length === 0) return [];
  return samePerVine(rates) ? [`Per vine: ${text(rates[0])}`] : rates.map((x) => `${x.label}: ${text(x)} per vine`);
}
/** Build Emitters note: "1.0 gph each" ("0.5 / 1.0 gph each" when mixed). */
export const gphEach = (rates: FlowRate[]): string =>
  rates.length ? `${[...new Set(rates.map((x) => x.gph))].sort((a, b) => a - b).map((g) => g.toFixed(1)).join(" / ")} gph each` : "";

/**
 * Weekly vine need. Inches × ft² × this = gallons.
 * UCCE Sonoma and WSU EM061E. Not the 0.6234 factor used for daily ET.
 */
export const WEEK_GAL_PER_IN_FT2 = 0.623;
/** UCCE Sonoma: keep 80% of the rain above the field's rain threshold. */
export const WEEK_RAIN_KEEP = 0.8;
export const WEEK_GAL_SOURCE = "UCCE Sonoma and WSU EM061E";
export const WEEK_RAIN_SOURCE = "UCCE Sonoma";
export const WEEK_SOIL_BASIS = "Soil water not counted";

export const WEEK_STATE_TEXT = {
  spacing: "Add spacing",
  area: "Not calculated · area weather only",
  logBudbreak: "Log budbreak",
  measureShade: "Measure shade",
  dormant: "Dormant · no water need",
} as const;

export type WeekState = keyof typeof WEEK_STATE_TEXT | "noVines";

export type WeekObs = {
  date: string;
  et0Mm?: number | null;
  precipIn?: number | null;
  source?: string;
};

export type WeekVarietalShare = {
  kc: number | null;
  state: "ok" | "dormant" | "logBudbreak" | "measureShade" | "noWeather";
  label: string;
  /** 0–1. Young is 1. Absent stored share is already resolved to 1. */
  share: number;
  stageName: string;
  /** Short face: "VSP · heat", "Shade reading", "Matched", "Young vines", "Your value". */
  tag: string;
  /** Tap label. Williams 2019, Williams and Ayars 2005, Pereira 2024, or Your value. */
  source: string;
};

export type WeekHooks = {
  varietal: (varietalId: string) => WeekVarietalShare;
  youngCells: (season: number) => { r: number; v: number }[];
  youngKc: (stageName: string) => { kc: number | null; label: string; tag: string; source: string };
};

export type WeekGroup = {
  id: string;
  name: string;
  vines: number;
  gal: number | null;
  kc: number | null;
  share: number;
  young: boolean;
  label: string;
  color: string;
  tag: string;
  source: string;
};

export type WeekValve = {
  id: string;
  name: string;
  index: number;
  vines: number;
  drippers: string;
  gal: number | null;
  given: number;
  state: WeekState | null;
  groups: WeekGroup[];
  next: { date: string; time: string } | null;
  runsLeft: number;
  hours: number | null;
};

export type FieldWeek = {
  state: WeekState | null;
  gal: number | null;
  rainIn: number;
  rainCounts: boolean;
  area: boolean;
  /** Last 7 days of water use, inches. Station when place is Station, otherwise the area total. */
  etoIn: number;
  place: "Station" | "Area";
  week: { start: string; end: string };
  valves: WeekValve[];
};

/**
 * Display line for the Plan Water card's need button.
 * When the scoped weekly need is null, returns the existing state label
 * (or "No weather yet" for area / no usable weather). When the need computes,
 * returns the same gal text the card shows today.
 * Pure: no side effects, safe to call from the card or tests.
 */
export function waterNeedLine(
  week: FieldWeek,
  valveId: string | null,
  varietalId: string | null,
  stageName?: string,
): string {
  const gal = scopedWeekGal(week, valveId, varietalId);
  if (gal != null) return weekGalText(gal);
  const state = scopedWeekState(week, valveId, varietalId);
  if (state === "noVines") {
    return stageName === "Dormant" ? "Dormant · no water need" : "Add vines";
  }
  if (state == null || state === "area") return "No weather yet";
  return WEEK_STATE_TEXT[state];
}

function scopedWeekGal(week: FieldWeek, valveId: string | null, varietalId: string | null): number | null {
  const valves = week.valves.filter((item) => !valveId || item.id === valveId);
  if (!varietalId) return valveId ? valves[0]?.gal ?? null : week.gal;
  let vines = 0;
  let sum = 0;
  for (const item of valves) {
    const group = item.groups.find((row) => row.id === varietalId);
    if (!group || group.gal == null || !(group.vines > 0)) continue;
    sum += group.gal * group.vines;
    vines += group.vines;
  }
  return vines > 0 ? sum / vines : null;
}

function scopedWeekState(week: FieldWeek, valveId: string | null, varietalId: string | null): WeekState | null {
  if (valveId) {
    const valve = week.valves.find((item) => item.id === valveId);
    if (!valve) return week.state;
    if (varietalId) {
      const group = valve.groups.find((row) => row.id === varietalId);
      if (group && group.gal != null) return null;
      return valve.state ?? week.state;
    }
    return valve.state;
  }
  return week.state;
}

/** Monday–Sunday containing today. */
export function waterWeek(today: string): { start: string; end: string } {
  const sinceMon = (weekdayUTC(today) + 6) % 7;
  const start = addDays(today, -sinceMon);
  return { start, end: addDays(start, 6) };
}

/** The seven dates ending today. */
export function lastSevenDates(today: string): string[] {
  const out: string[] = [];
  for (let i = 6; i >= 0; i -= 1) out.push(addDays(today, -i));
  return out;
}

/** Station observation, else the area grid. azmet / asos first. */
export function dayIsStation(source: string | undefined, pointKind: string | undefined): boolean {
  if (source === "azmet" || source === "asos" || source === "station") return true;
  if (source === "open-meteo" || source === "area") return false;
  return pointKind === "azmet" || pointKind === "asos";
}

/** Station observation, a forecast day (not used), or area weather (not used for gallons). */
export function weekDayKind(
  day: WeekObs | undefined,
  date: string,
  today: string,
  pointKind: string | undefined,
): "station" | "area" | "forecast" {
  if (date > today) return "forecast";
  const source = day?.source;
  const stationPoint = pointKind === "azmet" || pointKind === "asos";
  if (date === today && stationPoint && (source == null || source === "open-meteo" || source === "area")) return "forecast";
  if (!stationPoint) return "area";
  if (!day) return "area";
  if (source === "open-meteo" || source === "area") {
    if (pointKind === "asos" && source === "open-meteo") return "station";
    return "area";
  }
  return dayIsStation(source, pointKind) ? "station" : "area";
}

/** max(0, (rain − threshold) × 0.8). UCCE Sonoma. */
export function effectiveRainIn(rainIn: number, thresholdIn: number): number {
  if (!Number.isFinite(rainIn) || !Number.isFinite(thresholdIn)) return 0;
  return Math.max(0, (rainIn - thresholdIn) * WEEK_RAIN_KEEP);
}

/**
 * Gallons per vine for one week. Net inches are floored at 0.
 * 0.61 × 0.64 × 40 × 0.623 ÷ 0.90 = 10.81, shown as 10.8.
 */
export function weekGalPerVine(
  etoIn: number,
  kc: number,
  share: number,
  rainIn: number,
  rainThresholdIn: number,
  vineFt: number,
  rowFt: number,
  efficiency: number,
): number | null {
  if (!(vineFt > 0) || !(rowFt > 0) || !(efficiency > 0)) return null;
  if (!Number.isFinite(etoIn) || !Number.isFinite(kc) || !Number.isFinite(share)) return null;
  const net = Math.max(0, etoIn * kc * share - effectiveRainIn(rainIn, rainThresholdIn));
  return (net * vineFt * rowFt * WEEK_GAL_PER_IN_FT2) / efficiency;
}

/** One decimal, as the water home shows it. */
export function weekGalText(gal: number): string {
  if (!Number.isFinite(gal)) return "0.0";
  return (Math.round((gal + Number.EPSILON) * 10) / 10).toFixed(1);
}

/** "<stage> · rain 0.18 in too light to count", plus "· area weather" when any day is area-only. */
export function weekRainLine(stage: string, rainIn: number, counts: boolean, area: boolean): string {
  const inches = (Math.round((rainIn + Number.EPSILON) * 100) / 100).toFixed(2);
  const how = counts ? "counted" : "too light to count";
  const line = `${stage} · rain ${inches} in ${how}`;
  return area ? `${line} · area weather` : line;
}

export function needHoursText(hours: number): string {
  if (!Number.isFinite(hours) || hours < 0) return "";
  const mins = Math.round(hours * 60);
  return `${Math.floor(mins / 60)} h ${mins % 60} m`;
}

/** Minutes ↔ gal/vine at one vine's flowing drippers. Capped emitters are already off in cellDrip. No stored rate converts nothing. */
export function convertValveLength(
  valve: Valve,
  date: string,
  amount: number,
  from: "minutes" | "gal",
  doc?: FieldDoc,
): { minutes: number; gal: number } | null {
  if (!Number.isFinite(amount) || amount < 0) return null;
  let rate: number | null = null;
  if (doc) {
    let planted = false;
    for (let i = 0; i < doc.valveIds.length; i += 1) {
      if (doc.valveIds[i] !== valve.id) continue;
      if (!isPlanted(doc.states[i] ?? "vacant")) continue;
      planted = true;
      const drip = cellDrip(doc, i, date);
      if (!drip.missing && drip.galHr > 0) {
        rate = drip.galHr;
        break;
      }
    }
    if (planted && rate == null) return null;
  }
  if (rate == null) {
    const settings = rateOn(valve, date);
    if (!settings) return null;
    const capped = Math.max(0, Math.min(settings.emitters, valve.cappedEmitters ?? 0));
    rate = Math.max(0, settings.emitters - capped) * settings.gph;
  }
  if (!(rate > 0)) return null;
  if (from === "minutes") return { minutes: amount, gal: rate * (amount / 60) };
  return { minutes: (amount / rate) * 60, gal: amount };
}

export function lengthParts(minutes: number): { hours: number; minutes: number } {
  const whole = Math.max(0, Math.round(minutes));
  return { hours: Math.floor(whole / 60), minutes: whole % 60 };
}

export function lengthFromParts(hours: number, minutes: number): number {
  const h = Number.isFinite(hours) ? Math.max(0, Math.round(hours)) : 0;
  const m = Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0;
  return Math.min(24 * 60, h * 60 + m);
}

/** Selected weekdays still left in this Monday–Sunday, including today. At least 1. */
export function repeatRunsLeft(today: string, weekdays: readonly number[]): number {
  const end = waterWeek(today).end;
  let count = 0;
  for (const date of eachDate(today, end)) {
    if (weekdays.includes(weekdayUTC(date))) count += 1;
  }
  return Math.max(1, count);
}

/** Full week hours, split across the runs still left this week. */
export function suggestSplit(totalHours: number, runs: number): { total: string; line: string; eachMinutes: number } {
  const count = Math.max(1, Math.round(runs));
  const eachMinutes = Math.max(0, Math.round((totalHours / count) * 60));
  const noun = count === 1 ? "run" : "runs";
  return {
    total: needHoursText(totalHours),
    line: `${count} ${noun} of ${runLengthText(eachMinutes)}`,
    eachMinutes,
  };
}

/** One repeating row. Months are the whole year, so it reads as until changed. */
export function weekdaySchedule(input: {
  id: string;
  valveId: string;
  anchor: string;
  startTime: string;
  minutes: number;
  weekdays: readonly number[];
}): Schedule {
  const weekdays = [...new Set(input.weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort((a, b) => a - b);
  return {
    id: input.id,
    valveId: input.valveId,
    monthFrom: 1,
    monthTo: 12,
    mode: "weekdays",
    weekdays,
    everyN: 1,
    anchor: input.anchor,
    startTime: input.startTime,
    minutes: Math.round(input.minutes),
    active: true,
    reason: "",
  };
}

export function spacingLine(rowFt: number, vineFt: number): string {
  const ft = (n: number) => {
    const rounded = Math.round(n * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  };
  if (!(rowFt > 0) || !(vineFt > 0)) return "—";
  return `${ft(rowFt)} ft rows · ${ft(vineFt)} ft vines`;
}

export function efficiencyText(efficiency: number): string {
  if (!Number.isFinite(efficiency) || efficiency <= 0) return "—";
  const pct = Math.round(efficiency * 1000) / 10;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
}

/** 0 → "0". 0.18 → "0.18". */
export function inchFace(inches: number): string {
  if (!Number.isFinite(inches)) return "—";
  const hundredths = Math.round((inches + Number.EPSILON) * 100) / 100;
  if (Math.abs(hundredths - Math.round(hundredths)) < 1e-9) return String(Math.round(hundredths));
  return hundredths.toFixed(2);
}

export const SOURCE_WILLIAMS = "Williams 2019";
export const SOURCE_SHADE = "Williams and Ayars 2005";
export const SOURCE_YOUNG = "Pereira 2024";
export const SOURCE_WSU = "WSU EM061E";

export type BasisGroup = { name: string; share: string; need: string };

export type BasisLine = {
  key: string;
  label: string;
  value: string;
  aside: string;
  source: string;
  groups?: BasisGroup[];
};

export type ValveBasis = {
  lines: BasisLine[];
  footer: string;
  state: WeekState | null;
  hours: number | null;
  split: { total: string; line: string; eachMinutes: number } | null;
};

/** Basis lines for one valve, read off the weekly engine. No second formula. */
export function valveBasis(
  doc: FieldDoc,
  week: FieldWeek,
  valveId: string,
  valveNumber: number,
  weekdays: readonly number[],
  today: string,
): ValveBasis {
  const row = week.valves.find((item) => item.id === valveId) ?? null;
  const valve = doc.valves.find((item) => item.id === valveId);
  const settings = valve ? settingsOn(valve, today) : { emitters: 0, gph: 0, from: today };
  const groups = row?.groups ?? [];
  const withKc = groups.filter((group) => group.kc != null);
  let cropValue = "—";
  let cropAside = "";
  let cropSource = "";
  if (withKc.length > 0) {
    const same = new Set(withKc.map((group) => (group.kc as number).toFixed(2))).size === 1;
    if (same) cropValue = (withKc[0].kc as number).toFixed(2);
    else {
      const vines = withKc.reduce((sum, group) => sum + group.vines, 0);
      const weighted = vines > 0
        ? withKc.reduce((sum, group) => sum + group.vines * (group.kc as number), 0) / vines
        : (withKc[0].kc as number);
      cropValue = weighted.toFixed(2);
    }
    cropAside = [...new Set(withKc.map((group) => group.tag).filter(Boolean))].join(" · ");
    cropSource = [...new Set(withKc.map((group) => group.source).filter(Boolean))].join(" · ");
  }
  const shareKeys = new Set(groups.map((group) => group.share.toFixed(4)));
  const mixed = shareKeys.size > 1;
  const shareNames = groups.filter((group) => !group.young).map((group) => group.name);
  const shareAside = groups.length === 0
    ? ""
    : mixed
      ? "Mixed"
      : shareNames.length === 1
        ? shareNames[0]
        : shareNames.join(" · ") || groups[0].name;
  const shareValue = groups.length === 0
    ? "—"
    : `${Math.round((mixed
      ? groups.reduce((sum, group) => sum + group.vines * group.share, 0) / Math.max(1, groups.reduce((sum, group) => sum + group.vines, 0))
      : groups[0].share) * 100)}%`;
  const shareGroups = mixed
    ? groups.map((group) => ({
      name: group.young ? group.name : group.name,
      share: `${Math.round(group.share * 100)}%`,
      need: group.gal == null ? "—" : `${weekGalText(group.gal)} gal/vine`,
    }))
    : undefined;
  const threshold = doc.water?.rainIn ?? 0;
  const counted = effectiveRainIn(week.rainIn, threshold);
  const rate = settings.emitters * settings.gph;
  const need = row && row.state == null && row.gal != null ? weekGalText(row.gal) : "—";
  const hours = row && row.state == null && row.gal != null ? hoursToMeet(row.gal, settings.emitters, settings.gph) : null;
  const lines: BasisLine[] = [
    { key: "eto", label: "Water use, last 7 days", value: `${inchFace(week.etoIn)} in`, aside: week.place, source: week.place },
    { key: "crop", label: "Crop share", value: cropValue, aside: cropAside, source: cropSource },
    { key: "share", label: "Water share", value: shareValue, aside: shareAside, source: "", groups: shareGroups },
    { key: "rain", label: "Rain that counted", value: `${inchFace(counted)} in`, aside: `${inchFace(week.rainIn)} fell`, source: WEEK_RAIN_SOURCE },
    { key: "space", label: "Spacing", value: spacingLine(doc.rowFt, doc.vineFt), aside: "Field setup", source: "Field setup" },
    { key: "eff", label: "Drip efficiency", value: efficiencyText(doc.water?.efficiency ?? 0), aside: "Field setup", source: SOURCE_WSU },
    { key: "drip", label: "Drippers", value: dripRateText(settings.emitters, settings.gph), aside: `Valve ${valveNumber}`, source: "" },
    { key: "soil", label: "Soil water", value: "not counted", aside: "", source: WEEK_SOIL_BASIS },
  ];
  return {
    lines,
    footer: `Need ${need} gal/vine. Drippers give ${rate > 0 ? rate.toFixed(1) : "—"} gal/hr per vine.`,
    state: row?.state ?? week.state,
    hours,
    split: hours == null ? null : suggestSplit(hours, repeatRunsLeft(today, weekdays)),
  };
}

export function runsLeftThisWeek(doc: FieldDoc, valveId: string, today: string, nowTime: string, weekEnd: string): number {
  let n = 0;
  for (const date of eachDate(today, weekEnd)) {
    for (const schedule of doc.schedules) {
      if (schedule.valveId !== valveId || !scheduleOn(schedule, date)) continue;
      if (date === today && schedule.startTime <= nowTime) continue;
      n += 1;
    }
  }
  return n;
}

type BuiltGroup = WeekGroup & { block: WeekState | "ok" };

function plantedIndex(doc: FieldDoc, r: number, v: number): number | null {
  if (r < 1 || v < 1 || r > doc.rows || v > doc.vinesPerRow) return null;
  if (!isFieldSpace(doc, r, v)) return null;
  const index = cellIndex(doc.vinesPerRow, r, v);
  const state = doc.states[index] ?? "vacant";
  if (!isPlanted(state)) return null;
  return index;
}

function weightedGal(parts: { vines: number; gal: number }[]): number | null {
  const vines = parts.reduce((sum, part) => sum + part.vines, 0);
  if (vines <= 0) return null;
  return parts.reduce((sum, part) => sum + part.vines * part.gal, 0) / vines;
}

function gateOf(blocks: (WeekState | "ok")[]): WeekState | null {
  const live = blocks.filter((block) => block !== "dormant");
  if (live.some((block) => block === "logBudbreak")) return "logBudbreak";
  if (live.some((block) => block === "measureShade")) return "measureShade";
  if (live.some((block) => block === "ok")) return null;
  if (live.some((block) => block === "area")) return "area";
  if (blocks.length > 0 && blocks.every((block) => block === "dormant")) return "dormant";
  return null;
}

function blockOf(share: WeekVarietalShare): WeekState | "ok" {
  if (share.state === "dormant") return "dormant";
  if (share.state === "logBudbreak") return "logBudbreak";
  if (share.state === "measureShade") return "measureShade";
  if (share.state === "noWeather" || share.kc == null) return "area";
  return "ok";
}

/**
 * Weekly need for every valve. Crop share and young cells are passed in so this
 * file does not import them (they already import water). Area days are not used
 * for the gallons. Soil water is not counted.
 */
export function assembleWeek(
  doc: FieldDoc,
  days: readonly WeekObs[],
  today: string,
  nowTime: string,
  season: number,
  hooks: WeekHooks,
  clockToday = today,
): FieldWeek {
  const week = waterWeek(today);
  const pointKind = doc.weatherPoint?.kind;
  const stationField = pointKind === "azmet" || pointKind === "asos";
  const byDate = new Map(days.map((day) => [day.date.slice(0, 10), day]));
  let stationEtoMm = 0;
  let displayEtoMm = 0;
  let stationRain = 0;
  let displayRain = 0;
  let stationDays = 0;
  let area = false;
  for (const date of lastSevenDates(today)) {
    const day = byDate.get(date);
    const kind = weekDayKind(day, date, clockToday, pointKind);
    if (kind === "forecast") continue;
    if (kind !== "station") {
      area = true;
      if (day?.et0Mm != null && Number.isFinite(day.et0Mm)) displayEtoMm += day.et0Mm;
      if (day?.precipIn != null && Number.isFinite(day.precipIn)) displayRain += day.precipIn;
      continue;
    }
    stationDays += 1;
    if (day?.et0Mm != null && Number.isFinite(day.et0Mm)) stationEtoMm += day.et0Mm;
    if (day?.precipIn != null && Number.isFinite(day.precipIn)) {
      stationRain += day.precipIn;
      displayRain += day.precipIn;
    }
  }
  const station = stationField && stationDays > 0;
  if (!station) area = true;
  const rainIn = station ? stationRain : displayRain;
  const threshold = doc.water?.rainIn ?? 0;
  const rainCounts = effectiveRainIn(rainIn, threshold) > 0;
  const etoIn = stationEtoMm / MM_PER_IN;
  const vineFt = doc.vineFt;
  const rowFt = doc.rowFt;
  const efficiency = doc.water?.efficiency ?? 0;
  const fieldGate: WeekState | null = !(vineFt > 0) || !(rowFt > 0) ? "spacing" : !station ? "area" : null;
  const youngKeys = new Set<string>();
  const youngByValve = new Map<string, { r: number; v: number }[]>();
  for (const cell of hooks.youngCells(season)) {
    const index = plantedIndex(doc, cell.r, cell.v);
    if (index == null) continue;
    const valveId = doc.valveIds[index] ?? "";
    if (!valveId) continue;
    const key = `${cell.r}:${cell.v}`;
    if (youngKeys.has(key)) continue;
    youngKeys.add(key);
    const list = youngByValve.get(valveId) ?? [];
    list.push(cell);
    youngByValve.set(valveId, list);
  }
  const valves = doc.valves.filter((valve) => !valve.deletedAt);
  const rows: WeekValve[] = valves.map((valve, index) => {
    const settings = settingsOn(valve, today);
    const census = vinesOnValve(doc, valve.id);
    const groups: BuiltGroup[] = [];
    for (const varietal of doc.varietals) {
      if (varietal.deletedAt) continue;
      let vines = 0;
      for (let r = 1; r <= doc.rows; r += 1) {
        for (let v = 1; v <= doc.vinesPerRow; v += 1) {
          const at = plantedIndex(doc, r, v);
          if (at == null || doc.valveIds[at] !== valve.id || doc.varietalIds[at] !== varietal.id) continue;
          if (youngKeys.has(`${r}:${v}`)) continue;
          vines += 1;
        }
      }
      if (vines <= 0) continue;
      const share = hooks.varietal(varietal.id);
      const block = blockOf(share);
      const gal = block === "ok" && share.kc != null && fieldGate == null
        ? weekGalPerVine(etoIn, share.kc, share.share, stationRain, threshold, vineFt, rowFt, efficiency)
        : block === "dormant" ? 0 : null;
      groups.push({
        id: varietal.id,
        name: varietal.name,
        vines,
        gal,
        kc: block === "ok" ? share.kc : null,
        share: share.share,
        young: false,
        label: share.label,
        color: varietal.color,
        tag: share.tag,
        source: share.source,
        block: gal == null && block === "ok" ? "area" : block,
      });
    }
    const replants = youngByValve.get(valve.id) ?? [];
    if (replants.length) {
      let okVines = 0;
      let galSum = 0;
      let kcSum = 0;
      let label = "";
      let youngTag = "Young vines";
      let youngSource = SOURCE_YOUNG;
      for (const cell of replants) {
        const at = plantedIndex(doc, cell.r, cell.v);
        if (at == null || fieldGate != null) continue;
        const varietalId = doc.varietalIds[at] ?? "";
        const stageName = varietalId ? hooks.varietal(varietalId).stageName : "Dormant";
        const young = hooks.youngKc(stageName);
        youngTag = young.tag || youngTag;
        youngSource = young.source || youngSource;
        if (young.kc == null) continue;
        const gal = weekGalPerVine(etoIn, young.kc, 1, stationRain, threshold, vineFt, rowFt, efficiency);
        if (gal == null) continue;
        okVines += 1;
        galSum += gal;
        kcSum += young.kc;
        label = young.label;
      }
      const vines = replants.length;
      const allDormant = okVines === 0;
      groups.push({
        id: `young:${valve.id}`,
        name: `Young ${vines}`,
        vines,
        gal: fieldGate != null ? null : allDormant ? 0 : galSum / vines,
        kc: allDormant || okVines === 0 ? null : kcSum / okVines,
        share: 1,
        young: true,
        label,
        color: "",
        tag: youngTag,
        source: youngSource,
        block: allDormant ? "dormant" : "ok",
      });
    }
    const local = groups.length === 0 ? "noVines" : gateOf(groups.map((group) => group.block));
    const state = fieldGate ?? local;
    const usable = groups.filter((group) => (group.block === "ok" || group.block === "dormant") && group.gal != null);
    const gal = state == null || state === "dormant"
      ? weightedGal(usable.map((group) => ({ vines: group.vines, gal: group.gal as number })))
      : null;
    const given = sumGalPerVine(
      doc,
      valve.id,
      effectiveRunsInRange(doc, week.start, week.end, valve.id).filter((run) => runHasPassed(run.date, run.time, clockToday, nowTime)),
    );
    const next = nextRun(doc.schedules, valve.id, today, nowTime);
    const unmet = state == null && gal != null ? Math.max(0, gal - given) : null;
    const hours = next == null && unmet != null ? hoursToMeet(unmet, settings.emitters, settings.gph) : null;
    return {
      id: valve.id,
      name: valve.name,
      index,
      vines: census.planted,
      drippers: dripRateText(settings.emitters, settings.gph),
      gal: state == null ? gal : null,
      given,
      state,
      groups: groups.map(({ block: _block, ...group }) => group),
      next: next ? { date: next.date, time: next.time } : null,
      runsLeft: runsLeftThisWeek(doc, valve.id, today, nowTime, week.end),
      hours,
    };
  });
  const relevant = rows.filter((row) => row.state !== "noVines");
  const fieldState = fieldGate ?? (relevant.length === 0 ? "noVines" : gateOf(relevant.map((row) => row.state ?? "ok")));
  const parts: { vines: number; gal: number }[] = [];
  if (fieldState == null) {
    for (const row of rows) {
      if (row.state == null && row.gal != null) {
        const vines = row.groups.reduce((sum, group) => sum + group.vines, 0) || row.vines;
        parts.push({ vines, gal: row.gal });
      } else if (row.state === "dormant" && row.vines > 0) {
        parts.push({ vines: row.vines, gal: 0 });
      }
    }
  }
  return {
    state: fieldState,
    gal: fieldState == null ? weightedGal(parts) : null,
    rainIn,
    rainCounts,
    area,
    etoIn: (station ? stationEtoMm : displayEtoMm) / MM_PER_IN,
    place: station ? "Station" : "Area",
    week,
    valves: rows,
  };
}

