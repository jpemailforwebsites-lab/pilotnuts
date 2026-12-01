import { blankField, fullEdge } from "./doc.ts";
import { cellIndex, inField, tallyField } from "./math.ts";
import { freshVarietal } from "./season.ts";
import { CAT_COLORS, type CellState, type FieldDoc, type LaborCategory, type LaborEntry, type Schedule, type ScoutLog } from "./types.ts";
import { addDays, scheduleOn, weekdayUTC } from "./water.ts";

export const FIELD_N_ID = "field-n-sample";
export const FIELD_S_ID = "field-s-sample";
export const VALVE_TOP = "valve-n-top";
export const VALVE_MID = "valve-n-mid";
export const VALVE_BOTTOM = "valve-n-bottom";
export const VAR_CAB = "var-n-cab";
export const VAR_MERLOT = "var-n-merlot";
export const VAR_SYRAH = "var-n-syrah";

const LIVE_N = 1032;
const DEAD_N = 436;
const YOUNG_N = 192;
const EMPTY_N = 1095;
const INSIDE_N = LIVE_N + DEAD_N + YOUNG_N + EMPTY_N;
const SOUTH_VALVE = "valve-s-east";
const SOUTH_VAR = "var-s-grenache";

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: T[], rnd: () => number): T[] {
  const next = [...list];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    const swap = next[i];
    next[i] = next[j];
    next[j] = swap;
  }
  return next;
}

function edgesForNorth() {
  const ends: number[] = [];
  for (let row = 1; row <= 46; row += 1) {
    let end = 73;
    if (row <= 4) end = 42;
    else if (row <= 8) end = 50;
    else if (row <= 12) end = 58;
    else if (row <= 16) end = 66;
    else if (row <= 20) end = 71;
    ends.push(end);
  }
  let inside = ends.reduce((sum, end) => sum + end, 0);
  let cursor = 45;
  while (inside > INSIDE_N) {
    if (ends[cursor] > 24) {
      ends[cursor] -= 1;
      inside -= 1;
    }
    cursor = cursor === 0 ? 45 : cursor - 1;
  }
  while (inside < INSIDE_N) {
    let best = 0;
    for (let i = 1; i < ends.length; i += 1) if (ends[i] < ends[best]) best = i;
    if (ends[best] >= 73) break;
    ends[best] += 1;
    inside += 1;
  }
  return ends.map((end) => ({ start: 1, end, startLocked: false, endLocked: false }));
}

function scout(partial: Partial<ScoutLog> & Pick<ScoutLog, "id" | "kind" | "date" | "note">): ScoutLog {
  return {
    scope: "field",
    varietalId: "",
    valveId: "",
    cells: [],
    photos: [],
    pest: "",
    pestOther: "",
    severityMode: "",
    incidencePct: null,
    severityPct: null,
    scale: null,
    replant: "",
    ...partial,
  };
}

function summerSchedule(id: string, valveId: string, time: string, anchor: string): Schedule {
  return {
    id,
    valveId,
    monthFrom: 3,
    monthTo: 10,
    mode: "weekdays",
    weekdays: [2, 4, 6],
    everyN: 1,
    anchor,
    startTime: time,
    minutes: 45,
    active: true,
    reason: "",
  };
}

function winterSchedule(id: string, valveId: string, time: string, anchor: string): Schedule {
  return {
    id,
    valveId,
    monthFrom: 11,
    monthTo: 2,
    mode: "weekdays",
    weekdays: [1],
    everyN: 1,
    anchor,
    startTime: time,
    minutes: 30,
    active: false,
    reason: "",
  };
}

function buildRuns(valveId: string, time: string, today: string, sched: Schedule) {
  const year = today.slice(0, 4);
  const start = `${year}-03-01`;
  const end = addDays(today, -1);
  const dates: string[] = [];
  if (start <= end) {
    let cursor = start;
    while (cursor <= end) {
      if (scheduleOn(sched, cursor)) dates.push(cursor);
      cursor = addDays(cursor, 1);
    }
  }
  const skip = new Set<string>();
  const forced = `${year}-09-24`;
  if (dates.includes(forced)) skip.add(forced);
  const open = dates.filter((date) => !skip.has(date));
  const extra = Math.max(0, open.length - 79);
  for (let i = 0; i < extra; i += 1) skip.add(open[i]);
  return dates.map((date) => ({
    id: `run-${valveId}-${date}`,
    valveId,
    date,
    time,
    minutes: 45,
    status: skip.has(date) ? "skipped" as const : "ran" as const,
    note: "",
  }));
}

const TASKS: Record<LaborCategory, string[]> = {
  field: ["Mow rows", "Post repair", "Road grade"],
  canopy: ["Shoot thin", "Tuck shoots", "Leaf pulling"],
  irrigation: ["Flush lines", "Filter clean", "Drip repair"],
  fertilizer: ["Shop"],
  pest: ["Trap check", "Scout pests"],
  plant: ["Stake vines", "Replant"],
  harvest: ["Pick", "Bins"],
  misc: ["Shop", "Fuel"],
};

function bulkLabor(today: string, valves: string[], varietals: { id: string; key: string }[]): LaborEntry[] {
  const year = today.slice(0, 4);
  const catLeft: Record<LaborCategory, number> = {
    field: 12,
    canopy: 58.5,
    irrigation: 29.5,
    fertilizer: 0,
    pest: 6,
    plant: 6.5,
    harvest: 24,
    misc: 6,
  };
  const tgtLeft: Record<string, number> = { field: 49.5, cab: 36.5, merlot: 34, syrah: 22.5 };
  const rows: LaborEntry[] = [];
  let date = `${year}-01-06`;
  const stop = `${year}-09-27`;
  let n = 0;
  const sizes = [2, 1.5, 2.5, 1.5, 2, 1, 3, 2];
  while (Object.values(catLeft).some((value) => value > 0) && Object.values(tgtLeft).some((value) => value > 0) && n < 120) {
    const cat = (Object.keys(catLeft) as LaborCategory[]).sort((a, b) => catLeft[b] - catLeft[a])[0];
    const target = Object.keys(tgtLeft).sort((a, b) => tgtLeft[b] - tgtLeft[a])[0];
    if (catLeft[cat] <= 0 || tgtLeft[target] <= 0) break;
    let hours = sizes[n % sizes.length];
    if (hours > catLeft[cat]) hours = catLeft[cat];
    if (hours > tgtLeft[target]) hours = tgtLeft[target];
    hours = Math.round(hours * 2) / 2;
    if (hours < 0.5) hours = 0.5;
    catLeft[cat] = Math.round((catLeft[cat] - hours) * 2) / 2;
    tgtLeft[target] = Math.round((tgtLeft[target] - hours) * 2) / 2;
    const varietalId = target === "field" ? "" : varietals.find((item) => item.key === target)?.id ?? "";
    const valveId = cat === "irrigation" ? valves[n % valves.length] : "";
    if (date > stop || date > today) date = `${year}-01-06`;
    while (weekdayUTC(date) === 0) date = addDays(date, 1);
    rows.push({
      id: `lab-n-${n}`,
      date,
      task: TASKS[cat][n % TASKS[cat].length],
      crew: 1,
      workers: "",
      hours,
      category: cat,
      varietalId,
      valveId,
      note: "",
    });
    date = addDays(date, n % 4 === 0 ? 2 : 3);
    n += 1;
  }
  return rows;
}

function paintSouth(doc: FieldDoc, year: string) {
  const rnd = mulberry32(3040);
  const cells: number[] = [];
  for (let r = 1; r <= doc.rows; r += 1) {
    const edge = doc.edges[r - 1];
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      if (!edge || !inField(edge, v)) continue;
      cells.push(cellIndex(doc.vinesPerRow, r, v));
    }
  }
  const order = shuffle(cells, rnd);
  const liveN = 840;
  const deadN = 72;
  const youngN = 96;
  order.forEach((index, i) => {
    const state: CellState = i < liveN ? "live" : i < liveN + deadN ? "dead" : i < liveN + deadN + youngN ? "baby" : "vacant";
    doc.states[index] = state;
    const row = Math.floor(index / doc.vinesPerRow) + 1;
    const vine = (index % doc.vinesPerRow) + 1;
    if (vine <= 22) doc.valveIds[index] = SOUTH_VALVE;
    if (row <= 18) doc.varietalIds[index] = SOUTH_VAR;
  });
  doc.valves = [{
    id: SOUTH_VALVE,
    name: "East",
    color: CAT_COLORS[0],
    notes: "",
    deletedAt: null,
    settings: [{ emitters: 2, gph: 1, from: `${year}-01-01` }],
  }];
  doc.varietals = [freshVarietal({ id: SOUTH_VAR, name: "Grenache", color: CAT_COLORS[4], berry: "red" })];
}

export function buildDemoFields(today: string, now = `${today}T16:00:00.000Z`): FieldDoc[] {
  const year = today.slice(0, 4);
  const doc = blankField({
    id: FIELD_N_ID,
    name: "Field N",
    rows: 46,
    vinesPerRow: 73,
    vineFt: 5,
    rowFt: 6,
    headlandFt: 12,
    lat: 31.66,
    lon: -110.58,
    elevationFt: 4950,
    weatherZip: "85637",
    timezone: "America/Phoenix",
    property: "",
    weatherPoint: { kind: "azmet", id: "az47" },
    now,
  });
  doc.edges = edgesForNorth();
  const rnd = mulberry32(1660);
  const inside: number[] = [];
  for (let r = 1; r <= doc.rows; r += 1) {
    const edge = doc.edges[r - 1];
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      if (!edge || !inField(edge, v)) continue;
      inside.push(cellIndex(doc.vinesPerRow, r, v));
    }
  }
  const emptyPick = new Set(shuffle(inside, rnd).slice(0, EMPTY_N));
  const planted = inside.filter((index) => !emptyPick.has(index));
  const top = planted.slice(0, 395);
  const rest = planted.slice(395);
  const restStates: CellState[] = [
    ...Array(LIVE_N - 245).fill("live" as const),
    ...Array(DEAD_N - 108).fill("dead" as const),
    ...Array(YOUNG_N - 42).fill("baby" as const),
  ];
  const topStates: CellState[] = [
    ...Array(245).fill("live" as const),
    ...Array(108).fill("dead" as const),
    ...Array(42).fill("baby" as const),
  ];
  shuffle(topStates, rnd).forEach((state, index) => {
    doc.states[top[index]] = state;
  });
  shuffle(restStates, rnd).forEach((state, index) => {
    doc.states[rest[index]] = state;
  });
  let bumped = 0;
  for (let index = 0; index < doc.states.length && bumped < 2; index += 1) {
    const row = Math.floor(index / doc.vinesPerRow) + 1;
    const vine = (index % doc.vinesPerRow) + 1;
    const edge = doc.edges[row - 1];
    if (!edge || !inField(edge, vine) || doc.states[index] !== "vacant") continue;
    doc.states[index] = bumped === 0 ? "live" : "dead";
    bumped += 1;
  }
  paintRowBands(doc, [
    { id: VALVE_TOP, lastRow: 15 },
    { id: VALVE_MID, lastRow: 30 },
    { id: VALVE_BOTTOM, lastRow: 46 },
  ], [
    { id: VAR_CAB, lastRow: 18 },
    { id: VAR_MERLOT, lastRow: 32 },
    { id: VAR_SYRAH, lastRow: 46 },
  ]);
  const opened = `${year}-01-01`;
  const valve = (id: string, name: string, color: string) => ({
    id,
    name,
    color,
    notes: "",
    deletedAt: null,
    settings: [{ emitters: 2, gph: 1, from: opened }],
  });
  doc.valves = [
    valve(VALVE_TOP, "Top", CAT_COLORS[2]),
    valve(VALVE_MID, "Mid", CAT_COLORS[1]),
    valve(VALVE_BOTTOM, "Bottom", CAT_COLORS[0]),
  ];
  const varietal = (id: string, name: string, color: string, yearPlanted: number, from: string, to: string, rootstock: string, clone: string, brixLo: number, brixHi: number) => {
    const row = freshVarietal({ id, name, color, berry: "red" });
    row.rootstock = rootstock;
    row.clone = clone;
    row.yearPlanted = yearPlanted;
    row.trellis = "VSP";
    row.harvestFrom = from;
    row.harvestTo = to;
    row.targets = { ...row.targets, brixLo, brixHi };
    row.kc = { ripening: 0.65 };
    return row;
  };
  doc.varietals = [
    varietal(VAR_CAB, "Cab", CAT_COLORS[0], 2016, "09-12", "10-22", "1103P", "337", 23, 25),
    varietal(VAR_MERLOT, "Merlot B", CAT_COLORS[2], 2017, "09-15", "10-20", "1103P", "181", 23, 25),
    varietal(VAR_SYRAH, "Syrah", CAT_COLORS[1], 2018, "09-20", "10-25", "110R", "470", 22, 24),
  ];
  const times = ["06:00", "06:45", "07:30"];
  doc.schedules = doc.valves.flatMap((item, index) => [
    summerSchedule(`sch-${item.id}-s`, item.id, times[index], opened),
    winterSchedule(`sch-${item.id}-w`, item.id, times[index], opened),
  ]);
  doc.runs = doc.valves.flatMap((item, index) => buildRuns(item.id, times[index], today, doc.schedules[index * 2]));
  const brixFor = (id: string, end: number, step: number) => {
    const dates = ["08-06", "08-13", "08-20", "08-27", "09-03", "09-10", "09-17", "09-24", "10-01"];
    const start = end - (dates.length - 1) * step;
    return dates.map((md, index) => {
      const date = `${year}-${md}`;
      const tenths = Math.round((start + index * step) * 10);
      const pinned = id === VAR_CAB && md === "10-01" ? { brixTenths: 234, ph: 3.42, ta: 6.1 }
        : id === VAR_CAB && md === "09-24" ? { brixTenths: 230, ph: 3.4, ta: 6.4 }
        : id === VAR_CAB && md === "09-17" ? { brixTenths: 228, ph: 3.36, ta: 6.7 }
        : id === VAR_MERLOT && md === "10-01" ? { brixTenths: 236, ph: 3.45, ta: 5.8 }
        : id === VAR_MERLOT && md === "09-24" ? { brixTenths: 232, ph: 3.42, ta: 6.1 }
        : id === VAR_MERLOT && md === "09-17" ? { brixTenths: 229, ph: 3.38, ta: 6.4 }
        : id === VAR_SYRAH && md === "10-01" ? { brixTenths: 212, ph: 3.38, ta: 6.6 }
        : id === VAR_SYRAH && md === "09-24" ? { brixTenths: 208, ph: 3.35, ta: 6.9 }
        : id === VAR_SYRAH && md === "09-17" ? { brixTenths: 204, ph: 3.32, ta: 7.2 }
        : null;
      return {
        id: `bx-${id}-${md}`,
        date: date > today ? today : date,
        varietalId: id,
        brixTenths: pinned?.brixTenths ?? tenths,
        ph: pinned?.ph ?? Math.round((3.2 + index * 0.025) * 100) / 100,
        ta: pinned?.ta ?? Math.round((7.4 - index * 0.16) * 10) / 10,
        berries: null,
        method: "",
      };
    });
  };
  doc.ripeness = [...brixFor(VAR_CAB, 23.4, 0.75), ...brixFor(VAR_MERLOT, 23.6, 0.8), ...brixFor(VAR_SYRAH, 21.2, 0.55)];
  const stage = (id: string, kind: "budbreak" | "bloom" | "veraison" | "harvest", date: string) => ({
    id: `ph-${id}-${kind}`,
    varietalId: id,
    kind,
    date,
    note: "",
  });
  doc.phenology = [
    stage(VAR_CAB, "budbreak", `${year}-03-18`),
    stage(VAR_CAB, "bloom", `${year}-05-02`),
    stage(VAR_CAB, "veraison", `${year}-07-21`),
    stage(VAR_CAB, "harvest", `${year}-09-14`),
    stage(VAR_MERLOT, "budbreak", `${year}-03-22`),
    stage(VAR_MERLOT, "bloom", `${year}-05-06`),
    stage(VAR_MERLOT, "veraison", `${year}-07-24`),
    stage(VAR_MERLOT, "harvest", `${year}-09-18`),
    stage(VAR_SYRAH, "budbreak", `${year}-03-25`),
    stage(VAR_SYRAH, "bloom", `${year}-05-09`),
    stage(VAR_SYRAH, "veraison", `${year}-07-28`),
    stage(VAR_SYRAH, "harvest", `${year}-09-22`),
  ];
  const pick = (id: string, date: string, tons: number, vines: number) => ({
    id: `hv-${id}-${date}`,
    date,
    varietalId: id,
    tons,
    plantedAcres: 0.73,
    plantedVines: vines,
  });
  doc.harvests = [
    pick(VAR_CAB, `${year}-09-28`, 0.61, 641),
    pick(VAR_CAB, `${year}-09-14`, 0.38, 641),
    pick(VAR_CAB, `${Number(year) - 1}-09-20`, 0.84, 641),
    pick(VAR_MERLOT, `${Number(year) - 1}-09-22`, 0.72, 598),
    pick(VAR_SYRAH, `${Number(year) - 1}-09-26`, 0.55, 421),
  ];
  const late = (iso: string) => (iso > today ? today : iso);
  doc.scouts = [
    scout({ id: "iss-n-1", kind: "replant", date: late(`${year}-10-02`), note: "row 2 ends", replant: "needed" }),
    scout({ id: "iss-n-2", kind: "disease", date: late(`${year}-09-22`), note: "Powdery mildew, east end", pest: "powdery", severityMode: "scale", scale: 2 }),
    scout({ id: "iss-n-3", kind: "watch", date: late(`${year}-09-08`), note: "Leafhopper, mid rows", pest: "leafhopper", scope: "valve", valveId: VALVE_MID }),
    scout({ id: "iss-n-4", kind: "frost", date: `${year}-03-04`, note: "Light frost, north edge" }),
    scout({ id: "iss-n-5", kind: "watch", date: `${year}-04-12`, note: "Irrigation leak", pestOther: "water", scope: "valve", valveId: VALVE_TOP }),
    scout({ id: "iss-n-6", kind: "disease", date: `${year}-05-18`, note: "Mites on Syrah", pest: "mites", severityMode: "scale", scale: 1, scope: "varietal", varietalId: VAR_SYRAH }),
    scout({ id: "iss-n-7", kind: "event", date: `${year}-06-02`, note: "Crew training" }),
    scout({ id: "iss-n-8", kind: "replant", date: `${year}-06-20`, note: "west end", replant: "done" }),
    scout({ id: "iss-n-9", kind: "watch", date: `${year}-07-09`, note: "Birds on Cab", pest: "birds", scope: "varietal", varietalId: VAR_CAB }),
    scout({ id: "iss-n-10", kind: "disease", date: `${year}-07-28`, note: "Botrytis, low fruit", pest: "botrytis", severityMode: "scale", scale: 1 }),
    scout({ id: "iss-n-11", kind: "watch", date: `${year}-08-14`, note: "Deer at the fence", pest: "deer" }),
    scout({ id: "iss-n-12", kind: "event", date: `${year}-08-30`, note: "Netting started" }),
    scout({ id: "iss-n-13", kind: "frost", date: `${year}-02-11`, note: "Hard frost watch" }),
  ];
  doc.sprays = [{
    id: "iss-n-spray",
    date: late(`${year}-10-01`),
    time: "06:00",
    product: "Sulfur",
    target: "",
    phiDays: 0,
    reiHours: 0,
    varietalId: "",
    note: "whole field",
  }];
  const featured: LaborEntry[] = [
    { id: "lab-n-cab-leaf", date: late(`${year}-09-29`), task: "Leaf pulling", crew: 1, workers: "", hours: 2, category: "canopy", varietalId: VAR_CAB, valveId: "", note: "" },
    { id: "lab-n-drip", date: late(`${year}-10-01`), task: "Drip repair", crew: 1, workers: "", hours: 1.5, category: "irrigation", varietalId: "", valveId: VALVE_TOP, note: "" },
    { id: "lab-n-net", date: late(`${year}-10-02`), task: "Bird netting", crew: 1, workers: "", hours: 2, category: "canopy", varietalId: VAR_MERLOT, valveId: "", note: "" },
  ];
  doc.labor = [...bulkLabor(today, [VALVE_TOP, VALVE_MID, VALVE_BOTTOM], [
    { id: VAR_CAB, key: "cab" },
    { id: VAR_MERLOT, key: "merlot" },
    { id: VAR_SYRAH, key: "syrah" },
  ]), ...featured];

  const south = blankField({
    id: FIELD_S_ID,
    name: "South",
    rows: 30,
    vinesPerRow: 40,
    vineFt: 5,
    rowFt: 6,
    headlandFt: 12,
    lat: 31.65,
    lon: -110.57,
    elevationFt: 4900,
    weatherZip: "85637",
    timezone: "America/Phoenix",
    weatherPoint: { kind: "grid" },
    now,
  });
  south.edges = Array.from({ length: 30 }, () => fullEdge(40));
  paintSouth(south, year);
  return [doc, south];
}

function bandId(row: number, bands: { id: string; lastRow: number }[]): string {
  for (const band of bands) if (row <= band.lastRow) return band.id;
  return bands[bands.length - 1]?.id ?? "";
}

/** Whole-row blocks. Every in-field cell is assigned, empty spots included. */
function paintRowBands(doc: FieldDoc, valves: { id: string; lastRow: number }[], varietals: { id: string; lastRow: number }[]) {
  for (let r = 1; r <= doc.rows; r += 1) {
    const edge = doc.edges[r - 1];
    if (!edge) continue;
    const valveId = bandId(r, valves);
    const varietalId = bandId(r, varietals);
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      if (!inField(edge, v)) continue;
      const index = cellIndex(doc.vinesPerRow, r, v);
      doc.valveIds[index] = valveId;
      doc.varietalIds[index] = varietalId;
    }
  }
}

function rowChanges(doc: FieldDoc, kind: "valve" | "varietal"): number | null {
  const ids = kind === "valve" ? doc.valveIds : doc.varietalIds;
  let changes = 0;
  let prev = "";
  for (let r = 1; r <= doc.rows; r += 1) {
    const edge = doc.edges[r - 1];
    let rowId = "";
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      if (!edge || !inField(edge, v)) continue;
      const id = ids[cellIndex(doc.vinesPerRow, r, v)] ?? "";
      if (!id) return null;
      if (!rowId) rowId = id;
      else if (id !== rowId) return null;
    }
    if (!rowId) continue;
    if (prev && rowId !== prev) changes += 1;
    prev = rowId;
  }
  return changes;
}

/** True when the sample areas are clean blocks, not scattered planted vines. */
export function sampleAreasAreBlocked(doc: FieldDoc): boolean {
  if (doc.id === FIELD_N_ID) return rowChanges(doc, "valve") === 2 && rowChanges(doc, "varietal") === 2;
  if (doc.id === FIELD_S_ID) {
    for (let r = 1; r <= doc.rows; r += 1) {
      const edge = doc.edges[r - 1];
      for (let v = 1; v <= doc.vinesPerRow; v += 1) {
        if (!edge || !inField(edge, v)) continue;
        const index = cellIndex(doc.vinesPerRow, r, v);
        const valve = v <= 22 ? SOUTH_VALVE : "";
        const varietal = r <= 18 ? SOUTH_VAR : "";
        if ((doc.valveIds[index] ?? "") !== valve) return false;
        if ((doc.varietalIds[index] ?? "") !== varietal) return false;
      }
    }
    return true;
  }
  return true;
}

export function demoTally(today: string) {
  return tallyField(buildDemoFields(today)[0]);
}
