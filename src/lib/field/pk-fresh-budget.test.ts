import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { analyzeSample } from "../lab-analyzer/engine.ts";
import type { LabSheet, LabValue } from "../lab-analyzer/types.ts";
import { parsePositionedLab } from "./lab-read.ts";
import { pkSoilClassAndBudget, planFact } from "./season-plan.ts";

async function itemsOf(path: string | URL) {
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs") as { WorkerMessageHandler?: unknown };
  const host = globalThis as { pdfjsWorker?: { WorkerMessageHandler?: unknown } };
  if (worker.WorkerMessageHandler) host.pdfjsWorker = { WorkerMessageHandler: worker.WorkerMessageHandler };
  const data = new Uint8Array(readFileSync(path));
  const doc = await getDocument({ data, isEvalSupported: false }).promise;
  const page = await doc.getPage(1);
  const content = await page.getTextContent();
  const raw = content.items as Array<{ str?: string; transform?: number[]; height?: number }>;
  return raw.map((item) => {
    const transform = item.transform ?? [];
    return { str: item.str ?? "", x: transform[4] ?? 0, y: transform[5] ?? 0, height: item.height || 10 };
  });
}

test("fresh ward-2 analysis shows P Low with a P row", async () => {
  const items = await itemsOf(new URL("./fixtures/ward-2.pdf", import.meta.url));
  const read = parsePositionedLab(items, "soil");
  assert.ok(read);
  const values: Record<string, LabValue> = {};
  for (const row of read!.samples[0]!.fields) {
    const num = Number(row.value);
    if (!Number.isFinite(num)) continue;
    const key = row.field === "Olsen P" ? "P" : row.field;
    if (key !== "P" && key !== "K") continue;
    values[key] = { value: num, unit: "ppm", ...(row.method ? { method: row.method } : {}) };
  }
  assert.equal(values.P?.method, "Olsen");
  assert.equal(values.P?.value, 5.4);
  const sheet: LabSheet = {
    id: "w", name: "Petite Verdot", lab: "Ward", type: "soil", date: "2026-11-11",
    stage: "Soil", variety: "Petite Verdot", values, pH: null,
  };
  const analysis = analyzeSample(sheet);
  const p = analysis.allNutrients.find((row) => row.key === "P");
  assert.equal(p?.needsAction, true);
  assert.match(p?.rangeText ?? "", /6/);
  assert.equal(pkSoilClassAndBudget("P", p!.value, null).lbPerAc, 13.5);
  const screen = readFileSync(new URL("../../components/field/lab-results.tsx", import.meta.url), "utf8");
  const flow = readFileSync(new URL("../../components/field/terravine-flow.tsx", import.meta.url), "utf8");
  const importer = readFileSync(new URL("../../components/field/soil-lab-import.tsx", import.meta.url), "utf8");
  assert.match(screen, /pkSoilClassAndBudget/);
  assert.match(screen, /budgetSource/);
  assert.match(flow, /row\.method/);
  assert.match(importer, /method: row\.method/);
});

test("no yield still gives 13.5 lb P2O5/ac build-up; K 320 stays 0", () => {
  const p = pkSoilClassAndBudget("P", 5.4, null);
  assert.equal(p.level, "Low");
  assert.equal(p.lbPerAc, 13.5);
  assert.match(p.basis, /build-up/);
  const k = pkSoilClassAndBudget("K", 320, null);
  assert.equal(k.level, "High");
  assert.equal(k.lbPerAc, 0);
  const planned = planFact({
    nutrient: "P", crop: "wine", own: null, level: "Low", from: "soil",
    yieldTons: null, soilPpm: 5.4, yieldKnown: false, yieldLabel: "not saved",
  });
  assert.equal(planned.lbPerAc, 13.5);
  assert.match(planned.basis, /build-up/);
  assert.equal(planFact({
    nutrient: "K", crop: "wine", own: null, level: "High", from: "soil",
    yieldTons: null, soilPpm: 320, yieldKnown: false, yieldLabel: "not saved",
  }).lbPerAc, 0);
});
