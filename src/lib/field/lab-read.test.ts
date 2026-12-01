import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { attachPrintedRanges, cachedLabRead, combineLabReads, detectLayout, hashLabPdf, normalizeLabRead, numberIn, pageImages, parseCleanTable, parseNameValue, parsePositionedLab, provenLocalRead, rememberLabRead } from "./lab-read.ts";
import { extractLabLayout } from "./soil-pdf.ts";

test("lab read keeps the first printed value and drops guesses", () => {
  const read = normalizeLabRead({
    samples: [
      {
        label: " R26P14 ",
        spot: { row: 26, vine: 14 },
        nutrients: [
          { field: "Olsen P", value: "7.0", unit: "ppm", method: "Olsen" },
          { field: "P", value: "99", unit: "ppm", method: "Bray P1" },
          { field: "K", value: "277", unit: "ppm", method: "Ammonium acetate" },
          { field: "K", value: "1", unit: "ppm", method: "" },
          { field: "Nitrate-N", value: "", unit: "ppm", method: "" },
          { field: "pH", value: "6.8", unit: "", method: "" },
          { field: "Spot", value: "12", unit: "", method: "" },
          { field: "Mystery", value: "5", unit: "ppm", method: "" },
          { field: "Zn", value: "low", unit: "ppm", method: "" },
          { field: "B", value: "1,200", unit: " ppm ", method: "" },
        ],
      },
    ],
  }, "soil");
  assert.equal(read.samples.length, 1);
  const sample = read.samples[0]!;
  assert.equal(sample.label, "R26P14");
  assert.deepEqual(sample.fields.map((row) => row.field), ["Olsen P", "K", "pH", "B"]);
  assert.equal(sample.fields.find((row) => row.field === "Olsen P")?.nutrient, "P");
  assert.equal(sample.fields.find((row) => row.field === "K")?.value, "277");
  assert.equal(sample.fields.find((row) => row.field === "B")?.value, "1200");
  assert.equal(sample.fields.find((row) => row.field === "B")?.unit, "ppm");
  assert.equal(JSON.stringify(sample).includes("vine"), false);
});

test("tissue read ignores soil-only fields", () => {
  const read = normalizeLabRead({
    samples: [{ label: "Bloom", nutrients: [{ field: "pH", value: "6", unit: "", method: "" }, { field: "N", value: "1.2", unit: "%", method: "" }] }],
  }, "tissue");
  assert.deepEqual(read.samples[0]?.fields.map((row) => row.field), ["N"]);
});

test("a leading decimal is kept, and phosphorus keeps the printed unit", () => {
  const tissue = normalizeLabRead({
    samples: [{
      label: "LOUISE SWANSON CONTROL",
      nutrients: [
        { field: "Nitrogen", value: ".74", unit: "%", method: "" },
        { field: "Phosphorus", value: ".636", unit: "%", method: "" },
        { field: "Magnesium", value: ".392", unit: "%", method: "" },
        { field: "K", value: ".097", unit: "%", method: "" },
        { field: "Zn", value: ".75", unit: "ppm", method: "" },
        { field: "B", value: ".122", unit: "ppm", method: "" },
        { field: "Fe", value: "<.5", unit: "ppm", method: "" },
      ],
    }],
  }, "tissue");
  const petiole = tissue.samples[0]!;
  assert.equal(petiole.label, "LOUISE SWANSON CONTROL");
  assert.equal(petiole.fields.find((row) => row.nutrient === "N")?.value, "0.74");
  assert.equal(petiole.fields.find((row) => row.nutrient === "P")?.value, "0.636");
  assert.equal(petiole.fields.find((row) => row.nutrient === "Mg")?.value, "0.392");
  assert.equal(petiole.fields.find((row) => row.nutrient === "K")?.value, "0.097");
  assert.equal(petiole.fields.find((row) => row.nutrient === "Zn")?.value, "0.75");
  assert.equal(petiole.fields.find((row) => row.nutrient === "B")?.value, "0.122");
  assert.equal(petiole.fields.find((row) => row.nutrient === "Fe")?.value, "<0.5");

  const soil = normalizeLabRead({
    samples: [
      { label: "FGL", nutrients: [{ field: "Phosphorus-P2O5", value: "6.09", unit: "Lbs/1000ft", method: "" }, { field: "P", value: "1", unit: "ppm", method: "" }] },
      { label: "other", nutrients: [{ field: "P2O5", value: "12", unit: "lb/ac", method: "" }] },
    ],
  }, "soil");
  const fgl = soil.samples[0]!.fields;
  assert.equal(fgl.length, 1);
  assert.equal(fgl[0]?.field, "P");
  assert.equal(fgl[0]?.nutrient, "P");
  assert.equal(fgl[0]?.value, "6.09");
  assert.equal(fgl[0]?.unit, "Lbs/1000ft");
  assert.equal(soil.samples[1]?.fields[0]?.unit, "lb/ac");
  assert.equal(soil.samples[1]?.fields[0]?.value, "12");
});

test("a method heading maps to the nutrient, and junk is not a unit", () => {
  const read = normalizeLabRead({
    samples: [{
      label: "Ward",
      nutrients: [
        { field: "SO4-S", value: "8.0", unit: "03/15/2024", method: "" },
        { field: "Zn DTPA", value: "0.16", unit: "user@lab.com", method: "" },
        { field: "Potassium-K2O (Exch)", value: "68.3", unit: "Location/Project", method: "" },
        { field: "Ca", value: "460", unit: "Soluble Salts", method: "" },
        { field: "Mg", value: "97.6", unit: "Lbs/1000ft", method: "" },
        { field: "Cl", value: "5.9", unit: "ppm", method: "" },
        { field: "Saturation", value: "49.2", unit: "%", method: "" },
      ],
    }],
  }, "soil");
  const fields = read.samples[0]!.fields;
  assert.equal(fields.find((row) => row.field === "S")?.value, "8.0");
  assert.equal(fields.find((row) => row.field === "S")?.unit, "");
  assert.equal(fields.find((row) => row.field === "Zn")?.value, "0.16");
  assert.equal(fields.find((row) => row.field === "Zn")?.unit, "");
  assert.equal(fields.find((row) => row.field === "K")?.value, "68.3");
  assert.equal(fields.find((row) => row.field === "K")?.unit, "");
  assert.equal(fields.find((row) => row.field === "Ca")?.unit, "");
  assert.equal(fields.find((row) => row.field === "Mg")?.unit, "Lbs/1000ft");
  assert.equal(fields.find((row) => row.field === "Cl")?.unit, "ppm");
  assert.equal(fields.some((row) => row.value === "49.2"), false);
});

test("only page images are accepted", () => {
  const jpeg = `data:image/jpeg;base64,${"a".repeat(40)}`;
  const png = `data:image/png;base64,${"b".repeat(40)}`;
  const images = pageImages([jpeg, "just text", png, "data:text/plain;base64,aaaa", jpeg]);
  assert.deepEqual(images, [jpeg, png, jpeg]);
  const many = pageImages(Array.from({ length: 30 }, () => jpeg));
  assert.equal(many.length, 24);
});

test("page reads with the same sample name stay one sample", () => {
  const read = combineLabReads([
    { samples: [{ label: "MIDL", nutrients: [{ field: "K", value: "68.3", unit: "ppm", method: "" }] }] },
    { samples: [{ label: "midl", nutrients: [{ field: "K", value: "1", unit: "ppm", method: "" }, { field: "S", value: "8.0", unit: "ppm", method: "" }] }] },
  ], "soil");
  assert.equal(read.samples.length, 1);
  assert.equal(read.samples[0]?.label, "MIDL");
  assert.equal(read.samples[0]?.fields.find((row) => row.field === "K")?.value, "68.3");
  assert.equal(read.samples[0]?.fields.find((row) => row.field === "S")?.value, "8.0");
});

test("the same PDF hash returns the cached read", async () => {
  const bytes = new TextEncoder().encode("lab-report-a").buffer;
  const hash = await hashLabPdf(bytes);
  assert.equal(hash.length, 64);
  assert.equal(await hashLabPdf(bytes), hash);
  assert.equal(cachedLabRead(hash, "soil"), null);
  const read = normalizeLabRead({
    samples: [{
      label: "A",
      nutrients: [
        { field: "K", value: "140", unit: "ppm", method: "" },
        { field: "P", value: "8", unit: "ppm", method: "" },
        { field: "pH", value: "6.8", unit: "", method: "" },
      ],
    }],
  }, "soil");
  rememberLabRead(hash, "soil", read);
  assert.equal(cachedLabRead(hash, "soil")?.samples[0]?.fields.find((row) => row.field === "K")?.value, "140");
  rememberLabRead(hash, "soil", normalizeLabRead({ samples: [{ label: "A", nutrients: [{ field: "K", value: "1", unit: "ppm", method: "" }] }] }, "soil"));
  assert.equal(cachedLabRead(hash, "soil")?.samples[0]?.fields.length, 3);
});

test("the importer sends layout text first and vision pages in parallel", () => {
  const importer = readFileSync(new URL("../../components/field/soil-lab-import.tsx", import.meta.url), "utf8");
  assert.match(importer, /\/api\/lab-read/);
  assert.match(importer, /NOT FOUND/);
  assert.match(importer, /extractLabLayout/);
  assert.doesNotMatch(importer, /textIsThin/);
  assert.match(importer, /renderSoilPdfPages/);
  assert.match(importer, /combineLabReads/);
  assert.match(importer, /hashLabPdf/);
  assert.match(importer, /cachedLabRead/);
  assert.doesNotMatch(importer, /Promise\.all/);
  assert.match(importer, /postLab\(\{ kind, images, hash \}\)/);
  assert.match(importer, /AbortSignal/);
  assert.match(importer, /withTimeout/);
  assert.match(importer, /90000/);
  assert.match(importer, /Reading \$\{images\.length\} page/);
  assert.match(importer, /## Page/);
  assert.match(importer, /provenLocalRead/);
  assert.doesNotMatch(importer, /12_000/);
  assert.doesNotMatch(importer, /40_000/);
  assert.doesNotMatch(importer, /items: positioned/);
  assert.match(importer, /clearSpot/);
  assert.match(importer, /setSpot\(null\)/);
  assert.match(importer, /setSampleId\(""\)/);
  assert.doesNotMatch(importer, /extractable text|could not be read as page images/);
  assert.doesNotMatch(importer, /readSoilLab|parseLabText|SOIL_DICTIONARY|applyLabMemory|extractSoilPdf|extractPdfText/);
  const server = readFileSync(new URL("./lab-read.server.ts", import.meta.url), "utf8");
  assert.match(server, /process\.env\.GROK_API_KEY/);
  assert.match(server, /process\.env\.XAI_API_KEY/);
  assert.match(server, /grok-4-1-fast-non-reasoning/);
  assert.match(server, /grok-4\.3/);
  assert.match(server, /json_schema/);
  assert.match(server, /askVisionPages/);
  assert.doesNotMatch(server, /Promise\.all/);
  assert.match(server, /https:\/\/api\.x\.ai\/v1\/chat\/completions/);
  assert.match(server, /image_url/);
  assert.match(server, /P2O5/);
  assert.match(server, /\.74/);
  assert.match(server, /temperature: 0/);
  assert.match(server, /AbortController/);
  assert.match(server, /85000/);
  assert.match(server, /never invent a value/);
  assert.match(server, /2026-12-01-vision6/);
  assert.match(server, /16000/);
  assert.match(server, /Never invent or assume a stage/);
  assert.match(server, /exactly 'Nitrate-N'/);
  assert.match(importer, /printedTiming/);
  assert.match(importer, /read\.stage/);
  assert.doesNotMatch(server, /grok-4\.5|imageBatches|reasoning_effort/);
  assert.doesNotMatch(server, /formatLabPages|chunkTexts|extractable text/);
  assert.doesNotMatch(importer, /api\.x\.ai|GROK_API_KEY|XAI_API_KEY/);
  const pdf = readFileSync(new URL("./soil-pdf.ts", import.meta.url), "utf8");
  assert.match(pdf, /renderSoilPdfPages/);
  assert.match(pdf, /extractLabLayout/);
  assert.match(pdf, /getTextContent/);
  assert.match(pdf, /pdf\.worker\.min\.mjs/);
  assert.match(pdf, /pdfjsWorker/);
  assert.doesNotMatch(pdf, /extractPdfText|extractSoilPdf|\?url|new URL\(/);
  assert.equal(existsSync(new URL("./soil-lab-read.ts", import.meta.url)), false);
  assert.equal(existsSync(new URL("./soil-lab-read.test.ts", import.meta.url)), false);
  assert.equal(existsSync(new URL("../../__tests__/soil-lab-broad.test.ts", import.meta.url)), false);
});

test("decimal commas are read as decimals, thousands stay thousands", () => {
  const read = normalizeLabRead({
    samples: [{
      label: "Euro Lab",
      nutrients: [
        { field: "K", value: "5,2", unit: "ppm", method: "" },
        { field: "Mg", value: "94,6", unit: "ppm", method: "" },
        { field: "Ca", value: "1,200", unit: "ppm", method: "" },
        { field: "Na", value: "<5,2", unit: "ppm", method: "" },
      ],
    }],
  }, "soil");
  const sample = read.samples[0]!;
  assert.equal(sample.fields.find((row) => row.field === "K")?.value, "5.2");
  assert.equal(sample.fields.find((row) => row.field === "Mg")?.value, "94.6");
  assert.equal(sample.fields.find((row) => row.field === "Ca")?.value, "1200");
  assert.equal(sample.fields.find((row) => row.field === "Na")?.value, "<5.2");
});

test("labName and reportDate are extracted and preserved", () => {
  const read = normalizeLabRead({
    labName: "Brookside Labs",
    reportDate: "2026-10-15",
    samples: [{ label: "Sample 1", nutrients: [{ field: "pH", value: "7.1", unit: "", method: "" }] }],
  }, "soil");
  assert.equal(read.labName, "Brookside Labs");
  assert.equal(read.reportDate, "2026-10-15");

  const combined = combineLabReads([
    { labName: "Dellavalle", reportDate: "10/12/2026", samples: [{ label: "A", nutrients: [{ field: "OM", value: "2.1", unit: "%", method: "" }] }] },
    { samples: [{ label: "B", nutrients: [{ field: "CEC", value: "15", unit: "meq/100g", method: "" }] }] },
  ], "soil");
  assert.equal(combined.labName, "Dellavalle");
  assert.equal(combined.reportDate, "10/12/2026");
});

test("Nitrate-N stays labeled Nitrate-N, core fields map, full sample IDs kept", () => {
  const read = normalizeLabRead({
    samples: [{
      label: "Field N 0-6 in. Sample ID-FULL-12345",
      nutrients: [
        { field: "Nitrate-N", value: "12.5", unit: "ppm", method: "" },
        { field: "Nitrogen", value: "0.15", unit: "%", method: "" },
        { field: "OM", value: "1.8", unit: "%", method: "" },
        { field: "CEC", value: "14.2", unit: "meq/100g", method: "" },
        { field: "Excess lime", value: "L", unit: "", method: "" },
        { field: "Depth nitrate", value: "8.3", unit: "ppm", method: "" },
      ],
    }],
  }, "soil");
  const sample = read.samples[0]!;
  assert.equal(sample.label, "Field N 0-6 in. Sample ID-FULL-12345");
  const nitrate = sample.fields.find((row) => row.field === "Nitrate-N");
  assert.ok(nitrate);
  assert.equal(nitrate!.value, "12.5");
  assert.equal(nitrate!.nutrient, "N");
  assert.ok(sample.fields.some((row) => row.field === "OM"));
  assert.ok(sample.fields.some((row) => row.field === "CEC"));
  assert.ok(sample.fields.some((row) => row.field === "Excess lime"));
  assert.ok(sample.fields.some((row) => row.field === "Depth nitrate"));
});

test("the reader cache key includes the version so an old read is not reused", () => {
  const client = readFileSync(new URL("./lab-read.ts", import.meta.url), "utf8");
  const server = readFileSync(new URL("./lab-read.server.ts", import.meta.url), "utf8");
  assert.match(client, /2026-12-01-vision6/);
  assert.match(server, /2026-12-01-vision6/);
  assert.match(client, /\$\{READER_VERSION\}:\$\{kind\}:\$\{hash\}/);
  assert.doesNotMatch(client, /return `\$\{kind\}:\$\{hash\}`/);
  assert.doesNotMatch(server, /RESULT_CACHE\.get\(`\$\{kind\}:\$\{hash\}`\)/);
});

test("soil nitrate stays Nitrate-N with its printed unit, full id, and no invented stage", () => {
  const label = "26-12345 Field N North 0-6 in. Sample ID-FULL-LOCATION-CODE-EXTRA";
  const read = normalizeLabRead({
    labName: "Brookside Laboratories Inc.",
    stage: "",
    samples: [{
      label,
      date: "2026-10-02",
      nutrients: [
        { field: "NO3-N", value: "8.4", unit: "mg/kg", method: "" },
        { field: "N", value: "12", unit: "lbs/ac-6\"", method: "" },
        { field: "Nitrogen", value: "0.2", unit: "%", method: "" },
        { field: "Depth nitrate", value: "4.1", unit: "ppm", method: "" },
      ],
    }],
  }, "soil");
  const sample = read.samples[0]!;
  assert.equal(sample.label, label);
  assert.equal(sample.date, "2026-10-02");
  const nitrate = sample.fields.find((row) => row.field === "Nitrate-N");
  assert.equal(nitrate?.value, "8.4");
  assert.equal(nitrate?.unit, "mg/kg");
  assert.equal(nitrate?.nutrient, "N");
  assert.equal(sample.fields.filter((row) => row.field === "Nitrate-N").length, 1);
  assert.equal(sample.fields.find((row) => row.field === "Depth nitrate")?.value, "4.1");
  assert.equal(read.stage, undefined);
  assert.equal(read.labName, "Brookside Laboratories Inc.");

  const staged = normalizeLabRead({
    stage: "EB",
    samples: [{ label: "Petiole", nutrients: [{ field: "N", value: "0.74", unit: "%", method: "" }] }],
  }, "tissue");
  assert.equal(staged.stage, "EB");
  assert.equal(staged.samples[0]?.fields[0]?.field, "N");

  const blank = normalizeLabRead({
    samples: [{ label: "Petiole", nutrients: [{ field: "Nitrogen", value: "1.1", unit: "%", method: "" }] }],
  }, "tissue");
  assert.equal(blank.stage, undefined);
  assert.equal(blank.samples[0]?.fields[0]?.field, "N");

  const asN = normalizeLabRead({
    samples: [{ label: "only-n", nutrients: [{ field: "N", value: "12", unit: "lbs/ac-6\"", method: "" }] }],
  }, "soil");
  assert.equal(asN.samples[0]?.fields[0]?.field, "Nitrate-N");
  assert.equal(asN.samples[0]?.fields[0]?.unit, "lbs/ac-6\"");
  assert.equal(asN.samples[0]?.fields[0]?.value, "12");
});

test("does not add values that are not on the report", () => {
  const read = normalizeLabRead({
    samples: [{
      label: "Sample1",
      nutrients: [
        { field: "pH", value: "6.5", unit: "", method: "" },
        { field: "Buffer pH", value: "6.8", unit: "", method: "" },
        { field: "Na", value: "10", unit: "ppm", method: "" },
      ],
    }],
  }, "soil");
  const fields = read.samples[0]!.fields;
  assert.ok(fields.some((row) => row.field === "pH"));
  assert.equal(fields.filter((row) => row.value === "6.5" || row.value === "6.8" || row.value === "10").length, fields.length);
});

test("keeps method and depth with the value", () => {
  const read = normalizeLabRead({
    samples: [{
      label: "A",
      nutrients: [
        { field: "pH", value: "6.2", unit: "", method: "0-6 inch" },
        { field: "Olsen P", value: "12", unit: "ppm", method: "Olsen" },
      ],
    }],
  }, "soil");
  const ph = read.samples[0]!.fields.find((row) => row.field === "pH");
  assert.equal(ph?.method, "0-6 inch");
  const p = read.samples[0]!.fields.find((row) => row.field === "Olsen P");
  assert.equal(p?.method, "Olsen");
});

test("extracts all samples on multi-sample reports", () => {
  const samples = Array.from({ length: 36 }, (_, i) => ({
    label: `S${i + 1}`,
    nutrients: [{ field: "pH", value: "6.0", unit: "", method: "" }],
  }));
  const read = normalizeLabRead({ samples }, "soil");
  assert.equal(read.samples.length, 36);
});

test("drops uncertain or wrong mappings", () => {
  const read = normalizeLabRead({
    samples: [{
      label: "X",
      nutrients: [
        { field: "Acidity", value: "5", unit: "%", method: "" },
        { field: "Cl", value: "3", unit: "ppm", method: "" },
        { field: "S", value: "10", unit: "ppm", method: "" },
        { field: "Sample S", value: "4", unit: "ppm", method: "" },
      ],
    }],
  }, "soil");
  const fields = read.samples[0]!.fields;
  assert.ok(!fields.some((row) => row.field === "Base sat H"));
  assert.ok(fields.some((row) => row.field === "Cl" && row.value === "3"));
  assert.ok(fields.some((row) => row.field === "S" && row.value === "10"));
  assert.equal(fields.filter((row) => row.field === "S").length, 1);
});

test("a printed range beside the nutrient is kept", () => {
  const read = attachPrintedRanges(normalizeLabRead({
    samples: [{ label: "Agro-One", nutrients: [{ field: "Nitrogen", value: "0.75", unit: "%", method: "" }] }],
  }, "tissue"), "Nitrogen 0.75 % [0.8–1.2]\nPotassium 1.45 [1.3-2.0]");
  assert.match(read.samples[0]?.fields[0]?.rangeText || "", /0\.8/);
});

test("numberIn treats decimal commas like numberOf and still extracts from mixed tokens", () => {
  // pure — same as numberOf
  assert.equal(numberIn("5,2"), "5.2");
  assert.equal(numberIn("6,28"), "6.28");
  assert.equal(numberIn("94,6"), "94.6");
  assert.equal(numberIn("1,200"), "1200");
  assert.equal(numberIn("1,200.5"), "1200.5");
  assert.equal(numberIn("7.8"), "7.8");
  assert.equal(numberIn(".51"), "0.51");
  assert.equal(numberIn("<5,2"), "<5.2");
  assert.equal(numberIn("<0.1"), "<0.1");
  assert.equal(numberIn("  5,2  "), "5.2");

  // mixed tokens that Agvise depth and Agro-One tissue need
  assert.equal(numberIn("17 lb/acre"), "17");
  assert.equal(numberIn("5,2 ppm"), "5.2");
  assert.equal(numberIn("6,28mg/kg"), "6.28");
  assert.equal(numberIn("1,200 lb/ac"), "1200");
  assert.equal(numberIn("0.75%"), "0.75");
  assert.equal(numberIn(".75%"), "0.75");
  assert.equal(numberIn("N 0.75%"), "0.75");
  assert.equal(numberIn("value 8.3"), "8.3");
  assert.equal(numberIn("<.5"), "<0.5");

  // junk
  assert.equal(numberIn(""), "");
  assert.equal(numberIn("ppm"), "");
  assert.equal(numberIn("low"), "");
});

test("detectLayout returns table or namevalue only when unambiguous", () => {
  // clear table: one header, data numbers sit under the header x positions
  const tableRows = [
    { y: 100, items: [
      { str: "pH", x: 40, y: 100 },
      { str: "P", x: 90, y: 100 },
      { str: "K", x: 140, y: 100 },
      { str: "Ca", x: 190, y: 100 },
    ]},
    { y: 130, items: [
      { str: "7.8", x: 42, y: 130 },
      { str: "5.1", x: 92, y: 130 },
      { str: "229", x: 142, y: 130 },
      { str: "4566", x: 192, y: 130 },
    ]},
    { y: 155, items: [
      { str: "8.1", x: 41, y: 155 },
      { str: "4.8", x: 91, y: 155 },
      { str: "277", x: 141, y: 155 },
      { str: "3387", x: 191, y: 155 },
    ]},
  ];
  assert.equal(detectLayout(tableRows), "table");

  // clear name-value: names with a number to the right, no header row
  const nameValueRows = [
    { y: 100, items: [{ str: "pH", x: 20, y: 100 }, { str: "7.8", x: 80, y: 100 }] },
    { y: 120, items: [{ str: "P", x: 20, y: 120 }, { str: "5.1", x: 80, y: 120 }] },
    { y: 140, items: [{ str: "K", x: 20, y: 140 }, { str: "229", x: 80, y: 140 }] },
    { y: 160, items: [{ str: "Ca", x: 20, y: 160 }, { str: "4566", x: 80, y: 160 }] },
    { y: 180, items: [{ str: "Mg", x: 20, y: 180 }, { str: "259", x: 80, y: 180 }] },
  ];
  assert.equal(detectLayout(nameValueRows), "namevalue");

  // ambiguous: header exists but data numbers are not under the header columns
  const unaligned = [
    { y: 100, items: [
      { str: "pH", x: 40, y: 100 },
      { str: "P", x: 90, y: 100 },
      { str: "K", x: 140, y: 100 },
      { str: "Ca", x: 190, y: 100 },
    ]},
    { y: 130, items: [
      { str: "7.8", x: 300, y: 130 },
      { str: "5.1", x: 340, y: 130 },
      { str: "229", x: 380, y: 130 },
    ]},
    { y: 155, items: [
      { str: "8.1", x: 310, y: 155 },
      { str: "4.8", x: 350, y: 155 },
      { str: "277", x: 390, y: 155 },
    ]},
  ];
  assert.equal(detectLayout(unaligned), null);

  // mixed / weak: both header-like and name-value signals → null
  const mixed = [
    { y: 100, items: [
      { str: "pH", x: 40, y: 100 },
      { str: "P", x: 90, y: 100 },
      { str: "K", x: 140, y: 100 },
    ]},
    { y: 130, items: [{ str: "Ca", x: 20, y: 130 }, { str: "4566", x: 80, y: 130 }] },
    { y: 150, items: [{ str: "Mg", x: 20, y: 150 }, { str: "259", x: 80, y: 150 }] },
  ];
  assert.equal(detectLayout(mixed), null);

  // too weak to call either
  assert.equal(detectLayout([]), null);
  assert.equal(detectLayout([{ y: 100, items: [{ str: "pH", x: 20, y: 100 }, { str: "7.8", x: 80, y: 100 }] }]), null);
});

test("parseCleanTable uses only the header columns, keeps printed units, and ignores sample numbers as pH", () => {
  const rows = [
    { y: 100, items: [
      { str: "Sample", x: 10, y: 100 },
      { str: "pH", x: 60, y: 100 },
      { str: "P ppm", x: 110, y: 100 },
      { str: "K ppm", x: 160, y: 100 },
      { str: "Ca ppm", x: 210, y: 100 },
    ]},
    { y: 130, items: [
      { str: "1", x: 12, y: 130 },
      { str: "7.8", x: 62, y: 130 },
      { str: "5.1", x: 112, y: 130 },
      { str: "229", x: 162, y: 130 },
      { str: "4566", x: 212, y: 130 },
    ]},
    { y: 155, items: [
      { str: "2", x: 12, y: 155 },
      { str: "8.1", x: 61, y: 155 },
      { str: "4.8", x: 111, y: 155 },
      { str: "277", x: 161, y: 155 },
      { str: "3387", x: 211, y: 155 },
    ]},
  ];
  const samples = parseCleanTable(rows);
  assert.equal(samples.length, 2);
  assert.equal(samples[0]!.label, "1");
  assert.equal(samples[1]!.label, "2");
  const first = samples[0]!.nutrients;
  assert.equal(first.find((n) => n.field === "pH")?.value, "7.8");
  assert.equal(first.find((n) => n.field === "pH")?.unit, "");
  assert.equal(first.find((n) => n.field === "P")?.value, "5.1");
  assert.equal(first.find((n) => n.field === "P")?.unit, "ppm");
  assert.equal(first.find((n) => n.field === "K")?.value, "229");
  assert.equal(first.find((n) => n.field === "K")?.unit, "ppm");
  assert.equal(first.find((n) => n.field === "Ca")?.value, "4566");
  assert.equal(first.find((n) => n.field === "Ca")?.unit, "ppm");
  // sample number must not appear as a nutrient
  assert.ok(!first.some((n) => n.value === "1"));
});

test("parseNameValue handles multi-name lines and keeps the unit printed beside the value", () => {
  // two names on one line (watersag / pennstate style)
  const multi = [
    { y: 100, items: [
      { str: "Phosphorus", x: 20, y: 100 },
      { str: "157", x: 90, y: 100 },
      { str: "ppm", x: 120, y: 100 },
      { str: "Boron", x: 180, y: 100 },
      { str: "0.51", x: 230, y: 100 },
    ]},
    { y: 130, items: [
      { str: "pH", x: 20, y: 130 },
      { str: "5.6", x: 80, y: 130 },
    ]},
    { y: 160, items: [
      { str: "K", x: 20, y: 160 },
      { str: "125", x: 80, y: 160 },
      { str: "ppm", x: 110, y: 160 },
    ]},
  ];
  const samples = parseNameValue(multi);
  assert.equal(samples.length, 1);
  const nutrients = samples[0]!.nutrients;
  assert.equal(nutrients.find((n) => n.field === "P")?.value, "157");
  assert.equal(nutrients.find((n) => n.field === "B")?.value, "0.51");
  assert.equal(nutrients.find((n) => n.field === "pH")?.value, "5.6");
  assert.equal(nutrients.find((n) => n.field === "K")?.value, "125");

  // single-name rows still work
  const single = [
    { y: 100, items: [{ str: "pH", x: 20, y: 100 }, { str: "7.8", x: 80, y: 100 }] },
    { y: 120, items: [{ str: "P", x: 20, y: 120 }, { str: "5.1", x: 80, y: 120 }, { str: "ppm", x: 110, y: 120 }] },
    { y: 140, items: [{ str: "K", x: 20, y: 140 }, { str: "229", x: 80, y: 140 }] },
    { y: 160, items: [{ str: "Ca", x: 20, y: 160 }, { str: "4566", x: 80, y: 160 }] },
  ];
  const singleSamples = parseNameValue(single);
  assert.equal(singleSamples.length, 1);
  assert.equal(singleSamples[0]!.nutrients.find((n) => n.field === "pH")?.value, "7.8");
  assert.equal(singleSamples[0]!.nutrients.find((n) => n.field === "P")?.value, "5.1");
  assert.equal(singleSamples[0]!.nutrients.find((n) => n.field === "K")?.value, "229");
  assert.equal(singleSamples[0]!.nutrients.find((n) => n.field === "Ca")?.value, "4566");

  // too few nutrients → empty
  assert.deepEqual(parseNameValue([{ y: 100, items: [{ str: "pH", x: 20, y: 100 }, { str: "7.8", x: 80, y: 100 }] }]), []);
});

test("parsePositionedLab returns null on doubtful soil so the LLM can run", () => {
  // single-digit pH that looks like a sample number → null
  const badPh = [
    { str: "pH", x: 40, y: 100 },
    { str: "P", x: 90, y: 100 },
    { str: "K", x: 140, y: 100 },
    { str: "Ca", x: 190, y: 100 },
    { str: "1", x: 42, y: 130 },
    { str: "5.1", x: 92, y: 130 },
    { str: "229", x: 142, y: 130 },
    { str: "4566", x: 192, y: 130 },
    { str: "2", x: 41, y: 155 },
    { str: "4.8", x: 91, y: 155 },
    { str: "277", x: 141, y: 155 },
    { str: "3387", x: 191, y: 155 },
  ];
  assert.equal(parsePositionedLab(badPh, "soil"), null);

  // main nutrient with % unit → null
  const badUnit = [
    { str: "pH", x: 20, y: 100 },
    { str: "7.8", x: 80, y: 100 },
    { str: "K", x: 20, y: 120 },
    { str: "4.38", x: 80, y: 120 },
    { str: "%", x: 110, y: 120 },
    { str: "Ca", x: 20, y: 140 },
    { str: "64.43", x: 80, y: 140 },
    { str: "%", x: 120, y: 140 },
    { str: "Mg", x: 20, y: 160 },
    { str: "13.48", x: 80, y: 160 },
    { str: "%", x: 120, y: 160 },
  ];
  assert.equal(parsePositionedLab(badUnit, "soil"), null);

  // clear name-value that passes sanity → non-null
  const good = [
    { str: "pH", x: 20, y: 100 },
    { str: "7.8", x: 80, y: 100 },
    { str: "P", x: 20, y: 120 },
    { str: "5.1", x: 80, y: 120 },
    { str: "K", x: 20, y: 140 },
    { str: "229", x: 80, y: 140 },
    { str: "Ca", x: 20, y: 160 },
    { str: "4566", x: 80, y: 160 },
    { str: "Mg", x: 20, y: 180 },
    { str: "259", x: 80, y: 180 },
  ];
  const read = parsePositionedLab(good, "soil");
  assert.ok(read);
  assert.ok(read!.samples[0]!.fields.some((f) => f.field === "pH" && f.value === "7.8"));
});

test("provenLocalRead stays local only for a real stacked table", () => {
  const names = ["pH", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu", "Na", "Cl", "OM", "CEC", "N"];
  const values = ["7.6", "5.1", "229", "4566", "259", "8.0", "0.16", "0.41", "1.0", "2.8", "0.51", "12", "5.9", "4.7", "25.6", "1.1"];
  const header = names.map((str, i) => ({ str, x: 40 + i * 40, y: 100 }));
  const units = names.flatMap((str, i) => ["P", "K", "Ca", "Mg", "Na", "S", "Zn", "Mn", "Fe", "Cu", "B"].includes(str) ? [{ str: "ppm", x: 40 + i * 40, y: 115 }] : []);
  const data = values.map((str, i) => ({ str, x: 40 + i * 40, y: 130 }));
  const table = provenLocalRead([...header, ...units, ...data], "soil");
  assert.ok(table, "a real stacked table stays local");

  const nameValue = [
    { str: "pH", x: 20, y: 100 }, { str: "7.60", x: 120, y: 100 },
    { str: "Phosphorus-P2O5", x: 20, y: 120 }, { str: "6.09", x: 160, y: 120 }, { str: "Lbs/1000ft", x: 200, y: 120 },
    { str: "Potassium-K2O", x: 20, y: 140 }, { str: "68.3", x: 160, y: 140 }, { str: "Lbs/1000ft", x: 200, y: 140 },
    { str: "Calcium", x: 20, y: 160 }, { str: "460", x: 160, y: 160 }, { str: "Lbs/1000ft", x: 200, y: 160 },
    { str: "Magnesium", x: 20, y: 180 }, { str: "97.6", x: 160, y: 180 }, { str: "Lbs/1000ft", x: 200, y: 180 },
  ];
  assert.equal(provenLocalRead(nameValue, "soil"), null);
});

test("real PDFs: name-value goes to vision, Ward stays local", async () => {
  const dir = new URL("./fixtures/labs/", import.meta.url);
  const bytes = (file: URL) => {
    const data = readFileSync(file);
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  };
  const fgl = await extractLabLayout(bytes(new URL("fgl-landscape-soil.pdf", dir)));
  assert.equal(provenLocalRead(fgl.items, "soil"), null, "FGL must go to vision");

  for (const name of ["lab1.pdf", "lab2.pdf", "lab3.pdf", "lab4.pdf"]) {
    const ward = await extractLabLayout(bytes(new URL(name, dir)));
    assert.ok(provenLocalRead(ward.items, "soil"), `${name} stays local`);
  }

  const rest = readdirSync(dir).filter((f) => f.endsWith(".pdf") && !/^lab[1-4]\.pdf$/.test(f) && f !== "fgl-landscape-soil.pdf");
  for (const name of rest) {
    const laid = await extractLabLayout(bytes(new URL(name, dir)));
    provenLocalRead(laid.items, "soil");
  }
});

