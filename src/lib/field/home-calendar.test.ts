import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { agendaBetween, weekDates } from "./agenda.ts";
import { blankField } from "./doc.ts";
import { monthGrid } from "./home-cal.ts";

test("weekDates covers 7 consecutive days", () => {
  const days = weekDates("2026-11-17");
  assert.equal(days.length, 7);
  assert.equal(days[0]! < days[6]!, true);
  assert.equal(days[0], "2026-11-15");
});

test("agendaBetween returns only real items from an empty field", () => {
  const empty = blankField({
    id: "x",
    name: "Block",
    rows: 1,
    vinesPerRow: 1,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 0,
    lat: null,
    lon: null,
    weatherZip: null,
    timezone: "UTC",
    now: "2026-11-17T00:00:00.000Z",
  });
  assert.deepEqual(agendaBetween(empty, "2026-11-17", "2026-11-17"), []);
});

test("month grid is Monday-first and includes the edges November 2026 shows", () => {
  const days = monthGrid("2026-11-17");
  assert.equal(days.length % 7, 0);
  assert.equal(days[0], "2026-10-26");
  assert.equal(days[6], "2026-11-01");
  assert.equal(days.includes("2026-11-17"), true);
});

test("the home calendar is mounted before the board and has no example rows", () => {
  const focus = readFileSync(new URL("../../components/field/focus.tsx", import.meta.url), "utf8");
  const cal = readFileSync(new URL("../../components/home/HomeCalendar.tsx", import.meta.url), "utf8");
  assert.equal(focus.includes("HomeCalendar"), true);
  assert.equal(focus.includes("wx-hero"), true);
  assert.equal(focus.includes("/dusk.jpg"), true);
  assert.equal(focus.includes("fx-counts"), false);
  assert.equal(focus.indexOf("<HomeCalendar") < focus.indexOf("On the board"), true);
  assert.equal(cal.includes("EXAMPLE"), false);
  assert.equal(cal.includes("Valve 1 North"), false);
  assert.equal(cal.includes("overflow-x"), false);
  assert.equal(cal.includes("fv.home.plans."), true);
  assert.equal(cal.includes("localStorage.getItem"), true);
  assert.equal(cal.includes("localStorage.setItem"), true);
  assert.equal(cal.includes("tmaxF"), true);
  const weather = readFileSync(new URL("../../components/field/use-weather.ts", import.meta.url), "utf8");
  assert.equal(weather.includes("(!point && !zip)"), true);
});
