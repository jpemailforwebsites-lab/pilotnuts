/**
 * Data reports. Every figure is read from a record already on the field.
 * Screen gallons use screenVolume. CSV keeps full numbers.
 */
import { seasonOf, sendSeason, type Nutrient } from "./budget.ts";
import { capView, formatGramAmount } from "./caps.ts";
import { activeValves, activeVarietals, fieldLabel } from "./doc.ts";
import { seasonBounds } from "./export-sheet.ts";
import { normalizeNutrientTags } from "./flag-walk.ts";
import { ageLabel, effectiveAge } from "./baby-block.ts";
import {
  LABOR_CATEGORY_COLOR,
  LABOR_CATEGORY_LABEL,
  categoryHours,
  hoursTotal,
  isBoardIssue,
  issueAge,
  issueCategory,
  issueSeverity,
  issueSpot,
  issueTitle,
  laborCategory,
} from "./labor.ts";
import { nReport } from "./n-report.ts";
import { labSeason, type JarDraft, type LabReport } from "./plan-evidence.ts";
import type { FieldReport } from "./report.ts";
import { fieldStage, stageLabel, varietalDisplayStage } from "./phenology.ts";
import { acreFigure, recordClock, stampedSendStage, usedLines } from "./send-record.ts";
import { formatPlanLb, formatPlanShown, exportPerAcre, scopeSummary, seasonTable } from "./season-plan.ts";
import { hoursText } from "./timeline.ts";
import type { StockBottle } from "./stock.ts";
import { onHand, type Movement } from "../stock/ledger.ts";
import { ELEMENT_NAME } from "./soil-status.ts";
import type { FertilizerEntry, FieldDoc, LaborEntry, ScoutLog, Spray } from "./types.ts";
import { formatDay, formatDayRange } from "./units.ts";
import { localDayOf } from "./local-day.ts";
import { runVolume, vinesOnValveAndVarietal } from "./water.ts";
import { gallonsText, waterUse } from "./water-landing.ts";

export const REPORT_IDS = [
  "flags",
  "nitrogen",
  "issues",
  "labor",
  "spray",
  "budget",
  "caps",
  "water",
  "stock",
  "tests",
] as const;

export type ReportId = (typeof REPORT_IDS)[number];

export const REPORT_TITLES: Record<ReportId, string> = {
  flags: "Flags",
  nitrogen: "Nitrogen",
  issues: "Issues",
  labor: "Labor",
  spray: "Spray log",
  budget: "Applied vs budget",
  caps: "Copper and boron caps",
  water: "Water use",
  stock: "Stock usage",
  tests: "Test history",
};

const CARD_LINE = "Flags, labor, spray log and more";

export type ReportQuery = {
  doc: FieldDoc;
  labor: readonly LaborEntry[];
  scopeId: string;
  season: number;
  today: string;
  /** Season uses the stamped season. Window uses the dates only. */
  rangeMode: "season" | "window";
  range: { start: string; end: string };
  reports: readonly LabReport[];
  jars: readonly JarDraft[];
  movements: readonly Movement[];
  bottles: readonly StockBottle[];
};

export type ReportListRow = {
  id: ReportId;
  title: string;
  line: string;
  muted: boolean;
  aside: string;
};

export function reportQuery(partial: Omit<ReportQuery, "range" | "rangeMode" | "movements" | "bottles" | "reports" | "jars" | "labor"> & Partial<ReportQuery>): ReportQuery {
  const season = partial.season;
  return {
    labor: partial.labor ?? partial.doc.labor,
    reports: partial.reports ?? [],
    jars: partial.jars ?? [],
    movements: partial.movements ?? [],
    bottles: partial.bottles ?? [],
    rangeMode: partial.rangeMode ?? "season",
    range: partial.range ?? seasonBounds(season, partial.doc.lat),
    ...partial,
  };
}

export function setupLines(doc: FieldDoc): { field: string; varietals: string; valves: string; valvesNone: boolean; reports: string } {
  const vines = scopeSummary(doc, "field").vines;
  const varietals = activeVarietals(doc).length;
  const valves = activeValves(doc).length;
  return {
    field: `${fieldLabel(doc)} · ${countWord(vines, "vine")}`,
    varietals: countWord(varietals, "varietal"),
    valves: valves === 0 ? "No valves yet" : countWord(valves, "valve"),
    valvesNone: valves === 0,
    reports: CARD_LINE,
  };
}

export function varietalRows(doc: FieldDoc, season: number): {
  id: string;
  name: string;
  color: string;
  stage: string;
  stageIcon: string;
  meta: string;
  nitrogen: string;
}[] {
  return activeVarietals(doc).map((varietal) => {
    const summary = scopeSummary(doc, varietal.id);
    const stage = stageOf(doc, varietal, season);
    const bits = [countWord(summary.vines, "vine"), ageLabel(effectiveAge(varietal, season))];
    const valves = valveBit(summary.valves);
    if (valves) bits.push(valves);
    return {
      id: varietal.id,
      name: varietal.name || "Varietal",
      color: varietal.color || "#9caf88",
      stage: stageLabel(stage),
      stageIcon: stage,
      meta: bits.join(" · "),
      nitrogen: nitrogenLeftText(doc, varietal.id, season),
    };
  });
}

export function nitrogenLeftText(doc: FieldDoc, scopeId: string, season: number): string {
  const row = seasonTable(doc, scopeId, season).find((item) => item.nutrient === "N");
  const acres = scopeSummary(doc, scopeId).acres;
  if (!row || row.leftLb == null || !Number.isFinite(row.leftLb)) return "—";
  if (!(acres > 0)) return `${formatPlanLb(row.leftLb)} lb`;
  return exportPerAcre(row.leftLb, acres);
}

export function reportList(query: ReportQuery): ReportListRow[] {
  return REPORT_IDS.map((id) => {
    if (id === "water" && scopeValves(query).length === 0) {
      return { id, title: REPORT_TITLES[id], line: "No valves yet", muted: true, aside: "Set up water" };
    }
    return { id, title: REPORT_TITLES[id], line: lineOf(id, query), muted: false, aside: "" };
  });
}

/** Summary line above a report. Empty when the page body already says the same thing. */
export function reportCountLine(id: ReportId, line: string): string {
  if (id === "nitrogen" || id === "labor" || id === "water") return "";
  if (id === "flags" && line === "No flag walks") return "";
  if (id === "issues" && line === "None this season") return "";
  return line;
}

export type FlagCard = {
  id: string;
  name: string;
  date: string;
  when: string;
  count: number;
  scope: string;
  rows: { row: number; vines: string }[];
  note: string;
  keys: string[];
  archived: boolean;
  tags?: string[];
};

export function flagCards(query: ReportQuery): FlagCard[] {
  const { doc } = query;
  const out: FlagCard[] = [];
  for (const log of doc.scouts) {
    if (!isFlag(log) || !keeps(query, log.date, flagSeason(log, doc.lat))) continue;
    const cells = log.cells ?? [];
    if (query.scopeId !== "field" && !cells.some((cell) => cellVarietal(doc, cell.r, cell.v) === query.scopeId)) continue;
    const raw = (log.note ?? "").trim();
    const [first, ...rest] = raw.split(/\r?\n/);
    const name = (first ?? "").trim() || "Flag walk";
    const scopes = new Set(cells.map((cell) => cellVarietal(doc, cell.r, cell.v)).filter(Boolean));
    const scope = scopes.size === 1 ? nameOf(doc, [...scopes][0]!) : "Whole field";
    const tags = normalizeNutrientTags(log.nutrientTags);
    out.push({
      id: log.id,
      name,
      date: log.date.slice(0, 10),
      when: formatDay(log.date),
      count: cells.length,
      scope,
      rows: vineRows(cells),
      note: rest.join("\n").trim(),
      keys: cells.map((cell) => `${cell.r}:${cell.v}`),
      archived: log.archived === true,
      ...(tags ? { tags } : {}),
    });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** OR-filter: empty selection = all cards; otherwise cards that have any selected tag. Untagged drop out. */
export function filterFlagCards(cards: readonly FlagCard[], selected: readonly string[]): FlagCard[] {
  if (selected.length === 0) return cards.slice();
  const want = new Set(selected);
  return cards.filter((card) => card.tags?.some((tag) => want.has(tag)));
}

/** Walks · vines count from a card set. The Flags page uses this while a tag filter is active. */
export function flagCountLine(cards: readonly FlagCard[]): string {
  const vines = cards.reduce((sum, card) => sum + card.count, 0);
  return cards.length === 0 ? "No flag walks" : `${countWord(cards.length, "walk")} · ${countWord(vines, "vine")}`;
}

export type IssueCard = {
  id: string;
  title: string;
  spot: string;
  age: string;
  category: string;
  color: string;
  severity: string;
  open: boolean;
  resolved: string;
  date: string;
};

export function issueCards(query: ReportQuery): IssueCard[] {
  const { doc } = query;
  const out: IssueCard[] = [];
  for (const log of doc.scouts) {
    if (!isBoardIssue(log) || !log.date || !keeps(query, log.date, sendSeason(log, doc.lat))) continue;
    if (!issueMatches(doc, log, query.scopeId)) continue;
    const open = !(log.resolvedAt || (log.kind === "replant" && log.replant === "done"));
    const category = issueCategory(log);
    out.push({
      id: log.id,
      title: issueTitle(log),
      spot: issueSpot(doc, log),
      age: issueAge(log.date, query.today),
      category: LABOR_CATEGORY_LABEL[category],
      color: LABOR_CATEGORY_COLOR[category],
      severity: issueSeverity(log),
      open,
      resolved: !open && log.resolvedAt ? formatDay(localDayOf(log.resolvedAt)) : "",
      date: log.date.slice(0, 10),
    });
  }
  return out.sort((a, b) => {
    if (a.open !== b.open) return a.open ? -1 : 1;
    return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
  });
}

export type LaborGroup = { category: string; color: string; hours: number; text: string };
export type LaborProject = {
  id: string;
  name: string;
  hours: number;
  text: string;
  people: string;
  when: string;
  entries: { id: string; when: string; who: string; text: string; task: string }[];
};

export function laborReport(query: ReportQuery): {
  hours: number;
  text: string;
  people: number;
  days: number;
  groups: LaborGroup[];
  projects: LaborProject[];
} {
  const rows = laborRows(query);
  const people = new Set<string>();
  const days = new Set<string>();
  for (const row of rows) {
    days.add(row.date.slice(0, 10));
    for (const name of peopleOf(row.workers)) people.add(name);
  }
  const groups = categoryHours(rows, query.doc.projects).filter((item) => item.hours > 0).map((item) => ({
    category: LABOR_CATEGORY_LABEL[item.category],
    color: LABOR_CATEGORY_COLOR[item.category],
    hours: item.hours,
    text: hoursText(item.hours),
  }));
  const buckets = new Map<string, LaborEntry[]>();
  for (const row of rows) {
    const key = (row.projectId || row.projectName || "").trim() || "none";
    const list = buckets.get(key) ?? [];
    list.push(row);
    buckets.set(key, list);
  }
  const projects: LaborProject[] = [];
  for (const [key, list] of buckets) {
    const named = list.find((row) => (row.projectName || "").trim());
    const project = query.doc.projects?.find((item) => item.id === key);
    const name = project?.name || named?.projectName || "No project";
    const dates = list.map((row) => row.date.slice(0, 10)).sort();
    const who = new Set<string>();
    for (const row of list) for (const person of peopleOf(row.workers)) who.add(person);
    projects.push({
      id: key,
      name,
      hours: hoursTotal(list),
      text: hoursText(hoursTotal(list)),
      people: [...who].join(", "),
      when: dates.length === 0 ? "" : dates[0] === dates[dates.length - 1] ? formatDay(dates[0]!) : formatDayRange(dates[0]!, dates[dates.length - 1]!),
      entries: list.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).map((row) => ({
        id: row.id,
        when: formatDay(row.date),
        who: peopleOf(row.workers).join(", "),
        text: hoursText(row.hours),
        task: row.task || row.note || "",
      })),
    });
  }
  projects.sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
  const none = projects.findIndex((item) => item.id === "none");
  if (none > 0) projects.push(projects.splice(none, 1)[0]!);
  return {
    hours: hoursTotal(rows),
    text: hoursText(hoursTotal(rows)),
    people: people.size,
    days: days.size,
    groups,
    projects,
  };
}

export type SprayMode = "all" | "spray" | "send";

export type SprayCard = {
  id: string;
  kind: "spray" | "send";
  date: string;
  month: string;
  when: string;
  product: string;
  rate: string;
  method: string;
  scope: string;
  stage: string;
  acres: string;
  varietals: string;
  nutrients: string;
  weather: string;
  who: string;
  rei: string;
  phi: string;
  route: string;
  time: string;
  vines: number;
};

export function sprayCards(query: ReportQuery, mode: SprayMode = "all"): SprayCard[] {
  const cards = [...sprayGroups(query, "spray"), ...sprayGroups(query, "send")];
  const filtered = mode === "all" ? cards : cards.filter((card) => card.kind === mode);
  return filtered.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.product.localeCompare(b.product)));
}

export type BudgetBlock = {
  id: string;
  name: string;
  color: string;
  rows: { nutrient: string; budget: string; applied: string; left: string; over: string }[];
};

export function budgetBlocks(query: ReportQuery): BudgetBlock[] {
  const varietals = query.scopeId === "field" ? activeVarietals(query.doc).map((item) => item.id) : [query.scopeId];
  const ids = varietals.length > 0 ? varietals : ["field"];
  return ids.map((id) => {
    const summary = scopeSummary(query.doc, id);
    const acres = summary.acres;
    return {
      id,
      name: summary.name,
      color: summary.color || "#e0b84c",
      rows: seasonTable(query.doc, id, query.season).map((row) => {
        const planned = row.plan.lbPerAc;
        const applied = acres > 0 ? row.appliedLb / acres : null;
        const left = acres > 0 && row.leftLb != null ? row.leftLb / acres : null;
        return {
          nutrient: row.nutrient,
          budget: formatPlanShown(planned, row.nutrient),
          applied: formatPlanShown(applied, row.nutrient),
          left: formatPlanShown(left, row.nutrient),
          over: row.overLb != null && row.overLb > 0 ? formatPlanShown(acres > 0 ? row.overLb / acres : row.overLb, row.nutrient) : "",
        };
      }),
    };
  });
}

export type CapSide = { off: boolean; headline: string; pct: number | null; lines: { when: string; product: string; amount: string }[] };

export function capReport(query: ReportQuery): { boron: CapSide; copper: CapSide } {
  const stage = fieldStage(query.doc, query.season) ?? "Dormant";
  const scope = query.scopeId === "field" ? "field" : query.scopeId;
  const boron = capView({ doc: query.doc, bottles: query.bottles, element: "B", scope, asOf: query.today, stage, pending: [] });
  const copper = capView({ doc: query.doc, bottles: query.bottles, element: "Cu", scope, asOf: query.today, stage, pending: [] });
  return { boron: capSide(boron, "Boron cap is off"), copper: capSide(copper, "Copper cap is off") };
}

export type WaterReport = {
  gallonsText: string;
  lastGallonsText: string;
  inchesText: string;
  lastInchesText: string;
  phrase: string;
  valves: { id: string; name: string; color: string; text: string; inches: string }[];
  runs: { id: string; when: string; name: string; text: string; hours: string }[];
  nitrogen: string;
};

export function waterReport(query: ReportQuery): WaterReport | null {
  const valves = scopeValves(query);
  if (valves.length === 0) return null;
  const scope = query.scopeId === "field" ? null : query.scopeId;
  const use = waterUse(query.doc, query.season, scope);
  const byId = new Map(use.valves.map((row) => [row.id, row]));
  const nitrogen = nReport({ doc: query.doc, scopeId: query.scopeId, season: query.season });
  const water = nitrogen.sources.find((source) => source.kind === "irrigation");
  const credit = water && water.lb != null ? `${water.text} lb N${water.detail ? ` · ${water.detail}` : ""}` : "";
  return {
    gallonsText: gallonsText(use.gallons),
    lastGallonsText: use.lastGallons > 0 ? gallonsText(use.lastGallons) : "—",
    inchesText: inchText(use.inches),
    lastInchesText: use.lastInches > 0 ? inchText(use.lastInches) : "—",
    phrase: use.phrase,
    valves: valves.map((valve) => {
      const row = byId.get(valve.id);
      const one = waterUse(query.doc, query.season, scope, valve.id);
      return {
        id: valve.id,
        name: valve.name || "Valve",
        color: valve.color || "#6aa6e8",
        text: gallonsText(row?.gallons ?? one.gallons),
        inches: inchText(row?.inches ?? one.inches),
      };
    }),
    runs: query.doc.runs
      .filter((run) => run.status === "ran" && run.date && valves.some((valve) => valve.id === run.valveId) && sendSeason(run, query.doc.lat) === query.season)
      .filter((run) => query.scopeId === "field" || runVolume(query.doc, run, query.scopeId) > 0)
      .sort((a, b) => (a.date < b.date ? 1 : -1))
      .map((run) => {
        const valve = valves.find((item) => item.id === run.valveId);
        const gallons = runVolume(query.doc, run, query.scopeId === "field" ? "field" : query.scopeId);
        return {
          id: run.id,
          when: formatDay(run.date),
          name: valve?.name || "Valve",
          text: gallonsText(gallons),
          hours: hoursText(run.minutes / 60),
        };
      }),
    nitrogen: credit,
  };
}

export type StockRow = { id: string; name: string; used: string; left: string; when: string };

export function stockRows(query: ReportQuery): StockRow[] {
  const used = query.movements.filter((row) => !row.deletedAt && row.type === "Used" && row.quantity < 0 && inSeason(query, sendSeason(row, query.doc.lat)));
  const groups = new Map<string, Movement[]>();
  for (const row of used) {
    const key = `${row.productId}·${row.unit}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const out: StockRow[] = [];
  for (const [key, rows] of groups) {
    const sample = rows[0]!;
    const amount = rows.reduce((sum, row) => sum + Math.abs(row.quantity), 0);
    const dates = rows.map((row) => row.date.slice(0, 10)).sort();
    const sameUnit = query.movements.filter((row) => row.productId === sample.productId && !row.deletedAt).every((row) => row.unit === sample.unit);
    const left = sameUnit ? onHand(query.movements.filter((row) => !row.deletedAt), sample.productId) : null;
    out.push({
      id: key,
      name: query.bottles.find((bottle) => bottle.id === sample.productId)?.name || "Product",
      used: qty(amount, sample.unit),
      left: left == null ? "" : qty(left, sample.unit),
      when: dates.length ? formatDay(dates[dates.length - 1]!) : "",
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export type TestItem = { id: string; kind: string; when: string; title: string; sub: string };

export function testItems(query: ReportQuery): TestItem[] {
  const { doc, scopeId } = query;
  const items: TestItem[] = [];
  for (const row of doc.soils) {
    if (!row.date || !inSeason(query, seasonOf(row.date, doc.lat))) continue;
    if (!scopeOk(scopeId, row.varietalId)) continue;
    const kind = row.kind === "petiole" ? "Petiole" : "Soil";
    items.push({
      id: `soil:${row.id}`,
      kind,
      when: formatDay(row.date),
      title: row.lab?.trim() || (row.element ? `${kind} · ${row.element}` : kind),
      sub: [row.method, row.note].filter(Boolean).join(" · "),
    });
  }
  for (const report of query.reports) {
    if (!report.date || !inSeason(query, labSeason(report, doc.lat) ?? Number.NaN)) continue;
    if (!scopeOk(scopeId, report.scopeId)) continue;
    const petiole = report.kind === "tissue" && (report.tissue === "petiole" || report.timing === "bloom");
    if (report.kind !== "soil" && !petiole) continue;
    items.push({
      id: `lab:${report.id}`,
      kind: petiole ? "Petiole" : "Soil",
      when: formatDay(report.date),
      title: report.lab?.trim() || (petiole ? "Bloom petiole" : "Soil lab"),
      sub: [report.method, report.depth].filter(Boolean).join(" · "),
    });
  }
  for (const jar of query.jars) {
    if (jar.status !== "saved") continue;
    const date = (jar.savedAt || jar.started || "").slice(0, 10);
    if (date.length < 10 || !inSeason(query, seasonOf(date, doc.lat))) continue;
    if (!scopeOk(scopeId, jar.scopeId)) continue;
    items.push({
      id: `jar:${jar.fieldId}:${jar.scopeId}`,
      kind: "Jar",
      when: formatDay(date),
      title: jar.texture?.trim() || "Jar texture",
      sub: "Texture",
    });
  }
  for (const test of doc.waterTests ?? []) {
    if (!test.date || !inSeason(query, seasonOf(test.date, doc.lat))) continue;
    items.push({
      id: `water:${test.id}`,
      kind: "Water",
      when: formatDay(test.date),
      title: test.sourceName?.trim() || "Water test",
      sub: [test.labName, test.method].filter(Boolean).join(" · "),
    });
  }
  const rank = (kind: string) => ({ Soil: 0, Petiole: 1, Jar: 2, Water: 3 }[kind] ?? 4);
  return items.sort((a, b) => rank(a.kind) - rank(b.kind) || (a.when < b.when ? 1 : -1));
}

export function reportShare(id: ReportId, query: ReportQuery, sprayMode: SprayMode = "all"): { report: FieldReport; csv: string } {
  const title = `${REPORT_TITLES[id]} · ${fieldLabel(query.doc)} · ${query.season}`;
  const subtitle = query.rangeMode === "window"
    ? `${formatDay(query.range.start)} – ${formatDay(query.range.end)}`
    : `Season ${query.season}`;
  if (id === "flags") return flagsShare(query, title, subtitle);
  if (id === "nitrogen") return nitrogenShare(query, title, subtitle);
  if (id === "issues") return issuesShare(query, title, subtitle);
  if (id === "labor") return laborShare(query, title, subtitle);
  if (id === "spray") return sprayShare(query, sprayMode, title, subtitle);
  if (id === "budget") return budgetShare(query, title, subtitle);
  if (id === "caps") return capsShare(query, title, subtitle);
  if (id === "water") return waterShare(query, title, subtitle);
  if (id === "stock") return stockShare(query, title, subtitle);
  return testsShare(query, title, subtitle);
}

function flagsShare(query: ReportQuery, title: string, subtitle: string): { report: FieldReport; csv: string } {
  const cards = flagCards(query);
  const csv = table(["Name", "Date", "Vines", "Scope", "Rows", "Note", "Tags"], cards.map((card) => [
    card.name, card.date, String(card.count), card.scope, card.rows.map((row) => `Row ${row.row} ${row.vines}`).join("; "), card.note,
    (card.tags ?? []).join(" "),
  ]));
  return {
    csv,
    report: {
      title, subtitle,
      sections: cards.length ? cards.map((card) => ({
        title: card.name,
        lines: [
          { label: "Date", value: card.when },
          { label: "Vines", value: String(card.count) },
          { label: "Scope", value: card.scope },
          ...card.rows.map((row) => ({ label: `Row ${row.row}`, value: row.vines })),
          ...(card.note ? [{ label: "Note", value: card.note }] : []),
        ],
      })) : [{ title: "Flags", lines: [{ label: "Walks", value: "None" }] }],
    },
  };
}

function nitrogenShare(query: ReportQuery, title: string, subtitle: string): { report: FieldReport; csv: string } {
  const view = nReport({ doc: query.doc, scopeId: query.scopeId, season: query.season });
  const csv = table(
    ["Source", "lb N"],
    [
      ["Applied", String(view.appliedLb)],
      ...view.sources.map((source) => [source.name, source.lb == null ? "" : String(source.lb)]),
      ["Removed", view.removedLb == null ? "" : String(view.removedLb)],
    ],
  );
  return {
    csv,
    report: {
      title, subtitle,
      sections: [{
        title: "Applied",
        lines: [
          { label: "Applied lb N", value: view.appliedText },
          { label: "lb/ac", value: view.perAcreText },
          ...view.sources.map((source) => ({ label: source.detail ? `${source.name} · ${source.detail}` : source.name, value: source.text })),
          { label: "Removed by crop", value: view.harvest ? view.removedText : "No harvest yet" },
        ],
      }],
    },
  };
}

function issuesShare(query: ReportQuery, title: string, subtitle: string): { report: FieldReport; csv: string } {
  const cards = issueCards(query);
  const csv = table(["Title", "Spot", "Category", "Severity", "Age", "Resolved"], cards.map((card) => [
    card.title, card.spot, card.category, card.severity, card.age, card.resolved,
  ]));
  return {
    csv,
    report: {
      title, subtitle,
      sections: [{
        title: "Issues",
        lines: cards.length ? cards.map((card) => ({
          label: card.title,
          value: [card.spot, card.category, card.open ? card.age : `Resolved ${card.resolved}`].filter(Boolean).join(" · "),
        })) : [{ label: "Issues", value: "None" }],
      }],
    },
  };
}

function laborShare(query: ReportQuery, title: string, subtitle: string): { report: FieldReport; csv: string } {
  const view = laborReport(query);
  const rows = laborRows(query);
  const csv = table(["Date", "Hours", "Category", "Project", "People", "Task"], rows.map((row) => [
    row.date.slice(0, 10),
    String(row.hours),
    LABOR_CATEGORY_LABEL[laborCategory(row, query.doc.projects)],
    row.projectName || "",
    row.workers || "",
    row.task || "",
  ]));
  return {
    csv,
    report: {
      title, subtitle,
      sections: [
        { title: "Hours", lines: [{ label: "Season", value: view.text }, ...view.groups.map((group) => ({ label: group.category, value: group.text }))] },
        { title: "Projects", lines: view.projects.map((project) => ({ label: project.name, value: [project.text, project.when, project.people].filter(Boolean).join(" · ") })) },
      ],
    },
  };
}

function sprayShare(query: ReportQuery, mode: SprayMode, title: string, subtitle: string): { report: FieldReport; csv: string } {
  const cards = sprayCards(query, mode);
  const csv = table(["Date", "Kind", "Product", "Rate", "Method", "Scope", "Acres", "Stage", "Nutrients", "Weather", "Applicator", "REI", "PHI"], cards.map((card) => [
    card.date, card.kind, card.product, card.rate, [card.route, card.method].filter(Boolean).join(" · "), card.scope, card.acres, card.stage, card.nutrients, card.weather, card.who, card.rei, card.phi,
  ]));
  return {
    csv,
    report: {
      title, subtitle,
      sections: cards.length ? cards.map((card) => ({
        title: card.product,
        lines: [
          { label: "Date", value: card.when },
          { label: "Kind", value: card.kind === "spray" ? "Spray" : "Send" },
          { label: "Rate", value: card.rate || "—" },
          { label: "Method", value: [card.route, card.method].filter(Boolean).join(" · ") || "—" },
          { label: "Scope", value: card.scope },
          { label: "Acres", value: card.acres || "—" },
          { label: "Stage", value: card.stage || "—" },
          { label: "Nutrients", value: card.nutrients || "—" },
          { label: "Weather", value: card.weather || "—" },
          { label: "Applicator", value: card.who || "—" },
          { label: "REI", value: card.rei || "—" },
          { label: "PHI", value: card.phi || "—" },
        ],
      })) : [{ title: "Spray log", lines: [{ label: "Records", value: "None" }] }],
    },
  };
}

function budgetShare(query: ReportQuery, title: string, subtitle: string): { report: FieldReport; csv: string } {
  const blocks = budgetBlocks(query);
  const csv = table(["Varietal", "Nutrient", "Budget", "Applied", "Left", "Over"], blocks.flatMap((block) => block.rows.map((row) => [
    block.name, row.nutrient, row.budget, row.applied, row.left, row.over,
  ])));
  return {
    csv,
    report: {
      title, subtitle,
      sections: blocks.map((block) => ({
        title: block.name,
        lines: block.rows.map((row) => ({ label: row.nutrient, value: `${row.budget} budget · ${row.applied} applied · ${row.left} left${row.over ? ` · ${row.over} over` : ""}` })),
      })),
    },
  };
}

function capsShare(query: ReportQuery, title: string, subtitle: string): { report: FieldReport; csv: string } {
  const view = capReport(query);
  const lines = (side: CapSide, name: string) => side.off
    ? [{ label: name, value: side.headline }]
    : [{ label: name, value: side.headline }, ...side.lines.map((line) => ({ label: line.when, value: `${line.product} · ${line.amount}` }))];
  const csv = table(["Element", "Line", "Amount"], [
    ["Boron", view.boron.headline, ""],
    ...view.boron.lines.map((line) => ["Boron", line.product, line.amount]),
    ["Copper", view.copper.headline, ""],
    ...view.copper.lines.map((line) => ["Copper", line.product, line.amount]),
  ]);
  return { csv, report: { title, subtitle, sections: [{ title: "Caps", lines: [...lines(view.boron, "Boron"), ...lines(view.copper, "Copper")] }] } };
}

function waterShare(query: ReportQuery, title: string, subtitle: string): { report: FieldReport; csv: string } {
  const view = waterReport(query);
  if (!view) {
    return { csv: table(["Note"], [["Set up water"]]), report: { title, subtitle, sections: [{ title: "Water", lines: [{ label: "Valves", value: "Set up water" }] }] } };
  }
  const use = waterUse(query.doc, query.season, query.scopeId === "field" ? null : query.scopeId);
  const csv = table(["Valve", "Gallons", "Inches"], [
    ["Season", String(Math.round(use.gallons)), String(use.inches)],
    ["Last season", String(Math.round(use.lastGallons)), String(use.lastInches)],
    ...view.valves.map((valve) => {
      const one = waterUse(query.doc, query.season, query.scopeId === "field" ? null : query.scopeId, valve.id);
      return [valve.name, String(Math.round(one.gallons)), String(one.inches)];
    }),
  ]);
  return {
    csv,
    report: {
      title, subtitle,
      sections: [{
        title: "Water",
        lines: [
          { label: "This season", value: `${view.inchesText} · ${view.gallonsText}` },
          { label: "Last season", value: `${view.lastInchesText} · ${view.lastGallonsText}` },
          ...view.valves.map((valve) => ({ label: valve.name, value: `${valve.inches} · ${valve.text}` })),
          ...(view.nitrogen ? [{ label: "Irrigation N", value: view.nitrogen }] : []),
        ],
      }],
    },
  };
}

function stockShare(query: ReportQuery, title: string, subtitle: string): { report: FieldReport; csv: string } {
  const rows = stockRows(query);
  const csv = table(["Product", "Used", "Remaining", "Date"], rows.map((row) => [row.name, row.used, row.left, row.when]));
  return {
    csv,
    report: {
      title, subtitle,
      sections: [{ title: "Used", lines: rows.length ? rows.map((row) => ({ label: row.name, value: [row.used, row.left ? `${row.left} left` : "", row.when].filter(Boolean).join(" · ") })) : [{ label: "Products", value: "None" }] }],
    },
  };
}

function testsShare(query: ReportQuery, title: string, subtitle: string): { report: FieldReport; csv: string } {
  const items = testItems(query);
  const csv = table(["Kind", "Date", "Title", "Note"], items.map((item) => [item.kind, item.when, item.title, item.sub]));
  return {
    csv,
    report: {
      title, subtitle,
      sections: [{ title: "Tests", lines: items.length ? items.map((item) => ({ label: `${item.kind} · ${item.when}`, value: [item.title, item.sub].filter(Boolean).join(" · ") })) : [{ label: "Tests", value: "None" }] }],
    },
  };
}

function lineOf(id: ReportId, query: ReportQuery): string {
  if (id === "flags") return flagCountLine(flagCards(query));
  if (id === "nitrogen") {
    const view = nReport({ doc: query.doc, scopeId: query.scopeId, season: query.season });
    const sources = view.sources.filter((source) => (source.lb ?? 0) > 0).length;
    if (!(view.appliedLb > 0) && sources === 0) return "No nitrogen applied";
    return `${view.perAcreText} lb/ac applied · ${countWord(sources, "source")}`;
  }
  if (id === "issues") {
    const cards = issueCards(query);
    const open = cards.filter((card) => card.open).length;
    const resolved = cards.length - open;
    if (open === 0 && resolved === 0) return "None this season";
    if (resolved === 0) return `${open} open`;
    if (open === 0) return `${resolved} resolved`;
    return `${open} open · ${resolved} resolved`;
  }
  if (id === "labor") {
    const view = laborReport(query);
    if (!(view.hours > 0)) return "No labor logged";
    const named = view.projects.filter((project) => project.id !== "none");
    const bits = [view.text];
    if (named.length) bits.push(countWord(named.length, "project"));
    if (view.people) bits.push(countWord(view.people, "person", "people"));
    return bits.join(" · ");
  }
  if (id === "spray") {
    const inScope = (row: Spray | FertilizerEntry) =>
      !!row.date && keeps(query, row.date, sendSeason(row, query.doc.lat)) && sendMatches(query.doc, row, query.scopeId);
    const sprayRows = query.doc.sprays.filter(inScope);
    const sendRows = query.doc.fertilizers.filter(inScope);
    const sprays = new Set(sprayRows.map((row) => row.eventId || row.id)).size;
    const count = sendRows.length;
    if (sprays === 0 && count === 0) return "No sprays or sends";
    return `${sprays} spray${sprays === 1 ? "" : "s"} · ${count} send${count === 1 ? "" : "s"}`;
  }
  if (id === "budget") {
    const rows = seasonTable(query.doc, query.scopeId, query.season);
    const left = rows.filter((row) => (row.leftLb ?? 0) > 0.0005).length;
    return `${countWord(rows.length, "nutrient")} · ${left} still to apply`;
  }
  if (id === "caps") {
    const view = capReport(query);
    return `${capBit(view.boron, "Boron")} · ${capBit(view.copper, "Copper")}`;
  }
  if (id === "water") {
    const valves = scopeValves(query);
    const use = waterUse(query.doc, query.season, query.scopeId === "field" ? null : query.scopeId);
    return `${gallonsText(use.gallons)} · ${countWord(valves.length, "valve")}`;
  }
  if (id === "stock") {
    const rows = stockRows(query);
    return rows.length === 0 ? "Nothing used" : `${rows.length} ${rows.length === 1 ? "product" : "products"} used`;
  }
  const items = testItems(query);
  if (items.length === 0) return "No tests yet";
  const kinds: string[] = [];
  for (const kind of ["Soil", "Petiole", "Jar", "Water"]) {
    if (items.some((item) => item.kind === kind)) kinds.push(kind === "Jar" ? "jar" : kind.toLowerCase());
  }
  return `${kinds.join(", ")} · ${countWord(items.length, "test")}`;
}

function capBit(side: CapSide, name: string): string {
  if (side.off) return `${name.toLowerCase()} cap off`;
  if (side.pct != null) return `${name} at ${side.pct}%`;
  return side.headline;
}

function capSide(view: { hidden: boolean; capG: number; usedG: number; headline: string; lines: { when: string; product: string; gPerAc: number }[] }, off: string): CapSide {
  if (view.hidden || !(view.capG > 0)) return { off: true, headline: off, pct: null, lines: [] };
  const pct = Math.round((Math.max(0, view.usedG) / view.capG) * 100);
  return {
    off: false,
    headline: view.headline,
    pct,
    lines: view.lines.map((line) => ({ when: line.when, product: line.product, amount: `${formatGramAmount(line.gPerAc)} g/ac` })),
  };
}

function sprayGroups(query: ReportQuery, kind: "spray" | "send"): SprayCard[] {
  const { doc } = query;
  const source = kind === "spray" ? doc.sprays : doc.fertilizers;
  const groups = new Map<string, (Spray | FertilizerEntry)[]>();
  for (const row of source) {
    if (!row.date || !keeps(query, row.date, sendSeason(row, doc.lat))) continue;
    if (!sendMatches(doc, row, query.scopeId)) continue;
    const key = row.eventId || row.id;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const cards: SprayCard[] = [];
  for (const [key, rows] of groups) {
    const first = rows[0]!;
    const lines = usedLines(rows, kind === "spray" ? "foliar" : "soil");
    const product = lines.map((line) => line.name).filter(Boolean).join(", ") || (kind === "spray" ? "Spray" : "Send");
    const qty = lines.map((line) => line.qty).filter((item) => item && item !== "—").join(" · ");
    const typed = unique(rows.map(rateOf)).join(" · ");
    const method = unique(rows.map((row) => row.method || ""));
    const route = kind === "spray" ? "Foliar" : method.some((item) => /fertig/i.test(item)) ? "Fertigation" : "Soil";
    const scopeId = unique(rows.map((row) => row.varietalId)).length === 1 ? (first.varietalId || "") : "";
    const acres = rows.find((row) => (row.sentAcres ?? 0) > 0)?.sentAcres;
    const stage = stampedSendStage(rows, query.scopeId === "field" ? (first.varietalId || "field") : query.scopeId);
    const nutrients = nutrientLine(rows, kind === "spray" ? "g" : "lb", acres ?? 0);
    const weather = weatherLine(rows);
    const vines = scopeSummary(doc, scopeId || "field").vines;
    cards.push({
      id: `${kind}:${key}`,
      kind,
      date: rows.map((row) => row.date).sort().at(-1) ?? first.date,
      month: monthName(first.date),
      when: formatDay(rows.map((row) => row.date).sort().at(-1) ?? first.date),
      product,
      rate: typed || qty,
      method: method.join(" · "),
      route,
      scope: scopeId ? nameOf(doc, scopeId) : "Whole field",
      stage: stage ? stageLabel(stage) : "",
      acres: acres != null && acres > 0 ? acreFigure(acres) : "",
      vines,
      varietals: scopeId ? nameOf(doc, scopeId) : activeVarietals(doc).map((item) => item.name).join(", "),
      nutrients,
      weather,
      time: recordClock(rows.find((row) => row.time)?.time),
      who: unique(rows.map((row) => row.applicator || "")).join(", "),
      rei: kind === "spray" ? unique(rows.map((row) => ("reiHours" in row && row.reiHours ? `${row.reiHours} h` : ""))).join(" · ") : "",
      phi: kind === "spray" ? unique(rows.map((row) => ("phiDays" in row && row.phiDays ? `${row.phiDays} d` : ""))).join(" · ") : "",
    });
  }
  return cards;
}

function rateOf(row: Spray | FertilizerEntry): string {
  if ("rate" in row && row.rate?.trim()) return row.rate.trim();
  if ("lbNPerAcre" in row && row.lbNPerAcre > 0) return `${formatPlanLb(row.lbNPerAcre)} lb N/ac`;
  return "";
}

function sendMatches(doc: FieldDoc, row: { varietalId: string; allocations?: { varietalId: string }[] }, scopeId: string): boolean {
  if (scopeId === "field") return true;
  if (row.varietalId === scopeId) return true;
  if ((row.allocations ?? []).some((item) => item.varietalId === scopeId)) return true;
  if (!row.varietalId && (row.allocations ?? []).length === 0) return true;
  void doc;
  return false;
}

function laborRows(query: ReportQuery): LaborEntry[] {
  return query.labor.filter((row) => !row.deletedAt && !!row.date && keeps(query, row.date, sendSeason(row, query.doc.lat)) && (query.scopeId === "field" || row.varietalId === query.scopeId));
}

function keeps(query: ReportQuery, date: string, season: number): boolean {
  if (query.rangeMode === "window") {
    const day = date.slice(0, 10);
    return day >= query.range.start && day <= query.range.end;
  }
  return season === query.season;
}

/** Stock, tests, budget, caps, nitrogen, and water stay on the season. A date window is only for flags, issues, labor, and spray. */
function inSeason(query: ReportQuery, season: number): boolean {
  return season === query.season;
}

function scopeValves(query: ReportQuery) {
  const live = activeValves(query.doc);
  if (query.scopeId === "field") return live;
  return live.filter((valve) => vinesOnValveAndVarietal(query.doc, valve.id, query.scopeId) > 0);
}

function issueMatches(doc: FieldDoc, log: ScoutLog, scopeId: string): boolean {
  if (scopeId === "field") return true;
  if (log.varietalId === scopeId) return true;
  if (log.valveId && vinesOnValveAndVarietal(doc, log.valveId, scopeId) > 0) return true;
  return (log.cells ?? []).some((cell) => cellVarietal(doc, cell.r, cell.v) === scopeId);
}

function isFlag(log: ScoutLog): boolean {
  return log.pestOther === "flag_walk" || log.pest === "flag_walk" || (log.note === "Sway test check" && log.cells.length > 0);
}

function flagSeason(log: ScoutLog, lat: number | null | undefined): number {
  if (typeof log.season === "number" && log.season >= 1900 && log.season <= 2200) return log.season;
  return sendSeason(log, lat);
}

function cellVarietal(doc: FieldDoc, r: number, v: number): string {
  if (!(doc.vinesPerRow > 0)) return "";
  return doc.varietalIds[(r - 1) * doc.vinesPerRow + (v - 1)] ?? "";
}

function vineRows(cells: readonly { r: number; v: number }[]): { row: number; vines: string }[] {
  const map = new Map<number, number[]>();
  for (const cell of cells) {
    const list = map.get(cell.r) ?? [];
    list.push(cell.v);
    map.set(cell.r, list);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([row, vines]) => ({
    row,
    vines: `Vines ${vines.slice().sort((a, b) => a - b).join(", ")}`,
  }));
}

function nameOf(doc: FieldDoc, id: string): string {
  return activeVarietals(doc).find((item) => item.id === id)?.name || "Varietal";
}

function stageOf(doc: FieldDoc, varietal: FieldDoc["varietals"][number], season: number): string {
  if (varietal.stage?.name && varietal.stage.season === season) return varietal.stage.name;
  return varietalDisplayStage(doc, varietal.id);
}

function valveBit(names: readonly string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return /^valve\b/i.test(names[0]!) ? names[0]! : names[0]!;
  const short = names.map((name) => name.replace(/^valve\s+/i, ""));
  return `Valves ${short.join(", ")}`;
}

function scopeOk(scopeId: string, rowScope: string | undefined): boolean {
  if (scopeId === "field") return true;
  const id = (rowScope || "").trim();
  return !id || id === "field" || id === scopeId;
}

function peopleOf(workers: string | undefined): string[] {
  return (workers || "").split(/,| and /).map((name) => name.trim()).filter(Boolean);
}

function nutrientLine(rows: readonly { nutrients?: Partial<Record<string, number>> }[], unit: string, acres: number): string {
  const filled = rows.map((row) => JSON.stringify(row.nutrients ?? {})).filter((text) => text !== "{}");
  const same = filled.length > 0 && filled.every((text) => text === filled[0]);
  const source = same ? rows.filter((row) => row.nutrients && Object.keys(row.nutrients).length > 0).slice(0, 1) : rows;
  const sums = new Map<string, number>();
  for (const row of source) {
    for (const [key, value] of Object.entries(row.nutrients ?? {})) {
      if (typeof value === "number" && value > 0) sums.set(key, (sums.get(key) ?? 0) + value);
    }
  }
  const per = acres > 0;
  return [...sums.entries()].map(([key, value]) => {
    const shown = per ? value / acres : value;
    const name = key in ELEMENT_NAME ? ELEMENT_NAME[key as Nutrient] : key;
    return `${name} ${formatPlanLb(shown)} ${per ? `${unit}/ac` : unit}`;
  }).join(" · ");
}

function weatherLine(rows: readonly { tempF?: number | null; windMph?: number | null; windDir?: string }[]): string {
  const temp = rows.find((row) => typeof row.tempF === "number")?.tempF;
  const wind = rows.find((row) => typeof row.windMph === "number")?.windMph;
  const dir = unique(rows.map((row) => row.windDir || "")).join(" ");
  const bits: string[] = [];
  if (typeof temp === "number") bits.push(`${Math.round(temp)}°F`);
  if (typeof wind === "number") bits.push(`wind ${wind} mph`);
  if (dir) bits.push(dir);
  return bits.join(" · ");
}

function monthName(date: string): string {
  const names = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
  const month = Number(date.slice(5, 7));
  return names[month - 1] ?? "";
}

function inchText(n: number): string {
  if (!(n > 0)) return "0 in";
  const rounded = Math.round(n * 10) / 10;
  return `${Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)} in`;
}

function qty(n: number, unit: string): string {
  const rounded = Math.round(n * 1000) / 1000;
  const text = Number.isInteger(rounded) ? String(rounded) : String(rounded);
  return `${text} ${unit}`.trim();
}

function unique(values: readonly (string | undefined)[]): string[] {
  const out: string[] = [];
  for (const value of values) {
    const text = (value || "").trim();
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

function countWord(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function table(header: string[], rows: string[][]): string {
  return [header.join(","), ...rows.map((row) => row.map((cell) => csvCell(cell)).join(","))].join("\n");
}
