import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { foliarLeafLines, foliarLeafText } from "../lab-analyzer/plan-chips.ts";
import type { LabReport } from "./plan-evidence.ts";

function report(kind: "soil" | "tissue", results: LabReport["results"], over: Partial<LabReport> = {}): LabReport {
  return {
    id: "r",
    fieldId: "f",
    scopeId: "v",
    kind,
    tissue: kind === "tissue" ? "petiole" : "",
    timing: kind === "tissue" ? "bloom" : "",
    date: "2026-04-04",
    lab: "Lab",
    method: "",
    depth: "",
    fileName: "",
    fileData: "",
    results,
    savedAt: "2026-04-05T00:00:00.000Z",
    ...over,
  };
}

test("leaf line shows for a petiole read and hides when none", () => {
  const petiole = report("tissue", [
    { nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" },
    { nutrient: "Mn", value: "134", unit: "ppm", rangeText: "50–301" },
  ]);
  const lines = foliarLeafLines(petiole);
  assert.deepEqual(lines.map((line) => line.key), ["N", "Mn"]);
  assert.equal(foliarLeafText(lines[0]!), "4.33%");
  assert.equal(foliarLeafText(lines[1]!), "134 ppm");
  assert.equal(lines.find((line) => line.key === "P"), undefined);
  assert.deepEqual(foliarLeafLines(report("soil", [{ nutrient: "N", value: "9", unit: "ppm" }])), []);
  assert.deepEqual(foliarLeafLines(report("tissue", [])), []);
  const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  assert.match(plan, /row\.kind === "tissue"/);
  assert.match(plan, /foliarByKey\.get\(row\.nutrient\)/);
  assert.match(plan, /data-plan-chip=\{row\.nutrient\} aria-hidden="true"/);
  assert.match(plan, /stageIconSrc\("Shoot"\)/);
});

test("leaf line color follows the petiole flag: red low, OK green", () => {
  const lines = foliarLeafLines(report("tissue", [
    { nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" },
    { nutrient: "Mg", value: "0.51", unit: "%", rangeText: "0.3–1" },
    { nutrient: "Fe", value: "471", unit: "ppm", rangeText: "50–301" },
  ]));
  assert.equal(lines.find((line) => line.key === "N")?.status, "LOW");
  assert.equal(lines.find((line) => line.key === "Mg")?.status, "OK");
  assert.equal(lines.find((line) => line.key === "Fe")?.status, "HIGH");
  assert.equal(foliarLeafText(lines.find((line) => line.key === "Mg")!), "0.51%");
  assert.equal(foliarLeafText(lines.find((line) => line.key === "Fe")!), "471 ppm");
  const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../season-ui.css", import.meta.url), "utf8");
  assert.match(plan, /className=\{`sp-leaf is-\$\{leaf\.status\.toLowerCase\(\)\}`\}/);
  assert.match(css, /\.sp-leaf\.is-low,\.sp-leaf\.is-high\{color:#e07060\}/);
  assert.match(css, /\.sp-leaf\.is-ok\{color:#3dba6a\}/);
});

test("Add to plan flight carries the foliar leaf line", () => {
  const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
  const results = readFileSync(new URL("../../components/field/lab-results.tsx", import.meta.url), "utf8");
  assert.equal(plan.match(/foliar: report\.kind === "tissue"/g)?.length, 2);
  assert.match(plan, /<PlanChipFlight chips=\{flight\.chips\} foliar=\{flight\.foliar\} onDone=\{finishFlight\} \/>/);
  assert.match(results, /props\.foliar \? <img src=\{stageIconSrc\("Shoot"\)\} alt="" width=\{14\} height=\{14\} \/> : null/);
  assert.match(results, /props\.foliar \? item\.label\.replace\(\/ \(LOW\|OK\|HIGH\)\$\/, ""\) : item\.label/);
  assert.match(results, /item\.status === "OK" \? "#3dba6a" : "#e07060"/);
});
