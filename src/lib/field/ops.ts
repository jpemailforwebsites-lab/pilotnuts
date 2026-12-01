import { readPlanSeason, seasonOf } from "./budget.ts";
import { explicitCropId, varietalCropId } from "./crop-class.ts";
import { checkFieldShape, cleanFieldCaps, cleanFruitN, cleanRunFlow, cleanTrellis, droppedIdSet, expandField, forgetDropped, membershipDelta, normalizeDoc, normalizeProject, omitDropped, parseSpacingFt, proposeEdge, rememberDropped, sendDropped } from "./doc.ts";
import { cellIndex, cellKey, isFieldSpace } from "./math.ts";
import {
  cleanFert,
  cleanHarvest,
  cleanPheno,
  cleanSample,
  cleanScout,
  cleanSoil,
  cleanVigor,
  cleanYieldMap,
  fertIssues,
  harvestIssues,
  normalizeVarietal,
  phenoIssues,
  sampleIssues,
  scoutIssues,
  soilIssues,
  varietalIssues,
  vigorIssues,
} from "./season.ts";
import { normalizeSprays } from "./agenda.ts";
import { CELL_STATES, DEFAULT_DRIP, MAP_COLORS, type CellState, type FieldDoc, type LaborEntry, type MaintEntry, type Op, type PaintCell, type ProjectEntry, type Schedule, type Spray, type Valve, type ValveSettings, type WaterPrefs, type WaterRun } from "./types.ts";
import { cleanPosts } from "./posts.ts";
import { cleanBuild } from "./build.ts";
import { isBoardIssue, isLaborCategory, cleanIssueId } from "./labor.ts";
import { displayValveName, formatDay, isDateOnly, isTimeHM, parseHours } from "./units.ts";
import { manualError, normalizeThresholds, normalizeWeatherBook, normalizeWeatherPoint } from "./weather.ts";
import { cleanWeatherWarn, warnDefaults } from "./warn.ts";
import { railForDoc, railStageName } from "./rail.ts";
import { cleanWaterTest, waterTestIssues } from "./water-test.ts";
import { snapshotFlow } from "./water.ts";
import { readAgeAsked, stampPlanted } from "./baby-block.ts";
import { unionSends } from "./send-union.ts";
import { mergeBlockFacts } from "./block-facts.ts";

export type ApplyResult = { ok: true; doc: FieldDoc } | { ok: false; reason: string };

const STRUCTURAL = new Set(["field.create", "field.delete", "field.purge", "field.restore", "field.expand", "field.replace"]);

export function isStructural(op: Op): boolean {
  return STRUCTURAL.has(op.type);
}

/** A repeat save of the same hours entry. Edits that change the entry are not repeats. */
export function sameLaborEntry(a: LaborEntry, b: LaborEntry): boolean {
  const hoursA = parseHours(a.hours);
  const hoursB = parseHours(b.hours);
  return a.id === b.id
    && a.date === b.date
    && a.task.trim() === b.task.trim()
    && hoursA != null
    && hoursA === hoursB
    && (a.category ?? "misc") === (b.category ?? "misc")
    && (a.varietalId ?? "") === (b.varietalId ?? "")
    && (a.valveId ?? "") === (b.valveId ?? "")
    && (a.projectId ?? "") === (b.projectId ?? "")
    && (a.projectName ?? "").trim().toLowerCase() === (b.projectName ?? "").trim().toLowerCase()
    && (a.note ?? "").trim() === (b.note ?? "").trim()
    && (a.issueId ?? "") === (b.issueId ?? "")
    && a.crew === b.crew
    && (a.workers ?? "").trim() === (b.workers ?? "").trim();
}

function clientKey(op: Op): string {
  return "clientId" in op && typeof op.clientId === "string" ? op.clientId : "";
}

/** A second send of the same save or the same mark. The first one already counts. */
export function isDuplicateOp(op: Op, queued: Op[]): boolean {
  const key = clientKey(op);
  return queued.some((item) => {
    if (item.id === op.id) return true;
    if (op.type === "paint" && item.type === "paint" && key && clientKey(item) === key) return true;
    const left = laborWriteEntry(op);
    const right = laborWriteEntry(item);
    return !!left && !!right && left.id === right.id && sameLaborEntry(right, left);
  });
}

export function touchedCells(doc: FieldDoc | null, op: Op): string[] {
  if (op.type === "paint") return unique(op.cells.map((cell) => cellKey(cell.r, cell.v)));
  if (op.type === "assign" || op.type === "valve.create" || op.type === "varietal.create" || op.type === "crop.assign") {
    return unique(op.cells.map((cell) => cellKey(cell.r, cell.v)));
  }
  if (op.type === "edges") {
    if (!doc) return [];
    const keys: string[] = [];
    for (const row of op.rows) keys.push(...membershipDelta(doc.vinesPerRow, row.row, row.before, row.after));
    return unique(keys);
  }
  if (op.type === "entity.delete") {
    if (!doc) return [];
    const keys: string[] = [];
    const ids = op.kind === "valve" ? doc.valveIds : doc.varietalIds;
    ids.forEach((id, index) => {
      if (id !== op.entityId) return;
      const row = Math.floor(index / doc.vinesPerRow) + 1;
      const vine = (index % doc.vinesPerRow) + 1;
      keys.push(cellKey(row, vine));
    });
    return keys;
  }
  return [];
}

export function summarizeOp(op: Op): string {
  switch (op.type) {
    case "field.create":
      return `Created ${op.doc.name}`;
    case "field.meta":
      return "Updated field info";
    case "field.posts":
      return "Updated trellis posts";
    case "field.build":
      return "Updated build settings";
    case "field.delete":
      return "Moved the field to trash";
    case "field.purge":
      return "Deleted the field forever";
    case "field.restore":
      return "Restored the field";
    case "field.expand":
      return "Expanded the field";
    case "field.replace":
      return `Imported ${op.doc.name}`;
    case "paint":
      return `Painted ${op.cells.length} ${op.cells.length === 1 ? "vine" : "vines"}`;
    case "edges":
      return `Moved posts on ${op.rows.length} ${op.rows.length === 1 ? "row" : "rows"}`;
    case "valve.create":
      return `Grouped a valve · ${displayValveName(op.valve.name)}`;
    case "varietal.create":
      return `Grouped a varietal · ${op.varietal.name}`;
    case "assign":
      return op.kind === "valve" ? "Assigned a valve" : "Assigned a varietal";
    case "crop.assign":
      return "Assigned vines (old crop tag)";
    case "entity.delete":
      return op.kind === "valve" ? "Removed a valve" : "Removed a varietal";
    case "valve.patch":
      return op.settings ? "Updated valve flow" : "Updated a valve";
    case "run.upsert":
      return op.run.status === "skipped" ? `Skipped water · ${op.run.minutes} min` : `Logged water · ${op.run.minutes} min`;
    case "run.delete":
      return "Deleted a water run";
    case "schedule.upsert":
      return "Updated a schedule";
    case "schedule.delete":
      return "Deleted a schedule";
    case "maint.add":
      return op.entry.kind === "emitter" ? "Logged emitter work" : "Logged line work";
    case "maint.delete":
      return "Deleted a maintenance note";
    case "labor.upsert":
    case "labor.add":
    case "labor.update":
      return `Hours · ${op.entry.hours} h ${op.entry.task}`;
    case "labor.delete":
      return "Deleted hours";
    case "labor.bulkAdd":
      return `Imported ${op.entries.length} labor ${op.entries.length === 1 ? "entry" : "entries"}`;
    case "project.upsert":
    case "project.add":
    case "project.update":
      return `Project · ${op.project.name || "Project"}`;
    case "project.delete":
      return "Project removed";
    case "spray.upsert":
      return `Logged a spray · ${op.spray.product}`;
    case "spray.delete":
      return "Deleted a spray";
    case "water.prefs":
      return "Updated water settings";
    case "weather.prefs":
      return "Updated weather settings";
    case "weather.manual":
      return `Logged a gauge reading · ${formatDay(op.entry.date)}`;
    case "weather.manual.delete":
      return "Removed a gauge reading";
    case "weather.frost":
      return `Noted a frost · ${formatDay(op.note.date)}`;
    case "weather.point":
      return op.point.kind === "grid" ? "Using the field weather grid" : "Chose a weather station";
    case "weather.warn":
      return "Updated weather warnings";
    case "varietal.patch":
      return op.stageMove && op.varietal.stage ? `Moved ${op.varietal.name} to ${op.varietal.stage.display || op.varietal.stage.name}` : `Updated ${op.varietal.name}`;
    case "pheno.upsert":
      return `Logged ${op.entry.kind} · ${formatDay(op.entry.date)}`;
    case "pheno.delete":
      return "Deleted a phenology date";
    case "ripeness.upsert":
      return `Logged ripeness · ${formatDay(op.sample.date)}`;
    case "ripeness.delete":
      return "Deleted a ripeness sample";
    case "harvest.upsert":
      return `Logged a pick · ${op.record.tons} t`;
    case "harvest.delete":
      return "Deleted a harvest record";
    case "scout.upsert":
      return op.log.kind === "disease" ? `Logged disease · ${formatDay(op.log.date)}` : `Logged ${op.log.kind} · ${formatDay(op.log.date)}`;
    case "scout.delete":
      return "Deleted a log";
    case "soil.upsert":
      if (op.entry.testId) return `Logged test ${op.entry.element ?? ""} · cap x${op.entry.capBefore ?? 1} to x${op.entry.capAfter ?? 1}`;
      return op.entry.kind === "soil" ? "Logged a soil sample" : "Logged a petiole sample";
    case "soil.delete":
      return "Deleted a sample";
    case "fert.upsert":
      return `Logged fertilizer · ${op.entry.product}`;
    case "fert.delete":
      return "Deleted a fertilizer note";
    case "vigor.upsert":
      return `Logged vigor · ${op.record.vigor}`;
    case "vigor.delete":
      return "Deleted a vigor check";
    case "waterTest.upsert":
      return `Logged a water test · ${op.test.sourceName}`;
    case "waterTest.delete":
      return "Deleted a water test";
    case "stage.set":
      return `Stage · ${op.stage}`;
    case "season.view":
      return `Season ${op.season}`;
    default:
      return "Edit";
  }
}

type PaintOp = Extract<Op, { type: "paint" }>;

/** Expand a compact or legacy paint into one full cell per vine. */
export function expandPaintCells(op: PaintOp): PaintCell[] {
  const sharedState = op.state;
  const sharedPlanted = op.plantedOn;
  const sharedBefore = op.before;
  return op.cells.map((cell) => {
    const next: PaintCell = {
      r: cell.r,
      v: cell.v,
      before: (cell.before ?? sharedBefore ?? "vacant") as CellState,
      state: (cell.state ?? sharedState) as CellState,
    };
    const plantedOn = cell.plantedOn ?? sharedPlanted;
    if (plantedOn) next.plantedOn = plantedOn;
    if (cell.keepPlanted) next.keepPlanted = true;
    return next;
  });
}

/** When every cell shares a state and planted day, store those once on the op. */
export function compactPaintOp(op: PaintOp): PaintOp {
  const cells = op.cells;
  if (cells.length === 0) return op;
  const state = cells[0]?.state ?? op.state;
  if (!state) return op;
  const planted = cells[0]?.plantedOn ?? op.plantedOn ?? "";
  for (const cell of cells) {
    if ((cell.state ?? op.state) !== state) return op;
    if ((cell.plantedOn ?? op.plantedOn ?? "") !== planted) return op;
    if (cell.keepPlanted) return op;
  }
  const next: PaintOp = {
    ...op,
    state,
    cells: cells.map((cell) => ({ r: cell.r, v: cell.v, before: cell.before })),
  };
  if (planted) next.plantedOn = planted;
  else delete next.plantedOn;
  return next;
}

export function applyOp(doc: FieldDoc | null, op: Op): ApplyResult {
  if (op.type === "field.create" || op.type === "field.replace") {
    const incoming = normalizeDoc(op.doc);
    const check = checkFieldShape(incoming);
    if (!check.ok) return check;
    const next = structuredClone(incoming);
    next.id = op.fieldId;
    next.name = next.name.trim();
    if (op.type === "field.replace" && doc) {
      const prior = normalizeDoc(doc);
      next.version = prior.version;
      next.createdAt = prior.createdAt;
      const dropped = new Set<string>([...droppedIdSet(prior), ...droppedIdSet(next)]);
      const droppedSends = unionSends(next.droppedSends, prior.droppedSends);
      next.fertilizers = omitDropped(unionSends(prior.fertilizers, next.fertilizers), dropped);
      next.sprays = omitDropped(unionSends(prior.sprays, next.sprays), dropped);
      if (droppedSends.length) next.droppedSends = droppedSends;
      else delete next.droppedSends;
    }
    return { ok: true, doc: next };
  }
  if (!doc || doc.id !== op.fieldId) return { ok: false, reason: "That field is not on this phone." };
  const base = normalizeDoc(doc);
  if (base.deletedAt && op.type !== "field.restore" && op.type !== "field.purge") {
    return { ok: false, reason: "Restore the field from trash before editing it." };
  }
  if (op.type === "field.delete") {
    return { ok: true, doc: { ...base, deletedAt: new Date().toISOString() } };
  }
  if (op.type === "field.purge") {
    if (!base.deletedAt) return { ok: false, reason: "Move the field to trash before deleting it forever." };
    return { ok: true, doc: { ...base, purgedAt: new Date().toISOString() } };
  }
  if (op.type === "field.restore") {
    return { ok: true, doc: { ...base, deletedAt: null, purgedAt: null } };
  }
  if (op.type === "field.meta") {
    const { trellis: trellisPatch, ageAsked, caps: capsPatch, lastYield, blockFacts: blockFactsPatch, ...rest } = op.patch;
    const next: FieldDoc = {
      ...base,
      ...rest,
      name: (op.patch.name ?? base.name).trim(),
      property: (op.patch.property ?? base.property ?? "").trim().slice(0, 40),
    };
    if ("lastYield" in op.patch) {
      if (lastYield == null) delete next.lastYield;
      else {
        const cleaned = cleanYieldMap(lastYield);
        if (cleaned) next.lastYield = cleaned;
        else delete next.lastYield;
      }
    }
    if ("yieldMigrated" in op.patch && op.patch.yieldMigrated !== true) delete next.yieldMigrated;
    if (ageAsked) {
      const merged = readAgeAsked({ ...(base.ageAsked ?? {}), ...ageAsked });
      if (merged) next.ageAsked = merged;
    }
    if ("trellis" in op.patch) {
      if (trellisPatch == null) delete next.trellis;
      else {
        const kind = cleanTrellis(trellisPatch);
        if (!kind) return { ok: false, reason: "Pick a trellis." };
        next.trellis = kind;
      }
    }
    if (op.patch.vineFt != null) {
      const spacing = parseSpacingFt(op.patch.vineFt);
      if (!spacing.ok) return { ok: false, reason: "Vine spacing must be 1 to 30 ft." };
      next.vineFt = spacing.ft;
    }
    if (op.patch.rowFt != null) {
      const spacing = parseSpacingFt(op.patch.rowFt);
      if (!spacing.ok) return { ok: false, reason: "Row spacing must be 1 to 30 ft." };
      next.rowFt = spacing.ft;
    }
    if ("fruitNLbPerTon" in op.patch) {
      if (op.patch.fruitNLbPerTon == null) delete next.fruitNLbPerTon;
      else {
        const fruitN = cleanFruitN(op.patch.fruitNLbPerTon);
        if (fruitN == null) return { ok: false, reason: "lb N per short ton must be from 0 to 100." };
        next.fruitNLbPerTon = fruitN;
      }
    }
    if ("caps" in op.patch) {
      if (capsPatch == null) delete next.caps;
      else {
        const caps = cleanFieldCaps(capsPatch);
        if (caps) next.caps = caps;
        else delete next.caps;
      }
    }
    if ("blockFacts" in op.patch) {
      const facts = mergeBlockFacts(base.blockFacts, blockFactsPatch);
      if (facts) next.blockFacts = facts;
      else delete next.blockFacts;
    }
    const check = checkFieldShape(next);
    if (!check.ok) return check;
    return { ok: true, doc: next };
  }
  if (op.type === "field.posts") {
    const posts = cleanPosts(op.posts);
    if (!posts) return { ok: false, reason: "Posts need 2 to 12 plants between them." };
    return { ok: true, doc: { ...base, posts } };
  }
  if (op.type === "field.build") {
    const build = cleanBuild(op.build);
    if (!build) return { ok: false, reason: "Check the build settings." };
    return { ok: true, doc: { ...base, build } };
  }
  if (op.type === "field.expand") {
    const expanded = expandField(base, op);
    if (!expanded.ok) return expanded;
    return expanded;
  }
  if (op.type === "paint") {
    if (op.cells.length === 0) return { ok: false, reason: "Nothing to paint." };
    const cells = expandPaintCells(op);
    const next = structuredClone(base);
    const seen = new Set<string>();
    for (const cell of cells) {
      if (!inGrid(next, cell.r, cell.v)) return { ok: false, reason: "A painted vine is off the map." };
      const key = cellKey(cell.r, cell.v);
      if (seen.has(key)) return { ok: false, reason: "The same vine is painted twice." };
      seen.add(key);
      if (!isState(cell.state)) return { ok: false, reason: "Unknown vine state." };
      const index = cellIndex(next.vinesPerRow, cell.r, cell.v);
      next.states[index] = cell.state;
      if (cell.state === "black") {
        next.varietalIds[index] = "";
        next.valveIds[index] = "";
      }
    }
    const season = typeof op.season === "number" ? op.season : (typeof next.seasonView === "number" ? next.seasonView : null);
    stampPlanted(next, cells, season);
    return { ok: true, doc: next };
  }
  if (op.type === "edges") {
    const next = structuredClone(base);
    for (const row of op.rows) {
      const proposed = proposeEdge(next, row.row, row.after);
      if (!proposed.ok) return proposed;
      next.edges[row.row - 1] = proposed.edge;
    }
    return { ok: true, doc: next };
  }
  if (op.type === "valve.create") {
    const name = op.valve.name?.trim() ?? "";
    if (!name || name.length > 40) return { ok: false, reason: "Valve name must be 1 to 40 characters." };
    if (nameTaken(base.valves, name, op.valve.id)) return { ok: false, reason: "A valve already uses that name." };
    if (!isMapColor(op.valve.color)) return { ok: false, reason: "Pick one of the valve colors." };
    const notes = (op.valve.notes ?? "").trim();
    if (notes.length > 500) return { ok: false, reason: "Keep valve notes under 500 characters." };
    const noRate = op.valve.noRate === true;
    const given = Array.isArray(op.valve.settings) ? op.valve.settings : [];
    const settings = given.length
      ? given
      : noRate
        ? []
        : [{ emitters: DEFAULT_DRIP.emitters, gph: DEFAULT_DRIP.gph, from: "1970-01-01" }];
    for (const row of settings) {
      const reason = validSettings(row);
      if (reason) return { ok: false, reason };
    }
    const next = structuredClone(base);
    if (next.valves.some((valve) => valve.id === op.valve.id)) {
      return { ok: false, reason: "That valve already exists." };
    }
    const capped = op.valve.cappedEmitters;
    next.valves.push({
      id: op.valve.id,
      name,
      color: op.valve.color,
      notes,
      deletedAt: null,
      settings: settings.map((row) => ({ emitters: row.emitters, gph: row.gph, from: row.from })),
      ...(noRate ? { noRate: true } : {}),
      ...(typeof capped === "number" && capped >= 0 ? { cappedEmitters: Math.min(100, Math.round(capped)) } : {}),
    });
    const assigned = assignIds(next, "valve", op.valve.id, op.cells);
    if (!assigned.ok) return assigned;
    return { ok: true, doc: next };
  }
  if (op.type === "varietal.create") {
    if (!op.varietal.name.trim() || op.varietal.name.trim().length > 40) {
      return { ok: false, reason: "Varietal name must be 1 to 40 characters." };
    }
    const next = structuredClone(base);
    if (next.varietals.some((varietal) => varietal.id === op.varietal.id)) {
      return { ok: false, reason: "That varietal already exists." };
    }
    const stored = normalizeVarietal({ ...op.varietal, name: op.varietal.name.trim(), deletedAt: null });
    if (!stored) return { ok: false, reason: "That varietal is missing an id." };
    const reason = varietalIssues(stored, next.varietals);
    if (reason) return { ok: false, reason };
    next.varietals.push(stored);
    if (op.cells.length === 0) return { ok: true, doc: next };
    const assigned = assignIds(next, "varietal", op.varietal.id, op.cells);
    if (!assigned.ok) return assigned;
    return { ok: true, doc: next };
  }
  if (op.type === "assign") {
    const next = structuredClone(base);
    if (op.targetId !== "") {
      const list = op.kind === "valve" ? next.valves : next.varietals;
      const entity = list.find((item) => item.id === op.targetId && !item.deletedAt);
      if (!entity) return { ok: false, reason: "That group is not on the field." };
    }
    const assigned = assignIds(next, op.kind, op.targetId, op.cells);
    if (!assigned.ok) return assigned;
    return { ok: true, doc: next };
  }
  if (op.type === "crop.assign") {
    return applyCropAssign(base, op);
  }
  if (op.type === "entity.delete") {
    const next = structuredClone(base);
    const list = op.kind === "valve" ? next.valves : next.varietals;
    const entity = list.find((item) => item.id === op.entityId);
    if (!entity) return { ok: false, reason: "That group is already gone." };
    entity.deletedAt = new Date().toISOString();
    const ids = op.kind === "valve" ? next.valveIds : next.varietalIds;
    for (let i = 0; i < ids.length; i += 1) if (ids[i] === op.entityId) ids[i] = "";
    return { ok: true, doc: next };
  }
  if (op.type === "valve.patch") {
    const next = structuredClone(base);
    const valve = next.valves.find((item) => item.id === op.valveId);
    if (!valve) return { ok: false, reason: "That valve is not on the field." };
    if (op.name != null) {
      const name = op.name.trim();
      if (!name || name.length > 40) return { ok: false, reason: "Valve name must be 1 to 40 characters." };
      if (nameTaken(next.valves, name, valve.id)) return { ok: false, reason: "A valve already uses that name." };
      valve.name = name;
    }
    if (op.color != null) {
      if (!isMapColor(op.color)) return { ok: false, reason: "Pick one of the valve colors." };
      valve.color = op.color;
    }
    if (op.notes != null) {
      const notes = op.notes.trim();
      if (notes.length > 500) return { ok: false, reason: "Keep valve notes under 500 characters." };
      valve.notes = notes;
    }
    if (op.cappedEmitters != null) {
      const capped = op.cappedEmitters;
      if (!Number.isInteger(capped) || capped < 0 || capped > 100) return { ok: false, reason: "Capped emitters must be a whole number from 0 to 100." };
      valve.cappedEmitters = capped;
    }
    if (op.settings) {
      const reason = validSettings(op.settings);
      if (reason) return { ok: false, reason };
      const latest = valve.settings.reduce((max, row) => (row.from > max ? row.from : max), "");
      if (latest && op.settings.from < latest) {
        return { ok: false, reason: "Flow settings can't start before the latest change." };
      }
      const index = valve.settings.findIndex((row) => row.from === op.settings!.from);
      if (index >= 0) valve.settings[index] = { ...op.settings };
      else valve.settings.push({ ...op.settings });
      valve.settings.sort((a, b) => (a.from < b.from ? -1 : 1));
    }
    return { ok: true, doc: next };
  }
  if (op.type === "run.upsert") {
    const reason = validRun(base, op.run);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const index = next.runs.findIndex((run) => run.id === op.run.id);
    const existing = index >= 0 ? next.runs[index] : undefined;
    const stamped = stampPlan(base, op.run, existing, index < 0);
    const stored = cleanRun(withRunFlow(base, stamped, existing));
    if (index >= 0) next.runs[index] = stored;
    else next.runs.push(stored);
    return { ok: true, doc: next };
  }
  if (op.type === "run.delete") {
    const next = structuredClone(base);
    next.runs = next.runs.filter((run) => run.id !== op.runId);
    return { ok: true, doc: next };
  }
  if (op.type === "schedule.upsert") {
    const reason = validSchedule(base, op.schedule);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const index = next.schedules.findIndex((item) => item.id === op.schedule.id);
    const stored = cleanSchedule(op.schedule);
    if (index >= 0) next.schedules[index] = stored;
    else next.schedules.push(stored);
    return { ok: true, doc: next };
  }
  if (op.type === "schedule.delete") {
    const next = structuredClone(base);
    next.schedules = next.schedules.filter((item) => item.id !== op.scheduleId);
    return { ok: true, doc: next };
  }
  if (op.type === "maint.add") {
    const next = structuredClone(base);
    if (next.maintenance.some((item) => item.id === op.entry.id)) return { ok: true, doc: next };
    const reason = validMaint(base, op.entry);
    if (reason) return { ok: false, reason };
    next.maintenance.push({
      id: op.entry.id,
      valveId: op.entry.valveId,
      date: op.entry.date,
      kind: op.entry.kind,
      note: op.entry.note.trim(),
    });
    return { ok: true, doc: next };
  }
  if (op.type === "maint.delete") {
    const next = structuredClone(base);
    next.maintenance = next.maintenance.filter((item) => item.id !== op.entryId);
    return { ok: true, doc: next };
  }
  if (op.type === "labor.upsert" || op.type === "labor.add" || op.type === "labor.update") {
    return applyLaborWrite(base, op.entry);
  }
  if (op.type === "labor.delete") {
    const next = structuredClone(base);
    const when = new Date().toISOString();
    next.labor = next.labor.map((item) => (item.id === op.entryId ? { ...item, deletedAt: when } : item));
    return { ok: true, doc: next };
  }
  if (op.type === "labor.bulkAdd") {
    if (!Array.isArray(op.entries) || op.entries.length === 0 || op.entries.length > 500) {
      return { ok: false, reason: "Import between 1 and 500 labor rows." };
    }
    const next = structuredClone(base);
    next.projects = next.projects ?? [];
    const at = op.at ?? new Date().toISOString();
    if (Array.isArray(op.projects)) {
      for (const project of op.projects) {
        const reason = projectError(project);
        if (reason) return { ok: false, reason };
        const normalized = normalizeProject(project, at);
        if (!normalized) return { ok: false, reason: "That project is missing a name." };
        next.projects = putProject(next.projects, normalized);
      }
    }
    for (const entry of op.entries) {
      const named = (entry.projectName ?? "").trim();
      if (named && !next.projects.some((item) => !item.deletedAt && item.name.trim().toLowerCase() === named.toLowerCase())) {
        const created = normalizeProject({
          id: entry.projectId || crypto.randomUUID(),
          name: named,
          category: isLaborCategory(entry.category) ? entry.category : "field",
          targetHours: null,
          varietalId: entry.varietalId || null,
          valveId: entry.category === "irrigation" ? (entry.valveId || null) : null,
          notes: "",
          status: "active",
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
        }, at);
        if (created) {
          next.projects = putProject(next.projects, created);
          entry.projectId = created.id;
          entry.projectName = created.name;
        }
      } else if (named) {
        const found = next.projects.find((item) => !item.deletedAt && item.name.trim().toLowerCase() === named.toLowerCase());
        if (found) {
          entry.projectId = entry.projectId || found.id;
          entry.projectName = entry.projectName || found.name;
          if (isLaborCategory(found.category)) entry.category = found.category;
        }
      }
      if (entry.projectId) {
        const tied = next.projects.find((item) => item.id === entry.projectId && !item.deletedAt);
        if (tied && isLaborCategory(tied.category)) entry.category = tied.category;
      }
      const reason = laborError(next, entry);
      if (reason) return { ok: false, reason };
      const stored = linkLaborProject(next, entry);
      const labor = next.labor.filter((item) => item.id !== stored.id);
      labor.push(stored);
      next.labor = labor;
    }
    next.labor.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.task.localeCompare(b.task)));
    return { ok: true, doc: next };
  }
  if (op.type === "project.upsert" || op.type === "project.add" || op.type === "project.update") {
    const reason = projectError(op.project);
    if (reason) return { ok: false, reason };
    const normalized = normalizeProject(op.project, op.at);
    if (!normalized) return { ok: false, reason: "That project is missing a name." };
    const next = structuredClone(base);
    next.projects = putProject(next.projects ?? [], normalized);
    return { ok: true, doc: next };
  }
  if (op.type === "project.delete") {
    const next = structuredClone(base);
    const when = op.at ?? new Date().toISOString();
    next.projects = (next.projects ?? []).map((item) => item.id === op.projectId ? { ...item, deletedAt: when, updatedAt: when } : item);
    return { ok: true, doc: next };
  }
  if (op.type === "spray.upsert") {
    const reason = sprayError(base, op.spray);
    if (reason) return { ok: false, reason };
    const [stored] = normalizeSprays([op.spray]);
    if (!stored) return { ok: false, reason: "That spray is missing a product or a date." };
    const next = structuredClone(base);
    if (op.releaseDrop) forgetDropped(next, [stored.id, stored.eventId]);
    if (sendDropped(next, stored.id, stored.eventId)) {
      next.sprays = omitDropped(next.sprays, droppedIdSet(next));
      return { ok: true, doc: next };
    }
    const sprays = next.sprays.filter((item) => item.id !== stored.id);
    sprays.push(stored);
    sprays.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.product.localeCompare(b.product)));
    next.sprays = sprays;
    return { ok: true, doc: next };
  }
  if (op.type === "spray.delete") {
    const next = structuredClone(base);
    const row = next.sprays.find((item) => item.id === op.sprayId);
    next.sprays = next.sprays.filter((item) => item.id !== op.sprayId);
    rememberDropped(next, [op.sprayId, row?.eventId]);
    next.sprays = omitDropped(next.sprays, droppedIdSet(next));
    return { ok: true, doc: next };
  }
  if (op.type === "water.prefs") {
    const reason = validPrefs(op.prefs);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    next.water = {
      efficiency: op.prefs.efficiency,
      rainIn: op.prefs.rainIn,
      rainSkip: op.prefs.rainSkip !== false,
      canopyPct: op.prefs.canopyPct,
      kc: { ...op.prefs.kc },
    };
    return { ok: true, doc: next };
  }
  if (op.type === "weather.prefs") {
    if (op.budBreak != null && op.budBreak !== "" && !isDateOnly(op.budBreak)) {
      return { ok: false, reason: "Bud break needs a real date." };
    }
    if (op.gddMode !== "apr1" && op.gddMode !== "jan1" && op.gddMode !== "biofix") {
      return { ok: false, reason: "Pick a degree-day start." };
    }
    const next = structuredClone(base);
    const lights = op.lightAlerts;
    next.weatherBook = normalizeWeatherBook({
      ...next.weatherBook,
      gddMode: op.gddMode,
      gddModified: op.gddModified,
      budBreak: op.budBreak,
      stageMode: op.stageMode,
      thresholds: normalizeThresholds(op.thresholds),
      winklerContext: typeof op.winklerContext === "string" ? op.winklerContext : next.weatherBook.winklerContext,
      sprayWindMin: op.sprayWindMin ?? next.weatherBook.sprayWindMin,
      sprayWindMax: op.sprayWindMax ?? next.weatherBook.sprayWindMax,
      sprayDeltaTMinF: op.sprayDeltaTMinF ?? next.weatherBook.sprayDeltaTMinF,
      sprayDeltaTMaxF: op.sprayDeltaTMaxF ?? next.weatherBook.sprayDeltaTMaxF,
      sulfurHeatF: op.sulfurHeatF ?? next.weatherBook.sulfurHeatF,
      calmWarn: op.calmWarn ?? next.weatherBook.calmWarn,
      lightAlerts: lights
        ? { mildew: lights.mildew === true, botrytis: lights.botrytis === true }
        : next.weatherBook.lightAlerts,
    });
    return { ok: true, doc: next };
  }
  if (op.type === "weather.manual") {
    const reason = manualError(op.entry);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const manuals = next.weatherBook.manuals.filter((item) => item.date !== op.entry.date);
    manuals.push({
      date: op.entry.date,
      rainIn: op.entry.rainIn,
      lowF: op.entry.lowF,
      hail: op.entry.hail === true,
      windMph: op.entry.windMph,
      note: op.entry.note.trim(),
    });
    manuals.sort((a, b) => (a.date < b.date ? -1 : 1));
    next.weatherBook = { ...next.weatherBook, manuals };
    return { ok: true, doc: next };
  }
  if (op.type === "weather.manual.delete") {
    if (!isDateOnly(op.date)) return { ok: false, reason: "Pick a real date." };
    const next = structuredClone(base);
    next.weatherBook = {
      ...next.weatherBook,
      manuals: next.weatherBook.manuals.filter((item) => item.date !== op.date),
    };
    return { ok: true, doc: next };
  }
  if (op.type === "weather.frost") {
    if (!op.note?.id) return { ok: false, reason: "That frost note is missing an id." };
    if (!isDateOnly(op.note.date)) return { ok: false, reason: "Pick a real date." };
    if ((op.note.note ?? "").length > 200) return { ok: false, reason: "Keep the note under 200 characters." };
    const next = structuredClone(base);
    const notes = next.weatherBook.frostNotes.filter((item) => item.date !== op.note.date && item.id !== op.note.id);
    notes.push({ id: op.note.id, date: op.note.date, note: op.note.note.trim() });
    next.weatherBook = { ...next.weatherBook, frostNotes: notes };
    return { ok: true, doc: next };
  }
  if (op.type === "weather.point") {
    const point = normalizeWeatherPoint(op.point);
    if (op.point.kind === "azmet" && point.kind !== "azmet") {
      return { ok: false, reason: "That AZMET station is not in the network list." };
    }
    if (op.point.kind === "asos" && point.kind !== "asos") {
      return { ok: false, reason: "That station is missing a location." };
    }
    return { ok: true, doc: { ...base, weatherPoint: point } };
  }
  if (op.type === "weather.warn") {
    const warn = cleanWeatherWarn(op.warn);
    const lim = { ...warnDefaults(base), ...warn.adjust };
    if (lim.freezeF > lim.frostWatchF) return { ok: false, reason: "Freeze warning must be at or below frost watch." };
    return { ok: true, doc: { ...base, weatherWarn: warn } };
  }
  if (op.type === "varietal.patch") {
    const next = structuredClone(base);
    const index = next.varietals.findIndex((item) => item.id === op.varietal.id);
    if (index < 0) return { ok: false, reason: "That varietal is not on the field." };
    const stored = normalizeVarietal({ ...op.varietal, id: next.varietals[index].id, deletedAt: next.varietals[index].deletedAt });
    if (!stored) return { ok: false, reason: "That varietal is missing an id." };
    const reason = varietalIssues(stored, next.varietals);
    if (reason) return { ok: false, reason };
    const kept = next.varietals[index].stage;
    const sent = stored.stage;
    delete stored.stage;
    if (sent) {
      const name = railStageName(railForDoc(base), sent.name);
      if (!name) return { ok: false, reason: "That stage is not on this crop's rail." };
      sent.name = name;
      // display is kept as-is; reader validates it maps to name
    }
    // Stage: the newest setAt wins, so a stale copy from another form never moves it (P4.1).
    const stage = sent && (!kept || sent.setAt > kept.setAt) ? sent : kept;
    if (stage) stored.stage = { ...stage, name: railStageName(railForDoc(base), stage.name) ?? stage.name };
    next.varietals[index] = stored;
    return { ok: true, doc: next };
  }
  if (op.type === "pheno.upsert") {
    const reason = phenoIssues(base, op.entry);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const stored = cleanPheno(op.entry);
    const season = seasonOf(stored.date, base.lat);
    const sameSeason = (item: typeof stored) => item.varietalId === stored.varietalId && item.kind === stored.kind && seasonOf(item.date, base.lat) === season;
    const index = next.phenology.findIndex((item) => item.id === stored.id || sameSeason(item));
    if (index >= 0) {
      const keptId = next.phenology[index].id;
      next.phenology = next.phenology.filter((item, at) => at === index || !sameSeason(item));
      const kept = next.phenology.findIndex((item) => item.id === keptId);
      next.phenology[kept] = { ...stored, id: keptId };
    } else next.phenology.push(stored);
    next.phenology.sort((a, b) => (a.date < b.date ? -1 : 1));
    return { ok: true, doc: next };
  }
  if (op.type === "pheno.delete") {
    const next = structuredClone(base);
    next.phenology = next.phenology.filter((item) => item.id !== op.entryId);
    return { ok: true, doc: next };
  }
  if (op.type === "ripeness.upsert") {
    const reason = sampleIssues(base, op.sample);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const stored = cleanSample(op.sample);
    const index = next.ripeness.findIndex((item) => item.id === stored.id);
    if (index >= 0) next.ripeness[index] = stored;
    else next.ripeness.push(stored);
    next.ripeness.sort((a, b) => (a.date < b.date ? -1 : 1));
    return { ok: true, doc: next };
  }
  if (op.type === "ripeness.delete") {
    const next = structuredClone(base);
    next.ripeness = next.ripeness.filter((item) => item.id !== op.sampleId);
    return { ok: true, doc: next };
  }
  if (op.type === "harvest.upsert") {
    const reason = harvestIssues(base, op.record);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const stored = cleanHarvest(op.record);
    const index = next.harvests.findIndex((item) => item.id === stored.id);
    if (index >= 0) next.harvests[index] = stored;
    else next.harvests.push(stored);
    next.harvests.sort((a, b) => (a.date < b.date ? -1 : 1));
    return { ok: true, doc: next };
  }
  if (op.type === "harvest.delete") {
    const next = structuredClone(base);
    next.harvests = next.harvests.filter((item) => item.id !== op.recordId);
    return { ok: true, doc: next };
  }
  if (op.type === "scout.upsert") {
    const reason = scoutIssues(base, op.log);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const index = next.scouts.findIndex((item) => item.id === op.log.id);
    const existing = index >= 0 ? next.scouts[index] : undefined;
    const board = isBoardIssue(op.log);
    const stored = cleanScout(stampPlan(base, op.log, existing, board && index < 0));
    if (index >= 0) next.scouts[index] = stored;
    else next.scouts.push(stored);
    next.scouts.sort((a, b) => (a.date < b.date ? -1 : 1));
    return { ok: true, doc: next };
  }
  if (op.type === "scout.delete") {
    const next = structuredClone(base);
    next.scouts = next.scouts.filter((item) => item.id !== op.logId);
    return { ok: true, doc: next };
  }
  if (op.type === "soil.upsert") {
    const reason = soilIssues(base, op.entry);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const stored = cleanSoil(op.entry);
    const index = next.soils.findIndex((item) => item.id === stored.id);
    if (index >= 0) next.soils[index] = stored;
    else next.soils.push(stored);
    return { ok: true, doc: next };
  }
  if (op.type === "soil.delete") {
    const next = structuredClone(base);
    next.soils = next.soils.filter((item) => item.id !== op.entryId);
    return { ok: true, doc: next };
  }
  if (op.type === "fert.upsert") {
    const reason = fertIssues(base, op.entry);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const stored = cleanFert(op.entry);
    if (op.releaseDrop) forgetDropped(next, [stored.id, stored.eventId]);
    if (sendDropped(next, stored.id, stored.eventId)) {
      next.fertilizers = omitDropped(next.fertilizers, droppedIdSet(next));
      return { ok: true, doc: next };
    }
    const index = next.fertilizers.findIndex((item) => item.id === stored.id);
    if (index >= 0) next.fertilizers[index] = stored;
    else next.fertilizers.push(stored);
    return { ok: true, doc: next };
  }
  if (op.type === "fert.delete") {
    const next = structuredClone(base);
    const row = next.fertilizers.find((item) => item.id === op.entryId);
    next.fertilizers = next.fertilizers.filter((item) => item.id !== op.entryId);
    rememberDropped(next, [op.entryId, row?.eventId]);
    next.fertilizers = omitDropped(next.fertilizers, droppedIdSet(next));
    return { ok: true, doc: next };
  }
  if (op.type === "vigor.upsert") {
    const reason = vigorIssues(base, op.record);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const stored = cleanVigor(op.record);
    const same = (item: typeof stored) => item.varietalId === stored.varietalId && item.season === stored.season && item.read === stored.read;
    const index = next.vigor.findIndex((item) => item.id === stored.id || same(item));
    if (index >= 0) {
      const keptId = next.vigor[index].id;
      next.vigor = next.vigor.filter((item, at) => at === index || !same(item));
      const kept = next.vigor.findIndex((item) => item.id === keptId);
      next.vigor[kept] = { ...stored, id: keptId };
    } else next.vigor.push(stored);
    return { ok: true, doc: next };
  }
  if (op.type === "vigor.delete") {
    const next = structuredClone(base);
    next.vigor = next.vigor.filter((item) => item.id !== op.recordId);
    return { ok: true, doc: next };
  }
  if (op.type === "waterTest.upsert") {
    const reason = waterTestIssues(op.test);
    if (reason) return { ok: false, reason };
    const stored = cleanWaterTest(op.test);
    if (!stored) return { ok: false, reason: "That water test is incomplete." };
    const next = structuredClone(base);
    const list = next.waterTests ?? [];
    const index = list.findIndex((item) => item.id === stored.id);
    if (index >= 0) list[index] = stored;
    else list.push(stored);
    list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    next.waterTests = list;
    return { ok: true, doc: next };
  }
  if (op.type === "waterTest.delete") {
    const next = structuredClone(base);
    const list = (next.waterTests ?? []).filter((item) => item.id !== op.testId);
    if (list.length) next.waterTests = list;
    else delete next.waterTests;
    return { ok: true, doc: next };
  }
  if (op.type === "stage.set") {
    const stage = op.stage;
    const allowed = stage === "Dormant" || stage === "Budbreak" || stage === "Shoot" || stage === "Bloom" || stage === "Set" || stage === "Lag" || stage === "Veraison" || stage === "Harvest" || stage === "Post";
    if (!allowed) return { ok: false, reason: "That stage is not on the phenology rail." };
    if (!Number.isInteger(op.season) || op.season < 1900 || op.season > 2200) return { ok: false, reason: "Pick a season." };
    if (!op.setAt) return { ok: false, reason: "That stage is missing a time." };
    const next = structuredClone(base);
    const marks = (next.seasonStages ?? []).filter((item) => item.season !== op.season);
    marks.push({ season: op.season, stage, setAt: op.setAt });
    marks.sort((a, b) => a.season - b.season);
    next.seasonStages = marks;
    next.seasonView = op.season;
    return { ok: true, doc: next };
  }
  if (op.type === "season.view") {
    if (!Number.isInteger(op.season) || op.season < 1900 || op.season > 2200) return { ok: false, reason: "Pick a season." };
    return { ok: true, doc: { ...base, seasonView: op.season } };
  }
  const legacy = op as { type: string; id: string; fieldId: string; baseVersion: number; run?: { id: string; valveId: string; date: string; time: string; hours?: number; note?: string } };
  if (legacy.type === "run.add" && legacy.run) {
    const minutes = Math.round((legacy.run.hours ?? 0) * 60);
    return applyOp(base, {
      id: legacy.id,
      fieldId: legacy.fieldId,
      type: "run.upsert",
      baseVersion: legacy.baseVersion,
      run: {
        id: legacy.run.id,
        valveId: legacy.run.valveId,
        date: legacy.run.date,
        time: legacy.run.time,
        minutes,
        status: "ran",
        note: legacy.run.note ?? "",
      },
    });
  }
  return { ok: false, reason: "Unknown edit." };
}

export function invertOp(op: Op): Op | null {
  if (op.type === "paint") {
    const cells = expandPaintCells(op).map((cell) => ({
      r: cell.r,
      v: cell.v,
      state: cell.before,
      before: cell.state,
      ...(cell.plantedOn ? { plantedOn: cell.plantedOn } : {}),
      ...(cell.keepPlanted ? { keepPlanted: true as const } : {}),
    }));
    const next: PaintOp = { ...op, id: `${op.id}:undo`, cells };
    delete next.state;
    delete next.plantedOn;
    return next;
  }
  if (op.type === "edges") {
    return {
      ...op,
      id: `${op.id}:undo`,
      rows: op.rows.map((row) => ({ row: row.row, before: row.after, after: row.before })),
    };
  }
  if (op.type === "varietal.create" && op.cells.length === 0) {
    return {
      id: `${op.id}:undo`,
      fieldId: op.fieldId,
      type: "entity.delete",
      kind: "varietal",
      entityId: op.varietal.id,
      baseVersion: op.baseVersion,
    };
  }
  if (op.type === "crop.assign" && !op.varietal) {
    const cropId = op.cells.every((cell) => cell.beforeCrop === op.cells[0]?.beforeCrop) ? (op.cells[0]?.beforeCrop ?? "") : null;
    const leave = op.varietalId === null;
    const sameVarietal = op.cells.every((cell) => cell.beforeVarietal === op.cells[0]?.beforeVarietal);
    if (cropId == null || (!leave && !sameVarietal)) return null;
    return {
      id: `${op.id}:undo`,
      fieldId: op.fieldId,
      type: "crop.assign",
      cropId,
      varietalId: leave ? null : (op.cells[0]?.beforeVarietal ?? ""),
      baseVersion: op.baseVersion,
      cells: op.cells.map((cell) => ({
        r: cell.r,
        v: cell.v,
        beforeCrop: op.cropId,
        beforeVarietal: op.varietalId === null ? cell.beforeVarietal : (op.varietalId ?? ""),
      })),
    };
  }
  if (op.type === "assign" || op.type === "valve.create" || op.type === "varietal.create") {
    const target = op.type === "assign" ? op.targetId : op.type === "valve.create" ? op.valve.id : op.varietal.id;
    const kind = op.type === "varietal.create" ? "varietal" : op.type === "assign" ? op.kind : "valve";
    return {
      id: `${op.id}:undo`,
      fieldId: op.fieldId,
      type: "assign",
      kind,
      targetId: target,
      baseVersion: op.baseVersion,
      cells: op.cells.map((cell) => ({ r: cell.r, v: cell.v, before: target })),
    };
  }
  return null;
}

function laborWriteEntry(op: Op): LaborEntry | null {
  if (op.type === "labor.upsert" || op.type === "labor.add" || op.type === "labor.update") return op.entry;
  return null;
}

function putProject(projects: ProjectEntry[], project: ProjectEntry): ProjectEntry[] {
  const rest = projects.filter((item) => item.id !== project.id);
  rest.push(project);
  return rest;
}

function projectError(project: ProjectEntry): string | null {
  if (!project?.id) return "That project is missing an id.";
  const name = project.name?.trim() ?? "";
  if (!name || name.length > 80) return "Name the project in 80 characters or fewer.";
  if (!isLaborCategory(project.category)) return "Pick a category.";
  if (project.targetHours != null && (!Number.isFinite(project.targetHours) || project.targetHours < 0 || project.targetHours > 10000)) {
    return "Target hours must be from 0 to 10,000.";
  }
  return null;
}

function linkLaborProject(doc: FieldDoc, entry: LaborEntry): LaborEntry {
  let projectId = entry.projectId?.trim() || null;
  let projectName = entry.projectName?.trim().slice(0, 80) || null;
  const project = projectId ? (doc.projects ?? []).find((item) => item.id === projectId && !item.deletedAt) : undefined;
  if (projectId && !projectName) projectName = project?.name ?? null;
  const category = project && isLaborCategory(project.category) ? project.category : entry.category;
  return storedLabor({ ...entry, projectId, projectName, category });
}

function applyLaborWrite(base: FieldDoc, entry: LaborEntry): ApplyResult {
  const next = structuredClone(base);
  next.projects = next.projects ?? [];
  const existing = base.labor.find((item) => item.id === entry.id);
  const stored = linkLaborProject(next, stampPlan(base, entry, existing, !existing));
  const reason = laborError(next, stored);
  if (reason) return { ok: false, reason };
  const labor = next.labor.filter((item) => item.id !== stored.id);
  labor.push(stored);
  labor.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.task.localeCompare(b.task)));
  next.labor = labor;
  return { ok: true, doc: next };
}

export function laborCategoryOrDateMissing(entry: { category?: string; date?: string } | null | undefined): boolean {
  if (!entry) return true;
  if (!isLaborCategory(entry.category)) return true;
  if (typeof entry.date !== "string" || !isDateOnly(entry.date)) return true;
  return false;
}

function laborError(doc: FieldDoc, entry: LaborEntry): string | null {
  if (!entry?.id || entry.id.length > 80) return "That hours entry is missing an id.";
  if (laborCategoryOrDateMissing(entry)) return "Category and date required";
  const task = entry.task?.trim() ?? "";
  if (!task || task.length > 80) return "Name the task in 80 characters or fewer.";
  if (!Number.isInteger(entry.crew) || entry.crew < 1 || entry.crew > 200) return "Crew size is a whole number from 1 to 200.";
  if ((entry.workers ?? "").length > 200) return "Keep worker names under 200 characters.";
  if ((entry.note ?? "").length > 200) return "Keep the note under 200 characters.";
  if (parseHours(entry.hours) == null) return "Hours must be above 0 through 24.";
  if (entry.varietalId && !doc.varietals.some((item) => item.id === entry.varietalId && !item.deletedAt)) {
    return "That varietal is not on the field.";
  }
  if (entry.valveId && !doc.valves.some((item) => item.id === entry.valveId && !item.deletedAt)) {
    return "That valve is not on the field.";
  }
  return null;
}

function storedLabor(entry: LaborEntry): LaborEntry {
  const category = isLaborCategory(entry.category) ? entry.category : "misc";
  const issueId = cleanIssueId(entry.issueId);
  return {
    id: entry.id,
    date: entry.date,
    task: entry.task.trim(),
    crew: entry.crew,
    workers: (entry.workers ?? "").trim(),
    hours: entry.hours,
    category,
    varietalId: entry.varietalId ?? "",
    valveId: category === "irrigation" ? (entry.valveId ?? "") : "",
    projectId: entry.projectId?.trim() || null,
    projectName: entry.projectName?.trim() ? entry.projectName.trim().slice(0, 80) : null,
    note: (entry.note ?? "").trim().slice(0, 200),
    userId: entry.userId || "",
    savedBy: (entry.savedBy ?? "").trim().slice(0, 80),
    deviceId: (entry.deviceId ?? "").slice(0, 80),
    deviceLabel: (entry.deviceLabel ?? "").trim().slice(0, 80),
    updatedAt: entry.updatedAt || "",
    deletedAt: entry.deletedAt || null,
    ...(issueId ? { issueId } : {}),
    ...(readPlanSeason(entry.planSeason) != null ? { planSeason: readPlanSeason(entry.planSeason) } : {}),
  };
}

function sprayError(doc: FieldDoc, spray: Spray): string | null {
  if (!spray?.id || spray.id.length > 80) return "That spray is missing an id.";
  if (!isDateOnly(spray.date)) return "Pick a real date.";
  if (spray.time && !isTimeHM(spray.time)) return "Pick a real time.";
  if (spray.endTime && !isTimeHM(spray.endTime)) return "Pick a real end time.";
  const product = spray.product?.trim() ?? "";
  if (!product || product.length > 80) return "Name the product in 80 characters or fewer.";
  if ((spray.target ?? "").length > 80) return "Keep the target under 80 characters.";
  if ((spray.note ?? "").length > 200) return "Keep the note under 200 characters.";
  if ((spray.epa ?? "").length > 40) return "Keep the EPA number under 40 characters.";
  if ((spray.rate ?? "").length > 40) return "Keep the rate under 40 characters.";
  if ((spray.applicator ?? "").length > 80) return "Keep the applicator under 80 characters.";
  if ((spray.applicatorLicense ?? "").length > 40) return "Keep the license under 40 characters.";
  if ((spray.windDir ?? "").length > 16) return "Keep the wind direction under 16 characters.";
  if ((spray.method ?? "").length > 80) return "Keep the method under 80 characters.";
  if (spray.volumeGal != null && (!Number.isFinite(spray.volumeGal) || spray.volumeGal < 0 || spray.volumeGal > 100000)) {
    return "Volume is gallons from 0 to 100,000, or blank.";
  }
  if (spray.windMph != null && (!Number.isFinite(spray.windMph) || spray.windMph < 0 || spray.windMph > 100)) {
    return "Wind is miles per hour from 0 to 100, or blank.";
  }
  if (spray.tempF != null && (!Number.isFinite(spray.tempF) || spray.tempF < -40 || spray.tempF > 140)) {
    return "Temperature is Fahrenheit from -40 to 140, or blank.";
  }
  if (!Number.isInteger(spray.phiDays) || spray.phiDays < 0 || spray.phiDays > 120) return "PHI is whole days from 0 to 120.";
  if (!Number.isInteger(spray.reiHours) || spray.reiHours < 0 || spray.reiHours > 720) return "REI is whole hours from 0 to 720.";
  if (spray.varietalId && !doc.varietals.some((item) => item.id === spray.varietalId && !item.deletedAt)) {
    return "That varietal is not on the field.";
  }
  return null;
}

function applyCropAssign(base: FieldDoc, op: Extract<Op, { type: "crop.assign" }>): ApplyResult {
  const cropId = op.cropId === "" ? "" : explicitCropId(op.cropId);
  if (op.cropId !== "" && !cropId) return { ok: false, reason: "That crop id is not on file." };
  if (op.cells.length === 0) return { ok: false, reason: "Select vines before grouping them." };
  const next = structuredClone(base);
  if (op.varietal) {
    if (!cropId || explicitCropId(op.varietal.cropId) !== cropId) return { ok: false, reason: "That varietal's stored crop id does not match." };
    if (!op.varietal.name.trim() || op.varietal.name.trim().length > 40) return { ok: false, reason: "Varietal name must be 1 to 40 characters." };
    if (next.varietals.some((item) => item.id === op.varietal!.id)) return { ok: false, reason: "That varietal already exists." };
    const stored = normalizeVarietal({ ...op.varietal, name: op.varietal.name.trim(), deletedAt: null, cropId });
    if (!stored) return { ok: false, reason: "That varietal is missing an id." };
    const reason = varietalIssues(stored, next.varietals);
    if (reason) return { ok: false, reason };
    next.varietals.push(stored);
  }
  if (op.varietalId) {
    const found = next.varietals.find((item) => item.id === op.varietalId && !item.deletedAt);
    if (!found) return { ok: false, reason: "That varietal is not on the field." };
    if (cropId && varietalCropId(found) !== cropId) return { ok: false, reason: "That varietal's stored crop id does not match." };
  }
  const n = next.rows * next.vinesPerRow;
  if (!next.cropIds || next.cropIds.length !== n) {
    next.cropIds = Array.from({ length: n }, (_, index) => next.cropIds?.[index] ?? "");
  }
  const seen = new Set<string>();
  let changed = false;
  for (const cell of op.cells) {
    if (!inGrid(next, cell.r, cell.v)) return { ok: false, reason: "A selected vine is off the map." };
    const key = cellKey(cell.r, cell.v);
    if (seen.has(key)) return { ok: false, reason: "The same vine is selected twice." };
    seen.add(key);
    const index = cellIndex(next.vinesPerRow, cell.r, cell.v);
    const cropNow = next.cropIds[index] ?? "";
    const varietalNow = next.varietalIds[index] ?? "";
    if (cropNow !== (cell.beforeCrop ?? "") || varietalNow !== (cell.beforeVarietal ?? "")) {
      return { ok: false, reason: "Those vines changed. Open the group again." };
    }
    let varietalId = varietalNow;
    if (op.varietalId === null) {
      const current = next.varietals.find((item) => item.id === varietalNow && !item.deletedAt);
      if (cropId && current && varietalCropId(current) && varietalCropId(current) !== cropId) varietalId = "";
    } else varietalId = op.varietalId;
    if (cropNow !== cropId || varietalNow !== varietalId) changed = true;
    next.cropIds[index] = cropId;
    next.varietalIds[index] = varietalId;
  }
  if (!changed && !op.varietal) return { ok: true, doc: base };
  return { ok: true, doc: next };
}

function assignIds(
  doc: FieldDoc,
  kind: "valve" | "varietal",
  targetId: string,
  cells: { r: number; v: number }[],
): ApplyResult {
  if (cells.length === 0) return { ok: false, reason: "Select vines before grouping them." };
  const ids = kind === "valve" ? doc.valveIds : doc.varietalIds;
  const seen = new Set<string>();
  for (const cell of cells) {
    if (!inGrid(doc, cell.r, cell.v)) return { ok: false, reason: "A selected vine is off the map." };
    const key = cellKey(cell.r, cell.v);
    if (seen.has(key)) return { ok: false, reason: "The same vine is selected twice." };
    seen.add(key);
  }
  const chosen = targetId === "" ? cells : cells.filter((cell) => isFieldSpace(doc, cell.r, cell.v));
  if (chosen.length === 0) return { ok: false, reason: "Select vines before grouping them." };
  for (const cell of chosen) {
    ids[cellIndex(doc.vinesPerRow, cell.r, cell.v)] = targetId;
  }
  return { ok: true, doc };
}

function inGrid(doc: FieldDoc, row: number, vine: number): boolean {
  return Number.isInteger(row) && Number.isInteger(vine) && row >= 1 && vine >= 1 && row <= doc.rows && vine <= doc.vinesPerRow;
}

function isState(value: unknown): value is CellState {
  return typeof value === "string" && (CELL_STATES as readonly string[]).includes(value);
}

function isMapColor(color: string): boolean {
  return (MAP_COLORS as readonly string[]).includes(color);
}

function nameTaken(valves: Valve[], name: string, exceptId: string): boolean {
  const key = name.trim().toLowerCase();
  return valves.some((valve) => !valve.deletedAt && valve.id !== exceptId && valve.name.trim().toLowerCase() === key);
}

function validSettings(row: ValveSettings): string | null {
  if (!row || !Number.isFinite(row.emitters) || row.emitters <= 0 || row.emitters > 100) {
    return "Emitters per vine must be above 0 and at most 100.";
  }
  if (!Number.isFinite(row.gph) || row.gph <= 0 || row.gph > 1000) {
    return "Emitter flow must be above 0 and at most 1000 gal/hr.";
  }
  if (!isDateOnly(row.from)) return "Settings need a real start date.";
  return null;
}

function validRun(doc: FieldDoc, run: WaterRun): string | null {
  if (!run?.id) return "That run is missing an id.";
  if (!isDateOnly(run.date)) return "Pick a real date.";
  if (!isTimeHM(run.time)) return "Pick a real time.";
  if (!Number.isInteger(run.minutes) || run.minutes < 1 || run.minutes > 1440) {
    return "Minutes must be a whole number from 1 to 1440.";
  }
  if (run.status !== "ran" && run.status !== "skipped") return "A run is either ran or skipped.";
  if ((run.note ?? "").length > 200) return "Keep the note under 200 characters.";
  const valve = doc.valves.find((item) => item.id === run.valveId);
  if (!valve) return "Water needs a valve.";
  const existing = doc.runs.some((item) => item.id === run.id);
  if (!existing && valve.deletedAt) return "That valve was removed. Past runs stay, but new ones do not.";
  return null;
}

function cleanRun(run: WaterRun): WaterRun {
  const planSeason = readPlanSeason(run.planSeason);
  const flow = cleanRunFlow(run.flow);
  return {
    id: run.id,
    valveId: run.valveId,
    date: run.date,
    time: run.time,
    minutes: run.minutes,
    status: run.status === "skipped" ? "skipped" : "ran",
    note: run.note.trim(),
    ...(run.source?.trim() ? { source: run.source.trim().slice(0, 80) } : {}),
    ...(planSeason != null ? { planSeason } : {}),
    ...(flow ? { flow } : {}),
  };
}

/** Keep a split already logged. A new run stores today's map, so a later delete cannot change it. */
function withRunFlow(doc: FieldDoc, run: WaterRun, existing: WaterRun | undefined): WaterRun {
  const kept = cleanRunFlow(existing?.flow) ?? cleanRunFlow(run.flow);
  if (kept) return { ...run, flow: kept };
  if (run.status !== "ran") return run;
  const valve = doc.valves.find((item) => item.id === run.valveId && !item.deletedAt);
  if (!valve) return run;
  return { ...run, flow: snapshotFlow(doc, valve, run.date) };
}

/** New labor, issues, and water runs take the plan season being viewed. An edit keeps the stamp it already had. */
function stampPlan<T extends { planSeason?: number }>(
  doc: FieldDoc,
  incoming: T,
  existing: { planSeason?: number } | undefined,
  isNew: boolean,
): T {
  const explicit = readPlanSeason(incoming.planSeason);
  if (explicit != null) return { ...incoming, planSeason: explicit };
  const kept = readPlanSeason(existing?.planSeason);
  if (kept != null) return { ...incoming, planSeason: kept };
  if (isNew) {
    const viewed = readPlanSeason(doc.seasonView);
    if (viewed != null) return { ...incoming, planSeason: viewed };
  }
  if (incoming.planSeason !== undefined) {
    const copy = { ...incoming };
    delete copy.planSeason;
    return copy;
  }
  return incoming;
}

function validSchedule(doc: FieldDoc, schedule: Schedule): string | null {
  if (!schedule?.id) return "That schedule is missing an id.";
  if (!Number.isInteger(schedule.monthFrom) || schedule.monthFrom < 1 || schedule.monthFrom > 12) {
    return "The first month must be 1 to 12.";
  }
  if (!Number.isInteger(schedule.monthTo) || schedule.monthTo < 1 || schedule.monthTo > 12) {
    return "The last month must be 1 to 12.";
  }
  if (schedule.mode !== "weekdays" && schedule.mode !== "every") return "Pick weekdays or every N days.";
  if (schedule.mode === "weekdays") {
    if (!Array.isArray(schedule.weekdays) || schedule.weekdays.length === 0) return "Pick at least one day.";
    if (schedule.weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) return "A weekday is out of range.";
  } else if (!Number.isInteger(schedule.everyN) || schedule.everyN < 1 || schedule.everyN > 60) {
    return "Every N days must be a whole number from 1 to 60.";
  } else if (!isDateOnly(schedule.anchor)) return "Every-N schedules need an anchor date.";
  if (!isTimeHM(schedule.startTime)) return "Pick a real start time.";
  if (!Number.isInteger(schedule.minutes) || schedule.minutes < 1 || schedule.minutes > 1440) {
    return "Minutes must be a whole number from 1 to 1440.";
  }
  if ((schedule.reason ?? "").length > 200) return "Keep the reason under 200 characters.";
  if (typeof schedule.active !== "boolean") return "A schedule is either on or off.";
  const valve = doc.valves.find((item) => item.id === schedule.valveId);
  if (!valve) return "That schedule needs a valve.";
  const existing = doc.schedules.some((item) => item.id === schedule.id);
  if (!existing && valve.deletedAt) return "That valve was removed.";
  return null;
}

function cleanSchedule(schedule: Schedule): Schedule {
  const weekdays = [...new Set(schedule.weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort((a, b) => a - b);
  return {
    id: schedule.id,
    valveId: schedule.valveId,
    monthFrom: schedule.monthFrom,
    monthTo: schedule.monthTo,
    mode: schedule.mode,
    weekdays,
    everyN: schedule.mode === "every" ? schedule.everyN : 1,
    anchor: schedule.mode === "every" ? schedule.anchor : schedule.anchor || "1970-01-01",
    startTime: schedule.startTime,
    minutes: schedule.minutes,
    active: schedule.active,
    reason: schedule.reason.trim(),
  };
}

function validMaint(doc: FieldDoc, entry: MaintEntry): string | null {
  if (!entry?.id) return "That note is missing an id.";
  if (!isDateOnly(entry.date)) return "Pick a real date.";
  if (entry.kind !== "emitter" && entry.kind !== "line") return "Maintenance is an emitter or a line.";
  if ((entry.note ?? "").trim().length === 0 || entry.note.length > 200) return "Write a note, under 200 characters.";
  const valve = doc.valves.find((item) => item.id === entry.valveId);
  if (!valve) return "Maintenance needs a valve.";
  if (valve.deletedAt) return "That valve was removed.";
  return null;
}

const KC_KEYS = ["dormant", "bud", "shoot", "bloom", "veraison", "ripening", "post"] as const;

function validPrefs(prefs: WaterPrefs): string | null {
  if (!prefs) return "Water settings are missing.";
  if (!Number.isFinite(prefs.efficiency) || prefs.efficiency < 0.05 || prefs.efficiency > 1) {
    return "Efficiency must be from 0.05 to 1.";
  }
  if (!Number.isFinite(prefs.rainIn) || prefs.rainIn < 0 || prefs.rainIn > 5) {
    return "Rain threshold must be from 0 to 5 inches.";
  }
  if (prefs.canopyPct != null && (!Number.isFinite(prefs.canopyPct) || prefs.canopyPct < 0 || prefs.canopyPct > 100)) {
    return "Canopy shade must be from 0 to 100 percent.";
  }
  for (const key of KC_KEYS) {
    const value = prefs.kc?.[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1.5) {
      return "Crop coefficients must be from 0 to 1.5.";
    }
  }
  return null;
}

function unique(keys: string[]): string[] {
  return [...new Set(keys)].sort();
}

/** Cells another phone changed that this phone did not touch. */
export function foreignCells(remote: readonly string[], localTouched: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const cell of remote) {
    if (localTouched.has(cell) || seen.has(cell)) continue;
    seen.add(cell);
    out.push(cell);
  }
  return out;
}

export function shouldPause(
  remote: { cells: readonly string[]; structural: boolean },
  local: { cells: readonly string[]; structural: boolean; pending: boolean },
): boolean {
  if (!local.pending) return false;
  if (remote.structural || local.structural) return remote.structural || remote.cells.length > 0;
  return foreignCells(remote.cells, new Set(local.cells)).length > 0;
}

export function queueTouchKeys(fieldId: string, cells: readonly string[]): string[] {
  return cells.map((cell) => `${fieldId}|${cell}`);
}

/** Replay queued scout edits onto a stored field. A later upsert wins, including a cleared resolvedAt.
 *  A clear already stored on `saved` (the phone's field) is put back when no later queued write resolves it.
 *  That is what kept a reopened issue from disappearing on reload: the saved row was open, then an older
 *  resolve still in the queue was folded on top and the clear never won.
 */
export function foldScoutOps(doc: FieldDoc, ops: readonly Op[], saved?: FieldDoc): FieldDoc {
  const prior = saved ?? doc;
  let next = doc;
  const last = new Map<string, "delete" | "clear" | "resolve">();
  for (const op of ops) {
    if (op.fieldId !== doc.id) continue;
    if (op.type === "scout.delete") {
      last.set(op.logId, "delete");
      const result = applyOp(next, op);
      if (result.ok) next = result.doc;
      continue;
    }
    if (op.type !== "scout.upsert") continue;
    const clear = op.log.resolvedAt == null || op.log.resolvedAt === "";
    last.set(op.log.id, clear ? "clear" : "resolve");
    const result = applyOp(next, op);
    if (result.ok) next = result.doc;
  }
  const savedClear = new Map(
    (prior.scouts ?? []).filter((row) => !row.resolvedAt).map((row) => [row.id, row]),
  );
  let changed = false;
  const scouts = next.scouts.map((row) => {
    const mark = last.get(row.id);
    if (mark === "clear" && row.resolvedAt) {
      changed = true;
      const kept = savedClear.get(row.id);
      return kept
        ? { ...row, resolvedAt: null, resolvedNote: kept.resolvedNote ?? null, note: kept.note, title: kept.title ?? row.title }
        : { ...row, resolvedAt: null, resolvedNote: null };
    }
    if ((mark == null || mark === "clear") && savedClear.has(row.id) && row.resolvedAt) {
      changed = true;
      const kept = savedClear.get(row.id)!;
      return { ...kept, resolvedAt: null, resolvedNote: kept.resolvedNote ?? null };
    }
    return row;
  });
  for (const [id, mark] of last) {
    if (mark !== "clear" || scouts.some((row) => row.id === id)) continue;
    const kept = savedClear.get(id) ?? prior.scouts.find((row) => row.id === id);
    if (!kept) continue;
    scouts.push({ ...kept, resolvedAt: null, resolvedNote: null });
    changed = true;
  }
  for (const [id, kept] of savedClear) {
    if (last.get(id) === "delete" || last.get(id) === "resolve") continue;
    if (scouts.some((row) => row.id === id)) continue;
    scouts.push({ ...kept, resolvedAt: null, resolvedNote: kept.resolvedNote ?? null });
    changed = true;
  }
  return changed ? { ...next, scouts } : next;
}

/** A clear we just saved wins over a server copy that still has the old resolvedAt. */
export function keepClearedScouts(remote: FieldDoc, local: FieldDoc | undefined, clearedIds: ReadonlySet<string>): FieldDoc {
  if (!local || clearedIds.size === 0) return remote;
  const mine = new Map(local.scouts.map((row) => [row.id, row]));
  let changed = false;
  const scouts = remote.scouts.map((row) => {
    if (!clearedIds.has(row.id)) return row;
    const kept = mine.get(row.id);
    if (!kept || kept.resolvedAt) return row;
    changed = true;
    return kept;
  });
  for (const id of clearedIds) {
    if (scouts.some((row) => row.id === id)) continue;
    const kept = mine.get(id);
    if (!kept || kept.resolvedAt) continue;
    scouts.push(kept);
    changed = true;
  }
  return changed ? { ...remote, scouts } : remote;
}

export function replay(
  base: FieldDoc | null,
  ops: readonly Op[],
): { doc: FieldDoc | null; failed: { op: Op; reason: string } | null } {
  let doc = base ? structuredClone(base) : null;
  for (const op of ops) {
    const result = applyOp(doc, op);
    if (!result.ok) return { doc, failed: { op, reason: result.reason } };
    doc = result.doc;
    doc.version = base ? base.version : 0;
  }
  return { doc, failed: null };
}

/** Display-only. Continues past any op that applyOp rejects, applying the ones after it.
 *  Original replay (stop-at-first-failure) is unchanged and still used for the push batch. */
export function replayForDisplay(
  base: FieldDoc | null,
  ops: readonly Op[],
): { doc: FieldDoc | null; failed: { op: Op; reason: string }[] } {
  let doc = base ? structuredClone(base) : null;
  const failed: { op: Op; reason: string }[] = [];
  for (const op of ops) {
    const result = applyOp(doc, op);
    if (!result.ok) {
      failed.push({ op, reason: result.reason });
      continue;
    }
    doc = result.doc;
    doc.version = base ? base.version : 0;
  }
  return { doc, failed };
}

export const BATCH_MAX = 50;

/** Keep a cell only when this phone's mark is at least as new as the one already stored. */
export function applyPaintNewest(
  doc: FieldDoc,
  op: Extract<Op, { type: "paint" }>,
  revs: ReadonlyMap<string, string>,
): { doc: FieldDoc; skipped: string[]; kept: PaintCell[] } {
  const at = op.at && !Number.isNaN(Date.parse(op.at)) ? Date.parse(op.at) : Date.now();
  const next = structuredClone(doc);
  const skipped: string[] = [];
  const kept: PaintCell[] = [];
  for (const cell of expandPaintCells(op)) {
    const key = cellKey(cell.r, cell.v);
    const prev = revs.get(key);
    const prevMs = prev ? Date.parse(prev) : Number.NaN;
    if (Number.isFinite(prevMs) && prevMs > at) {
      skipped.push(key);
      continue;
    }
    if (!inGrid(next, cell.r, cell.v) || !isState(cell.state)) {
      skipped.push(key);
      continue;
    }
    next.states[cellIndex(next.vinesPerRow, cell.r, cell.v)] = cell.state;
    kept.push(cell);
  }
  const season = typeof op.season === "number" ? op.season : (typeof next.seasonView === "number" ? next.seasonView : null);
  stampPlanted(next, kept, season);
  return { doc: next, skipped, kept };
}

export function nextBackoffMs(attempt: number): number {
  const steps = [2000, 5000, 15000, 60000];
  const index = Math.min(Math.max(0, attempt), steps.length - 1);
  return steps[index];
}
