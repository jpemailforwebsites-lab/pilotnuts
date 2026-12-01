import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parsePositionedLab } from "./lab-read.ts";
import { extractLabLayout } from "./soil-pdf.ts";

async function readTissue(name: string) {
  const bytes = readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const { items } = await extractLabLayout(data);
  return parsePositionedLab(items, "tissue");
}

function field(sample: { fields: { field: string; value: string }[] } | undefined, name: string): string | undefined {
  return sample?.fields.find((row) => row.field === name)?.value;
}

test("Agro-One: 2 samples, one per page, dry-matter sulfur", async () => {
  const read = await readTissue("agroone-petiole.pdf");
  assert.ok(read);
  assert.equal(read!.samples.length, 2);
  const marquette = read!.samples.find((sample) => /marquette/i.test(sample.label));
  const louise = read!.samples.find((sample) => /louise/i.test(sample.label));
  assert.ok(marquette);
  assert.ok(louise);
  assert.equal(field(marquette, "N"), "0.75");
  assert.equal(field(louise, "N"), "0.74");
  assert.equal(field(marquette, "S"), "0.22");
  assert.equal(field(louise, "S"), "0.09");
  assert.equal(read!.samples[0], marquette);
  assert.equal(read!.samples[1], louise);
});

test("A&L Western: 5 samples in printed order", async () => {
  const read = await readTissue("al-western-tissue.pdf");
  assert.ok(read);
  assert.equal(read!.samples.length, 5);
  const nitrogen = read!.samples.map((sample) => field(sample, "N"));
  assert.deepEqual(nitrogen, ["2.81", "2.53", "2.74", "2.78", "3.08"]);
  assert.deepEqual(read!.samples.map((sample) => sample.label), ["EAST", "MIDL", "WEST", "OLD", "ROOT"]);
});

test("READER_VERSION bumped for page re-read", () => {
  const client = readFileSync(new URL("./lab-read.ts", import.meta.url), "utf8");
  const server = readFileSync(new URL("./lab-read.server.ts", import.meta.url), "utf8");
  assert.match(client, /2026-12-01-vision6/);
  assert.match(server, /2026-12-01-vision6/);
  assert.match(client, /row\.y - prev\.y > 500/);
  assert.match(client, /preferDryMatter/);
});
