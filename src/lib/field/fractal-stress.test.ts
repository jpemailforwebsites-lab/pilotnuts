/**
 * Multi-season fractal stress. In-memory field only. The functions Plan, Apply,
 * Data, and the lab importer call. Nothing is written to a stored book.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { allocateSend } from "../stock/fefo.ts";
import { onHand, openingCounted, type Movement } from "../stock/ledger.ts";
import { nReport } from "./n-report.ts";
import { activeProjects, activeValves, activeVarietals, blankField } from "./doc.ts";
import { varietalRows } from "./data-reports.ts";
import { harvestView } from "./harvest-view.ts";
import { seasonTons } from "./harvest-picks.ts";
import { checkRoster, needsCheck, SOIL_CHECK_ORDER, TISSUE_CHECK_ORDER, type CheckRow } from "./lab-check.ts";
import { normalizeLabRead } from "./lab-read.ts";
import { hoursTotal, laborInSpan } from "./labor.ts";
import { appliedRead, formatMass, seasonScopeFigures } from "./nutrient-ledger.ts";
import { applyOp } from "./ops.ts";
import { DISPLAY_STAGES, fieldStage, stageSetOp, type DisplayStage } from "./phenology.ts";
import { __resetEvidenceCacheForTests, reportsFor, saveReport, type LabReport } from "./plan-evidence.ts";
import { harvestIssues, freshVarietal, plantedSnapshot } from "./season.ts";
import { seasonCompare } from "./season-compare.ts";
import {
  applyCue,
  buildApplicationRecords,
  formatShownNumber,
  nutrientEffect,
  planYieldLine,
  PLAN_NUTRIENTS,
  scopeSummary,
  seasonTable,
  soilPicture,
  stageCard,
  stageLine,
  stripModel,
} from "./season-plan.ts";
import { testHistory } from "./test-history.ts";
import { timelineRows } from "./timeline.ts";
import type { FieldDoc, LaborEntry, NutrientVector, Op, ProjectEntry, Valve } from "./types.ts";
import { MAP_COLORS } from "./types.ts";
import { vinesOnValveAndVarietal } from "./water.ts";

const NAMES = ["Cabernet", "Merlot", "Syrah", "Petite Verdot"] as const;
const IDS = ["v0", "v1", "v2", "v3"] as const;

const MEMOS: Record<string, string> = {
  "Dormant:N": "Leaves off · N would wash out",
  "Dormant:P": "Skip", // QF-6: no guessed yield, so P/K/Mg are not needed
  "Dormant:K": "Skip",
  "Dormant:Ca": "Skip",
  "Dormant:Mg": "Skip",
  "Dormant:S": "Skip",
  "Dormant:Zn": "Skip",
  "Dormant:B": "Skip",
  "Dormant:Mn": "Skip",
  "Dormant:Fe": "Skip",
  "Dormant:Cu": "Skip",
  "Budbreak:N": "Early · roots not active yet",
  "Budbreak:P": "Skip",
  "Budbreak:K": "Skip",
  "Budbreak:Ca": "Skip",
  "Budbreak:Mg": "Skip",
  "Budbreak:S": "Skip",
  "Budbreak:Zn": "Skip",
  "Budbreak:B": "Skip",
  "Budbreak:Mn": "Skip",
  "Budbreak:Fe": "Skip",
  "Budbreak:Cu": "Skip",
  "Shoot:N": "Needed · Good time",
  "Shoot:P": "Skip",
  "Shoot:K": "Skip · Spring fever, wait",
  "Shoot:Ca": "Skip",
  "Shoot:Mg": "Skip",
  "Shoot:S": "Skip",
  "Shoot:Zn": "Skip",
  "Shoot:B": "Skip",
  "Shoot:Mn": "Skip",
  "Shoot:Fe": "Skip",
  "Shoot:Cu": "Skip",
  "Bloom:N": "Needed · Good time",
  "Bloom:P": "Skip",
  "Bloom:K": "Skip",
  "Bloom:Ca": "Skip",
  "Bloom:Mg": "Skip",
  "Bloom:S": "Skip",
  "Bloom:Zn": "Skip",
  "Bloom:B": "Skip",
  "Bloom:Mn": "Skip",
  "Bloom:Fe": "Skip",
  "Bloom:Cu": "Skip",
  "Set:N": "Needed · Good time",
  "Set:P": "Skip",
  "Set:K": "Skip",
  "Set:Ca": "Skip",
  "Set:Mg": "Skip",
  "Set:S": "Skip",
  "Set:Zn": "Skip · Scout shot berries",
  "Set:B": "Skip · Scout shot berries",
  "Set:Mn": "Skip",
  "Set:Fe": "Skip",
  "Set:Cu": "Skip",
  "Lag:N": "Needed · Good time",
  "Lag:P": "Skip · Scout red basal leaves",
  "Lag:K": "Skip · Scout leaf edges",
  "Lag:Ca": "Skip",
  "Lag:Mg": "Skip · Scout basal leaves",
  "Lag:S": "Skip",
  "Lag:Zn": "Skip",
  "Lag:B": "Skip",
  "Lag:Mn": "Skip",
  "Lag:Fe": "Skip",
  "Lag:Cu": "Skip",
  "Veraison:N": "Late · ripening starts",
  "Veraison:P": "Skip",
  "Veraison:K": "Skip",
  "Veraison:Ca": "Skip",
  "Veraison:Mg": "Skip · Scout basal leaves",
  "Veraison:S": "Skip",
  "Veraison:Zn": "Skip",
  "Veraison:B": "Skip",
  "Veraison:Mn": "Skip",
  "Veraison:Fe": "Skip",
  "Veraison:Cu": "Skip",
  "Harvest:N": "Late · wait for after harvest",
  "Harvest:P": "Skip",
  "Harvest:K": "Skip · Map weak K spots",
  "Harvest:Ca": "Skip",
  "Harvest:Mg": "Skip · Map, don't treat",
  "Harvest:S": "Skip",
  "Harvest:Zn": "Skip",
  "Harvest:B": "Skip",
  "Harvest:Mn": "Skip",
  "Harvest:Fe": "Skip",
  "Harvest:Cu": "Skip",
  "Post:N": "Needed · Good time · while leaves are green",
  "Post:P": "Skip",
  "Post:K": "Skip",
  "Post:Ca": "Skip",
  "Post:Mg": "Skip",
  "Post:S": "Skip",
  "Post:Zn": "Skip",
  "Post:B": "Skip",
  "Post:Mn": "Skip",
  "Post:Fe": "Skip",
  "Post:Cu": "Skip",
};

type Check = { name: string; pass: boolean; detail: string };

function memory() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => { store.set(key, String(value)); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => { store.clear(); },
      key: (index: number) => [...store.keys()][index] ?? null,
      get length() { return store.size; },
    },
    configurable: true,
  });
  __resetEvidenceCacheForTests();
}

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cells(row: number, vines: number) {
  return Array.from({ length: vines }, (_, index) => ({ r: row, v: index + 1, before: "" }));
}

function paintLive(doc: FieldDoc): FieldDoc {
  const painted = [];
  for (let r = 1; r <= doc.rows; r += 1) {
    for (let v = 1; v <= doc.vinesPerRow; v += 1) painted.push({ r, v, state: "live" as const, before: "vacant" as const });
  }
  return step(doc, { id: "paint-live", fieldId: doc.id, type: "paint", baseVersion: doc.version, season: 2026, cells: painted });
}

function valve(id: string, name: string, color: string): Valve {
  return { id, name, color, notes: "", deletedAt: null, settings: [{ emitters: 2, gph: 0.5, from: "2020-01-01" }] };
}

function buildField(id: string): FieldDoc {
  const seed = blankField({
    id, name: "Fractal Block", rows: 4, vinesPerRow: 40, vineFt: 6, rowFt: 12, headlandFt: 0,
    lat: 33.4, lon: -112, weatherZip: "85281", now: "2026-01-01T00:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: seed.id, type: "field.create", doc: seed, baseVersion: 0 });
  NAMES.forEach((name, index) => {
    doc = step(doc, {
      id: `va-${index}`, fieldId: doc.id, type: "varietal.create", baseVersion: doc.version,
      varietal: freshVarietal({ id: IDS[index]!, name, color: "#7a1f2b", use: "wine" }),
      cells: cells(index + 1, doc.vinesPerRow),
    });
  });
  doc = step(doc, {
    id: "valve-a", fieldId: doc.id, type: "valve.create", baseVersion: doc.version, valve: valve("va", "North", MAP_COLORS[0]!),
    cells: [...cells(1, doc.vinesPerRow), ...cells(2, doc.vinesPerRow)],
  });
  doc = step(doc, {
    id: "valve-b", fieldId: doc.id, type: "valve.create", baseVersion: doc.version, valve: valve("vb", "South", MAP_COLORS[1]!),
    cells: [...cells(3, doc.vinesPerRow), ...cells(4, doc.vinesPerRow)],
  });
  return paintLive(doc);
}

function effect(input: { unit: string; amount: number; analysis: Partial<Record<string, number>>; route: "soil" | "foliar" }): NutrientVector {
  const hit = nutrientEffect({
    form: "dry", unit: input.unit, amount: input.amount, density: null,
    analysis: input.analysis, pkBasis: "elemental", route: input.route,
  });
  if (hit.unresolved.length) throw new Error(hit.unresolved.join("; "));
  return hit.nutrients;
}

type Ledger = Movement[];

function drawOnce(ledger: Ledger, productId: string, amount: number, unit: string, sendId: string): number {
  if (!(amount > 0)) {
    const draw = allocateSend(productId, amount, unit, sendId, [], ledger);
    assert.equal(draw.movements.length, 0);
    assert.equal(draw.short, 0);
    return 0;
  }
  const opening = ledger.some((row) => row.productId === productId) ? [] : [openingCounted(productId, 1_000_000, unit)];
  const book = [...ledger, ...opening];
  const draw = allocateSend(productId, amount, unit, sendId, [], book);
  assert.equal(draw.short, 0, `${productId} short on ${sendId}`);
  assert.equal(draw.movements.length, 1, `${sendId} deducted ${productId} ${draw.movements.length} times`);
  ledger.push(...opening, ...draw.movements);
  return Math.abs(draw.movements[0]!.quantity);
}

function near(a: number, b: number): boolean {
  const scale = Math.max(1, Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= Math.max(1e-4, scale * 1e-6);
}

function report(partial: Partial<LabReport> & Pick<LabReport, "id" | "fieldId" | "scopeId" | "kind" | "results">): LabReport {
  return {
    tissue: "", timing: "", date: "2026-04-20", lab: "Valley", method: "", depth: "1 ft",
    fileName: "", fileData: "", savedAt: "2026-04-20T00:00:00.000Z", ...partial,
  };
}

function runFractal(seed: number, scripted: boolean): Check[] {
  memory();
  const rand = mulberry32(seed);
  const checks: Check[] = [];
  const mark = (name: string, pass: boolean, detail: string) => { checks.push({ name, pass, detail }); };
  let doc = buildField(`fractal-${seed}`);
  const acres = scopeSummary(doc, "field").acres;
  const partAcres = IDS.map((id) => scopeSummary(doc, id).acres);
  mark("four varietals cover the field", near(partAcres.reduce((sum, n) => sum + n, 0), acres) && partAcres.every((n) => n > 0), `field ${acres.toFixed(4)} parts ${partAcres.map((n) => n.toFixed(4)).join(" ")}`);

  const ledger: Ledger = [];
  let drawn = 0;
  let sentQty = 0;
  const endN = new Map<number, number>();
  const endYield = new Map<number, number>();

  function send(input: {
    season: number;
    stage: DisplayStage;
    designation: "fertigation" | "broadcast" | "foliar";
    varietalIds: string[];
    lines: { id: string; name: string; amount: number; unit: string; analysis: Partial<Record<string, number>> }[];
  }) {
    const route = input.designation === "foliar" ? "foliar" : "soil";
    const month = String(DISPLAY_STAGES.indexOf(input.stage) + 1).padStart(2, "0");
    const date = `${input.season}-${month}-15`;
    const eventId = `${seed}-${input.season}-${input.stage}-${input.designation}-${input.varietalIds.join(",") || "field"}-${input.lines.map((line) => line.id).join("+")}`;
    const lines = input.lines.filter((line) => line.amount > 0);
    if (!lines.length) return;
    const built = buildApplicationRecords({
      eventId, doc, route, date, varietalIds: input.varietalIds,
      lines: lines.map((line) => ({
        id: line.id, productId: line.id, product: line.name,
        nutrients: effect({ unit: line.unit, amount: line.amount, analysis: line.analysis, route }),
        containers: line.amount, quantity: line.amount, reiHours: 0, phiDays: 0,
      })),
    });
    assert.equal(built.ok, true, built.ok ? "" : built.reason);
    if (!built.ok) return;
    for (const entry of built.fertilizers) {
      doc = step(doc, {
        id: `fert-${entry.id}`, fieldId: doc.id, type: "fert.upsert", baseVersion: doc.version,
        entry: { ...entry, method: input.designation === "broadcast" ? "Broadcast" : "Fertigation" },
      });
    }
    for (const spray of built.sprays) {
      doc = step(doc, {
        id: `spray-${spray.id}`, fieldId: doc.id, type: "spray.upsert", baseVersion: doc.version,
        spray: { ...spray, target: "Spray" },
      });
    }
    for (const line of lines) {
      sentQty += line.amount;
      drawn += drawOnce(ledger, line.id, line.amount, line.unit, eventId);
    }
  }

  const seasons = [2026, 2027, 2028] as const;
  for (const season of seasons) {
    doc = step(doc, stageSetOp(doc, season, "Dormant", `${season}-01-15T12:00:00.000Z`));
    for (const stage of DISPLAY_STAGES) {
      if (stage !== "Dormant") {
        doc = step(doc, stageSetOp(doc, season, stage, `${season}-${String(DISPLAY_STAGES.indexOf(stage) + 1).padStart(2, "0")}-15T12:00:00.000Z`));
      }
      mark(`${season} ${stage} field stage`, fieldStage(doc, season) === stage, String(fieldStage(doc, season)));
      IDS.forEach((id, index) => {
        const lag = Math.max(0, DISPLAY_STAGES.indexOf(stage) - index);
        const name = DISPLAY_STAGES[lag]!;
        const varietal = doc.varietals.find((item) => item.id === id)!;
        doc = step(doc, {
          id: `st-${season}-${stage}-${index}`, fieldId: doc.id, type: "varietal.patch", baseVersion: doc.version, stageMove: true,
          varietal: { ...varietal, stage: { name, season, setAt: `${season}-01-15T00:00:00.000Z`, setBy: "user" } },
        });
      });
      const card = stageCard(doc, season, stage);
      mark(`${season} ${stage} card opens`, card != null && card.rows.length > 0, card ? `${card.rows.length} rows` : "none");
      if (scripted && season === 2026) {
        for (const nutrient of PLAN_NUTRIENTS) {
          const memo = stageLine(doc, "field", season, stage, nutrient)?.memo ?? "";
          mark(`${stage} ${nutrient} memo`, memo === MEMOS[`${stage}:${nutrient}`], memo);
        }
        const nRow = seasonTable(doc, "field", season).find((item) => item.nutrient === "N")!;
        const hatch = stripModel(nRow, stage, "wine", "soil")?.hatch === true;
        const wantHatch = stage === "Dormant" || stage === "Harvest";
        if (stage === "Dormant" || stage === "Bloom" || stage === "Harvest") {
          mark(`${stage} N hatch`, hatch === wantHatch, `hatch ${hatch}`);
        }
        const cue = applyCue(doc, "field", season, "N", "soil", stage);
        const word = stage === "Dormant" ? "Leaves off" : stage === "Bloom" ? "Good time" : stage === "Veraison" ? "Late" : "";
        if (word) mark(`${stage} N tag`, cue.tag?.word === word, cue.tag?.word ?? cue.line);
      }
      const urea = scripted ? 0.02 : Math.round(rand() * 40) / 100;
      const sop = scripted ? 0.05 : Math.round(rand() * 20) / 100;
      const zinc = scripted ? 0.004 : Math.max(0.004, Math.round(rand() * 1000) / 10000);
      send({
        season, stage, designation: "fertigation", varietalIds: [],
        lines: [
          { id: "urea", name: "Urea", amount: urea, unit: "lb", analysis: { N: 46 } },
          { id: "sop", name: "Sulfate of potash", amount: sop, unit: "lb", analysis: { K: 50 } },
        ],
      });
      send({
        season, stage, designation: "broadcast", varietalIds: ["v0", "v1"],
        lines: [{ id: "gypsum", name: "Gypsum", amount: scripted ? 0.1 : 0.05 + rand() * 0.2, unit: "lb", analysis: { Ca: 23 } }],
      });
      send({
        season, stage, designation: "foliar", varietalIds: ["v2"],
        lines: [{ id: "zinc", name: "Zinc sulfate", amount: zinc, unit: "g", analysis: { Zn: 100 } }],
      });
      if (stage === "Dormant") {
        drawOnce(ledger, "blank", 0, "lb", `${season}-zero`);
        mark(`${season} zero send draws no stock`, true, "0");
      }
    }

    const beforeOver = appliedRead(doc, "soil", "field", "K", season).amount;
    const kOpen = seasonTable(doc, "field", season).find((item) => item.nutrient === "K")!;
    const gap = Math.max(1, kOpen.leftLb ?? kOpen.plannedLb ?? 1);
    send({
      season, stage: "Bloom", designation: "broadcast", varietalIds: [],
      lines: [{ id: "oversop", name: "Sulfate of potash", amount: scripted ? 80 : Math.ceil((gap + 2) / 0.5), unit: "lb", analysis: { K: 50 } }],
    });
    const k = seasonTable(doc, "field", season).find((item) => item.nutrient === "K")!;
    const kStrip = stripModel(k, "Bloom", "wine");
    // QF-6: a season with no saved yield has no K plan, so the send is not over plan.
    mark(`${season} K over glow`, k.plannedLb == null
      ? k.overLb == null && kStrip == null
      : (k.overLb ?? 0) > 0 && (kStrip?.over ?? 0) > 0 && kStrip?.fill === 1, `over ${k.overLb} fill ${kStrip?.fill} applied ${k.appliedLb} was ${beforeOver}`);

    const hours = scripted ? [3, 4, 5, 2.5] : IDS.map(() => Math.round((0.5 + rand() * 6) * 4) / 4);
    IDS.forEach((id, index) => {
      const entry: LaborEntry = {
        id: `labor-${season}-${id}`, date: `${season}-06-02`, task: "Suckering", crew: 1, workers: "",
        hours: hours[index]!, category: "canopy", varietalId: id,
      };
      doc = step(doc, { id: entry.id, fieldId: doc.id, type: "labor.upsert", baseVersion: doc.version, entry });
    });
    const project: ProjectEntry = {
      id: `proj-${season}`, name: `Nets ${season}`, category: "canopy", status: "active", varietalId: "v0",
      targetHours: 8, createdAt: `${season}-06-01T00:00:00.000Z`, updatedAt: `${season}-06-01T00:00:00.000Z`,
    };
    doc = step(doc, { id: project.id, fieldId: doc.id, type: "project.upsert", baseVersion: doc.version, project });
    const laborHours = hours.reduce((sum, n) => sum + n, 0);
    const wholeLabor = hoursTotal(laborInSpan(doc.labor, `${season}-01-01`, `${season}-12-31`, "all", "all", doc.projects));
    const chipSum = IDS.reduce((sum, id) => sum + hoursTotal(laborInSpan(doc.labor, `${season}-01-01`, `${season}-12-31`, "all", id, doc.projects)), 0);
    mark(`${season} labor chips sum to the field`, near(wholeLabor, chipSum) && near(wholeLabor, laborHours), `whole ${wholeLabor} chips ${chipSum}`);
    mark(`${season} project stays on its varietal`, activeProjects(doc).filter((item) => item.varietalId === "v0").some((item) => item.id === project.id)
      && activeProjects(doc).filter((item) => !item.varietalId || item.varietalId === "v1").every((item) => item.id !== project.id), project.name);

    if (season < 2028) {
      const tonsEach = scripted ? (season === 2026 ? 1.25 : 0.8) : Math.round((0.2 + rand() * 2) * 100) / 100;
      for (const id of IDS) {
        const snap = plantedSnapshot(doc, id);
        doc = step(doc, {
          id: `harv-${season}-${id}`, fieldId: doc.id, type: "harvest.upsert", baseVersion: doc.version,
          record: {
            id: `pick-${season}-${id}`, date: `${season}-09-20`, varietalId: id, tons: tonsEach,
            plantedAcres: snap.acres, plantedVines: Math.max(1, Math.round(snap.vines)), brixTenths: season === 2026 ? 246 : 238,
          },
        });
        doc = step(doc, {
          id: `ripe-${season}-${id}`, fieldId: doc.id, type: "ripeness.upsert", baseVersion: doc.version,
          sample: { id: `ripe-${season}-${id}`, date: `${season}-09-20`, varietalId: id, brixTenths: season === 2026 ? 246 : 238, ph: season === 2026 ? 3.55 : 3.42, ta: null, berries: null, method: "harvest" },
        });
      }
      const tons = seasonTons(doc, "field", season) ?? 0;
      const chipTons = IDS.reduce((sum, id) => sum + (seasonTons(doc, id, season) ?? 0), 0);
      mark(`${season} yield is the varietal sum`, near(tons, chipTons) && near(tons, tonsEach * 4), `${tons} vs ${chipTons}`);
      endYield.set(season, tons);
    } else {
      const blank = harvestIssues(doc, { id: "pick-blank", date: "2028-09-20", varietalId: "v0", tons: 0, plantedAcres: acres, plantedVines: 1 });
      mark("season 3 blank yield is refused", blank != null, blank ?? "accepted");
      const empty = harvestIssues(doc, { id: "pick-empty", date: "2028-09-21", varietalId: "v1", tons: Number.NaN, plantedAcres: acres, plantedVines: 1 });
      mark("season 3 missing yield is refused", empty != null, empty ?? "accepted");
      mark("season 3 writes no tons", (seasonTons(doc, "field", 2028) ?? 0) === 0, String(seasonTons(doc, "field", 2028)));
    }

    const table = seasonTable(doc, "field", season);
    for (const nutrient of ["N", "K", "Ca"] as const) {
      const row = table.find((item) => item.nutrient === nutrient)!;
      const figures = seasonScopeFigures(doc, "soil", "field", season, row.plannedLb, row.plan.lbPerAc, nutrient);
      const soil = appliedRead(doc, "soil", "field", nutrient, season).amount;
      const chips = IDS.reduce((sum, id) => sum + appliedRead(doc, "soil", id, nutrient, season).amount, 0);
      mark(`${season} ${nutrient} chips equal the field`, near(soil, chips), `field ${soil} chips ${chips}`);
      // QF-6: a blank plan stays blank. It is not treated as zero, and applied pounds are not "over".
      mark(`${season} ${nutrient} left is plan minus soil`, row.plannedLb == null
        ? figures.planned == null && figures.left == null && figures.over == null
        : figures.over && figures.over > 0 ? true : near((figures.left ?? -1), Math.max(0, (figures.planned ?? 0) - (figures.applied ?? 0))), `planned ${figures.planned} applied ${figures.applied} left ${figures.left} over ${figures.over}`);
      const foliar = appliedRead(doc, "foliar", "field", nutrient, season).amount;
      const soilAgain = appliedRead(doc, "soil", "field", nutrient, season).amount;
      mark(`${season} foliar ${nutrient} does not move soil`, near(soil, soilAgain) && (nutrient === "N" ? foliar === 0 : true), `soil ${soilAgain} foliar g ${foliar}`);
    }
    endN.set(season, appliedRead(doc, "soil", "field", "N", season).amount);
    const n = table.find((item) => item.nutrient === "N")!;
    const strip = stripModel(n, fieldStage(doc, season) ?? "Post", "wine", "soil");
    mark(`${season} N strip matches soil applied`, strip != null && (n.appliedLb > 0), `fill ${strip?.fill} applied ${n.appliedLb}`);
  }

  if (scripted) {
    const bBefore = appliedRead(doc, "soil", "field", "B", 2026).amount;
    send({
      season: 2026, stage: "Shoot", designation: "foliar", varietalIds: [],
      lines: [{ id: "solubor", name: "Solubor", amount: 10, unit: "g", analysis: { B: 20 } }],
    });
    const bIgnored = appliedRead(doc, "soil", "field", "B", 2026).amount;
    mark("foliar B ignored before a low petiole", near(bIgnored, bBefore), `before ${bBefore} after ${bIgnored}`);
    importLabs(doc, mark, true);
    const bAfter = appliedRead(doc, "soil", "v2", "B", 2026).amount;
    const bRow = seasonTable(doc, "v2", 2026).find((item) => item.nutrient === "B")!;
    const bStrip = stripModel(bRow, "Bloom", "wine");
    mark("that foliar B fills Syrah's strip and does not add soil pounds", near(bAfter, 0) && (bRow.appliedLb ?? 0) > 0 && bStrip?.build === true && (bStrip.fill ?? 0) > 0, `soil ${bAfter} row ${bRow.appliedLb} build ${bStrip?.build} fill ${bStrip?.fill}`);
    const y2027 = planYieldLine(doc, "v0", 2027);
    const y2029 = planYieldLine(doc, "v0", 2029);
    mark("2027 yield line is only the 2026 pick", y2027.label.includes("2026"), y2027.label);
    mark("a blank 2028 pick does not erase 2027", y2029.label.includes("2027"), y2029.label);
    const compare = seasonCompare({ doc, scopeId: "field", season: 2027, other: 2026, volumeUnit: "gal" });
    mark("compare yield is not doubled", compare.yield.right !== compare.yield.left && compare.yield.left !== "—", `${compare.yield.left} vs ${compare.yield.right}`);
  } else {
    importLabs(doc, mark, false);
  }

  for (const season of seasons) {
    mark(`${season} N applied stays in its year`, near(appliedRead(doc, "soil", "field", "N", season).amount, endN.get(season)!), String(appliedRead(doc, "soil", "field", "N", season).amount));
  }
  if (seed === 202) {
    const fieldBefore = appliedRead(doc, "soil", "field", "N", 2026).amount;
    const cabBefore = appliedRead(doc, "soil", "v0", "N", 2026).amount;
    doc = step(doc, {
      id: "malbec", fieldId: doc.id, type: "varietal.create", baseVersion: doc.version,
      varietal: freshVarietal({ id: "v4", name: "Malbec", color: "#7a1f2b", use: "wine" }),
      cells: [],
    });
    doc = step(doc, {
      id: "split", fieldId: doc.id, type: "assign", kind: "varietal", targetId: "v4", baseVersion: doc.version,
      cells: Array.from({ length: 8 }, (_, index) => ({ r: 1, v: index + 1, before: "v0" })),
    });
    const added = appliedRead(doc, "soil", "v4", "N", 2026).amount;
    const cabNow = appliedRead(doc, "soil", "v0", "N", 2026).amount;
    mark("a varietal added later does not take the whole field's N", added < fieldBefore - 1e-6 && added + cabNow <= fieldBefore + 1e-4, `added ${added} cab ${cabNow} field ${fieldBefore}`);
    mark("adding a varietal does not change N already on the field", near(appliedRead(doc, "soil", "field", "N", 2026).amount, fieldBefore), String(fieldBefore));
    doc = step(doc, { id: "drop-pv", fieldId: doc.id, type: "entity.delete", kind: "varietal", entityId: "v3", baseVersion: doc.version });
    mark("removing a varietal leaves the field total", near(appliedRead(doc, "soil", "field", "N", 2026).amount, fieldBefore), String(appliedRead(doc, "soil", "field", "N", 2026).amount));
    mark("removing a varietal does not pour its mass onto Cabernet", near(appliedRead(doc, "soil", "v0", "N", 2026).amount, cabNow), `cab ${appliedRead(doc, "soil", "v0", "N", 2026).amount}`);
  }
  mark("stock deducted once and matches the sends", near(drawn, sentQty), `drawn ${drawn} sent ${sentQty} on hand urea ${onHand(ledger, "urea")}`);
  const fieldN = appliedRead(doc, "soil", "field", "N", 2026).amount;
  const parts = IDS.map((id) => appliedRead(doc, "soil", id, "N", 2026).amount);
  mark("a whole-field send is not copied onto each varietal", parts.every((part) => part < fieldN - 1e-6), `field ${fieldN} parts ${parts.join(", ")}`);

  return checks;
}

function importLabs(doc: FieldDoc, mark: (name: string, pass: boolean, detail: string) => void, scripted: boolean) {
  const soilJson = {
    samples: [
      {
        label: "Cab block",
        spot: { row: 1, vine: 3 },
        nutrients: [
          { field: "K", value: "300", unit: "ppm", method: "Ammonium acetate" },
          { field: "K", value: "1", unit: "ppm", method: "Ammonium acetate" },
          { field: "Spot", value: "9", unit: "", method: "" },
          { field: "pH", value: "6.8", unit: "", method: "" },
          { field: "Olsen P", value: "8", unit: "ppm", method: "Olsen" },
          { field: "P", value: "40", unit: "ppm", method: "Bray P1" },
        ],
      },
      {
        label: "Merlot block",
        nutrients: [
          { field: "K", value: "60", unit: "ppm", method: "Ammonium acetate" },
          { field: "Zn", value: "0.4", unit: "ppm", method: "DTPA" },
          { field: "Zn", value: "9", unit: "ppm", method: "DTPA" },
        ],
      },
    ],
  };
  const soil = normalizeLabRead(soilJson, "soil");
  mark("soil reader keeps two samples", soil.samples.length === 2, String(soil.samples.length));
  const cab = soil.samples[0]!;
  const merlot = soil.samples[1]!;
  mark("duplicate K and P collapse", cab.fields.filter((row) => row.nutrient === "K").length === 1 && cab.fields.filter((row) => row.nutrient === "P").length === 1, cab.fields.map((row) => row.field).join(","));
  mark("first K is kept", cab.fields.find((row) => row.nutrient === "K")?.value === "300", cab.fields.find((row) => row.nutrient === "K")?.value ?? "");
  mark("Spot is not a nutrient", !JSON.stringify(cab).includes("vine") && cab.fields.every((row) => row.field.toLowerCase() !== "spot"), JSON.stringify(cab.fields.map((row) => row.field)));
  const cabRows = checkRoster(cab.fields.map((row) => ({ ...row, check: false, source: "ai" })), SOIL_CHECK_ORDER);
  const folded = cabRows.filter((row) => needsCheck(row));
  mark("NOT FOUND nutrients stay folded", folded.length > 0 && folded.every((row) => row.value === "" && row.check), folded.map((row) => row.nutrient).join(" "));
  mark("found nutrients are not folded", cabRows.filter((row) => row.nutrient === "K" || row.nutrient === "P").every((row) => !needsCheck(row)), "K P");
  mark("no duplicate nutrients on the roster", new Set(cabRows.map((row) => row.nutrient)).size === cabRows.length, String(cabRows.length));

  const tissueJson = {
    samples: [
      {
        label: "Syrah bloom",
        nutrients: [
          { field: "B", value: "20", unit: "ppm", method: "" },
          { field: "B", value: "99", unit: "ppm", method: "" },
          { field: "N", value: "1.1", unit: "%", method: "" },
          { field: "Spot", value: "1", unit: "", method: "" },
        ],
      },
      {
        label: "PV veraison leaf",
        nutrients: [
          { field: "Zn", value: "10", unit: "ppm", method: "" },
          { field: "Zn", value: "1", unit: "ppm", method: "" },
        ],
      },
    ],
  };
  const tissue = normalizeLabRead(tissueJson, "tissue");
  const syrah = tissue.samples[0]!;
  const pv = tissue.samples[1]!;
  mark("petiole duplicates collapse and Spot stays empty", syrah.fields.filter((row) => row.nutrient === "B").length === 1 && !JSON.stringify(syrah).includes("Spot"), syrah.fields.map((row) => `${row.field}:${row.value}`).join(" "));
  const tissueFold = checkRoster(syrah.fields.map((row) => ({ ...row, check: false, source: "ai" })), TISSUE_CHECK_ORDER).filter(needsCheck);
  mark("petiole NOT FOUND stays folded", tissueFold.map((row) => row.nutrient).sort().join(",") === ["Ca", "Cu", "Fe", "K", "Mg", "Mn", "P", "S", "Zn"].sort().join(","), tissueFold.map((row) => row.nutrient).join(" "));

  const scopes = ["v0", "v1"];
  soil.samples.forEach((sample, index) => {
    const saved = saveChecked(doc, "soil", scopes[index]!, sample.label, sample.fields.map(toCheck), { date: "2026-04-20" });
    mark(`soil sample ${index + 1} saved to ${scopes[index]}`, saved.ok === true && saved.scopeId === scopes[index] && saved.spotRow == null, saved.ok ? saved.scopeId : "fail");
  });
  const bloom = saveChecked(doc, "tissue", "v2", syrah.label, syrah.fields.map(toCheck), { tissue: "petiole", timing: "bloom", date: "2026-05-20" });
  const leaf = saveChecked(doc, "tissue", "v3", pv.label, pv.fields.map(toCheck), { tissue: "blade", timing: "veraison", date: "2026-08-15" });
  mark("petiole B saved on Syrah", bloom.ok && bloom.scopeId === "v2", bloom.scopeId);
  mark("veraison leaf Zn saved on Petite Verdot", leaf.ok && leaf.scopeId === "v3", leaf.scopeId);

  saveReport(report({
    id: "home-k", fieldId: doc.id, scopeId: "v0", kind: "soil", date: "2026-04-20", lab: "Home", method: "kit",
    results: [{ nutrient: "K", value: "40", unit: "ppm", method: "kit" }], savedAt: "2026-04-20T01:00:00.000Z",
  }));
  const picture = soilPicture(doc, "v0");
  mark("lab K overrides the same-day home kit", picture.level.K === "High", `K ${picture.level.K ?? "none"}`);
  const merlotPicture = soilPicture(doc, "v1");
  mark("Merlot keeps its own lab K", merlotPicture.level.K === "Low", `K ${merlotPicture.level.K ?? "none"}`);
  const bPlan = seasonTable(doc, "v2", 2026).find((row) => row.nutrient === "B")!;
  mark("Syrah low petiole B is the 16 oz plan", bPlan.plan.level === "Low" && bPlan.plan.from === "tissue" && near(bPlan.plan.lbPerAc ?? 0, 1), `level ${bPlan.plan.level} from ${bPlan.plan.from} rate ${bPlan.plan.lbPerAc}`);
  const znPlan = seasonTable(doc, "v3", 2026).find((row) => row.nutrient === "Zn")!;
  mark("veraison leaf does not open the bloom plan", znPlan.plan.level !== "Low" || znPlan.plan.from !== "tissue", `level ${znPlan.plan.level} from ${znPlan.plan.from}`);

  const wholeReports = reportsFor(doc.id, "field");
  const ids = new Set(wholeReports.map((row) => row.id));
  mark("whole field lists each report once", ids.size === wholeReports.length, `${wholeReports.length}`);
  const perChip = IDS.map((id) => reportsFor(doc.id, id).filter((row) => row.scopeId === id));
  const chipIds = perChip.flatMap((rows) => rows.map((row) => row.id));
  mark("a varietal chip does not see another varietal's sample", perChip[0]!.every((row) => row.scopeId === "v0") && perChip[1]!.every((row) => row.scopeId === "v1") && !perChip[2]!.some((row) => row.kind === "soil"), chipIds.join(" "));
  mark("chip reports sum without a double count", new Set(chipIds).size === chipIds.length && chipIds.every((id) => ids.has(id)), `${chipIds.length}`);

  if (!scripted) return;
  const history = testHistory(doc, "field", 2026, { reports: wholeReports });
  const only = testHistory(doc, "v0", 2026, { reports: reportsFor(doc.id, "v0") });
  mark("test history whole lists the varietals and a chip lists one", history.length >= 4 && only.length === 1 && only[0]?.id === "v0", `whole ${history.length} chip ${only.length}`);
  const nWhole = nReport({ doc, scopeId: "field", season: 2026 }).appliedLb;
  const nChips = IDS.reduce((sum, id) => sum + nReport({ doc, scopeId: id, season: 2026 }).appliedLb, 0);
  mark("nitrogen report chips equal the field", near(nWhole, nChips), `field ${nWhole} chips ${nChips}`);
  const valvesWhole = activeValves(doc);
  const north = valvesWhole.filter((item) => vinesOnValveAndVarietal(doc, item.id, "v0") > 0);
  const south = valvesWhole.filter((item) => vinesOnValveAndVarietal(doc, item.id, "v3") > 0);
  mark("valve chips follow the varietal", north.length === 1 && north[0]?.id === "va" && south.length === 1 && south[0]?.id === "vb" && new Set(valvesWhole.map((item) => item.id)).size === valvesWhole.length, `${north.map((item) => item.name)} / ${south.map((item) => item.name)}`);
  const varietalChip = varietalRows(doc, 2026).filter((row) => row.id === "v1");
  mark("varietal page chip is one row", varietalChip.length === 1 && varietalChip[0]?.name === "Merlot", varietalChip.map((row) => row.name).join(","));
  const setupNames = activeVarietals(doc).filter((item) => item.id === "v2").map((item) => item.name);
  mark("field setup chip is that varietal", setupNames.join(",") === "Syrah", setupNames.join(","));
  const sheet = harvestView(doc, "v0", 2026);
  const allSheet = harvestView(doc, "field", 2026);
  mark("harvest book chip is one varietal", sheet.groups.every((group) => group.id === "v0") && allSheet.groups.length === 4, `chip ${sheet.groups.map((group) => group.name).join(",")} whole ${allSheet.groups.length}`);
  const log = timelineRows(doc, "v2", 2026).filter((row) => row.type === "send" && row.mark === "foliar");
  const other = timelineRows(doc, "v3", 2026).filter((row) => row.type === "send" && row.mark === "foliar");
  mark("Syrah keeps the zinc foliar", log.some((row) => row.title.includes("Zinc")), log.map((row) => row.title).join(" | "));
  mark("Petite Verdot does not receive Syrah's zinc", other.every((row) => !row.title.includes("Zinc")), other.map((row) => row.title).join(" | ") || "none");
}

function toCheck(row: { field: string; nutrient: string; value: string; unit: string; method: string }): CheckRow {
  return { ...row, check: false, source: "ai" };
}

function saveChecked(
  doc: FieldDoc,
  kind: "soil" | "tissue",
  scopeId: string,
  label: string,
  rows: CheckRow[],
  extra: { date?: string; tissue?: "" | "petiole" | "blade"; timing?: "" | "bloom" | "veraison" },
): { ok: boolean; scopeId: string; spotRow?: number } {
  const spot = null as { row: number; vine: number } | null;
  const saved = report({
    id: `${kind}-${scopeId}-${label}`,
    fieldId: doc.id,
    scopeId,
    kind,
    tissue: kind === "tissue" ? (extra.tissue || "petiole") : "",
    timing: kind === "tissue" ? (extra.timing || "") : "",
    date: extra.date || "2026-04-20",
    sampleId: label,
    results: rows.filter((row) => row.value.trim()).map((row) => ({
      nutrient: row.nutrient, value: row.value.trim(), unit: row.unit.trim(), ...(row.method ? { method: row.method } : {}),
    })),
    ...(spot ? { spotRow: spot.row, spotVine: spot.vine } : {}),
  });
  const result = saveReport(saved);
  return { ok: result.ok, scopeId: saved.scopeId, spotRow: saved.spotRow };
}

test("fractal scripted three seasons", () => {
  const checks = runFractal(11, true);
  finish(checks, true);
});

test("fractal random seasons stay additive", () => {
  const all: Check[] = [];
  for (const seed of [101, 202, 303]) all.push(...runFractal(seed, false).map((row) => ({ ...row, name: `s${seed} ${row.name}` })));
  finish(all, false);
});

function finish(checks: Check[], scan: boolean) {
  if (scan) {
    const mark = (name: string, pass: boolean, detail: string) => checks.push({ name, pass, detail });
    const bar = read("../../components/field/stage-bar.tsx");
    mark("an advance opens the stage card", bar.includes("if (forward) setCard(target)"), "dialog");
    mark("the check line is not pinned under the plan top", !bar.includes("<StageCheckDock"), "dock");
    const harvest = read("../../components/field/harvest-record.tsx");
    mark("leaving Harvest asks for yield, Brix and pH", /Harvest amount/.test(harvest) && /Harvest brix/.test(harvest) && /Harvest pH/.test(harvest), "form");
    const live = [
      read("../../components/field/plan-screen.tsx"),
      read("../../components/apply/ApplyComposer.tsx"),
      read("../../components/apply/FoliarBudget.tsx"),
      read("../../components/field/field-app.tsx"),
    ].join("\n");
    mark("no foliar budget tab or route toggle", !/Foliar budget|Foliar · g\/ac|aria-label="Route"|aria-label="Budget"/.test(live), "scan");
    mark("no EST on the plan", !/EST = crop estimate|<sup>EST<\/sup>|children: `EST`/.test(live), "est");
    mark("old nutrient screen is gone", !live.includes("nutrient-screen") && !live.includes("fk-page"), "gone");
    mark("0.004 g keeps two significant figures", formatShownNumber(0.004) === "0.004" && formatMass(0.004, "g") === "0.004", formatMass(0.004, "g"));
    const importer = read("../../components/field/soil-lab-import.tsx");
    mark("importer folds NOT FOUND and clears Spot", importer.includes("NOT FOUND") && importer.includes("setSpot(null)") && importer.includes("checkRoster"), "ui");
    const pages = [
      "data-landing.tsx", "book-pages.tsx", "data-reports.tsx", "focus.tsx",
    ].map((name) => read(`../../components/field/${name}`)).join("\n");
    mark("data chips are on the data pages", pages.includes("DataChipRow") && pages.includes("readDataScope") && pages.includes("chipScope"), "chips");
  }
  const failed = checks.filter((row) => !row.pass);
  console.log(checks.map((row) => `${row.pass ? "PASS" : "FAIL"}\t${row.name}\t${row.detail}`).join("\n"));
  assert.equal(failed.length, 0, failed.map((row) => `${row.name}: ${row.detail}`).join("\n"));
}
