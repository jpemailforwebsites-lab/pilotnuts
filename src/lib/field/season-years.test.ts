import assert from "node:assert/strict";
import test from "node:test";
import { dataSeasonYears, planSeasonYears } from "./phenology.ts";

test("Data's year list includes every year Plan offers", () => {
  const plan = planSeasonYears(2026);
  assert.deepEqual(plan, [2027, 2026, 2025]);
  const data = dataSeasonYears(2026, [2026]);
  for (const year of plan) assert.equal(data.includes(year), true, String(year));
  assert.deepEqual(data[0], 2027);
  assert.deepEqual(dataSeasonYears(2026, [2024, 2026]), [2027, 2026, 2025, 2024]);
  assert.deepEqual(planSeasonYears(2026, 2028), [2028, 2027, 2026, 2025]);
  assert.equal(dataSeasonYears(2026, [2024]).includes(2028), false);
  const wider = dataSeasonYears(2026, [2024]);
  for (const year of planSeasonYears(2026, 2026)) assert.equal(wider.includes(year), true);
});
