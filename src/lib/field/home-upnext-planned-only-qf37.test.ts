import assert from "node:assert/strict";
import test from "node:test";
import { agendaBetween, upNextList, upNextWeekCount } from "./agenda.ts";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { addDays } from "./water.ts";
import type { CalendarPlan } from "../../components/home/PlanSomethingSheet.tsx";
import { DEFAULT_DRIP } from "./types.ts";

const today = "2026-11-26";

function field() {
  const doc = blankField({
    id: "qa-qf37",
    name: "QA Otter 1",
    rows: 2,
    vinesPerRow: 10,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: 33.45,
    lon: -112.07,
    weatherZip: "85001",
    timezone: "America/Phoenix",
    now: `${today}T12:00:00.000Z`,
  });
  doc.valves = [{
    id: "v1",
    name: "Valve 1",
    color: "#7d9a78",
    notes: "",
    deletedAt: null,
    settings: [{ emitters: DEFAULT_DRIP.emitters, gph: DEFAULT_DRIP.gph, from: "2026-01-01" }],
  }];
  return doc;
}

function must(result: ReturnType<typeof applyOp>) {
  if (!result.ok) throw new Error(result.reason);
  return result.doc;
}

test("UP NEXT lists only planned and forward markers (QF-37)", () => {
  let doc = field();
  doc = must(applyOp(doc, {
    id: "labor-1",
    fieldId: doc.id,
    type: "labor.upsert",
    baseVersion: doc.version,
    entry: {
      id: "lab-1",
      date: today,
      task: "QA Hand 1",
      crew: 1,
      workers: "QA",
      hours: 2,
      category: "misc",
    },
  }));
  doc = must(applyOp(doc, {
    id: "scout-1",
    fieldId: doc.id,
    type: "scout.upsert",
    baseVersion: doc.version,
    log: {
      id: "sc-1",
      kind: "watch",
      date: today,
      scope: "field",
      varietalId: "",
      valveId: "",
      cells: [],
      note: "Flag walk",
      photos: [],
      pest: "",
      pestOther: "",
      severityMode: "",
      incidencePct: null,
      severityPct: null,
      scale: null,
      replant: "",
    },
  }));
  doc = must(applyOp(doc, {
    id: "fert-1",
    fieldId: doc.id,
    type: "fert.upsert",
    baseVersion: doc.version,
    entry: {
      id: "fert-1",
      date: today,
      product: "QA Canopy Proj",
      lbNPerAcre: 0,
      varietalId: "",
      note: "send",
    },
  }));
  doc = must(applyOp(doc, {
    id: "run-1",
    fieldId: doc.id,
    type: "run.upsert",
    baseVersion: doc.version,
    run: {
      id: "run-1",
      valveId: "v1",
      date: today,
      time: "06:00",
      minutes: 30,
      status: "ran",
      note: "",
    },
  }));
  doc = must(applyOp(doc, {
    id: "sched-1",
    fieldId: doc.id,
    type: "schedule.upsert",
    baseVersion: doc.version,
    schedule: {
      id: "sch-1",
      valveId: "v1",
      monthFrom: 11,
      monthTo: 11,
      mode: "every",
      weekdays: [],
      everyN: 1,
      anchor: addDays(today, 1),
      startTime: "06:00",
      minutes: 45,
      active: true,
      reason: "scheduled irrigation",
    },
  }));
  doc = must(applyOp(doc, {
    id: "spray-1",
    fieldId: doc.id,
    type: "spray.upsert",
    baseVersion: doc.version,
    spray: {
      id: "sp-1",
      date: today,
      time: "06:00",
      product: "QA spray",
      target: "test",
      phiDays: 0,
      reiHours: 12,
      varietalId: "",
      note: "",
    },
  }));

  const plans: CalendarPlan[] = [{
    id: "plan-petiole",
    kind: "check",
    check: "petiole",
    date: today,
    title: "Petiole test",
    note: "11-26",
  }];

  const list = upNextList(doc, plans, today);
  const weekCount = upNextWeekCount(doc, plans, today);

  assert.equal(list.some((item) => item.title === "Petiole test"), true);
  assert.equal(list.some((item) => (item as { kind?: string }).kind === "plan"), true);
  assert.equal(list.some((item) => (item as { kind?: string }).kind === "rei"), true);

  assert.equal(list.some((item) => item.title === "QA Hand 1"), false);
  assert.equal(list.some((item) => (item as { kind?: string }).kind === "labor" || (item as { kind?: string }).kind === "scout" || (item as { kind?: string }).kind === "fert" || (item as { kind?: string }).kind === "run"), false);

  assert.ok(weekCount >= 3);

  const dayDetail = agendaBetween(doc, today, today);
  assert.equal(dayDetail.some((item) => item.kind === "labor"), true);
  assert.equal(dayDetail.some((item) => item.kind === "scout"), true);
  assert.equal(dayDetail.some((item) => item.kind === "fert"), true);
  assert.equal(dayDetail.some((item) => item.kind === "run"), true);
});
