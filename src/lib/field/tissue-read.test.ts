import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { parsePositionedLab } from "./lab-read.ts";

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

function valueOf(read: NonNullable<ReturnType<typeof parsePositionedLab>>, sample: number, field: string): string | undefined {
  return read.samples[sample]?.fields.find((row) => row.field === field)?.value;
}

test("Waypoint tissue: 1 sample, every printed value", async () => {
  const read = parsePositionedLab(await itemsOf(new URL("./fixtures/waypoint-tissue.pdf", import.meta.url)), "tissue");
  assert.ok(read);
  assert.equal(read!.samples.length, 1);
  const val = (field: string) => valueOf(read!, 0, field);
  assert.equal(val("N"), "4.33");
  assert.equal(val("S"), "0.41");
  assert.equal(val("P"), "0.24");
  assert.equal(val("K"), "3.43");
  assert.equal(val("Mg"), "0.51");
  assert.equal(val("Ca"), "3.58");
  assert.equal(val("Na"), "0.15");
  assert.equal(val("B"), "72");
  assert.equal(val("Zn"), "42");
  assert.equal(val("Mn"), "134");
  assert.equal(val("Fe"), "471");
  assert.equal(val("Cu"), "8");
  assert.equal(read!.samples[0]!.fields.find((row) => row.field === "N")?.unit, "%");
  assert.equal(read!.samples[0]!.fields.find((row) => row.field === "Zn")?.unit, "ppm");
});

test("Waters tissue: 1 sample, N K Cu found", async () => {
  const read = parsePositionedLab(await itemsOf(new URL("./fixtures/waters-tissue.pdf", import.meta.url)), "tissue");
  assert.ok(read);
  assert.equal(read!.samples.length, 1);
  assert.equal(valueOf(read!, 0, "N"), "3.71");
  assert.equal(valueOf(read!, 0, "K"), "1.57");
  assert.equal(valueOf(read!, 0, "Cu"), "15.1");
  assert.equal(read!.samples[0]!.fields.find((row) => row.field === "N")?.unit, "%");
  assert.equal(read!.samples[0]!.fields.find((row) => row.field === "Cu")?.unit, "ppm");
});

test("Agro-One petiole: 1 sample, .75 with no leading zero", async () => {
  const read = parsePositionedLab(await itemsOf(new URL("./fixtures/agroone-petiole.pdf", import.meta.url)), "tissue");
  assert.ok(read);
  assert.equal(read!.samples.length, 1);
  assert.equal(valueOf(read!, 0, "N"), "0.75");
  assert.equal(read!.samples[0]!.fields.find((row) => row.field === "N")?.unit, "%");
});

test("A&L Western tissue: 5 samples, N found on each", async () => {
  const read = parsePositionedLab(await itemsOf(new URL("./fixtures/al-western-tissue.pdf", import.meta.url)), "tissue");
  assert.ok(read);
  assert.equal(read!.samples.length, 5);
  const byLabel = new Map(read!.samples.map((sample) => [sample.label, sample.fields.find((row) => row.field === "N")?.value]));
  assert.equal(byLabel.get("EAST"), "2.81");
  assert.equal(byLabel.get("MIDL"), "2.53");
  assert.equal(byLabel.get("WEST"), "2.74");
  assert.equal(byLabel.get("OLD"), "2.78");
  assert.equal(byLabel.get("ROOT"), "3.08");
  for (const sample of read!.samples) {
    assert.equal(sample.fields.find((row) => row.field === "N")?.unit, "%");
  }
});

test("READER_VERSION bumped for tissue re-read", () => {
  const client = readFileSync(new URL("./lab-read.ts", import.meta.url), "utf8");
  const server = readFileSync(new URL("./lab-read.server.ts", import.meta.url), "utf8");
  assert.match(client, /2026-12-01-vision6/);
  assert.match(server, /2026-12-01-vision6/);
  assert.match(client, /kind === "tissue" \? parseTissueReport/);
});
