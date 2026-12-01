import assert from "node:assert/strict";
import test from "node:test";
import {
  agendaBetween,
  agendaOn,
  agendaToIcs,
  buildReminders,
  reminderDigest,
  sprayPhiEnd,
  sprayReiEnd,
  weekHours,
} from "./agenda.ts";
import { applyOp } from "./ops.ts";
import { makeSample } from "./sample.ts";
import { addDays } from "./water.ts";

const today = "2026-03-01";

test("every dated record lands on its calendar day and today", () => {
  const doc = makeSample();
  const items = agendaBetween(doc, addDays(today, -45), addDays(today, 14));
  const kinds = new Set(items.map((item) => item.kind));
  const expected = ["plan", "run", "labor", "scout", "disease", "replant", "event", "spray", "phi", "rei", "ripeness", "harvest", "window", "pheno", "soil", "fert", "maint", "frostnote", "gauge"] as const;
  for (const kind of expected) {
    assert.equal(kinds.has(kind), true, kind);
  }
  const day = agendaOn(doc, today);
  const todayKinds = ["labor", "event", "replant", "phi", "rei", "window", "run"] as const;
  for (const kind of todayKinds) {
    assert.equal(day.some((item) => item.kind === kind), true, kind);
  }
  assert.equal(day.some((item) => item.detail.startsWith("Skipped")), true);
  const monday = agendaOn(doc, "2026-03-02");
  assert.equal(monday.some((item) => item.kind === "plan"), true);
  const ics = agendaToIcs(doc.name, "America/Phoenix", items, "2026-03-01T12:00:00.000Z");
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /Sulfur/);
  assert.match(ics, /END:VCALENDAR/);
  assert.equal(weekHours(doc, today), 11.5);
});

test("reminders fire for scout, re-entry, PHI, skipped runs, samples, frost, and heat", () => {
  const doc = makeSample();
  const due = buildReminders({
    doc,
    today,
    alerts: [
      { id: "frost-warn:2026-03-01", kind: "frost-warn", date: today, title: "Frost warning", detail: "Forecast low 32°F." },
      { id: "shutdown:2026-03-02", kind: "shutdown", date: "2026-03-02", title: "Heat shutdown", detail: "Forecast high 112°F." },
    ],
  });
  const kinds = new Set(due.map((item) => item.kind));
  const expected = ["scout", "rei", "phi", "skipped", "sample", "frost", "heat"] as const;
  for (const kind of expected) {
    assert.equal(kinds.has(kind), true, kind);
  }
  const digest = reminderDigest(doc.name, due);
  assert.match(digest.subject, /Sample block/);
  assert.match(digest.body, /Scout is due/);
  assert.match(digest.body, /Sulfur/);
  const spray = doc.sprays[0];
  assert.equal(sprayPhiEnd(spray), today);
  assert.deepEqual(sprayReiEnd(spray), { date: today, time: "06:00" });
});

test("a fresh scout or sample clears that reminder and a bad spray is refused", () => {
  const doc = makeSample();
  doc.scouts.push({
    id: "fresh-watch",
    kind: "watch",
    date: today,
    scope: "field",
    varietalId: "",
    valveId: "",
    cells: [],
    note: "Walked the rows",
    photos: [],
    pest: "",
    pestOther: "",
    severityMode: "",
    incidencePct: null,
    severityPct: null,
    scale: null,
    replant: "",
  });
  doc.ripeness.push({
    id: "fresh-brix",
    date: today,
    varietalId: "sample-varietal",
    brixTenths: 220,
    ph: null,
    ta: null,
    berries: null,
    method: "",
  });
  const due = buildReminders({ doc, today, alerts: [] });
  assert.equal(due.some((item) => item.kind === "scout"), false);
  assert.equal(due.some((item) => item.kind === "sample"), false);
  const refused = applyOp(doc, {
    id: "bad-spray",
    fieldId: doc.id,
    type: "spray.upsert",
    baseVersion: doc.version,
    spray: {
      id: "spray-bad",
      date: today,
      time: "06:00",
      product: "",
      target: "",
      phiDays: 1,
      reiHours: 12,
      varietalId: "",
      note: "",
    },
  });
  assert.equal(refused.ok, false);
  const saved = applyOp(doc, {
    id: "ok-spray",
    fieldId: doc.id,
    type: "spray.upsert",
    baseVersion: doc.version,
    spray: {
      id: "spray-ok",
      date: today,
      time: "07:15",
      product: "Stylet oil",
      target: "Mites",
      phiDays: 14,
      reiHours: 12,
      varietalId: "",
      note: "",
    },
  });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.equal(agendaOn(saved.doc, today).some((item) => item.title === "Stylet oil"), true);
  assert.equal(agendaOn(saved.doc, addDays(today, 14)).some((item) => item.kind === "phi" && item.title === "Stylet oil"), true);
});
