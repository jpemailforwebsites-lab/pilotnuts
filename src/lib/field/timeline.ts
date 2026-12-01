/**
 * One season feed for Data. Reads stored records only.
 * A whole-field send is one row. A varietal chip also sees that send when it has a share.
 */
import { seasonOf, sendSeason } from "./budget.ts";
import { activeVarietals } from "./doc.ts";
import { seasonTons } from "./harvest-picks.ts";
import { carryText } from "./harvest-view.ts";
import { isBoardIssue, issueCategory, issueTitle, laborCategory, laborProjectName, laborWhereText } from "./labor.ts";
import { labSeason, reportTitle, type JarDraft, type LabReport } from "./plan-evidence.ts";
import { creditOf, scopedNutrient, scopeSummary, shareLogNote } from "./season-plan.ts";
import { formatGramAmount } from "./caps.ts";
import { STOCK_NUTRIENTS } from "./stock.ts";
import { isRecoveredEntry, userSendNote, wentToShares } from "./send-record.ts";
import type {
  FertilizerEntry,
  FieldDoc,
  LaborEntry,
  PhenoKind,
  Spray,
  WaterRun,
} from "./types.ts";
import { LABOR_LABEL } from "./types.ts";
import { galToVolume, volumeSuffix } from "./units.ts";
import { screenVolume } from "./screen-volume.ts";
import { addDays, runGallons, vinesOnValveAndVarietal, weekdayUTC } from "./water.ts";
import type { StageRecord } from "./stage-log.ts";
import { liveStageRecords } from "./stage-keys.ts";

export type TimelineType = "send" | "labor" | "test" | "water" | "issue" | "harvest" | "stage";

export type TimelineFilter = "all" | TimelineType;

export type TimelineRef =
  | { kind: "send"; route: "foliar" | "soil"; id: string }
  | { kind: "labor"; id: string }
  | { kind: "test"; id: string; source: "log" | "lab" | "jar" | "vigor" }
  | { kind: "water"; id: string; valveId: string }
  | { kind: "issue"; id: string }
  | { kind: "harvest"; id: string; varietalId: string }
  | { kind: "stage" };

export type TimelineScope = { id: string; name: string; color: string };

export type TimelineRow = {
  id: string;
  date: string;
  time?: string;
  type: TimelineType;
  scope: TimelineScope;
  title: string;
  sub: string;
  right: string;
  ref: TimelineRef;
  hours?: number;
  gallons?: number;
  tons?: number;
  /** Set on a resolved board issue. Open rows omit it. */
  resolved?: boolean;
  resolvedAt?: string;
  note?: string;
  /** Send designation mark. Old soil records omit it. */
  mark?: "fertigation" | "broadcast" | "foliar";
  /** Rebuilt from a stock movement. The row keeps the movement clock. */
  recovered?: boolean;
};

export type TimelineInput = {
  labor?: readonly LaborEntry[];
  reports?: readonly LabReport[];
  jars?: readonly JarDraft[];
  volumeUnit?: "gal" | "L";
  stages?: readonly StageRecord[];
};

export type TimelineWeek = {
  start: string;
  end: string;
  title: string;
  aside: string;
  rows: TimelineRow[];
};

export type TimelineFold = {
  id: string;
  label: string;
  count: number;
  weeks: TimelineWeek[];
};

export type TimelineBlock =
  | { kind: "week"; week: TimelineWeek }
  | { kind: "fold"; fold: TimelineFold };

export type TimelineTotals = { sends: string; hours: string; gallons: string; tons: string };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PHENO_TITLE: Record<PhenoKind, string> = {
  budbreak: "Budbreak",
  bloom: "Bloom",
  set: "Set",
  veraison: "Veraison",
  harvest: "Harvest",
};

type SendRow = (Spray | FertilizerEntry) & { route: "foliar" | "soil" };

export function weekStart(iso: string): string {
  const day = iso.slice(0, 10);
  const dow = weekdayUTC(day);
  return addDays(day, dow === 0 ? -6 : 1 - dow);
}

export function timelineRows(doc: FieldDoc, scopeId: string, season: number, input: TimelineInput = {}): TimelineRow[] {
  const unit = input.volumeUnit ?? "gal";
  const scope = scopeId || "field";
  const rows: TimelineRow[] = [
    ...sendRows(doc, scope, season),
    ...laborRows(doc, input.labor ?? doc.labor, scope, season),
    ...testLogRows(doc, scope, season),
    ...labRows(doc, input.reports ?? [], scope, season),
    ...jarRows(doc, input.jars ?? [], scope, season),
    ...vigorRows(doc, scope, season),
    ...waterRows(doc, scope, season, unit),
    ...issueRows(doc, scope, season),
    ...harvestRows(doc, scope, season),
    ...stageRows(doc, scope, season, input.stages),
  ];
  rows.sort(byNewest);
  return rows;
}

export function filterTimeline(rows: readonly TimelineRow[], filter: TimelineFilter): TimelineRow[] {
  if (filter === "all") return [...rows];
  return rows.filter((row) => row.type === filter);
}

/** Issues chip only. Open by issue date, then resolved by resolvedAt. Empty groups stay empty. */
export function splitIssueFeed(rows: readonly TimelineRow[]): { open: TimelineRow[]; resolved: TimelineRow[] } {
  const issues = rows.filter((row) => row.type === "issue");
  const byDate = (a: TimelineRow, b: TimelineRow) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id.localeCompare(b.id));
  const open = issues.filter((row) => !row.resolved).sort(byDate);
  const resolved = issues.filter((row) => row.resolved).sort((a, b) => {
    const ar = a.resolvedAt ?? "";
    const br = b.resolvedAt ?? "";
    if (ar !== br) return ar < br ? 1 : -1;
    return byDate(a, b);
  });
  return { open, resolved };
}

/**
 * FX-11: the harvest figure is seasonTons for the viewed scope and season (varietal-first, the dosing rule),
 * never a sum of the feed's harvest rows. The feed still lists every pick. Without `harvest` it is "—".
 */
export function timelineTotals(
  rows: readonly TimelineRow[],
  unit: "gal" | "L" = "gal",
  harvest?: { doc: FieldDoc; scopeId: string; season: number },
): TimelineTotals {
  const sends = rows.filter((row) => row.type === "send");
  const labor = rows.filter((row) => row.type === "labor");
  const water = rows.filter((row) => row.type === "water");
  const tons = harvest ? seasonTons(harvest.doc, harvest.scopeId || "field", harvest.season) : null;
  return {
    sends: sends.length ? String(sends.length) : "—",
    hours: labor.length ? hoursText(labor.reduce((sum, row) => sum + (row.hours ?? 0), 0)) : "—",
    gallons: water.length ? compactGal(water.reduce((sum, row) => sum + (row.gallons ?? 0), 0), unit) : "—",
    tons: tons == null ? "—" : carryText(tons),
  };
}

/** Current week and the three before it stay open. Older weeks fold into contiguous runs. */
export function groupTimeline(rows: readonly TimelineRow[], today: string): TimelineBlock[] {
  const todayDay = today.slice(0, 10);
  const current = weekStart(todayDay);
  const openFrom = addDays(current, -21);
  const buckets = new Map<string, TimelineRow[]>();
  for (const row of rows) {
    if (row.date.length < 10) continue;
    const start = weekStart(row.date);
    const list = buckets.get(start) ?? [];
    list.push(row);
    buckets.set(start, list);
  }
  const starts = [...buckets.keys()].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  const blocks: TimelineBlock[] = [];
  const older: string[] = [];
  for (const start of starts) {
    const weekRows = buckets.get(start)!;
    if (start >= openFrom) blocks.push({ kind: "week", week: makeWeek(start, weekRows, todayDay) });
    else older.push(start);
  }
  let run: string[] = [];
  const flush = () => {
    if (!run.length) return;
    blocks.push({ kind: "fold", fold: makeFold(run, buckets, todayDay) });
    run = [];
  };
  for (const start of older) {
    const prev = run[run.length - 1];
    if (!prev || addDays(start, 7) === prev) run.push(start);
    else {
      flush();
      run.push(start);
    }
  }
  flush();
  return blocks;
}

function makeWeek(start: string, rows: TimelineRow[], today: string): TimelineWeek {
  const end = addDays(start, 6);
  const current = weekStart(today) === start;
  return {
    start,
    end,
    title: current ? "THIS WEEK" : weekHeading(start, end),
    aside: current ? weekAside(start, end) : "",
    rows,
  };
}

function makeFold(run: string[], buckets: Map<string, TimelineRow[]>, today: string): TimelineFold {
  const weeks = run.map((start) => makeWeek(start, buckets.get(start)!, today));
  const dated = weeks.flatMap((week) => week.rows.map((row) => row.date)).sort();
  const first = monthName(dated[0] ?? run[run.length - 1]!);
  const last = monthName(dated[dated.length - 1] ?? run[0]!);
  const count = weeks.reduce((sum, week) => sum + week.rows.length, 0);
  const span = first === last ? first : `${first} – ${last}`;
  return {
    id: `${run[run.length - 1]}:${run[0]}`,
    label: `${span} · ${count} ${count === 1 ? "entry" : "entries"}`,
    count,
    weeks,
  };
}

function weekHeading(start: string, end: string): string {
  const a = monthParts(start);
  const b = monthParts(end);
  if (a.month === b.month) return `${a.month} ${a.day} – ${b.day}`;
  return `${a.month} ${a.day} – ${b.month} ${b.day}`;
}

function weekAside(start: string, end: string): string {
  const a = monthName(start);
  const b = monthName(end);
  const ad = Number(start.slice(8, 10));
  const bd = Number(end.slice(8, 10));
  if (a === b) return `${a} ${ad} – ${bd}`;
  return `${a} ${ad} – ${b} ${bd}`;
}

function monthParts(iso: string): { month: string; day: number } {
  return { month: monthName(iso).toUpperCase(), day: Number(iso.slice(8, 10)) };
}

function monthName(iso: string): string {
  return MONTHS[Number(iso.slice(5, 7)) - 1] ?? "";
}

function byNewest(a: TimelineRow, b: TimelineRow): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  const ta = a.time ?? "";
  const tb = b.time ?? "";
  if (ta !== tb) return ta < tb ? 1 : -1;
  return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}

function foliarRight(doc: FieldDoc, scopeId: string, list: SendRow[]): string {
  const acres = list.find((row) => row.sentAcres != null && row.sentAcres > 0)?.sentAcres ?? scopeSummary(doc, scopeId).acres;
  if (!(acres > 0)) return "Foliar";
  const creditRows = list;
  const shown: string[] = [];
  for (const nutrient of STOCK_NUTRIENTS) {
    let grams = 0;
    for (const row of list) {
      const factor = creditOf(doc, row, scopeId, creditRows).factor;
      grams += scopedNutrient(row, scopeId, nutrient, factor);
    }
    if (grams > 0) shown.push(`${nutrient} ${formatGramAmount(grams / acres)}`);
    if (shown.length === 2) break;
  }
  return shown.length ? `${shown.join(" · ")} g/ac` : (list.length === 1 ? "1 item" : `${list.length} items`);
}

function sendRows(doc: FieldDoc, scopeId: string, season: number): TimelineRow[] {
  const out: TimelineRow[] = [];
  for (const route of ["foliar", "soil"] as const) {
    const source = route === "foliar" ? doc.sprays : doc.fertilizers;
    const creditRows: SendRow[] = source.map((row) => ({ ...row, route }));
    const groups = new Map<string, SendRow[]>();
    for (const row of creditRows) {
      if (!row.date || sendSeason(row, doc.lat) !== season) continue;
      if (!(creditOf(doc, row, scopeId, creditRows).factor > 0)) continue;
      const key = isRecoveredEntry(row) ? row.id : (row.eventId || row.id);
      const list = groups.get(key) ?? [];
      list.push(row);
      groups.set(key, list);
    }
    for (const [key, list] of groups) {
      const names: string[] = [];
      const marks: string[] = [];
      let time = "";
      let date = "";
      for (const row of list) {
        const name = ("bottleName" in row && row.bottleName) || row.product || (route === "foliar" ? "Spray" : "Fertilizer");
        if (!names.includes(name)) names.push(name);
        const mark = shareLogNote(creditOf(doc, row, scopeId, creditRows), scopeId);
        if (mark && !marks.includes(mark)) marks.push(mark);
        if (!time && "time" in row && row.time) time = row.time;
        if (!date || row.date > date) date = row.date;
      }
      const method = list.map((row) => ("method" in row ? String(row.method ?? "") : "")).find((item) => item) ?? "";
      const word = route === "foliar" ? "Foliar" : /fertig/i.test(method) ? "Fertigation" : /broadcast/i.test(method) ? "Broadcast" : "Soil";
      const recovered = list.some((row) => /^Recovered\b/.test(String(row.note ?? "")));
      const bits = [word];
      if (time) bits.push(clock(time));
      if (marks.length) bits.push(marks.join(" · "));
      const typed = list.map((row) => userSendNote(row.note)).find((item) => item) ?? "";
      if (typed) bits.push(typed);
      const whole = list.every((row) => !row.varietalId);
      const ownId = whole ? "" : list.find((row) => row.varietalId)?.varietalId ?? "";
      const went = wentToShares(doc, list);
      const scope = went.label !== "Whole field" && went.shares.filter((share) => share.varietalId).length > 1
        ? { id: scopeId === "field" ? "field" : ownId || scopeId, name: went.label, color: "#e0b84c" }
        : scopeLabel(doc, ownId);
      const mark = word === "Fertigation" ? "fertigation" as const : word === "Broadcast" ? "broadcast" as const : word === "Foliar" ? "foliar" as const : undefined;
      out.push({
        id: `send:${route}:${key}`,
        date,
        ...(time ? { time } : {}),
        type: "send",
        scope,
        title: names.join(" + ") || (route === "foliar" ? "Spray" : "Fertilizer"),
        sub: bits.join(" · "),
        right: route === "foliar" ? foliarRight(doc, scopeId, list) : (list.length === 1 ? "1 item" : `${list.length} items`),
        ref: { kind: "send", route, id: key },
        ...(mark ? { mark } : {}),
        ...(recovered ? { recovered: true } : {}),
      });
    }
  }
  return out;
}

function laborRows(doc: FieldDoc, labor: readonly LaborEntry[], scopeId: string, season: number): TimelineRow[] {
  const out: TimelineRow[] = [];
  for (const entry of labor) {
    if (entry.deletedAt || !entry.date || sendSeason(entry, doc.lat) !== season) continue;
    if (scopeId !== "field" && entry.varietalId !== scopeId) continue;
    const category = LABOR_LABEL[laborCategory(entry, doc.projects)];
    const who = entry.workers?.trim() || entry.savedBy?.trim() || "";
    const people = !who && entry.crew > 1 ? `${entry.crew} people` : who;
    const where = laborWhereText(doc, entry);
    const project = laborProjectName(entry, doc.projects);
    const mark = project && where !== project ? `● ${project}` : "";
    const scope = scopeLabel(doc, entry.varietalId || "");
    out.push({
      id: `labor:${entry.id}`,
      date: entry.date,
      type: "labor",
      scope: { ...scope, name: where },
      title: entry.task.trim() || "Labor",
      sub: [category, mark, people].filter(Boolean).join(" · "),
      right: hoursText(entry.hours),
      ref: { kind: "labor", id: entry.id },
      hours: entry.hours,
    });
  }
  return out;
}

function testLogRows(doc: FieldDoc, scopeId: string, season: number): TimelineRow[] {
  const out: TimelineRow[] = [];
  for (const entry of doc.soils) {
    if (!entry.testId || !entry.date || seasonOf(entry.date, doc.lat) !== season) continue;
    if (scopeId !== "field" && entry.varietalId !== scopeId) continue;
    const side = entry.kind === "petiole" ? "Petiole" : "Soil";
    const element = entry.element?.trim() || "";
    const value = typeof entry.value === "number" && Number.isFinite(entry.value) ? String(entry.value) : "";
    out.push({
      id: `test:${entry.id}`,
      date: entry.date,
      type: "test",
      scope: scopeLabel(doc, entry.varietalId || ""),
      title: element ? `${side} · ${element}` : side,
      sub: [entry.method?.trim(), entry.note?.trim()].filter(Boolean).join(" · "),
      right: value || entry.method?.trim() || "—",
      ref: { kind: "test", id: entry.id, source: "log" },
    });
  }
  return out;
}

function labRows(doc: FieldDoc, reports: readonly LabReport[], scopeId: string, season: number): TimelineRow[] {
  const out: TimelineRow[] = [];
  for (const report of reports) {
    if (report.fieldId && report.fieldId !== doc.id) continue;
    const date = report.date?.slice(0, 10) ?? "";
    const labYear = labSeason(report, doc.lat);
    if (date.length < 10 || labYear == null || labYear !== season) continue;
    const own = report.scopeId && report.scopeId !== "field" ? report.scopeId : "";
    if (scopeId === "field") {
      /* every report on this field */
    } else if (own !== scopeId) continue;
    out.push({
      id: `lab:${report.id}`,
      date,
      type: "test",
      scope: scopeLabel(doc, own),
      title: reportTitle(report),
      sub: [report.method?.trim(), report.fileName?.trim()].filter(Boolean).join(" · "),
      right: "Lab",
      ref: { kind: "test", id: report.id, source: "lab" },
    });
  }
  return out;
}

function jarRows(doc: FieldDoc, jars: readonly JarDraft[], scopeId: string, season: number): TimelineRow[] {
  const out: TimelineRow[] = [];
  for (const jar of jars) {
    if (jar.fieldId && jar.fieldId !== doc.id) continue;
    if (jar.status !== "saved") continue;
    const date = (jar.savedAt || jar.started || "").slice(0, 10);
    if (date.length < 10 || seasonOf(date, doc.lat) !== season) continue;
    const own = jar.scopeId && jar.scopeId !== "field" ? jar.scopeId : "";
    if (scopeId !== "field" && own !== scopeId) continue;
    const texture = jar.texture?.trim() || "";
    out.push({
      id: `jar:${jar.fieldId}:${jar.scopeId}`,
      date,
      type: "test",
      scope: scopeLabel(doc, own),
      title: texture ? `Jar says ${texture}` : "Jar",
      sub: jar.note?.trim() || "",
      right: texture || "—",
      ref: { kind: "test", id: `${jar.fieldId}:${jar.scopeId}`, source: "jar" },
    });
  }
  return out;
}

function vigorRows(doc: FieldDoc, scopeId: string, season: number): TimelineRow[] {
  const out: TimelineRow[] = [];
  for (const row of doc.vigor ?? []) {
    if (row.season !== season || !row.date) continue;
    if (scopeId !== "field" && row.varietalId !== scopeId) continue;
    const read = cap(row.read);
    out.push({
      id: `vigor:${row.id}`,
      date: row.date.slice(0, 10),
      type: "test",
      scope: scopeLabel(doc, row.varietalId),
      title: read ? `Vigor · ${read}` : "Vigor",
      sub: row.note?.trim() || "",
      right: cap(row.vigor) || "—",
      ref: { kind: "test", id: row.id, source: "vigor" },
    });
  }
  return out;
}

function waterRows(doc: FieldDoc, scopeId: string, season: number, unit: "gal" | "L"): TimelineRow[] {
  const out: TimelineRow[] = [];
  for (const run of doc.runs) {
    if (!run.date || sendSeason(run, doc.lat) !== season) continue;
    if (scopeId !== "field" && vinesOnValveAndVarietal(doc, run.valveId, scopeId) <= 0) continue;
    const valve = doc.valves.find((item) => item.id === run.valveId);
    const skipped = run.status === "skipped";
    const gallons = !skipped && valve ? runGallons(doc, valve, run) : 0;
    out.push({
      id: `water:${run.id}`,
      date: run.date,
      ...(run.time ? { time: run.time } : {}),
      type: "water",
      scope: waterScope(doc, run, scopeId),
      title: `${valve?.name || "Valve"} run`,
      sub: skipped ? "" : [duration(run.minutes), run.note?.trim()].filter(Boolean).join(" · "),
      right: skipped ? "Skipped" : valve ? screenVolume(gallons, unit) : "—",
      ref: { kind: "water", id: run.id, valveId: run.valveId },
      gallons,
    });
  }
  return out;
}

function issueRows(doc: FieldDoc, scopeId: string, season: number): TimelineRow[] {
  const out: TimelineRow[] = [];
  for (const log of doc.scouts) {
    if (!isBoardIssue(log) || !log.date || sendSeason(log, doc.lat) !== season) continue;
    if (!issueInScope(doc, log.varietalId, log.valveId, scopeId)) continue;
    const photos = log.photos?.length ? `Photo · ${log.photos.length}` : "";
    const resolved = Boolean(log.resolvedAt) || (log.kind === "replant" && log.replant === "done");
    const resolvedDay = log.resolvedAt ? localDayLabel(log.resolvedAt) : "";
    const note = log.resolvedNote?.trim() || "";
    out.push({
      id: `issue:${log.id}`,
      date: log.date,
      type: "issue",
      scope: issueScope(doc, log.varietalId, log.valveId, scopeId),
      title: issueTitle(log),
      sub: [LABOR_LABEL[issueCategory(log)], photos].filter(Boolean).join(" · "),
      right: resolved ? (resolvedDay ? `Resolved ${resolvedDay}` : "Resolved") : "Noted",
      ref: { kind: "issue", id: log.id },
      ...(resolved ? { resolved: true, ...(log.resolvedAt ? { resolvedAt: log.resolvedAt } : {}), ...(note ? { note } : {}) } : {}),
    });
  }
  return out;
}

function harvestRows(doc: FieldDoc, scopeId: string, season: number): TimelineRow[] {
  const out: TimelineRow[] = [];
  for (const record of doc.harvests) {
    if (!record.date || seasonOf(record.date, doc.lat) !== season) continue;
    if (scopeId !== "field" && record.varietalId !== scopeId) continue;
    const brix = record.brixTenths == null ? "" : `${shortDay(record.date)} · ${(record.brixTenths / 10).toFixed(1)} Brix`;
    out.push({
      id: `harvest:${record.id}`,
      date: record.date,
      type: "harvest",
      scope: scopeLabel(doc, record.varietalId || ""),
      title: "Harvest",
      sub: [brix, record.note?.trim() || ""].filter(Boolean).join(" · "),
      right: carryText(record.tons),
      ref: { kind: "harvest", id: record.id, varietalId: record.varietalId || "" },
      tons: record.tons,
    });
  }
  return out;
}

function stageRows(doc: FieldDoc, scopeId: string, season: number, stages?: readonly StageRecord[]): TimelineRow[] {
  const out: TimelineRow[] = [];
  const live = liveStageRecords((stages ?? []).filter((r) => r && !r.deletedAt && r.fieldId === doc.id && r.season === season));
  const covered = new Set<string>();
  for (const rec of live) {
    const scope = rec.varietalId ?? "field";
    if (scopeId !== "field" && scope !== scopeId) continue;
    const date = (rec.advancedAt || "").slice(0, 10);
    if (date.length < 10) continue;
    covered.add(`${scope}|${rec.toStage}`);
    out.push(stageRow(doc, `stage:rec:${rec.id}`, date, rec.varietalId || "", `Stage to ${rec.toStage}`, rec.toStage));
  }
  if (scopeId === "field") {
    for (const row of doc.seasonStages ?? []) {
      if (row.season !== season) continue;
      const key = `field|${row.stage}`;
      if (covered.has(key)) continue;
      const date = row.setAt.slice(0, 10);
      if (date.length < 10) continue;
      out.push(stageRow(doc, `stage:field:${row.season}:${row.stage}:${date}`, date, "", `Stage to ${row.stage}`, row.stage));
    }
  }
  for (const row of doc.phenology) {
    if (!row.date || seasonOf(row.date, doc.lat) !== season) continue;
    if (scopeId !== "field" && row.varietalId !== scopeId) continue;
    const title = PHENO_TITLE[row.kind] || cap(row.kind);
    out.push(stageRow(doc, `pheno:${row.id}`, row.date, row.varietalId || "", title, shortDay(row.date)));
  }
  for (const varietal of doc.varietals) {
    if (varietal.deletedAt || !varietal.stage || varietal.stage.season !== season) continue;
    if (scopeId !== "field" && varietal.id !== scopeId) continue;
    const fine = varietal.stage.display ?? varietal.stage.name;
    const key = `${varietal.id}|${fine}`;
    if (covered.has(key)) continue;
    const date = varietal.stage.setAt.slice(0, 10);
    if (date.length < 10) continue;
    out.push(stageRow(doc, `stage:varietal:${varietal.id}:${season}`, date, varietal.id, `Stage to ${fine}`, fine));
  }
  return out;
}

function stageRow(doc: FieldDoc, id: string, date: string, varietalId: string, title: string, right: string): TimelineRow {
  return {
    id,
    date,
    type: "stage",
    scope: scopeLabel(doc, varietalId),
    title,
    sub: "Set on Plan",
    right,
    ref: { kind: "stage" },
  };
}

function issueInScope(doc: FieldDoc, varietalId: string, valveId: string, scopeId: string): boolean {
  if (scopeId === "field") return true;
  if (varietalId) return varietalId === scopeId;
  if (valveId && vinesOnValveAndVarietal(doc, valveId, scopeId) > 0) return true;
  return false;
}

function issueScope(doc: FieldDoc, varietalId: string, valveId: string, scopeId: string): TimelineScope {
  if (varietalId) return scopeLabel(doc, varietalId);
  if (scopeId !== "field") return scopeLabel(doc, scopeId);
  return singleValveScope(doc, valveId) ?? scopeLabel(doc, "");
}

function waterScope(doc: FieldDoc, run: WaterRun, scopeId: string): TimelineScope {
  if (scopeId !== "field") return scopeLabel(doc, scopeId);
  return singleValveScope(doc, run.valveId) ?? scopeLabel(doc, "");
}

function singleValveScope(doc: FieldDoc, valveId: string): TimelineScope | null {
  if (!valveId) return null;
  const hits = activeVarietals(doc).filter((item) => vinesOnValveAndVarietal(doc, valveId, item.id) > 0);
  if (hits.length !== 1) return null;
  return scopeLabel(doc, hits[0]!.id);
}

function scopeLabel(doc: FieldDoc, varietalId: string): TimelineScope {
  if (!varietalId) return { id: "field", name: "Whole field", color: "#e0b84c" };
  const varietal = doc.varietals.find((item) => item.id === varietalId);
  return { id: varietalId, name: varietal?.name || "Varietal", color: varietal?.color || "#e0b84c" };
}

function clock(hm: string): string {
  const [hStr, mStr] = hm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hm;
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function duration(minutes: number): string {
  if (!(minutes > 0)) return "";
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h && m) return `${h} h ${m} m`;
  if (h) return `${h} h`;
  return `${m} m`;
}

export function hoursText(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${text} h`;
}

export function tonsText(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${text} t`;
}

export function compactGal(gal: number, unit: "gal" | "L"): string {
  if (!Number.isFinite(gal)) return "—";
  const value = galToVolume(gal, unit);
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return `0 ${volumeSuffix(unit)}`;
  return screenVolume(gal, unit);
}

function cap(word: string): string {
  if (!word) return "";
  return word.slice(0, 1).toUpperCase() + word.slice(1);
}

function shortDay(iso: string): string {
  const name = monthName(iso);
  const day = Number(iso.slice(8, 10));
  return name && day ? `${name} ${day}` : iso;
}

/** Same "Nov 10" shape as shortDay. A timestamp uses the device's local calendar day. */
export function localDayLabel(iso: string): string {
  const raw = iso.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return shortDay(raw);
  const date = new Date(raw);
  if (!Number.isFinite(date.getTime())) return shortDay(raw);
  const name = MONTHS[date.getMonth()] ?? "";
  const day = date.getDate();
  return name && day ? `${name} ${day}` : shortDay(raw);
}
