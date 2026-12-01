import type { FieldDoc } from "./types.ts";

/**
 * Phenology rail per crop pack (ONE_RAIL_SPEC-v6 P1, P2).
 * The engine is crop-free: the stage list, the old-name map, and every later table
 * (pace, windows, GDD) come from the pack. Users see only stage names (U1); BBCH codes stay internal.
 */

/** Jordin t445u: about 6 stages per crop, 12 MAXIMUM (P1.7). */
export const MAX_STAGES = 12;

export type RailStage = { name: string; bbchFrom: number; bbchTo: number };

export type RailPack = {
  /** Crop pack id, e.g. "grape". */
  id: string;
  stages: readonly RailStage[];
  /** Saved names from older rails, mapped to a stage on this rail (P8.1b, P8.1d). */
  aliases: Readonly<Record<string, string>>;
  /**
   * Cumulative share of the season's Expected reached by the END of each stage,
   * one value per stage, per nutrient. null = NOT FOUND (no cited source; shown as "–").
   */
  pace?: Readonly<Record<string, readonly (number | null)[]>>;
  /** Pheno log kinds in season order; a log at or past a window's closeLog closes it (X1). */
  logOrder?: readonly string[];
  /** Route gate windows (Section 4 G-WIN). */
  windows?: readonly RailWindow[];
  /** Stages with no foliar pass except an "offSeason" window (G-OFF, W9). */
  foliarOff?: readonly string[];
  /** Pheno log kind to the stage it suggests (P4.2). */
  logStages?: Readonly<Record<string, string>>;
  /**
   * Cultivar GDD to reach each stage, base 50 F from Apr 1, plain (no 86 cap). Lower-case
   * cultivar name. No cited threshold, no GDD suggestion (P4.5).
   */
  gdd?: Readonly<Record<string, Readonly<Record<string, number>>>>;
};

export type Route = "soil" | "foliar";

/**
 * A gate window. "only": the nutrient on these routes may be applied only while one of its
 * "only" windows is open. "offSeason": opens a foliar pass inside a foliarOff stage.
 * nutrient null is a test window. hidden points are internal (U1) and never shown.
 */
export type RailWindow = {
  id: string;
  /** Plain words, shown in the reopen confirm. */
  label: string;
  nutrient: string | null;
  routes: readonly Route[];
  role: "only" | "offSeason";
  stages: readonly string[];
  closeLog: string | null;
  hidden?: { bbchFrom: number; bbchTo: number } | { fromDay: number };
  basis: "CITED" | "DESIGN";
};

/** One varietal's pheno log, this season. */
export type RailLog = { kind: string; date: string };

/** Grape pack, 6 stages (Section 9b, Jordin 2026-11-01 "Yes, cut grapes to 6 stages"). BBCH per Appendix A [S2][S3]. */
export const GRAPE_RAIL: RailPack = {
  id: "grape",
  stages: [
    { name: "Dormant", bbchFrom: 0, bbchTo: 7 },
    { name: "Budbreak", bbchFrom: 8, bbchTo: 57 },
    { name: "Bloom", bbchFrom: 60, bbchTo: 69 },
    { name: "Set", bbchFrom: 71, bbchTo: 79 },
    { name: "Veraison", bbchFrom: 81, bbchTo: 89 },
    { name: "Post", bbchFrom: 91, bbchTo: 97 },
  ],
  aliases: {
    Shoot: "Budbreak",
    Lag: "Set",
    Harvest: "Veraison",
    "Pre-bud": "Dormant",
    Flush: "Budbreak",
    Repair: "Veraison",
  },
  logOrder: ["budbreak", "bloom", "set", "veraison", "harvest"],
  // Section 4 G-WIN W1-W9 (DESIGN placement on cited codes). W1 BBCH 53-57 stays DESIGN (Gauge note 3).
  windows: [
    { id: "W1", label: "Zinc spray before bloom", nutrient: "Zn", routes: ["foliar"], role: "only", stages: ["Budbreak"], closeLog: "bloom", hidden: { bbchFrom: 53, bbchTo: 57 }, basis: "DESIGN" },
    { id: "W2", label: "Bloom petiole test", nutrient: null, routes: [], role: "only", stages: ["Bloom"], closeLog: "set", basis: "DESIGN" },
    { id: "W3", label: "Copper pass at late bloom", nutrient: "Cu", routes: ["foliar"], role: "only", stages: ["Bloom"], closeLog: "set", hidden: { bbchFrom: 68, bbchTo: 68 }, basis: "DESIGN" },
    { id: "W4", label: "Soil potassium from 3-4 leaves to bloom", nutrient: "K", routes: ["soil"], role: "only", stages: ["Budbreak"], closeLog: "bloom", hidden: { bbchFrom: 13, bbchTo: 14 }, basis: "DESIGN" },
    { id: "W5", label: "No soil potassium after veraison", nutrient: "K", routes: ["soil"], role: "only", stages: [], closeLog: "veraison", basis: "DESIGN" },
    { id: "W8", label: "Postharvest boron pass", nutrient: "B", routes: ["foliar"], role: "offSeason", stages: ["Post"], closeLog: null, basis: "DESIGN" },
  ],
  foliarOff: ["Post", "Dormant"],
  logStages: { budbreak: "Budbreak", bloom: "Bloom", set: "Set", veraison: "Veraison", harvest: "Post" },
  // Appendix D: Riesling, WSU Prosser model 2 [S7 Table 4], DERIVED cumulative from Apr 1, approximate
  // (S7 used single triangle). Pinot Gris base 50 F: NOT FOUND, so logs only.
  gdd: { riesling: { Budbreak: 45, Bloom: 470, Veraison: 1761 } },
};

/** Why a rail is not usable, or null. */
export function railIssue(pack: RailPack): string | null {
  if (!pack.id) return "A rail needs a crop pack id.";
  if (pack.stages.length === 0) return "A rail needs at least one stage.";
  if (pack.stages.length > MAX_STAGES) return `A rail has at most ${MAX_STAGES} stages.`;
  const seen = new Set<string>();
  let last = -1;
  for (const stage of pack.stages) {
    const name = stage.name.trim();
    if (!name || name !== stage.name) return "Stage names must be trimmed and not empty.";
    if (seen.has(name)) return `Stage ${name} is listed twice.`;
    seen.add(name);
    if (!(stage.bbchFrom <= stage.bbchTo) || stage.bbchFrom <= last) return `Stage ${name} is out of BBCH order.`;
    last = stage.bbchTo;
  }
  for (const [nutrient, row] of Object.entries(pack.pace ?? {})) {
    if (row.length !== pack.stages.length) return `Pace for ${nutrient} needs one value per stage.`;
    let prev = 0;
    for (const value of row) {
      if (value == null) continue;
      if (!(value >= prev && value <= 1)) return `Pace for ${nutrient} must climb from 0 to 1.`;
      prev = value;
    }
  }
  for (const win of pack.windows ?? []) {
    if (win.stages.some((name) => !seen.has(name))) return `Window ${win.id} names a missing stage.`;
    if (win.closeLog && !(pack.logOrder ?? []).includes(win.closeLog)) return `Window ${win.id} closes on an unknown log.`;
  }
  for (const name of pack.foliarOff ?? []) if (!seen.has(name)) return `Off-season stage ${name} is missing.`;
  for (const [from, to] of Object.entries(pack.aliases)) {
    if (seen.has(from)) return `Alias ${from} is already a stage.`;
    if (!seen.has(to)) return `Alias ${from} points to a missing stage.`;
  }
  return null;
}

const PACKS = new Map<string, RailPack>();

/** Adds a pack. A pack over 12 stages, or otherwise broken, is rejected. */
export function registerRail(pack: RailPack): void {
  const issue = railIssue(pack);
  if (issue) throw new Error(issue);
  PACKS.set(pack.id, pack);
}

registerRail(GRAPE_RAIL);

export function railById(id: string): RailPack | null {
  return PACKS.get(id) ?? null;
}

/**
 * The rail for a field. lasa11 field docs carry no crop id yet and every soil path
 * uses the grape pack (soil-unit.ts grapePack), so this is the one place a crop is picked.
 */
export function railForDoc(_doc: FieldDoc): RailPack {
  return PACKS.get("grape") as RailPack;
}

export function stageNames(pack: RailPack): string[] {
  return pack.stages.map((stage) => stage.name);
}

/** A rail name, an old name mapped by the pack, or null. */
export function railStageName(pack: RailPack, raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  if (pack.stages.some((stage) => stage.name === name)) return name;
  return pack.aliases[name] ?? null;
}

export function stageIndex(pack: RailPack, name: string): number {
  return pack.stages.findIndex((stage) => stage.name === name);
}

/** One varietal's stage and acres, for a view that spans several varietals. */
export type StageShare = { stage: string; acres: number };

/** Pace at the end of a stage for one nutrient, or null when NOT FOUND or off the rail. */
export function paceOf(pack: RailPack, stage: string, nutrient: string): number | null {
  const index = stageIndex(pack, railStageName(pack, stage) ?? "");
  const value = index < 0 ? undefined : pack.pace?.[nutrient]?.[index];
  return typeof value === "number" ? value : null;
}

/** Acre-weighted pace across varietals (Section 9a: the field view sums its varietals). */
export function paceFor(pack: RailPack, shares: readonly StageShare[], nutrient: string): number | null {
  if (shares.length === 0) return null;
  const total = shares.reduce((sum, share) => sum + Math.max(0, share.acres), 0);
  let sum = 0;
  for (const share of shares) {
    const value = paceOf(pack, share.stage, nutrient);
    if (value == null) return null;
    sum += value * (total > 0 ? Math.max(0, share.acres) / total : 1 / shares.length);
  }
  return sum;
}

/**
 * Is a window open on a date? Stage edges are hard. X1: a log at or past closeLog,
 * dated on or before the pass date, closes it. Logs never open a window.
 */
export function windowOpen(pack: RailPack, win: RailWindow, stage: string, logs: readonly RailLog[], date: string): boolean {
  if (!win.stages.includes(stage)) return false;
  if (!win.closeLog) return true;
  const order = pack.logOrder ?? [];
  const close = order.indexOf(win.closeLog);
  return !logs.some((log) => log.date <= date && order.indexOf(log.kind) >= close);
}

/** Every window id and whether it is open. */
export function windowStates(pack: RailPack, stage: string, logs: readonly RailLog[], date: string): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const win of pack.windows ?? []) out[win.id] = windowOpen(pack, win, stage, logs, date);
  return out;
}

/** May this route apply this nutrient today? G-WIN, then G-OFF. Pace never enters. */
export function routeOpen(pack: RailPack, route: Route, nutrient: string, stage: string, logs: readonly RailLog[], date: string): boolean {
  const wins = (pack.windows ?? []).filter((win) => win.nutrient === nutrient && win.routes.includes(route));
  const open = (role: RailWindow["role"]) => wins.filter((win) => win.role === role).some((win) => windowOpen(pack, win, stage, logs, date));
  if (route === "foliar" && (pack.foliarOff ?? []).includes(stage)) return open("offSeason");
  if (!wins.some((win) => win.role === "only")) return true;
  return open("only");
}

/** Windows closed before a change and open after it, by label (Gauge note 1). */
export function reopenedWindows(
  pack: RailPack,
  before: { stage: string; logs: readonly RailLog[] },
  after: { stage: string; logs: readonly RailLog[] },
  date: string,
): string[] {
  const was = windowStates(pack, before.stage, before.logs, date);
  const now = windowStates(pack, after.stage, after.logs, date);
  return (pack.windows ?? []).filter((win) => !was[win.id] && now[win.id]).map((win) => win.label);
}

/**
 * A suggested stage, or null. Pure: it never writes and never moves the stage (P4.1).
 * Order: season rollover (P4.7), then the latest log (P4.2), then GDD (P4.3, P4.5).
 */
export function suggestStage(pack: RailPack, input: {
  stage: string;
  stageSeason: number | null;
  season: number;
  cultivar: string;
  logs: readonly RailLog[];
  gdd: number | null;
}): { stage: string; from: "season" | "log" | "gdd" } | null {
  const first = pack.stages[0].name;
  if (input.stageSeason != null && input.stageSeason < input.season && input.stage !== first) return { stage: first, from: "season" };
  const at = stageIndex(pack, input.stage);
  const order = pack.logOrder ?? [];
  let latest: string | null = null;
  for (const log of input.logs) {
    if (latest == null || order.indexOf(log.kind) > order.indexOf(latest)) latest = log.kind;
  }
  const fromLog = latest ? pack.logStages?.[latest] : undefined;
  if (fromLog && stageIndex(pack, fromLog) > at) return { stage: fromLog, from: "log" };
  const table = pack.gdd?.[input.cultivar.trim().toLowerCase()];
  if (!table || input.gdd == null || !Number.isFinite(input.gdd)) return null;
  let best: string | null = null;
  for (const stage of pack.stages) {
    const need = table[stage.name];
    if (need != null && input.gdd >= need) best = stage.name;
  }
  return best && stageIndex(pack, best) > at ? { stage: best, from: "gdd" } : null;
}
