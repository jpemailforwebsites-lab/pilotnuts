import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { buildFieldReport, reportHtml } from "./report.ts";
import { freshVarietal } from "./season.ts";
import { DEFAULT_SETTINGS, type FieldDoc } from "./types.ts";

function block(): FieldDoc {
  const doc = blankField({
    id: "f",
    name: "North",
    rows: 1,
    vinesPerRow: 2,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: null,
    lon: null,
    weatherZip: null,
    property: "Home ranch",
    now: "2026-09-01T12:00:00.000Z",
  });
  doc.states = ["live", "dead"];
  doc.acresOverride = 2;
  const valve = {
    id: "v",
    name: "Set 1",
    color: "#7d9a78",
    notes: "",
    deletedAt: null,
    settings: [{ emitters: 1, gph: 1, from: "2026-01-01" }],
  };
  doc.valves = [valve];
  doc.valveIds = ["v", "v"];
  doc.varietals = [freshVarietal({ id: "g", name: "Grenache", color: "#6e7f99" })];
  doc.varietalIds = ["g", ""];
  doc.runs = [{ id: "r", valveId: "v", date: "2026-06-01", time: "05:00", minutes: 60, status: "ran", note: "" }];
  doc.labor = [{ id: "h", date: "2026-06-02", task: "Tucking", crew: 2, workers: "Ana", hours: 4, category: "canopy" }];
  doc.ripeness = [{ id: "s", date: "2026-08-01", varietalId: "g", brixTenths: 210, ph: null, ta: null, berries: null, method: "" }];
  doc.harvests = [{ id: "p", date: "2026-09-01", varietalId: "g", tons: 2, plantedAcres: 2, plantedVines: 1 }];
  doc.sprays = [{ id: "sp", date: "2026-05-01", time: "06:00", product: "Sulfur", target: "Mildew", phiDays: 1, reiHours: 24, varietalId: "", note: "" }];
  return doc;
}

test("a field report covers counts, acres, water, labor, GDD, ripeness, harvest, and sprays", () => {
  const report = buildFieldReport({ doc: block(), settings: DEFAULT_SETTINGS, today: "2026-10-02", scope: "season", gdd: 7217 });
  const text = report.sections.flatMap((section) => [section.title, ...section.lines.map((line) => `${line.label} ${line.value}`)]).join("\n");
  assert.match(report.subtitle, /Home ranch/);
  assert.match(text, /Counts/);
  assert.match(text, /Live 1/);
  assert.match(text, /Acres/);
  assert.match(text, /typed override/);
  assert.match(text, /Water/);
  assert.match(text, /2\.0 gal/);
  assert.match(text, /Labor/);
  assert.match(text, /4\.00 h/);
  assert.match(text, /Cost Not tracked/);
  assert.match(text, /Growing degree days/);
  assert.match(text, /7,217/);
  assert.match(text, /21\.0 Bx/);
  assert.match(text, /2 t/);
  assert.match(text, /Sulfur/);
  const html = reportHtml(report);
  assert.match(html, /North/);
  assert.doesNotMatch(html, /<script/);
});
