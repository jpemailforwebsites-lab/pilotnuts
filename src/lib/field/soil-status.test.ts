import assert from "node:assert/strict";
import test from "node:test";
import { capFactor, categoryOf, elementView, oneStep, SOIL_CONFIG, suggestions, type SoilBook } from "./soil-status.ts";
import { capMultiplierForClass, GRAPE_PACK } from "./crop-pack.ts";

const today = "2026-11-01";

function book(): SoilBook {
  return {
    readings: [
      { id: "p-lab", fieldId: "f", zoneId: "", side: "soil", element: "P", value: 28, method: "Lab", date: "2026-03-01", status: "locked", test: "lab" },
      { id: "p-jar", fieldId: "f", zoneId: "", side: "soil", element: "P", value: 70, method: "Kit", date: "2026-10-30", status: "suggested", test: "jar" },
      { id: "s-kit", fieldId: "f", zoneId: "", side: "soil", element: "S", value: 32, method: "Kit", date: "2026-10-11", status: "logged", test: "kit" },
      { id: "s-old", fieldId: "f", zoneId: "", side: "soil", element: "S", value: 10, method: "Theory", date: "2020-01-01", status: "logged", test: "theory" },
    ],
    tests: [],
    notes: [],
    dismissed: [],
    labs: [{ fieldId: "f", zoneId: "", status: "back", pdfName: "", backDate: "2026-10-22" }],
  };
}

test("lab stays ahead of a newer home kit while the suggestion is open", () => {
  const view = elementView(book(), "f", "", "soil", "P", today, "soil");
  assert.equal(view.method, "Lab");
  assert.equal(view.category, "Low");
  assert.equal(view.locked, true);
  assert.equal(view.freshness, "valid");
  assert.equal(view.rolled, false);
});

test("kit beats an older theory reading on the same element", () => {
  const view = elementView(book(), "f", "", "soil", "S", today, "soil");
  assert.equal(view.method, "Kit");
});

test("a valid lab still beats a fresh kit", () => {
  const next = book();
  next.readings.push({ id: "p-kit", fieldId: "f", zoneId: "", side: "soil", element: "P", value: 70, method: "Kit", date: today, status: "logged", test: "kit" });
  const view = elementView(next, "f", "", "soil", "P", today, "soil");
  assert.equal(view.method, "Lab");
  assert.equal(view.value, 28);
});

test("a stale soil P lab ranks below a fresh kit", () => {
  const next = book();
  const lab = next.readings.find((item) => item.id === "p-lab");
  if (lab) lab.date = "2018-01-01";
  next.readings.push({ id: "p-kit", fieldId: "f", zoneId: "", side: "soil", element: "P", value: 55, method: "Kit", date: today, status: "logged", test: "kit" });
  const view = elementView(next, "f", "", "soil", "P", today, "soil");
  assert.equal(view.method, "Kit");
  assert.equal(view.value, 55);
});

test("current tissue nitrogen beats a stale soil nitrate", () => {
  const next = book();
  next.readings.push(
    { id: "n-soil", fieldId: "f", zoneId: "", side: "soil", element: "N", value: 90, method: "Lab", date: "2019-06-01", status: "locked", test: "nitrate" },
    { id: "n-leaf", fieldId: "f", zoneId: "", side: "plant", element: "N", value: 12, method: "Lab", date: today, status: "logged", test: "bloom-petiole" },
  );
  const view = elementView(next, "f", "", "soil", "N", today, "soil");
  assert.equal(view.value, 12);
  assert.equal(view.method, "Lab");
});

test("home result is a one-step move until accepted", () => {
  const [move] = suggestions(book(), "f", "", today);
  assert.equal(categoryOf(28), "Low");
  assert.equal(oneStep("Low", "High"), "Medium");
  assert.equal(move?.from, "Low");
  assert.equal(move?.to, "Medium");
});

test("an accepted move replaces the locked lab value", () => {
  const next = book();
  next.readings.push({ id: "ok", fieldId: "f", zoneId: "", side: "soil", element: "P", value: 52, method: "Kit", date: today, status: "accepted", test: "jar" });
  const view = elementView(next, "f", "", "soil", "P", today, "soil");
  assert.equal(view.method, "Kit");
  assert.equal(view.category, "Medium");
});

test("missing cutpoints stay on Theory and a published Excess is Cap 0", () => {
  assert.equal(SOIL_CONFIG.sample, true);
  assert.equal(GRAPE_PACK.cap.multiplier_of_max.L, null);
  assert.equal(GRAPE_PACK.cap.category_bands.P, undefined);
  // Spec item 1b: P null/L/M stay 1 here. "Null and H give removal" needs the build multiplier (later delta).
  assert.equal(capFactor("f", "soil", "", "P", today), 1);
  assert.equal(capMultiplierForClass("P", null), 1);
  assert.equal(capMultiplierForClass("P", "L"), 1);
  assert.equal(capMultiplierForClass("P", "M"), 1);
  assert.equal(capMultiplierForClass("P", "Excess"), 0);
  assert.equal(capMultiplierForClass("K", "VH"), 0);
  assert.equal(capMultiplierForClass("N", "Excess"), 0);
  assert.equal(capMultiplierForClass("Zn", "H"), 1);
  assert.equal(capMultiplierForClass("B", null), 0);
  assert.equal(capMultiplierForClass("Cu", null), 0);
});
