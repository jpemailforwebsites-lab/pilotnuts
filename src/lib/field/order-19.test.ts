import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { laborProjectName, laborWhereText } from "./labor.ts";
import { personEmailLine } from "./people.ts";
import { timelineRows } from "./timeline.ts";
import type { LaborEntry, ProjectEntry, Valve, Varietal } from "./types.ts";

const project: ProjectEntry = {
  id: "p",
  name: "Stress canopy pass",
  category: "canopy",
  status: "active",
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
};

function entry(patch: Partial<LaborEntry>): LaborEntry {
  return {
    id: "e",
    date: "2026-06-02",
    task: "crew test shoot thinning",
    crew: 1,
    workers: "",
    hours: 2,
    category: "canopy",
    varietalId: "",
    valveId: "",
    projectId: "p",
    projectName: "Stress canopy pass",
    ...patch,
  };
}

test("project labor replaces Whole field, and a real varietal or valve keeps its place", () => {
  const doc = blankField({
    id: "f", name: "R6", rows: 1, vinesPerRow: 2, vineFt: 6, rowFt: 8, headlandFt: 0,
    lat: 36, lon: -112, weatherZip: "89031", now: "2026-06-02T12:00:00.000Z",
  });
  doc.projects = [project];
  doc.varietals = [{ id: "cab", name: "Cabernet", color: "#7B2D43", deletedAt: null } as Varietal];
  doc.valves = [{ id: "v1", name: "V1", color: "#88a", notes: "", deletedAt: null, settings: [] } as Valve];
  const posted = entry({});
  assert.equal(laborProjectName(posted, doc.projects), "Stress canopy pass");
  assert.equal(laborWhereText(doc, posted), "Stress canopy pass");
  assert.equal(laborWhereText(doc, entry({ projectName: null })), "Stress canopy pass");
  assert.equal(laborWhereText(doc, entry({ varietalId: "cab" })), "Cabernet");
  assert.equal(laborWhereText(doc, entry({ valveId: "v1" })), "V1");
  assert.equal(laborWhereText(doc, entry({ projectId: null, projectName: null })), "Whole field");
  doc.labor = [posted, entry({ id: "cab-row", varietalId: "cab" }), entry({ id: "valve-row", valveId: "v1" })];
  const rows = timelineRows(doc, "field", 2026).filter((row) => row.type === "labor");
  const plain = rows.find((row) => row.ref.kind === "labor" && row.ref.id === "e");
  const cab = rows.find((row) => row.ref.kind === "labor" && row.ref.id === "cab-row");
  const valve = rows.find((row) => row.ref.kind === "labor" && row.ref.id === "valve-row");
  assert.equal(plain?.scope.name, "Stress canopy pass");
  assert.doesNotMatch(plain?.sub ?? "", /Whole field/);
  assert.equal(cab?.scope.name, "Cabernet");
  assert.match(cab?.sub ?? "", /● Stress canopy pass/);
  assert.equal(valve?.scope.name, "V1");
  assert.match(valve?.sub ?? "", /● Stress canopy pass/);
  const sheet = readFileSync(new URL("../../components/field/labor-sheet.tsx", import.meta.url), "utf8");
  const home = readFileSync(new URL("../../components/field/focus.tsx", import.meta.url), "utf8");
  assert.match(sheet, /projectId: chosen\?\.id \?\? null/);
  assert.match(sheet, /projectName: chosen\?\.name \?\? null/);
  assert.match(home, /onPost=\{\(id\) => \{ setDraft\(\{ projectId: id \}\); setLaborOpen\(true\); \}\}/);
});

test("People shows the email under the name", () => {
  assert.equal(personEmailLine("Jordin Pagel", "jordin@example.com"), "jordin@example.com");
  assert.equal(personEmailLine("jordin Pagel", "other@example.com"), "other@example.com");
  assert.equal(personEmailLine("jordin@example.com", "jordin@example.com"), "");
  assert.equal(personEmailLine("Viewer", "a@viewer.grok.invalid"), "");
  const people = readFileSync(new URL("../../components/field/people-page.tsx", import.meta.url), "utf8");
  assert.match(people, /personEmailLine\(name, member\.email\)/);
  assert.match(people, /personEmailLine\(name, member\?\.email\)/);
  assert.match(people, /\{mail \? <span className="pp-sub">\{mail\}<\/span> : null\}/);
});
