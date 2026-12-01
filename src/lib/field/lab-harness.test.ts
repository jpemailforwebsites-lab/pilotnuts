import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { provenLocalRead, type LabRead } from "./lab-read.ts";

const FIX = new URL("./fixtures/labs/", import.meta.url);

async function itemsOf(path: string) {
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

type ExpectedNutrient = { field: string; value: string; unit: string };
type ExpectedSample = { label: string; nutrients: ExpectedNutrient[] };

const FIELD_MAP: Record<string, string> = {
  "soil ph": "pH", "ph": "pH", "buffer index": "Buffer pH", "buffer ph": "Buffer pH",
  "organic matter": "OM", "om": "OM",
  "phosphorus p1 (weak bray)": "Bray P", "phosphorus nahco3-p (olsen method)": "Olsen P",
  "phosphorus": "P", "p": "P", "potassium k": "K", "potassium": "K", "k": "K",
  "magnesium mg": "Mg", "magnesium": "Mg", "mg": "Mg",
  "calcium ca": "Ca", "calcium": "Ca", "ca": "Ca",
  "sodium na": "Na", "sodium": "Na", "na": "Na",
  "nitrogen no3-n": "Nitrate-N", "nitrate-n": "Nitrate-N", "n": "Nitrate-N",
  "sulfur so4-s": "S", "sulfur": "S", "s": "S",
  "zinc zn": "Zn", "zinc": "Zn", "zn": "Zn",
  "manganese mn": "Mn", "manganese": "Mn", "mn": "Mn",
  "iron fe": "Fe", "iron": "Fe", "fe": "Fe",
  "copper cu": "Cu", "copper": "Cu", "cu": "Cu",
  "boron b": "B", "boron": "B", "b": "B",
  "chloride": "Cl", "cl": "Cl",
  "c.e.c.": "CEC", "cec": "CEC",
  "soluble salts": "Soluble salts", "salts": "Soluble salts",
};

function canonField(name: string): string | null {
  const key = name.toLowerCase().replace(/\s+/g, " ").trim();
  return FIELD_MAP[key] ?? null;
}

function parseExpectedMd(text: string): Map<string, ExpectedSample[]> {
  const map = new Map<string, ExpectedSample[]>();
  const sections = text.split(/^## \d+\. `/m).slice(1);
  for (const section of sections) {
    const fileMatch = section.match(/^([^`]+)\.pdf`/);
    if (!fileMatch) continue;
    const file = fileMatch[1] + ".pdf";
    const samples: ExpectedSample[] = [];
    const sampleBlocks = section.split(/^### Sample /m).slice(1);
    for (const block of sampleBlocks) {
      const label = block.split("\n")[0]!.trim();
      const nutrients: ExpectedNutrient[] = [];
      const rows = block.split("\n").filter((line) => line.startsWith("|") && !line.includes("---"));
      for (const row of rows.slice(1)) {
        const cells = row.split("|").map((c) => c.trim()).filter(Boolean);
        if (cells.length < 2) continue;
        const field = canonField(cells[0]!);
        if (!field) continue;
        const raw = cells[1]!.replace(/[A-Z*]+$/, "").trim(); // strip trailing ratings / **
        if (!raw || raw === "--" || raw === "L" || raw === "M" || raw === "H") continue;
        nutrients.push({ field, value: raw.replace(",", "."), unit: cells[2] || "" });
      }
      if (nutrients.length) samples.push({ label, nutrients });
    }
    if (samples.length) map.set(file, samples);
  }
  return map;
}

function parseWardExpected(text: string): Map<string, ExpectedSample[]> {
  const map = new Map<string, ExpectedSample[]>();
  const fields = ["pH", "Buffer pH", "Soluble salts", "Excess lime", "OM", "Nitrate-N", "Depth nitrate", "Olsen P", "K", "Ca", "Mg", "Na", "S", "Zn", "Fe", "Mn", "Cu", "B", "Cl", "CEC"];
  for (const line of text.split("\n")) {
    const m = line.match(/^(lab\d+)\s+.*?:\s+(.+)$/);
    if (!m) continue;
    const file = m[1] + ".pdf";
    const parts = m[2]!.split(",").map((s) => s.trim());
    const nutrients: ExpectedNutrient[] = [];
    fields.forEach((field, i) => {
      const val = parts[i];
      if (!val || val === "--" || val === "LOW" || val === "NONE") return;
      nutrients.push({ field, value: val, unit: "" });
    });
    const list = map.get(file) ?? [];
    list.push({ label: line.split(":")[0]!.trim(), nutrients });
    map.set(file, list);
  }
  return map;
}

function score(read: LabRead, expected: ExpectedSample[]): { right: string[]; wrong: string[]; missing: string[] } {
  const right: string[] = [];
  const wrong: string[] = [];
  const missing: string[] = [];
  const got = read.samples[0]?.fields ?? [];
  for (const exp of expected[0]?.nutrients ?? []) {
    const found = got.find((f) => f.field === exp.field || (exp.field === "P" && (f.field === "Olsen P" || f.field === "Bray P")));
    if (!found) { missing.push(`${exp.field}=${exp.value}`); continue; }
    const gv = found.value.replace(/^0+(?=\d)/, "");
    const ev = exp.value.replace(/^0+(?=\d)/, "");
    if (gv === ev || parseFloat(gv) === parseFloat(ev)) right.push(`${exp.field}=${ev}`);
    else wrong.push(`${exp.field} expected ${ev} got ${gv}`);
  }
  return { right, wrong, missing };
}

test("lab harness: score all 18 PDFs against expected", async () => {
  const expected = parseExpectedMd(readFileSync(new URL("./fixtures/labs/expected.md", import.meta.url), "utf8"));
  const ward = parseWardExpected(readFileSync(new URL("./fixtures/labs/ward-expected.md", import.meta.url), "utf8"));
  for (const [file, samples] of ward) expected.set(file, samples);

  const pdfs = readdirSync(FIX).filter((f) => f.endsWith(".pdf")).sort();
  assert.equal(pdfs.length, 18, "expected 18 PDFs in fixtures/labs");

  const report: string[] = [];
  for (const pdf of pdfs) {
    const items = await itemsOf(join(FIX.pathname, pdf));
    const read = provenLocalRead(items, "soil");
    const local = !!read;
    if (!local) {
      report.push(`${pdf}: LLM (not a proven local layout)`);
      continue;
    }
    const exp = expected.get(pdf);
    if (!exp) { report.push(`${pdf}: no expected — local`); continue; }
    const { right, wrong, missing } = score(read!, exp);
    report.push(`${pdf}: local  right=${right.length} wrong=${wrong.length} missing=${missing.length}`);
    if (wrong.length) report.push(`  wrong: ${wrong.join("; ")}`);
    if (missing.length) report.push(`  missing: ${missing.slice(0, 8).join("; ")}`);
  }
  console.log(report.join("\n"));
  assert.ok(report.length >= 18);
});
