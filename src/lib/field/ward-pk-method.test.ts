import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { classifySoil } from "./soil-class.ts";
import { cachedLabRead, parsePositionedLab, rememberLabRead } from "./lab-read.ts";
import { planFact } from "./season-plan.ts";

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

test("ward-2.pdf: P is Olsen and Low, K is 0, budget has a P row", async () => {
  const items = await itemsOf(new URL("./fixtures/ward-2.pdf", import.meta.url));
  const read = parsePositionedLab(items, "soil");
  assert.ok(read);
  const sample = read!.samples[0]!;
  const p = sample.fields.find((row) => row.field === "P" || row.field === "Olsen P");
  const k = sample.fields.find((row) => row.field === "K");
  assert.equal(p?.value, "5.4");
  assert.equal(p?.method, "Olsen");
  assert.equal(k?.value, "320");
  assert.equal(k?.method, "Ammonium acetate");
  assert.equal(classifySoil({ nutrient: "P", value: 5.4, unit: "ppm", method: "Olsen" }).level, "Low");
  const fact = planFact({ nutrient: "P", crop: "wine", own: null, level: "Low", from: "soil", yieldTons: 5, soilPpm: 5.4, yieldKnown: true, yieldLabel: "5 t/ac" });
  assert.ok(fact.lbPerAc != null && fact.lbPerAc > 0);
  assert.equal(planFact({ nutrient: "K", crop: "wine", own: null, level: "High", from: "soil", yieldTons: 5, soilPpm: 320, yieldKnown: true, yieldLabel: "5 t/ac" }).lbPerAc, 0);
  const hash = "a".repeat(64);
  rememberLabRead(hash, "soil", read!);
  assert.equal(cachedLabRead(hash, "soil")?.samples[0]?.fields.find((row) => row.field === "P")?.method, "Olsen");
});
