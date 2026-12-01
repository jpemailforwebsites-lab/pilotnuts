import { withClimate } from "./climate.ts";
import { blankField, fullEdge } from "./doc.ts";
import { cellIndex, fieldAcres } from "./math.ts";
import { freshVarietal } from "./season.ts";
import { nutrientEffect } from "./season-plan.ts";
import { basisForProduct, sampleBottles } from "./stock.ts";
import { cleanNutrientVector, DEFAULT_DRIP, type CellState, type FieldDoc, type ScoutLog } from "./types.ts";
import { addDays } from "./water.ts";

const SAMPLE_ID = "sample-block";

function scout(partial: Partial<ScoutLog> & Pick<ScoutLog, "id" | "kind" | "date">): ScoutLog {
  return {
    scope: "field",
    varietalId: "",
    valveId: "",
    cells: [],
    note: "",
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

/** A fixed block so every phone can see the map before it has its own field. */
export function makeSample(now = "2026-03-01T12:00:00.000Z"): FieldDoc {
  const doc = blankField({
    id: SAMPLE_ID,
    name: "Sample block",
    rows: 8,
    vinesPerRow: 16,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: 33.4484,
    lon: -112.074,
    elevationFt: 1086,
    weatherZip: "85001",
    timezone: "America/Phoenix",
    property: "Sample vineyard",
    now,
  });
  doc.version = 1;
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Phoenix",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now));
  const edges = [
    { start: 3, end: 14 },
    { start: 2, end: 15 },
    { start: 2, end: 16 },
    { start: 1, end: 16 },
    { start: 1, end: 16 },
    { start: 1, end: 15 },
    { start: 2, end: 14 },
    { start: 4, end: 12 },
  ];
  doc.edges = edges.map((edge) => ({ ...fullEdge(doc.vinesPerRow), ...edge }));
  const valveId = "sample-valve";
  const varietalId = "sample-varietal";
  doc.valves = [
    {
      id: valveId,
      name: "Set 1",
      color: "#7d9a78",
      notes: "",
      deletedAt: null,
      settings: [{ emitters: DEFAULT_DRIP.emitters, gph: DEFAULT_DRIP.gph, from: "2026-01-01" }],
    },
  ];
  const varietal = freshVarietal({ id: varietalId, name: "Grenache", color: "#6e7f99", berry: "red" });
  const windowFrom = addDays(day, -20).slice(5);
  const windowTo = addDays(day, 20).slice(5);
  varietal.harvestFrom = windowFrom;
  varietal.harvestTo = windowTo;
  doc.varietals = [varietal];
  for (let r = 1; r <= doc.rows; r += 1) {
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      const edge = doc.edges[r - 1];
      const index = cellIndex(doc.vinesPerRow, r, v);
      if (v < edge.start || v > edge.end) continue;
      let state: CellState = "live";
      if ((r * 3 + v) % 17 === 0) state = "dead";
      else if ((r + v) % 11 === 0) state = "baby";
      else if (v === edge.start || v === edge.end) state = "vacant";
      doc.states[index] = state;
      if (state === "live" || state === "dead" || state === "baby") {
        doc.varietalIds[index] = varietalId;
        if (v <= 8) doc.valveIds[index] = valveId;
      }
    }
  }
  let plantedVines = 0;
  for (const state of doc.states) if (state === "live" || state === "dead" || state === "baby") plantedVines += 1;
  const acres = fieldAcres(doc);
  const tons = Math.round((8 * plantedVines / 2000) * 100) / 100;
  doc.runs = [
    {
      id: "sample-run",
      valveId,
      date: "2026-03-02",
      time: "05:30",
      minutes: 90,
      status: "ran",
      note: "Sample set",
    },
    {
      id: "sample-skip",
      valveId,
      date: day,
      time: "05:30",
      minutes: 90,
      status: "skipped",
      note: "Wind",
    },
  ];
  doc.labor = [
    {
      id: "sample-hours",
      date: "2026-03-04",
      task: "Shoot thinning",
      crew: 3,
      workers: "Ana, Luis, Mateo",
      hours: 6,
      category: "canopy",
      varietalId,
      note: "",
    },
    {
      id: "sample-hours-today",
      date: day,
      task: "Tucking",
      crew: 2,
      workers: "Ana, Luis",
      hours: 4,
      category: "canopy",
      varietalId,
      note: "",
    },
    {
      id: "sample-irrigate",
      date: day,
      task: "Set change",
      crew: 1,
      workers: "Luis",
      hours: 1.5,
      category: "irrigation",
      valveId,
      note: "",
    },
  ];
  doc.schedules = [
    {
      id: "sample-schedule",
      valveId,
      monthFrom: 3,
      monthTo: 10,
      mode: "weekdays",
      weekdays: [1, 4],
      everyN: 1,
      anchor: "2026-01-01",
      startTime: "05:30",
      minutes: 90,
      active: true,
      reason: "Sample set",
    },
  ];
  doc.phenology = [{ id: "sample-pheno", varietalId, kind: "veraison", date: addDays(day, -21), note: "" }];
  doc.ripeness = [
    {
      id: "sample-brix",
      date: addDays(day, -9),
      varietalId,
      brixTenths: 214,
      ph: 3.4,
      ta: 6.5,
      berries: 100,
      method: "Refractometer",
    },
  ];
  doc.harvests = [
    {
      id: "sample-pick",
      date: addDays(day, -5),
      varietalId,
      tons,
      plantedAcres: acres,
      plantedVines,
    },
  ];
  doc.scouts = [
    scout({
      id: "sample-watch",
      kind: "watch",
      date: addDays(day, -20),
      note: "Canopy even",
    }),
    scout({
      id: "sample-disease",
      kind: "disease",
      date: addDays(day, -10),
      note: "A few leaves on the east end",
      pest: "powdery",
      severityMode: "scale",
      scale: 2,
    }),
    scout({
      id: "sample-event",
      kind: "event",
      date: day,
      note: "Crew meeting",
    }),
    scout({
      id: "sample-replant",
      kind: "replant",
      date: day,
      note: "Row 2 ends",
      replant: "needed",
    }),
  ];
  doc.soils = [{ id: "sample-soil", date: addDays(day, -3), kind: "soil", varietalId, lab: "Valley lab", note: "" }];
  doc.fertilizers = [{ id: "sample-fert", date: addDays(day, -4), product: "Compost", lbNPerAcre: 10, varietalId, note: "" }];
  doc.maintenance = [{ id: "sample-maint", valveId, date: addDays(day, -2), kind: "emitter", note: "Replaced two" }];
  doc.sprays = [
    {
      id: "sample-spray",
      date: addDays(day, -1),
      time: "06:00",
      product: "Sulfur",
      target: "Powdery mildew",
      phiDays: 1,
      reiHours: 24,
      varietalId,
      note: "Sample spray",
      epa: "",
      rate: "5 lb/ac",
      volumeGal: 50,
      windMph: 12,
      tempF: 72,
      applicator: "Ana",
      nearby24d: false,
    },
  ];
  doc.weatherBook = {
    ...doc.weatherBook,
    frostNotes: [{ id: "sample-frost-note", date: addDays(day, -15), note: "Fans on before dawn" }],
    manuals: [{ date: addDays(day, -1), rainIn: 0.12, lowF: null, hail: false, windMph: null, note: "" }],
  };
  doc.water = { ...doc.water, rainIn: 0.25 };
  return withClimate(doc);
}

/** Preview block: one named field, stated acres, and a planted mix. Not a real vineyard. */
export function makeBlockSample(now = new Date().toISOString()): FieldDoc {
  const id = crypto.randomUUID();
  const day = now.slice(0, 10);
  const doc = blankField({
    id,
    name: "Block",
    rows: 46,
    vinesPerRow: 73,
    vineFt: 5,
    rowFt: 6,
    headlandFt: 0,
    lat: null,
    lon: null,
    weatherZip: null,
    property: "Sample data",
    now,
  });
  doc.acresOverride = 1.82;
  const valveNames = ["Valve 1", "Valve 2", "Valve 3"];
  const varietalNames = ["Cabernet", "Petite Syrah", "Carignan", "Petite Verdot"];
  doc.valves = valveNames.map((name, index) => ({
    id: `${id}-valve-${index + 1}`,
    name,
    color: ["#7d9a78", "#6a8f8a", "#8a7560"][index]!,
    notes: "Sample data",
    deletedAt: null,
    settings: [{ emitters: DEFAULT_DRIP.emitters, gph: DEFAULT_DRIP.gph, from: day }],
  }));
  doc.varietals = varietalNames.map((name, index) =>
    freshVarietal({
      id: `${id}-varietal-${index + 1}`,
      name,
      color: ["#6e7f99", "#8d6d78", "#6f8a55", "#9a8560"][index]!,
      berry: "red",
    }),
  );
  for (const varietal of doc.varietals) varietal.notes = "Sample data";
  const valveFor = (row: number) => (row <= 16 ? 0 : row <= 31 ? 1 : 2);
  const varietalFor = (row: number) => (row <= 18 ? 0 : row <= 30 ? 1 : row <= 40 ? 2 : 3);
  for (let r = 1; r <= doc.rows; r += 1) {
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      const n = (r * 47 + v * 13) % 100;
      const state: CellState = n < 5 ? "dead" : n < 12 ? "baby" : n < 20 ? "vacant" : "live";
      const index = cellIndex(doc.vinesPerRow, r, v);
      doc.states[index] = state;
      if (state === "vacant") continue;
      doc.valveIds[index] = doc.valves[valveFor(r)]!.id;
      doc.varietalIds[index] = doc.varietals[varietalFor(r)]!.id;
    }
  }
  doc.labor = [
    {
      id: `${id}-tuck`,
      date: day,
      task: "Tucking",
      crew: 2,
      workers: "Ana",
      hours: 4,
      category: "canopy",
      varietalId: doc.varietals[0]!.id,
      note: "",
    },
    {
      id: `${id}-set`,
      date: day,
      task: "Set change",
      crew: 1,
      workers: "Luis",
      hours: 1.5,
      category: "irrigation",
      valveId: doc.valves[0]!.id,
      note: "",
    },
  ];
  doc.projects = [{
    id: `${id}-nets`,
    name: "Nets",
    category: "canopy",
    targetHours: 16,
    varietalId: null,
    valveId: null,
    notes: "Sample data",
    status: "active",
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  }];
  doc.scouts = [
    scout({
      id: `${id}-issue`,
      kind: "watch",
      date: day,
      note: "Sample data",
      title: "Broken drip line",
      category: "irrigation",
      severity: "watch",
      resolvedAt: now,
    }),
  ];
  const acres = doc.acresOverride ?? 0;
  // LOG-TRACE-1. Real logged sends so Applied moves. Numbers come from existing sample data only:
  // the sample Compost at 10 lb N/ac, and the sample Kelp extract through the same send math as Apply.
  doc.fertilizers = [{
    id: `${id}-compost`,
    date: addDays(day, -4),
    product: "Compost",
    lbNPerAcre: 10,
    varietalId: "",
    note: "Sample data",
    nutrients: cleanNutrientVector({ N: 10 * acres }),
    ...(acres > 0 ? { sentAcres: acres } : {}),
  }];
  const kelp = sampleBottles(now).find((bottle) => bottle.id === "sample-bottle-kelp")!;
  const sprayGal = 50 * acres;
  const productGal = sprayGal / 200;
  const kelpEffect = nutrientEffect({
    form: "liquid",
    unit: "gal",
    amount: productGal,
    density: kelp.density,
    analysis: kelp.analysis,
    pkBasis: basisForProduct(kelp.pkBasis),
    route: "foliar",
  });
  const kelpContainers = kelp.size > 0 ? productGal / kelp.size : 0;
  doc.sprays = [{
    id: `${id}-kelp`,
    date: addDays(day, -1),
    time: "06:00",
    product: kelp.name,
    target: "Sample data",
    phiDays: 0,
    reiHours: 0,
    varietalId: "",
    note: "Sample data",
    rate: "1:200",
    volumeGal: Math.round(sprayGal * 1000) / 1000,
    applicator: "",
    nutrients: cleanNutrientVector(kelpEffect.nutrients),
    bottleId: kelp.id,
    bottleName: kelp.name,
    containers: Math.round(kelpContainers * 1000) / 1000,
    ...(acres > 0 ? { sentAcres: acres } : {}),
  }];
  return doc;
}

function mergeById<T extends { id: string; date?: string }>(current: readonly T[], incoming: readonly T[]): { rows: T[]; changed: boolean } {
  const fresh = new Map(incoming.map((item) => [item.id, item]));
  let changed = false;
  const rows = current.map((item) => {
    const next = fresh.get(item.id);
    if (!next) return item;
    let row = item;
    if (next.date && next.date !== item.date) {
      row = { ...row, date: next.date };
      changed = true;
    }
    for (const key of Object.keys(next) as (keyof T)[]) {
      if (key === "id" || key === "date") continue;
      const have = row[key];
      const want = next[key];
      const wantEmpty = want == null || want === "" || (Array.isArray(want) && want.length === 0);
      if (wantEmpty) continue;
      const empty = have == null || have === "" || (Array.isArray(have) && have.length === 0);
      const miscCategory = key === "category" && have === "misc" && want !== "misc";
      if ((empty || miscCategory) && have !== want) {
        row = { ...row, [key]: want };
        changed = true;
      }
    }
    return row;
  });
  const ids = new Set(rows.map((item) => item.id));
  for (const item of incoming) {
    if (ids.has(item.id)) continue;
    rows.push(item);
    changed = true;
  }
  return { rows, changed };
}

/** Add the dated sample rows once, without wiping a block someone already edited. */
export function fillSampleDemo(doc: FieldDoc, nowIso: string): FieldDoc {
  if (doc.id !== SAMPLE_ID) return doc;
  const fresh = makeSample(nowIso);
  let next = doc;
  let dirty = false;
  const take = <K extends "runs" | "labor" | "scouts" | "phenology" | "ripeness" | "harvests" | "soils" | "fertilizers" | "maintenance" | "sprays">(key: K) => {
    const merged = mergeById(next[key] as { id: string; date: string }[], fresh[key] as { id: string; date: string }[]);
    if (!merged.changed) return;
    next = { ...next, [key]: merged.rows };
    dirty = true;
  };
  take("runs");
  take("labor");
  take("scouts");
  take("phenology");
  take("ripeness");
  take("harvests");
  take("soils");
  take("fertilizers");
  take("maintenance");
  take("sprays");
  const pick = next.harvests.find((item) => item.id === "sample-pick");
  const freshPick = fresh.harvests[0];
  if (pick && freshPick && (pick.tons === 1.2 || pick.plantedAcres === 1 || pick.date < (fresh.phenology[0]?.date ?? pick.date))) {
    next = { ...next, harvests: next.harvests.map((item) => (item.id === "sample-pick" ? freshPick : item)) };
    dirty = true;
  }
  const spray = next.sprays.find((item) => item.id === "sample-spray");
  if (spray && /example/i.test(spray.epa ?? "")) {
    next = { ...next, sprays: next.sprays.map((item) => (item.id === "sample-spray" ? { ...item, epa: "" } : item)) };
    dirty = true;
  }
  if (next.water.rainIn === 0.05) {
    next = { ...next, water: { ...next.water, rainIn: 0.25 } };
    dirty = true;
  }
  const varietal = next.varietals.find((item) => item.id === "sample-varietal");
  const seeded = fresh.varietals.find((item) => item.id === "sample-varietal");
  if (varietal && seeded && seeded.harvestFrom && (varietal.harvestFrom !== seeded.harvestFrom || varietal.harvestTo !== seeded.harvestTo)) {
    next = {
      ...next,
      varietals: next.varietals.map((item) =>
        item.id === varietal.id ? { ...item, harvestFrom: seeded.harvestFrom, harvestTo: seeded.harvestTo } : item,
      ),
    };
    dirty = true;
  }
  const schedule = next.schedules.find((item) => item.id === "sample-schedule");
  const seededSchedule = fresh.schedules[0];
  if (schedule && seededSchedule && schedule.mode === "every" && schedule.everyN === 1) {
    next = { ...next, schedules: next.schedules.map((item) => (item.id === "sample-schedule" ? seededSchedule : item)) };
    dirty = true;
  }
  if (fresh.weatherBook.frostNotes.length > 0) {
    const merged = mergeById(next.weatherBook.frostNotes, fresh.weatherBook.frostNotes);
    if (merged.changed || next.weatherBook.frostNotes.length === 0) {
      next = { ...next, weatherBook: { ...next.weatherBook, frostNotes: merged.rows } };
      dirty = true;
    }
  }
  const manualKey = fresh.weatherBook.manuals[0]?.date;
  if (manualKey && !next.weatherBook.manuals.some((item) => item.date === manualKey)) {
    next = { ...next, weatherBook: { ...next.weatherBook, manuals: fresh.weatherBook.manuals } };
    dirty = true;
  }
  return dirty ? next : doc;
}