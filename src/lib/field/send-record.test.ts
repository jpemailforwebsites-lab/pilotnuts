import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSprays } from "./agenda.ts";
import { normalizeDoc } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { makeBlockSample } from "./sample.ts";
import { normalizeFerts } from "./season.ts";
import { appliedRead } from "./nutrient-ledger.ts";
import { seasonOf, type Nutrient } from "./budget.ts";
import { STOCK_NUTRIENTS } from "./stock.ts";
import {
  clearanceLine,
  intervalText,
  lastLicense,
  logCredit,
  patchRecord,
  stampOnto,
  stampSendRecord,
  usedQuantity,
  wentToShares,
} from "./send-record.ts";

const DAY = "2026-11-09";

test("copy at send keeps shares and fills only the record", () => {
  const stamp = stampSendRecord({
    time: "07:10",
    method: "Spray",
    applicator: "Jake",
    license: "AZ-9",
    products: [
      { epaRegNo: "00000-000", reiHours: 12, phiDays: 7 },
      { epaRegNo: "00000-001", reiHours: null, phiDays: null },
    ],
    station: null,
  });
  assert.equal(stamp.time, "07:10");
  assert.equal(stamp.reiPhiFromStock, true);
  assert.equal(stamp.reiHours, 12);
  assert.equal(stamp.phiDays, 7);
  assert.equal(stamp.epa, "00000-000 · 00000-001");
  assert.equal(stamp.windMph, undefined);
  assert.equal(stamp.tempF, undefined);
  assert.equal(stamp.windDir, undefined);
  assert.equal(stamp.weatherFromStation, undefined);
  const row = {
    id: "s",
    nutrients: { N: 3.2 },
    allocations: [{ varietalId: "cab", share: 0.36, acres: 0.65 }],
    containers: 1,
    time: "06:00",
    reiHours: 0,
    phiDays: 0,
  };
  const stamped = stampOnto(row, stamp);
  assert.equal(stamped.time, "07:10");
  assert.equal(stamped.method, "Spray");
  assert.equal(stamped.applicator, "Jake");
  assert.equal(stamped.applicatorLicense, "AZ-9");
  assert.equal(stamped.reiHours, 12);
  assert.deepEqual(stamped.nutrients, row.nutrients);
  assert.deepEqual(stamped.allocations, row.allocations);
  assert.equal(stamped.containers, 1);
  const line = clearanceLine({ date: DAY, time: stamped.time, reiHours: stamped.reiHours, phiDays: stamped.phiDays }, DAY);
  assert.match(line.rei ?? "", /REI until 7:10 pm/);
  assert.equal(line.phi, "PHI clears Nov 16");
  assert.equal(intervalText(12, 7), "12 h · 7 d");
});

test("no REI or PHI and no station snapshot save nothing and show a dash", () => {
  const stamp = stampSendRecord({
    time: "07:10",
    products: [{ epaRegNo: "  ", reiHours: null, phiDays: null }],
    station: null,
  });
  assert.equal(stamp.reiPhiFromStock, undefined);
  assert.equal(stamp.reiHours, undefined);
  assert.equal(stamp.epa, undefined);
  assert.equal(stamp.windMph, undefined);
  assert.equal(stamp.tempF, undefined);
  const line = clearanceLine({ date: DAY, time: "07:10", reiHours: 0, phiDays: 0 }, DAY);
  assert.equal(line.rei, null);
  assert.equal(line.phi, null);
  assert.equal(intervalText(0, 0), "—");
  const station = stampSendRecord({
    time: "07:10",
    products: [],
    station: { windMph: null, tempF: null, windDir: null },
  });
  assert.equal(station.weatherFromStation, undefined);
  assert.equal(station.windDir, undefined);
});

test("REI until uses the end time when one was stored", () => {
  const line = clearanceLine({ date: DAY, time: "07:10", endTime: "07:55", reiHours: 12, phiDays: 0 }, DAY);
  assert.match(line.rei ?? "", /REI until 7:55 pm/);
  assert.equal(line.phi, null);
});

test("older rows with no new fields show a dash and keep their shares", () => {
  const [spray] = normalizeSprays([{ id: "a", date: DAY, time: "06:00", product: "Kelp", phiDays: 0, reiHours: 0, varietalId: "", note: "Sample data" }]);
  assert.ok(spray);
  assert.equal(spray?.endTime, undefined);
  assert.equal(spray?.method, undefined);
  assert.equal(spray?.reiPhiFromStock, undefined);
  assert.equal(spray?.applicatorLicense, undefined);
  assert.equal(intervalText(spray?.reiHours, spray?.phiDays), "—");
  const [fert] = normalizeFerts([{ id: "f", date: DAY, product: "Compost", lbNPerAcre: 10, varietalId: "", note: "Sample data" }]);
  assert.equal(fert?.time, undefined);
  assert.equal(fert?.epa, undefined);
  assert.equal(fert?.reiHours, undefined);
  const kept = normalizeSprays([{
    id: "b",
    date: DAY,
    time: "07:10",
    endTime: "07:55",
    product: "Sulfur",
    phiDays: 7,
    reiHours: 12,
    varietalId: "",
    note: "",
    method: "Spray",
    applicatorLicense: "AZ-9",
    windDir: "NW",
    reiPhiFromStock: true,
    weatherFromStation: true,
    allocations: [{ varietalId: "cab", share: 1, acres: 1.82 }],
  }]);
  assert.equal(kept[0]?.endTime, "07:55");
  assert.equal(kept[0]?.method, "Spray");
  assert.equal(kept[0]?.reiPhiFromStock, true);
  assert.equal(kept[0]?.windDir, "NW");
  assert.equal(kept[0]?.allocations?.[0]?.varietalId, "cab");
});

test("editing the applicator does not move shares, quantity, or credit", () => {
  const doc = makeBlockSample("2026-11-10T15:00:00.000Z");
  const spray = doc.sprays[0]!;
  const patched = patchRecord(spray, { applicator: "Ada", applicatorLicense: "AZ-1" });
  assert.equal(patched.applicator, "Ada");
  assert.equal(patched.applicatorLicense, "AZ-1");
  assert.deepEqual(patched.nutrients, spray.nutrients);
  assert.equal(patched.containers, spray.containers);
  assert.equal(patched.note, spray.note);
  assert.equal(patched.reiHours, spray.reiHours);
  assert.equal(patched.phiDays, spray.phiDays);
  const result = applyOp(doc, { id: "edit-1", fieldId: doc.id, type: "spray.upsert", spray: patched, baseVersion: doc.version });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const saved = result.doc.sprays.find((row) => row.id === spray.id);
  assert.equal(saved?.applicator, "Ada");
  assert.deepEqual(saved?.nutrients, spray.nutrients);
  assert.equal(saved?.containers, spray.containers);
  assert.equal(saved?.volumeGal, spray.volumeGal);
  assert.equal(saved?.allocations, undefined);
  const season = seasonOf(spray.date, doc.lat);
  for (const nutrient of STOCK_NUTRIENTS) {
    assert.equal(appliedRead(result.doc, "foliar", "field", nutrient, season).amount, appliedRead(doc, "foliar", "field", nutrient, season).amount);
  }
});

test("sample foliar send shares add to 100 and credit matches that log", () => {
  const doc = makeBlockSample("2026-11-10T15:00:00.000Z");
  const spray = doc.sprays[0]!;
  const went = wentToShares(doc, [spray]);
  assert.equal(went.estimated, true);
  assert.equal(went.label, "Whole field");
  assert.equal(went.shares.reduce((sum, row) => sum + row.percent, 0), 100);
  assert.equal(went.shares.some((row) => row.name === "Unassigned"), false);
  const season = seasonOf(spray.date, doc.lat);
  const credit = logCredit(doc, "foliar", [spray], "field");
  for (const nutrient of Object.keys(credit) as Nutrient[]) {
    assert.equal(credit[nutrient], appliedRead(doc, "foliar", "field", nutrient, season).amount);
  }
  const cab = went.shares.find((row) => row.name === "Cabernet");
  assert.ok(cab);
  const cabCredit = logCredit(doc, "foliar", [spray], cab!.varietalId);
  for (const nutrient of Object.keys(cabCredit) as Nutrient[]) {
    assert.equal(cabCredit[nutrient], appliedRead(doc, "foliar", cab!.varietalId, nutrient, season).amount);
  }
  assert.equal(usedQuantity(spray.note), "—");
  assert.equal(usedQuantity("Spray · 1.5 gal total · Block 1.82 ac · 100%"), "1.5 gal");
  const line = clearanceLine(spray, spray.date);
  assert.equal(line.rei, null);
  assert.equal(line.phi, null);
});

test("a reloaded doc keeps new record fields and an old doc still has none", () => {
  const doc = makeBlockSample("2026-11-10T15:00:00.000Z");
  const old = normalizeDoc(structuredClone(doc));
  assert.equal(old.sprays[0]?.endTime, undefined);
  assert.equal(old.fertilizers[0]?.time, undefined);
  assert.equal(intervalText(old.sprays[0]?.reiHours, old.sprays[0]?.phiDays), "—");
  doc.fertilizers = [{
    ...doc.fertilizers[0]!,
    time: "07:10",
    method: "Broadcast",
    applicator: "Ada",
    applicatorLicense: "AZ-1",
    epa: "111-1",
    windMph: 4,
    tempF: 60,
    reiHours: 12,
    phiDays: 7,
    reiPhiFromStock: true,
  }];
  const again = normalizeDoc(structuredClone(doc));
  const fert = again.fertilizers[0]!;
  assert.equal(fert.time, "07:10");
  assert.equal(fert.method, "Broadcast");
  assert.equal(fert.applicatorLicense, "AZ-1");
  assert.equal(fert.epa, "111-1");
  assert.equal(fert.reiPhiFromStock, true);
  assert.equal(fert.reiHours, 12);
  assert.equal(fert.phiDays, 7);
  assert.deepEqual(fert.nutrients, doc.fertilizers[0]?.nutrients);
  assert.equal(lastLicense(again.fertilizers, "Ada"), "AZ-1");
  assert.equal(lastLicense(again.fertilizers, "Nobody"), "");
});

test("station wind and temperature copy, direction only when the reading has it", () => {
  const stamp = stampSendRecord({
    time: "08:00",
    products: [],
    station: { windMph: 3, tempF: 58, windDir: null },
  });
  assert.equal(stamp.windMph, 3);
  assert.equal(stamp.tempF, 58);
  assert.equal(stamp.windDir, undefined);
  assert.equal(stamp.weatherFromStation, true);
  const aimed = stampSendRecord({
    time: "08:00",
    products: [],
    station: { windMph: 3, tempF: 58, windDir: "NW" },
  });
  assert.equal(aimed.windDir, "NW");
});
