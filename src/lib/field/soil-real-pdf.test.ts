import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { parsePositionedLab, rememberLabRead, cachedLabRead } from "./lab-read.ts";

async function itemsOf(path: string | URL) {
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs") as { WorkerMessageHandler?: unknown };
  const host = globalThis as { pdfjsWorker?: { WorkerMessageHandler?: unknown } };
  if (worker.WorkerMessageHandler) host.pdfjsWorker = { WorkerMessageHandler: worker.WorkerMessageHandler };
  const data = new Uint8Array(readFileSync(path));
  const doc = await getDocument({ data, isEvalSupported: false }).promise;
  const page = await doc.getPage(1);
  const content = await page.getTextContent();
  const raw = content.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>;
  return raw.map((item) => {
    const transform = item.transform ?? [];
    const a = transform[0] ?? 0;
    const b = transform[1] ?? 0;
    const rotated = Math.abs(a) < Math.abs(b);
    return {
      str: item.str ?? "",
      x: rotated ? (transform[5] ?? 0) : (transform[4] ?? 0),
      y: rotated ? (transform[4] ?? 0) : (transform[5] ?? 0),
      height: item.height || Math.abs(rotated ? b : (transform[3] ?? 0)) || 10,
    };
  });
}

test("Great Lakes real PDF: two samples, right columns, blanks blank", async () => {
  const items = await itemsOf(new URL("./fixtures/aandl-greatlakes-berry.pdf", import.meta.url));
  const read = parsePositionedLab(items, "soil");
  assert.ok(read);
  assert.equal(read!.samples.length, 2);
  const one = read!.samples[0]!;
  const two = read!.samples[1]!;
  const val = (sample: typeof one, field: string) => sample.fields.find((f) => f.field === field)?.value;
  assert.equal(val(one, "pH"), "6.4");
  assert.equal(val(one, "Buffer pH"), "6.9");
  assert.equal(val(one, "OM"), "2.6");
  assert.equal(val(one, "P"), "6");
  assert.equal(val(one, "K"), "61");
  assert.equal(val(one, "Mg"), "260");
  assert.equal(val(one, "Ca"), "1050");
  assert.equal(val(one, "CEC"), "8.8");
  assert.equal(val(two, "pH"), "6.8");
  assert.equal(val(two, "Buffer pH"), undefined);
  assert.equal(val(two, "OM"), "3.3");
  assert.equal(val(two, "P"), "6");
  assert.equal(val(two, "K"), "84");
  assert.equal(val(two, "Mg"), "330");
  assert.equal(val(two, "Ca"), "1250");
  assert.equal(val(two, "CEC"), "9.5");
  for (const sample of [one, two]) {
    for (const field of ["S", "Zn", "Mn", "Fe", "Cu", "B"]) assert.equal(val(sample, field), undefined, field);
  }
});

test("Agvise real PDF: one sample with depth layers, 0-6 has all, deeper only own, no copy", async () => {
  const items = await itemsOf(new URL("./fixtures/agvise-k17-g1.pdf", import.meta.url));
  const read = parsePositionedLab(items, "soil");
  assert.ok(read);
  assert.equal(read!.samples.length, 1, "depth report is one sample");
  const sample = read!.samples[0]!;
  assert.ok(sample.layers && sample.layers.length >= 3, "has depth layers");
  const layer = (depth: string) => sample.layers!.find((l) => l.depth.startsWith(depth));
  const top = layer("0-6")!;
  const mid = layer("6-24")!;
  const full = layer("0-24")!;
  assert.ok(top && mid && full);
  const val = (fields: typeof top.fields, field: string) => fields.find((f) => f.field === field)?.value;
  // 0-6": all nutrients
  assert.equal(val(top.fields, "Nitrate-N"), "17");
  assert.equal(val(top.fields, "pH"), "8.3");
  assert.equal(val(top.fields, "Soluble salts"), "0.41");
  assert.equal(val(top.fields, "S"), "34");
  assert.ok(val(top.fields, "P") || val(top.fields, "Olsen P"));
  assert.equal(val(top.fields, "K"), "247");
  assert.equal(val(top.fields, "OM"), "4.5");
  assert.equal(val(top.fields, "B"), "1.9");
  assert.equal(val(top.fields, "Zn"), "0.49");
  // 6-24": only its own: nitrate 12, S 204, salts 0.36, pH 8.6. Never copied 0-6 values.
  assert.equal(val(mid.fields, "Nitrate-N"), "12");
  assert.equal(val(mid.fields, "S"), "204");
  assert.equal(val(mid.fields, "Soluble salts"), "0.36");
  assert.equal(val(mid.fields, "pH"), "8.6");
  assert.equal(val(mid.fields, "P"), undefined);
  assert.equal(val(mid.fields, "K"), undefined);
  assert.equal(val(mid.fields, "OM"), undefined);
  assert.equal(val(mid.fields, "CEC"), undefined);
  assert.equal(val(mid.fields, "B"), undefined);
  assert.equal(val(mid.fields, "Zn"), undefined);
  // 0-24": nitrate 29, Cl 52, kept exactly as printed. Never used for vine N.
  assert.equal(val(full.fields, "Nitrate-N"), "29");
  assert.equal(val(full.fields, "Cl"), "52");
  assert.equal(val(full.fields, "P"), undefined);
  assert.equal(val(full.fields, "K"), undefined);
  for (const layer of sample.layers!) {
    assert.equal(layer.fields.find((f) => f.field === "Buffer pH"), undefined);
  }
  assert.equal(sample.fields.find((f) => f.field === "Ca"), undefined);
});

test("Agvise depth tabs: shallow to deep, 0-6 opens first, 0-24 total last", async () => {
  const items = await itemsOf(new URL("./fixtures/agvise-k17-g1.pdf", import.meta.url));
  const read = parsePositionedLab(items, "soil");
  assert.ok(read);
  assert.equal(read!.samples.length, 1);
  const layers = read!.samples[0]!.layers!;
  assert.ok(layers && layers.length >= 3);
  assert.equal(layers[0]!.depth, '0-6"');
  assert.equal(layers[1]!.depth, '6-24"');
  assert.equal(layers[2]!.depth, '0-24"');
  assert.equal(read!.samples[0]!.fields.find((f) => f.field === "Nitrate-N")?.value, "17");
});

test("Agvise live path: positioned parse yields layers, cache round-trip keeps them", async () => {
  const items = await itemsOf(new URL("./fixtures/agvise-k17-g1.pdf", import.meta.url));
  const read = parsePositionedLab(items, "soil");
  assert.ok(read);
  assert.equal(read!.samples.length, 1);
  const sample = read!.samples[0]!;
  assert.ok(sample.layers && sample.layers.length >= 3, "live positioned path must produce depth layers");
  const depths = sample.layers!.map((l) => l.depth);
  assert.ok(depths.some((d) => d.startsWith("0-6")));
  assert.ok(depths.some((d) => d.startsWith("6-24")));
  assert.ok(depths.some((d) => d.startsWith("0-24")));
  const fakeHash = "a".repeat(64);
  rememberLabRead(fakeHash, "soil", read!);
  const cached = cachedLabRead(fakeHash, "soil");
  assert.ok(cached);
  assert.equal(cached!.samples.length, 1);
  assert.ok(cached!.samples[0]!.layers && cached!.samples[0]!.layers!.length >= 3, "cache must preserve layers");
  const cachedDepths = cached!.samples[0]!.layers!.map((l) => l.depth);
  assert.deepEqual(cachedDepths.sort(), depths.sort());
});

test("Ward-1 Expand: one sample, no depth tabs, real values not sample-ID", async () => {
  const items = await itemsOf(new URL("./fixtures/ward-1-expand.pdf", import.meta.url));
  const read = parsePositionedLab(items, "soil");
  assert.ok(read);
  assert.equal(read!.samples.length, 1);
  const s = read!.samples[0]!;
  assert.equal(s.layers, undefined);
  const v = (f: string) => s.fields.find((x) => x.field === f)?.value;
  assert.equal(v("pH"), "7.8");
  assert.equal(v("Soluble salts"), "0.44");
  assert.equal(v("OM"), "4.7");
  assert.equal(v("Nitrate-N"), "1.1");
  assert.equal(v("P"), "5.1");
  assert.equal(v("K"), "229");
  assert.equal(v("Ca"), "4566");
  assert.equal(v("Mg"), "259");
  assert.equal(v("Na"), "12");
  assert.equal(v("S"), "8.0");
});

test("Ward-2 Petite Verdot: one sample, no tabs", async () => {
  const items = await itemsOf(new URL("./fixtures/ward-2.pdf", import.meta.url));
  const read = parsePositionedLab(items, "soil");
  assert.ok(read);
  assert.equal(read!.samples.length, 1);
  assert.equal(read!.samples[0]!.layers, undefined);
  const v = (f: string) => read!.samples[0]!.fields.find((x) => x.field === f)?.value;
  assert.equal(v("pH"), "8.3");
  assert.equal(v("Soluble salts"), "0.16");
  assert.equal(v("OM"), "2.5");
  assert.equal(v("Nitrate-N"), "0.9");
  assert.equal(v("P"), "5.4");
  assert.equal(v("K"), "320");
  assert.equal(v("Ca"), "1791");
  assert.equal(v("Mg"), "132");
  assert.equal(v("S"), "6.2");
});

test("Ward-3 Carignan: two samples, no depth tabs", async () => {
  const items = await itemsOf(new URL("./fixtures/ward-3.pdf", import.meta.url));
  const read = parsePositionedLab(items, "soil");
  assert.ok(read);
  assert.equal(read!.samples.length, 2);
  for (const s of read!.samples) assert.equal(s.layers, undefined);
  // Printed order: R26P14 (pH 7.9) first, R30P64 (pH 7.0) second
  assert.equal(read!.samples[0]!.fields.find((f) => f.field === "pH")?.value, "7.9");
  assert.equal(read!.samples[1]!.fields.find((f) => f.field === "pH")?.value, "7.0");
  const byPh = (ph: string) => read!.samples.find((s) => s.fields.find((f) => f.field === "pH")?.value === ph)!;
  const s1 = byPh("7.9");
  const s2 = byPh("7.0");
  assert.equal(s1.fields.find((f) => f.field === "S")?.value, "5.4");
  assert.equal(s2.fields.find((f) => f.field === "S")?.value, "10.0");
  assert.equal(s1.fields.find((f) => f.field === "K")?.value, "270");
  assert.equal(s1.fields.find((f) => f.field === "OM")?.value, "3.1");
  assert.equal(s2.fields.find((f) => f.field === "K")?.value, "331");
  assert.equal(s2.fields.find((f) => f.field === "OM")?.value, "3.4");
  assert.equal(s2.fields.find((f) => f.field === "P")?.value, "4.7");
});

test("Ward-4 Cabernet: one sample, no tabs", async () => {
  const items = await itemsOf(new URL("./fixtures/ward-4.pdf", import.meta.url));
  const read = parsePositionedLab(items, "soil");
  assert.ok(read);
  assert.equal(read!.samples.length, 1);
  assert.equal(read!.samples[0]!.layers, undefined);
  const v = (f: string) => read!.samples[0]!.fields.find((x) => x.field === f)?.value;
  assert.equal(v("pH"), "7.6");
  assert.equal(v("Soluble salts"), "0.42");
  assert.equal(v("OM"), "3.8");
  assert.equal(v("Nitrate-N"), "0.6");
  assert.equal(v("P"), "4.8");
  assert.equal(v("K"), "277");
  assert.equal(v("Ca"), "3387");
  assert.equal(v("Mg"), "220");
  assert.equal(v("Na"), "12");
  assert.equal(v("S"), "8.6");
});

test("Ward live path: cache round-trip keeps S and printed sample order", async () => {
  const cases = [
    { file: "ward-1-expand.pdf", hash: "b".repeat(64), samples: 1, s: ["8.0"] },
    { file: "ward-2.pdf", hash: "c".repeat(64), samples: 1, s: ["6.2"] },
    { file: "ward-3.pdf", hash: "d".repeat(64), samples: 2, s: ["5.4", "10.0"] },
    { file: "ward-4.pdf", hash: "e".repeat(64), samples: 1, s: ["8.6"] },
  ];
  for (const c of cases) {
    const items = await itemsOf(new URL(`./fixtures/${c.file}`, import.meta.url));
    const read = parsePositionedLab(items, "soil");
    assert.ok(read, c.file);
    assert.equal(read!.samples.length, c.samples, c.file);
    for (const s of read!.samples) assert.equal(s.layers, undefined, c.file);
    if (c.file === "ward-3.pdf") {
      assert.equal(read!.samples[0]!.fields.find((f) => f.field === "pH")?.value, "7.9");
      assert.equal(read!.samples[1]!.fields.find((f) => f.field === "pH")?.value, "7.0");
    }
    rememberLabRead(c.hash, "soil", read!);
    const cached = cachedLabRead(c.hash, "soil");
    assert.ok(cached, c.file);
    assert.equal(cached!.samples.length, c.samples, c.file);
    const got = cached!.samples.map((s) => s.fields.find((f) => f.field === "S")?.value);
    assert.deepEqual(got, c.s, c.file);
    if (c.file === "ward-3.pdf") {
      assert.equal(cached!.samples[0]!.fields.find((f) => f.field === "pH")?.value, "7.9");
      assert.equal(cached!.samples[1]!.fields.find((f) => f.field === "pH")?.value, "7.0");
    }
  }
});
