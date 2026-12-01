/**
 * Three seasons through the functions Plan, Apply, and Data call.
 * In-memory field and ledger only. Nothing is written to a stored book.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { allocateSend } from "../stock/fefo.ts";
import { onHand, openingCounted, type Movement } from "../stock/ledger.ts";
import { MACRO } from "./budget.ts";
import { blankField } from "./doc.ts";
import { GRAMS_PER_LB } from "./grape-metrics.ts";
import { appliedRead, formatMass, seasonScopeFigures } from "./nutrient-ledger.ts";
import { applyOp } from "./ops.ts";
import { saveReport, type LabReport } from "./plan-evidence.ts";
import { DISPLAY_STAGES, fieldStage, stageSetOp, type DisplayStage } from "./phenology.ts";
import { freshVarietal, harvestIssues, plantedSnapshot } from "./season.ts";
import { seasonCompare } from "./season-compare.ts";
import {
  applyCue,
  buildApplicationRecords,
  formatShownNumber,
  nutrientEffect,
  planYieldLine,
  seasonTable,
  soilPicture,
  stageCard,
  stripModel,
  scopeCrop,
} from "./season-plan.ts";
import { timelineRows } from "./timeline.ts";
import type { FieldDoc, NutrientVector, Op } from "./types.ts";

const SEASONS = [2026, 2027, 2028] as const;
const NAMES = ["Cabernet", "Merlot", "Syrah", "Petite Verdot"] as const;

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
}

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

type Ledger = Movement[];

function drawOnce(ledger: Ledger, productId: string, amount: number, unit: string, sendId: string): number {
  const opening = ledger.some((row) => row.productId === productId) ? [] : [openingCounted(productId, 100000, unit)];
  const book = [...ledger, ...opening];
  const draw = allocateSend(productId, amount, unit, sendId, [], book);
  assert.equal(draw.short, 0, `${productId} short on ${sendId}`);
  assert.equal(draw.movements.length, 1, `${sendId} deducted ${productId} more than once`);
  ledger.push(...opening, ...draw.movements);
  return Math.abs(draw.movements[0]!.quantity);
}

test("three seasons of stages, sends, tests, and yield stay in their own year", () => {
  memory();
  const seed = blankField({
    id: "stress-field",
    name: "Stress Block",
    rows: 4,
    vinesPerRow: 4,
    vineFt: 6,
    rowFt: 5,
    headlandFt: 0,
    lat: 33.4,
    lon: -112,
    weatherZip: "85001",
    now: "2026-01-01T00:00:00.000Z",
  });
  seed.acresOverride = 1.82;
  let doc = step(null, { id: "create", fieldId: seed.id, type: "field.create", doc: seed, baseVersion: 0 });
  NAMES.forEach((name, index) => {
    doc = step(doc, {
      id: `va-${index}`,
      fieldId: doc.id,
      type: "varietal.create",
      baseVersion: doc.version,
      varietal: freshVarietal({ id: `v${index}`, name, color: "#7a1f2b", use: "wine" }),
      cells: [{ r: 1, v: index + 1, before: "" }],
    });
  });
  for (let i = 0; i < doc.states.length; i += 1) if (doc.varietalIds[i]) doc.states[i] = "live";

  const ledger: Ledger = [];
  let drawn = 0;
  let sentQty = 0;
  const foliarGrams = new Map<string, number>();
  const checks: { name: string; pass: boolean; detail: string }[] = [];
  const mark = (name: string, pass: boolean, detail: string) => {
    checks.push({ name, pass, detail });
  };

  function effect(input: {
    form: "liquid" | "dry";
    unit: string;
    amount: number;
    analysis: Partial<Record<string, number>>;
    route: "soil" | "foliar";
  }): NutrientVector {
    const hit = nutrientEffect({
      form: input.form,
      unit: input.unit,
      amount: input.amount,
      density: null,
      analysis: input.analysis,
      pkBasis: "elemental",
      route: input.route,
    });
    assert.equal(hit.unresolved.length, 0, hit.unresolved.join("; "));
    return hit.nutrients;
  }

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
    const eventId = `${input.season}-${input.stage}-${input.designation}-${input.varietalIds.join(",") || "field"}-${input.lines.map((line) => line.id).join("+")}`;
    const built = buildApplicationRecords({
      eventId,
      doc,
      route,
      date,
      varietalIds: input.varietalIds,
      lines: input.lines.map((line) => ({
        id: line.id,
        productId: line.id,
        product: line.name,
        nutrients: effect({ form: "dry", unit: line.unit, amount: line.amount, analysis: line.analysis, route }),
        containers: line.amount,
        quantity: line.amount,
        reiHours: 0,
        phiDays: 0,
      })),
    });
    assert.equal(built.ok, true, built.ok ? "" : built.reason);
    if (!built.ok) return;
    for (const entry of built.fertilizers) {
      doc = step(doc, {
        id: `fert-${entry.id}`,
        fieldId: doc.id,
        type: "fert.upsert",
        baseVersion: doc.version,
        entry: { ...entry, method: input.designation === "broadcast" ? "Broadcast" : "Fertigation" },
      });
    }
    for (const spray of built.sprays) {
      doc = step(doc, {
        id: `spray-${spray.id}`,
        fieldId: doc.id,
        type: "spray.upsert",
        baseVersion: doc.version,
        spray: { ...spray, target: "Spray" },
      });
      for (const nutrient of Object.keys(spray.nutrients ?? {})) {
        foliarGrams.set(`${input.season}:${nutrient}`, (foliarGrams.get(`${input.season}:${nutrient}`) ?? 0) + (spray.nutrients?.[nutrient as "Zn"] ?? 0));
      }
    }
    for (const line of input.lines) {
      sentQty += line.amount;
      drawn += drawOnce(ledger, line.id, line.amount, line.unit, eventId);
    }
  }

  const endState = new Map<number, { nApplied: number; nLeft: number; nFill: number; kOver: number; bApplied: number }>();

  for (const season of SEASONS) {
    doc = step(doc, stageSetOp(doc, season, "Dormant", `${season}-01-15T12:00:00.000Z`));
    let dock: DisplayStage | null = null;
    for (const stage of DISPLAY_STAGES) {
      if (stage !== "Dormant") {
        doc = step(doc, stageSetOp(doc, season, stage, `${season}-${String(DISPLAY_STAGES.indexOf(stage) + 1).padStart(2, "0")}-15T12:00:00.000Z`));
      }
      assert.equal(fieldStage(doc, season), stage);
      NAMES.forEach((_, index) => {
        const lag = Math.max(0, DISPLAY_STAGES.indexOf(stage) - index);
        const name = DISPLAY_STAGES[lag]!;
        const varietal = doc.varietals.find((item) => item.id === `v${index}`)!;
        doc = step(doc, {
          id: `st-${season}-${stage}-${index}`,
          fieldId: doc.id,
          type: "varietal.patch",
          baseVersion: doc.version,
          stageMove: true,
          varietal: { ...varietal, stage: { name, season, setAt: `${season}-01-15T00:00:00.000Z`, setBy: "user" } },
        });
      });
      const card = stageCard(doc, season, stage);
      assert.ok(card, `stage card ${season} ${stage}`);
      dock = stage;
      assert.equal(fieldStage(doc, season), dock);

      send({
        season, stage, designation: "fertigation", varietalIds: [],
        lines: [
          { id: "urea", name: "Urea", amount: 0.002, unit: "lb", analysis: { N: 46 } },
          { id: "sop", name: "Sulfate of potash", amount: 0.1, unit: "lb", analysis: { K: 50 } },
        ],
      });
      send({
        season, stage, designation: "broadcast", varietalIds: ["v0", "v1"],
        lines: [{ id: "gypsum", name: "Gypsum", amount: 0.1, unit: "lb", analysis: { Ca: 23 } }],
      });
      send({
        season, stage, designation: "foliar", varietalIds: ["v2"],
        lines: [{ id: "zinc", name: "Zinc sulfate", amount: 0.004, unit: "g", analysis: { Zn: 100 } }],
      });

      if (stage === "Dormant") {
        const row = seasonTable(doc, "field", season).find((item) => item.nutrient === "N")!;
        const strip = stripModel(row, "Dormant", "wine", "soil");
        mark(`${season} Dormant N hatch`, strip?.hatch === true, `hatch ${strip?.hatch}`);
        mark(`${season} Dormant N tag`, applyCue(doc, "field", season, "N", "soil", "Dormant").tag?.word === "Leaves off", applyCue(doc, "field", season, "N", "soil", "Dormant").tag?.word ?? "none");
      }
      if (stage === "Bloom") {
        mark(`${season} Bloom N good`, applyCue(doc, "field", season, "N", "soil", "Bloom").tag?.word === "Good time", "tag");
        const row = seasonTable(doc, "field", season).find((item) => item.nutrient === "N")!;
        mark(`${season} Bloom N no hatch`, stripModel(row, "Bloom", "wine", "soil")?.hatch === false, "hatch");
      }
    }

    send({
      season, stage: "Bloom", designation: "broadcast", varietalIds: [],
      lines: [{ id: "oversop", name: "Sulfate of potash", amount: 110, unit: "lb", analysis: { K: 50 } }],
    });
    const k = seasonTable(doc, "field", season).find((item) => item.nutrient === "K")!;
    const kStrip = stripModel(k, "Bloom", scopeCrop(doc, "field"));
    // QF-6: no saved yield means no K plan, so the send is not over plan.
    mark(`${season} K over glow`, k.plannedLb == null
      ? k.overLb == null && kStrip == null
      : (k.overLb ?? 0) > 0 ? (kStrip?.over ?? 0) > 0 && (kStrip?.fill ?? 0) === 1 : (kStrip?.fill ?? 1) < 1, `over ${k.overLb} fill ${kStrip?.fill}`);

    if (season === 2026) {
      const before = soilPicture(doc, "field").level.K ?? null;
      saveReport({
        id: "home-k", fieldId: doc.id, scopeId: "field", kind: "soil", tissue: "", timing: "",
        date: "2026-04-01", lab: "Home", method: "kit", depth: "1 ft", fileName: "", fileData: "",
        results: [{ nutrient: "K", value: "40", unit: "ppm", method: "kit" }],
        savedAt: "2026-04-01T00:00:00.000Z",
      });
      const kit = soilPicture(doc, "field").level.K ?? null;
      saveReport({
        id: "lab-k", fieldId: doc.id, scopeId: "field", kind: "soil", tissue: "", timing: "",
        date: "2026-04-20", lab: "Valley", method: "Ammonium acetate", depth: "1 ft", fileName: "", fileData: "",
        results: [{ nutrient: "K", value: "60", unit: "ppm", method: "Ammonium acetate" }],
        savedAt: "2026-04-20T00:00:00.000Z",
      });
      doc = step(doc, {
        id: "soil-log", fieldId: doc.id, type: "soil.upsert", baseVersion: doc.version,
        entry: { id: "soil-home", date: "2026-04-01", kind: "soil", varietalId: "", lab: "Home", note: "kit", test: "kit", method: "Kit", element: "K", value: 40 },
      });
      const lab = soilPicture(doc, "field").level.K ?? null;
      mark("kit does not class K", kit == null, `kit ${kit} before ${before}`);
      mark("lab overrides kit", lab === "Low", `lab ${lab}`);

      const bBefore = seasonTable(doc, "field", 2026).find((item) => item.nutrient === "B")!;
      send({
        season: 2026, stage: "Shoot", designation: "foliar", varietalIds: [],
        lines: [{ id: "solubor-early", name: "Solubor", amount: 10, unit: "g", analysis: { B: 20 } }],
      });
      const bIgnored = seasonTable(doc, "field", 2026).find((item) => item.nutrient === "B")!;
      mark("foliar B ignored before a low petiole", Math.abs(bIgnored.appliedLb - bBefore.appliedLb) < 1e-9, `before ${bBefore.appliedLb} after ${bIgnored.appliedLb}`);

      saveReport({
        id: "pet-b", fieldId: doc.id, scopeId: "field", kind: "tissue", tissue: "petiole", timing: "bloom",
        date: "2026-05-20", lab: "Lab", method: "", depth: "", fileName: "", fileData: "",
        results: [{ nutrient: "B", value: "20", unit: "ppm" }],
        savedAt: "2026-05-20T00:00:00.000Z",
      });
      const bLow = seasonTable(doc, "field", 2026).find((item) => item.nutrient === "B")!;
      mark("low petiole B is the 16 oz plan", bLow.plan.level === "Low" && bLow.plan.from === "tissue" && Math.abs((bLow.plan.lbPerAc ?? 0) - 1) < 1e-6, `level ${bLow.plan.level} rate ${bLow.plan.lbPerAc}`);
      mark("that same foliar B now fills the strip", bLow.appliedLb > bIgnored.appliedLb + 1e-6, `applied ${bLow.appliedLb}`);
      const bStrip = stripModel(bLow, "Bloom", "wine");
      mark("B build strip", bStrip?.build === true && (bStrip.fill > 0), `build ${bStrip?.build} fill ${bStrip?.fill}`);

      saveReport({
        id: "leaf-zn", fieldId: doc.id, scopeId: "field", kind: "tissue", tissue: "blade", timing: "veraison",
        date: "2026-08-15", lab: "Lab", method: "", depth: "", fileName: "", fileData: "",
        results: [{ nutrient: "Zn", value: "10", unit: "ppm" }],
        savedAt: "2026-08-15T00:00:00.000Z",
      });
      const zn = seasonTable(doc, "field", 2026).find((item) => item.nutrient === "Zn")!;
      mark("veraison leaf is stored and bloom window still gates the plan", zn.plan.level !== "Low", `level ${zn.plan.level}`);
    }

    if (season < 2028) {
      const tonsEach = season === 2026 ? 2 : 1.5;
      const brixTenths = season === 2026 ? 246 : 238;
      const ph = season === 2026 ? 3.5 : 3.4;
      for (const id of ["v0", "v1", "v2", "v3"]) {
        const snap = plantedSnapshot(doc, id);
        doc = step(doc, {
          id: `harv-${season}-${id}`, fieldId: doc.id, type: "harvest.upsert", baseVersion: doc.version,
          record: {
            id: `pick-${season}-${id}`, date: `${season}-09-20`, varietalId: id, tons: tonsEach,
            plantedAcres: snap.acres > 0 ? snap.acres : 0.455, plantedVines: Math.max(1, Math.round(snap.vines)), brixTenths,
          },
        });
        doc = step(doc, {
          id: `ripe-${season}-${id}`, fieldId: doc.id, type: "ripeness.upsert", baseVersion: doc.version,
          sample: { id: `ripe-${season}-${id}`, date: `${season}-09-20`, varietalId: id, brixTenths, ph, ta: null, berries: null, method: "harvest" },
        });
      }
    } else {
      const blank = harvestIssues(doc, {
        id: "pick-2028", date: "2028-09-20", varietalId: "v0", tons: 0,
        plantedAcres: 1.82, plantedVines: 1,
      });
      mark("season 3 zero tons is refused and the pick stays blank", blank != null, blank ?? "accepted");
    }

    const table = seasonTable(doc, "field", season);
    const n = table.find((item) => item.nutrient === "N")!;
    const figures = seasonScopeFigures(doc, "soil", "field", season, n.plannedLb, n.plan.lbPerAc, "N");
    const strip = stripModel(n, fieldStage(doc, season) ?? "Post", "wine");
    endState.set(season, {
      nApplied: n.appliedLb,
      nLeft: n.leftLb ?? -1,
      nFill: strip?.fill ?? -1,
      kOver: k.overLb ?? 0,
      bApplied: table.find((item) => item.nutrient === "B")!.appliedLb,
    });
    const soilOnly = appliedRead(doc, "soil", "field", "N", season).amount;
    mark(`${season} soil Left is plan minus soil applied`, Math.abs((figures.left ?? -1) - Math.max(0, (figures.planned ?? 0) - (figures.applied ?? 0))) < 1e-6 || (figures.over ?? 0) > 0, `planned ${figures.planned} applied ${figures.applied} left ${figures.left}`);
    mark(`${season} N applied matches the soil ledger`, Math.abs(n.appliedLb - soilOnly) < 1e-6, `table ${n.appliedLb} ledger ${soilOnly}`);
    void MACRO;
  }

  for (const season of SEASONS) {
    const fresh = seasonTable(doc, "field", season);
    const saved = endState.get(season)!;
    mark(`${season} Applied stays put`, Math.abs(fresh.find((item) => item.nutrient === "N")!.appliedLb - saved.nApplied) < 1e-6, `${fresh.find((item) => item.nutrient === "N")!.appliedLb}`);
    const dated = doc.fertilizers.filter((row) => (row.nutrients?.N ?? 0) > 0 && row.date.startsWith(String(season)));
    const foreign = dated.filter((row) => !row.date.startsWith(String(season)));
    mark(`${season} N rows are only that year`, dated.length > 0 && foreign.length === 0, `${dated.length} rows`);
  }
  const y2027 = planYieldLine(doc, "v0", 2027);
  const y2028 = planYieldLine(doc, "v0", 2028);
  const y2029 = planYieldLine(doc, "v0", 2029);
  mark("2027 yield is only the 2026 pick", y2027.label.includes("2026"), y2027.label);
  mark("2028 yield is only the 2027 pick", y2028.label.includes("2027"), y2028.label);
  mark("a blank 2028 pick does not erase 2027", y2029.label.includes("2027"), y2029.label);
  const compare = seasonCompare({ doc, scopeId: "field", season: 2027, other: 2026, volumeUnit: "gal" });
  mark("compare yield is not doubled", compare.yield.right === "8 t" && compare.yield.left === "6 t", `${compare.yield.left} vs ${compare.yield.right}`);

  mark("stock deducted once and matches the sends", Math.abs(drawn - sentQty) < 1e-6, `drawn ${drawn} sent ${sentQty} on hand urea ${onHand(ledger, "urea")}`);

  const tiny = formatShownNumber(0.004);
  mark("0.004 g keeps two significant figures", tiny === "0.004", tiny);
  const feed = timelineRows(doc, "field", 2026).filter((row) => row.type === "send" && row.mark === "foliar");
  mark("foliar feed shows grams, not zero", feed.some((row) => row.right.includes("0.004") || row.right.includes("g/ac")), feed[0]?.right ?? "none");
  mark("designations are on the log", timelineRows(doc, "field", 2026).some((row) => row.sub.startsWith("Fertigation")) && timelineRows(doc, "field", 2026).some((row) => row.sub.startsWith("Broadcast")), "subs");

  const fieldN = appliedRead(doc, "soil", "field", "N", 2026).amount;
  const parts = NAMES.map((_, index) => appliedRead(doc, "soil", `v${index}`, "N", 2026).amount);
  mark("a whole-field send does not copy its full mass onto each varietal", parts.every((part) => part < fieldN - 1e-6), `field ${fieldN} parts ${parts.join(", ")}`);
  const v0 = doc.fertilizers.find((row) => row.varietalId === "v0" && (row.nutrients?.N ?? 0) > 0);
  const eventSum = v0
    ? doc.fertilizers.filter((row) => row.eventId === v0.eventId).reduce((sum, row) => sum + (row.nutrients?.N ?? 0), 0)
    : 0;
  const share = v0?.nutrients?.N ?? 0;
  mark("varietal share is the allocation, not the full send", v0 != null && share < eventSum - 1e-9, `share ${share} full ${eventSum}`);

  const foliarN = appliedRead(doc, "foliar", "field", "N", 2026).amount;
  mark("foliar grams never move soil N", foliarN === 0 || Math.abs(endState.get(2026)!.nApplied - appliedRead(doc, "soil", "field", "N", 2026).amount) < 1e-9, `foliar N g ${foliarN}`);
  mark("2027 has no low B, so foliar B stays off the strip", endState.get(2027)!.bApplied === 0, String(endState.get(2027)!.bApplied));

  const ver = stageCard(doc, 2026, "Veraison");
  mark("stage card still matches Veraison", ver?.rows.some((row) => row.nutrient === "N" && /Late|Skip/.test(row.memo)) === true, ver?.rows.find((row) => row.nutrient === "N")?.memo ?? "");
  const bar = read("../../components/field/stage-bar.tsx");
  mark("the bloom-check row is not on the plan top", bar.indexOf("<StageCheckDock") === -1, "dock");
  mark("an advance opens the card", bar.includes("if (forward) setCard(target)"), "dialog");
  const harvestCard = read("../../components/field/harvest-record.tsx");
  mark("leaving Harvest asks for yield, Brix and pH", /Harvest amount/.test(harvestCard) && /Harvest brix/.test(harvestCard) && /Harvest pH/.test(harvestCard), "form");

  const live = [
    read("../../components/field/plan-screen.tsx"),
    read("../../components/apply/ApplyComposer.tsx"),
    read("../../components/apply/FoliarBudget.tsx"),
    read("../../components/field/field-app.tsx"),
  ].join("\n");
  mark("no foliar budget or route toggle on Plan or Apply", !/Foliar budget|Foliar · g\/ac|aria-label="Route"|aria-label="Budget"/.test(live), "scan");
  mark("no EST on the plan screen", !/EST = crop estimate|<sup>EST<\/sup>|children: `EST`/.test(live), "est");
  mark("the old nutrient screen is gone", !read("../../components/field/field-app.tsx").includes("nutrient-screen") && !read("../../components/field/field-app.tsx").includes("fk-page"), "gone");
  mark("grams keep two significant figures", formatMass(0.004, "g") === "0.004" && formatShownNumber(0.004) === "0.004", formatMass(0.004, "g"));

  console.log(checks.map((row) => `${row.pass ? "PASS" : "FAIL"}\t${row.name}\t${row.detail}`).join("\n"));
  const failed = checks.filter((row) => !row.pass);
  assert.equal(failed.length, 0, failed.map((row) => `${row.name}: ${row.detail}`).join("\n"));
});
