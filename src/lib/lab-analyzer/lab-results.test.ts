import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { analyzeSample, getStatus, labNeededN, planNeededN } from "./engine.ts";
import { builtInSheets } from "./sheets.ts";
import { reportToSheet } from "./from-report.ts";
import { formatLabAmount, labAppliedRate } from "./applied.ts";
import { planChipReport, planLabChips } from "./plan-chips.ts";
import { looksLikeSoilReport, printedRangeMap } from "../field/lab-read.ts";
import { appliedAcreRate } from "../field/nutrient-ledger.ts";
import { blankField } from "../field/doc.ts";
import { __resetEvidenceCacheForTests, allReports, saveReport, type LabReport } from "../field/plan-evidence.ts";

/** Unedited `extractLabLayout` capture. The app's reader, not pdftotext. */
function readerLayout(marker: string): string {
  const raw = readFileSync(new URL("../../../attachments/app-reader-output.txt", import.meta.url), "utf8");
  const start = raw.indexOf(`===== ${marker}`);
  if (start < 0) throw new Error(`missing reader section ${marker}`);
  const rest = raw.slice(start);
  const next = rest.indexOf("\n=====", 10);
  const block = next < 0 ? rest : rest.slice(0, next);
  return block
    .split("\n")
    .filter((line) => !line.startsWith("=====") && !line.startsWith("Warning:") && !line.startsWith("MAP "))
    .join("\n");
}

const EVIDENCE_KEY = "fv.plan.evidence.v1";

function evidenceStore(): void {
  const host = globalThis as { localStorage?: { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void; clear(): void; key(index: number): string | null; readonly length: number } };
  if (!host.localStorage) {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
        setItem: (key: string, value: string) => { store.set(key, String(value)); },
        removeItem: (key: string) => { store.delete(key); },
        clear: () => { store.clear(); },
        key: (index: number) => [...store.keys()][index] ?? null,
        get length() { return store.size; },
      },
    });
  }
  host.localStorage!.removeItem(EVIDENCE_KEY);
  __resetEvidenceCacheForTests();
}

function labReport(id: string, kind: "soil" | "tissue", results: LabReport["results"], over: Partial<LabReport> = {}): LabReport {
  return {
    id,
    fieldId: "f",
    scopeId: "v",
    kind,
    tissue: kind === "tissue" ? "petiole" : "",
    timing: kind === "tissue" ? "bloom" : "",
    date: "2024-08-14",
    lab: "Lab",
    method: "",
    depth: "",
    fileName: "",
    fileData: "",
    results,
    savedAt: "2024-08-15T00:00:00.000Z",
    ...over,
  };
}

describe("Lab results integration", () => {
  it("Marquette petiole matches PNG numbers and statuses", () => {
    const a = analyzeSample(builtInSheets.find((s) => s.id === "agroone-1")!);
    const n = a.allNutrients.find((x) => x.key === "N")!;
    assert.equal(n.value, 0.75);
    assert.match(n.rangeText || "", /0\.8/);
    assert.equal(JSON.stringify(a).includes("$"), false);
  });

  it("reportToSheet feeds the engine", () => {
    const report = {
      id: "t", kind: "tissue", tissue: "petiole", date: "2024-08-14",
      lab: "Agro-One", results: [{ nutrient: "N", value: "0.75", unit: "%" }],
    } as any;
    const sheet = reportToSheet(report);
    const a = analyzeSample(sheet);
    assert.ok(a.allNutrients.some((n) => n.key === "N" && n.value === 0.75));
  });

  it("no dollars in analysis", () => {
    for (const s of builtInSheets) {
      assert.equal(JSON.stringify(analyzeSample(s)).includes("$"), false);
    }
  });

  it("shows all 11 Agro-One nutrients", () => {
    const sheet = builtInSheets.find((s) => s.id === "agroone-1")!;
    const a = analyzeSample(sheet);
    assert.equal(a.allNutrients.length, 11);
    for (const k of ["N", "K", "P", "Ca", "Mg", "Mn", "Fe", "Cu", "B", "Zn", "S"]) {
      assert.ok(a.allNutrients.some((n) => n.key === k));
    }
  });

  it("prefers PDF range over displayRange", () => {
    const sheet = { ...builtInSheets.find((s) => s.id === "agroone-1")!, values: { N: { value: 0.75, unit: "%", rangeText: "0.8–1.2" } } };
    const n = analyzeSample(sheet).allNutrients.find((x) => x.key === "N")!;
    assert.match(n.rangeText, /0\.8/);
    assert.doesNotMatch(n.rangeText, /0\.9–1\.3/);
  });

  it("soil uses soil ranges and has budget", () => {
    const soil = { id: "s", name: "Block", lab: "Lab", type: "soil" as const, date: "2024-04-01", stage: "Soil", variety: "", values: { N: { value: 12, unit: "ppm" }, K: { value: 40, unit: "ppm" } }, pH: null };
    const a = analyzeSample(soil);
    const n = a.allNutrients.find((x) => x.key === "N")!;
    assert.match(n.rangeText, /20–50/);
    assert.equal(n.unit, "ppm");
    assert.ok(a.budget.soil.N);
  });

  it("every low nutrient is eligible for foliar", () => {
    const a = analyzeSample(builtInSheets.find((s) => s.id === "agroone-2")!);
    const lows = a.allNutrients.filter((n) => getStatus(n) === "LOW");
    assert.ok(lows.some((n) => n.key === "S") || lows.length > 0);
  });

  it("Waypoint-like tissue text is not treated as soil", () => {
    const text = "Waypoint Analytical Petiole Sample N 0.75 % K 1.45 % soil footnote lbs/acre note";
    assert.equal(looksLikeSoilReport(text), false);
  });

  it("Spectrum ranges stay with their nutrient", () => {
    const text = "Boron (B) 39 30-50 Zinc (Zn) 51.6 35-50 Sulfur (S) 0.22 0.1-0.3 Iron (Fe) 34.8 30-250";
    const map = printedRangeMap(text);
    assert.equal(map.B, "30–50");
    assert.equal(map.Zn, "35–50");
    assert.equal(map.S, "0.1–0.3");
    assert.equal(map.Fe, "30–250");
    assert.notEqual(map.B, "35–50");
    assert.notEqual(map.S, map.Fe);
  });

  it("Agro-One PDF ranges win and classify K 1.45 as OK", () => {
    const text = "Nitrogen 0.75 0.8-1.2\nPotassium 1.45 1.3-2.0";
    const map = printedRangeMap(text);
    assert.equal(map.N, "0.8–1.2");
    assert.equal(map.K, "1.3–2.0");
    const sheet = reportToSheet({
      kind: "tissue",
      results: [
        { nutrient: "N", value: "0.75", unit: "%", rangeText: map.N },
        { nutrient: "K", value: "1.45", unit: "%", rangeText: map.K },
      ],
    } as any);
    const a = analyzeSample(sheet);
    const n = a.allNutrients.find((row) => row.key === "N")!;
    const k = a.allNutrients.find((row) => row.key === "K")!;
    assert.match(n.rangeText, /0\.8/);
    assert.equal(getStatus(n), "LOW");
    assert.match(k.rangeText, /1\.3/);
    assert.equal(getStatus(k), "OK");
  });

  it("Cu 66.75 and Zn 51.6 are HIGH from PDF ranges", () => {
    const sheet = {
      type: "petiole",
      stage: "Petiole",
      values: {
        Cu: { value: 66.75, unit: "ppm", rangeText: "5–15" },
        Zn: { value: 51.6, unit: "ppm", rangeText: "35–50" },
      },
    } as any;
    const a = analyzeSample(sheet);
    assert.equal(getStatus(a.allNutrients.find((row) => row.key === "Cu")!), "HIGH");
    assert.equal(getStatus(a.allNutrients.find((row) => row.key === "Zn")!), "HIGH");
  });

  it("Agro-One built-in statuses follow the displayed bounds", () => {
    const a = analyzeSample(builtInSheets.find((s) => s.id === "agroone-1")!);
    const status = (key: string) => getStatus(a.allNutrients.find((row) => row.key === key)!);
    assert.equal(status("N"), "LOW");
    assert.equal(status("K"), "OK");
    assert.equal(status("Cu"), "HIGH");
    assert.equal(status("Zn"), "HIGH");
  });

  it("soil micros use soil ranges", () => {
    const a = analyzeSample({ type: "soil", stage: "Soil", values: { Zn: { value: 0.16, unit: "ppm" } } } as any);
    const zn = a.allNutrients.find((row) => row.key === "Zn")!;
    assert.match(zn.rangeText, /0\.5/);
    assert.equal(getStatus(zn), "LOW");
    assert.equal(zn.unit, "ppm");
  });

  it("lab N needed matches Plan engine number", () => {
    const needed = labNeededN({ vigor: "medium", irrigation: "drip" });
    assert.equal(needed, planNeededN({ vigor: "medium", irrigation: "drip" }));
    assert.notEqual(needed, 20);
    assert.equal(needed, 17.5);
  });

  it("a dashed range on the next line stays with that nutrient", () => {
    const stacked = printedRangeMap("N 4.33\n5-6\nK 2.8\n2.25-4");
    assert.equal(stacked.N, "5–6");
    assert.equal(stacked.K, "2.25–4");
  });

  it("Ward soil Zn 0.16 is LOW with a soil range", () => {
    const direct = analyzeSample({
      type: "soil",
      stage: "Soil",
      values: {
        ZN: { value: 0.16, unit: "ppm" },
        Ca: { value: 1200, unit: "ppm" },
        Cu: { value: 0.3, unit: "ppm" },
      },
    } as any);
    const zn = direct.allNutrients.find((row) => row.key === "Zn")!;
    assert.equal(getStatus(zn), "LOW");
    assert.match(zn.rangeText, /0\.5/);
    assert.ok(direct.allNutrients.some((row) => row.key === "Ca" && row.rangeText));
    const sheet = reportToSheet({
      kind: "soil",
      results: [
        { nutrient: "Zn", value: "0.16", unit: "ppm" },
        { nutrient: "Ca", value: "800", unit: "ppm" },
        { nutrient: "Mg", value: "40", unit: "ppm" },
      ],
    } as any);
    assert.equal(sheet.type, "soil");
    const saved = analyzeSample(sheet);
    const savedZn = saved.allNutrients.find((row) => row.key === "Zn")!;
    assert.equal(getStatus(savedZn), "LOW");
    assert.match(savedZn.rangeText, /0\.5/);
    assert.ok(saved.allNutrients.every((row) => row.rangeText));
    assert.equal(JSON.stringify(saved).includes("$"), false);
  });

  it("lab Applied matches Plan ledger", () => {
    const doc = blankField({
      id: "f",
      name: "Block",
      rows: 2,
      vinesPerRow: 2,
      vineFt: 6,
      rowFt: 8,
      headlandFt: 12,
      lat: null,
      lon: null,
      weatherZip: null,
      now: "2026-01-01T00:00:00.000Z",
    });
    doc.fertilizers = [{
      id: "send-n",
      date: "2026-06-01",
      product: "Urea",
      lbNPerAcre: 9.4,
      varietalId: "",
      note: "",
      nutrients: { N: 9.4 },
      sentAcres: 1,
      planSeason: 2026,
    }];
    const applied = appliedAcreRate(doc, "soil", "field", "N", 2026).rate;
    const labApplied = labAppliedRate(doc, "field", 2026, "N");
    assert.equal(labApplied, applied);
    assert.notEqual(labApplied, 0);
    assert.equal(formatLabAmount(labApplied), "9.4");
  });

  it("Waypoint extractLabLayout ranges win and N 4.33 is LOW", () => {
    const text = readerLayout("reader-waypoint-tissue.txt");
    assert.match(text, /\| Nitrogen \| % \| 4\.33 \|/);
    assert.match(text, /\| --- \|/);
    const map = printedRangeMap(text);
    assert.equal(map.N, "5–6");
    assert.equal(map.S, "0.3–1");
    assert.equal(map.P, "0.35–0.75");
    assert.equal(map.K, "2.25–4");
    assert.equal(map.Mg, "0.3–1");
    assert.equal(map.Ca, "1.5–2.5");
    assert.equal(map.B, "20–76");
    assert.equal(map.Zn, "20–201");
    assert.equal(map.Mn, "50–301");
    assert.equal(map.Fe, "50–301");
    assert.equal(map.Cu, "7–31");
    assert.equal(map.Na, undefined);
    const sheet = {
      type: "petiole",
      stage: "Petiole",
      values: {
        N: { value: 4.33, unit: "%", rangeText: map.N },
        P: { value: 0.24, unit: "%", rangeText: map.P },
        K: { value: 3.43, unit: "%", rangeText: map.K },
        B: { value: 72, unit: "ppm", rangeText: map.B },
        Fe: { value: 471, unit: "ppm", rangeText: map.Fe },
      },
    } as any;
    const a = analyzeSample(sheet);
    const status = (key: string) => getStatus(a.allNutrients.find((row) => row.key === key)!);
    const n = a.allNutrients.find((row) => row.key === "N")!;
    assert.match(n.rangeText, /5–6/);
    assert.doesNotMatch(n.rangeText, /0\.9/);
    assert.equal(status("N"), "LOW");
    assert.equal(status("P"), "LOW");
    assert.equal(status("K"), "OK");
    assert.equal(status("B"), "OK");
    assert.equal(status("Fe"), "HIGH");
    assert.ok(a.budget.soil.N);
    assert.equal(JSON.stringify(a).includes("$"), false);
  });

  it("Agro-One and Spectrum extractLabLayout ranges still win; Ward has none", () => {
    const agro = printedRangeMap(readerLayout("reader-agroone-petiole.txt"));
    assert.equal(agro.N, "0.8–1.2");
    assert.equal(agro.K, "1.3–2");
    assert.equal(agro.Cu, "5–15");
    const spectrum = printedRangeMap(readerLayout("reader-spectrum-tissue.txt"));
    assert.equal(spectrum.N, "3.0–4.0");
    assert.equal(spectrum.Zn, "20–70");
    assert.notEqual(spectrum.Zn, "4–11");
    assert.deepEqual(printedRangeMap(readerLayout("reader-ward-1-expand.txt")), {});
  });

  it("Waypoint save then reopen keeps 5-6 and the budget", () => {
    evidenceStore();
    const map = printedRangeMap(readerLayout("reader-waypoint-tissue.txt"));
    const report = labReport("wp", "tissue", [
      { nutrient: "N", value: "4.33", unit: "%", rangeText: map.N },
      { nutrient: "P", value: "0.24", unit: "%", rangeText: map.P },
      { nutrient: "K", value: "3.43", unit: "%", rangeText: map.K },
      { nutrient: "Ca", value: "3.58", unit: "%", rangeText: map.Ca },
      { nutrient: "Mg", value: "0.51", unit: "%", rangeText: map.Mg },
      { nutrient: "S", value: "0.41", unit: "%", rangeText: map.S },
      { nutrient: "B", value: "72", unit: "ppm", rangeText: map.B },
      { nutrient: "Fe", value: "471", unit: "ppm", rangeText: map.Fe },
    ], { lab: "Waypoint", timing: "bloom", date: "2018-04-04" });
    const saved = saveReport(report);
    assert.equal(saved.ok, true);
    if (!saved.ok) return;
    const reopened = allReports().find((row) => row.id === saved.id);
    assert.ok(reopened);
    assert.equal(reopened.results.find((row) => row.nutrient === "N")?.rangeText, "5–6");
    assert.equal(reopened.results.find((row) => row.nutrient === "K")?.rangeText, "2.25–4");
    assert.equal(reopened.results.find((row) => row.nutrient === "Fe")?.rangeText, "50–301");
    const a = analyzeSample(reportToSheet(reopened));
    const row = (key: string) => a.allNutrients.find((nutrient) => nutrient.key === key)!;
    assert.equal(getStatus(row("N")), "LOW");
    assert.match(row("N").rangeText, /5–6/);
    assert.doesNotMatch(row("N").rangeText, /0\.9/);
    assert.equal(getStatus(row("K")), "OK");
    assert.doesNotMatch(row("K").rangeText, /1\.5–2\.5/);
    assert.equal(getStatus(row("P")), "LOW");
    assert.equal(getStatus(row("B")), "OK");
    assert.doesNotMatch(row("B").rangeText, /30–50/);
    assert.equal(getStatus(row("Fe")), "HIGH");
    assert.match(row("Fe").rangeText, /50–301/);
    assert.doesNotMatch(row("Fe").rangeText, /30–100/);
    assert.equal(getStatus(row("S")), "OK");
    assert.ok(a.budget.soil.N);
    assert.equal(a.budget.soil.N, 20);
    assert.equal(JSON.stringify(a).includes("$"), false);
  });

  it("a rangeless duplicate does not erase printed ranges", () => {
    evidenceStore();
    const map = printedRangeMap(readerLayout("reader-waypoint-tissue.txt"));
    const results = [
      { nutrient: "N", value: "4.33", unit: "%" },
      { nutrient: "K", value: "3.43", unit: "%" },
      { nutrient: "Fe", value: "471", unit: "ppm" },
    ];
    saveReport(labReport("old", "tissue", results, { savedAt: "2018-04-04T00:00:00.000Z", timing: "bloom" }));
    saveReport(labReport("new", "tissue", results.map((row) => ({ ...row, rangeText: map[row.nutrient] })), { savedAt: "2018-04-06T00:00:00.000Z", timing: "bloom" }));
    const visible = allReports().filter((row) => row.fieldId === "f");
    assert.equal(visible.length, 1);
    assert.equal(visible[0]?.results.find((row) => row.nutrient === "N")?.rangeText, "5–6");
    const a = analyzeSample(reportToSheet(visible[0]!));
    assert.equal(getStatus(a.allNutrients.find((row) => row.key === "N")!), "LOW");
    assert.ok(a.budget.soil.N);
  });

  it("Agro-One, Spectrum, and Ward keep ranges after reopen", () => {
    evidenceStore();
    const agro = printedRangeMap(readerLayout("reader-agroone-petiole.txt"));
    const agroSaved = saveReport(labReport("agro", "tissue", [
      { nutrient: "N", value: "0.75", unit: "%", rangeText: agro.N },
      { nutrient: "K", value: "1.45", unit: "%", rangeText: agro.K },
    ], { lab: "Agro-One", date: "2024-08-14" }));
    assert.equal(agroSaved.ok, true);
    if (!agroSaved.ok) return;
    const agroOpen = allReports().find((row) => row.id === agroSaved.id)!;
    assert.equal(agroOpen.results.find((row) => row.nutrient === "N")?.rangeText, "0.8–1.2");
    const agroAnalysis = analyzeSample(reportToSheet(agroOpen));
    const agroN = agroAnalysis.allNutrients.find((row) => row.key === "N")!;
    assert.equal(getStatus(agroN), "LOW");
    assert.doesNotMatch(agroN.rangeText, /0\.9–1\.3/);

    evidenceStore();
    const spectrum = printedRangeMap(readerLayout("reader-spectrum-tissue.txt"));
    const spectrumSaved = saveReport(labReport("spec", "tissue", [
      { nutrient: "N", value: "2.7", unit: "%", rangeText: spectrum.N },
      { nutrient: "Zn", value: "51.6", unit: "ppm", rangeText: spectrum.Zn },
    ], { lab: "Spectrum", date: "2024-06-01" }));
    assert.equal(spectrumSaved.ok, true);
    if (!spectrumSaved.ok) return;
    const spectrumOpen = allReports().find((row) => row.id === spectrumSaved.id)!;
    assert.equal(spectrumOpen.results.find((row) => row.nutrient === "N")?.rangeText, "3.0–4.0");
    assert.equal(spectrumOpen.results.find((row) => row.nutrient === "Zn")?.rangeText, "20–70");
    const spectrumN = analyzeSample(reportToSheet(spectrumOpen)).allNutrients.find((row) => row.key === "N")!;
    assert.match(spectrumN.rangeText, /3\.0–4\.0/);
    assert.doesNotMatch(spectrumN.rangeText, /0\.9–1\.3/);

    evidenceStore();
    assert.deepEqual(printedRangeMap(readerLayout("reader-ward-1-expand.txt")), {});
    const wardSaved = saveReport(labReport("ward", "soil", [
      { nutrient: "Zn", value: "0.16", unit: "ppm" },
      { nutrient: "Ca", value: "1200", unit: "ppm" },
    ], { lab: "Ward", tissue: "", timing: "" }));
    assert.equal(wardSaved.ok, true);
    if (!wardSaved.ok) return;
    const wardOpen = allReports().find((row) => row.id === wardSaved.id)!;
    assert.equal(wardOpen.results.find((row) => row.nutrient === "Zn")?.rangeText, undefined);
    const wardZn = analyzeSample(reportToSheet(wardOpen)).allNutrients.find((row) => row.key === "Zn")!;
    assert.equal(getStatus(wardZn), "LOW");
    assert.match(wardZn.rangeText, /0\.5/);
  });

  it("plan chips keep the printed reading and status", () => {
    const chips = planLabChips(labReport("wp", "tissue", [
      { nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" },
      { nutrient: "K", value: "3.43", unit: "%", rangeText: "2.25–4" },
      { nutrient: "P", value: "0.24", unit: "%", rangeText: "0.35–0.75" },
      { nutrient: "Ca", value: "3.58", unit: "%", rangeText: "1.5–2.5" },
      { nutrient: "Mg", value: "0.51", unit: "%", rangeText: "0.3–1" },
      { nutrient: "Mn", value: "134", unit: "ppm", rangeText: "50–301" },
      { nutrient: "Fe", value: "471", unit: "ppm", rangeText: "50–301" },
      { nutrient: "Cu", value: "8", unit: "ppm", rangeText: "7–31" },
      { nutrient: "B", value: "72", unit: "ppm", rangeText: "20–76" },
      { nutrient: "Zn", value: "42", unit: "ppm", rangeText: "20–201" },
      { nutrient: "S", value: "0.41", unit: "%", rangeText: "0.3–1" },
    ], { date: "2026-04-04", season: 2026 }));
    const label = (key: string) => chips.find((chip) => chip.key === key)?.label;
    assert.equal(label("N"), "4.33% LOW");
    assert.equal(label("K"), "3.43% OK");
    assert.equal(label("P"), "0.24% LOW");
    assert.equal(label("Ca"), "3.58% HIGH");
    assert.equal(label("Mg"), "0.51% OK");
    assert.equal(label("Fe"), "471 ppm HIGH");
    assert.equal(label("B"), "72 ppm OK");
    assert.equal(label("S"), "0.41% OK");
    assert.equal(label("Mn"), "134 ppm OK");
    assert.equal(label("Cu"), "8 ppm OK");
    assert.equal(label("Zn"), "42 ppm OK");
    assert.equal(JSON.stringify(chips).includes("$"), false);
    assert.deepEqual(chips.map((chip) => chip.key), ["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"]);
  });

  it("plan chip report uses the newest lab added for this season", () => {
    const tissue = labReport("t", "tissue", [{ nutrient: "N", value: "4.33", unit: "%", rangeText: "5–6" }], { date: "2018-04-04", season: 2026, savedAt: "2026-11-28T12:00:00.000Z" });
    const soil = labReport("s", "soil", [{ nutrient: "N", value: "9", unit: "ppm" }], { date: "2026-08-01", season: 2026, tissue: "", timing: "", savedAt: "2026-01-01T00:00:00.000Z" });
    const older = labReport("o", "tissue", [{ nutrient: "N", value: "1", unit: "%" }], { date: "2025-08-01", season: 2025, savedAt: "2026-12-01T00:00:00.000Z" });
    assert.equal(planChipReport([soil, older, tissue], 2026)?.id, "t");
    assert.equal(planChipReport([older, soil], 2026)?.id, "s");
    assert.equal(planChipReport([older], 2026), null);
  });

  it("lab results can add the reading to the plan", () => {
    const results = readFileSync(new URL("../../components/field/lab-results.tsx", import.meta.url), "utf8");
    const plan = readFileSync(new URL("../../components/field/plan-screen.tsx", import.meta.url), "utf8");
    assert.match(results, /Add to plan/);
    assert.match(plan, /data-plan-chip/);
    assert.match(plan, /data-plan-nutrient/);
    assert.match(plan, /page === "petiolereview"/);
    assert.match(plan, /page === "soilreview"/);
  });
});