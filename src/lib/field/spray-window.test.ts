import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { rainFreeWarning, sprayLimits, sprayWindow, sunMinutes, type SprayHour, type SprayLimits } from "./spray-window.ts";
import { DEFAULT_THRESHOLDS, DEFAULT_WEATHER_BOOK } from "./types.ts";
import { lightRiskLine, normalizeWeatherBook, type ResolvedDay } from "./weather.ts";

const limits: SprayLimits = {
  windMinMph: 3,
  windMaxMph: 10,
  deltaMinF: 3.6,
  deltaMaxF: 14.4,
  sulfurHeatF: 100,
  calmWarn: true,
  rainChancePct: 30,
};

function hour(at: string, patch: Partial<SprayHour> = {}): SprayHour {
  return { at, tempF: 60, windMph: 5, wetBulbF: 52, rainChancePct: 0, rainIn: 0, gustMph: null, ...patch };
}

function open(hours: SprayHour[], patch: Partial<Parameters<typeof sprayWindow>[0]> = {}) {
  return sprayWindow({ hours, now: "2026-06-01T09:00", sunriseMin: 6 * 60, sunsetMin: 19 * 60, limits, ...patch });
}

test("spray window: windy hours are excluded", () => {
  const result = open([
    hour("2026-06-01T09:00", { windMph: 15 }),
    hour("2026-06-01T10:00", { windMph: 15 }),
    hour("2026-06-01T11:00", { windMph: 6 }),
    hour("2026-06-01T12:00", { windMph: 6 }),
  ]);
  assert.equal(result.marks.find((mark) => mark.at === "2026-06-01T09:00")?.tone, "no");
  assert.equal(result.marks.find((mark) => mark.at === "2026-06-01T10:00")?.tone, "no");
  assert.equal(result.start, "2026-06-01T11:00");
  assert.equal(result.end, "2026-06-01T13:00");
});

test("spray window: a tighter wind max drops the 9 mph hour", () => {
  const hours = [hour("2026-06-01T09:00", { windMph: 9 }), hour("2026-06-01T10:00", { windMph: 9 }), hour("2026-06-01T11:00", { windMph: 6 }), hour("2026-06-01T12:00", { windMph: 6 })];
  assert.equal(open(hours).start, "2026-06-01T09:00");
  assert.equal(open(hours, { limits: { ...limits, windMaxMph: 8 } }).start, "2026-06-01T11:00");
});

test("spray window: calm sunrise hours are caution, and off means no", () => {
  const hours = [
    hour("2026-06-01T06:00", { windMph: 1 }),
    hour("2026-06-01T07:00", { windMph: 1 }),
    hour("2026-06-01T08:00", { windMph: 1 }),
    hour("2026-06-01T09:00", { windMph: 5 }),
    hour("2026-06-01T10:00", { windMph: 5 }),
  ];
  const on = open(hours, { now: "2026-06-01T06:00" });
  assert.equal(on.marks.find((mark) => mark.at === "2026-06-01T06:00")?.tone, "caution");
  assert.equal(on.marks.find((mark) => mark.at === "2026-06-01T08:00")?.tone, "caution");
  assert.equal(on.marks.find((mark) => mark.at === "2026-06-01T09:00")?.tone, "ok");
  assert.equal(on.start, "2026-06-01T09:00");
  assert.match(on.notes.join(" "), /Calm until 9 am/);
  const off = open(hours, { now: "2026-06-01T06:00", limits: { ...limits, calmWarn: false } });
  assert.equal(off.marks.find((mark) => mark.at === "2026-06-01T06:00")?.tone, "no");
  assert.equal(off.marks.find((mark) => mark.at === "2026-06-01T08:00")?.tone, "no");
});

test("spray window: missing wet bulb skips drying air", () => {
  const result = open([
    hour("2026-06-01T09:00", { wetBulbF: null }),
    hour("2026-06-01T10:00", { wetBulbF: null }),
  ]);
  assert.equal(result.dryAirNote, "Dry air not checked");
  assert.match(result.subline, /Dry air not checked/);
  assert.equal(result.start, "2026-06-01T09:00");
});

test("spray window: rain chance cuts the window", () => {
  const result = open([
    hour("2026-06-01T09:00"),
    hour("2026-06-01T10:00"),
    hour("2026-06-01T11:00", { rainChancePct: 40 }),
    hour("2026-06-01T12:00"),
    hour("2026-06-01T13:00"),
  ]);
  assert.equal(result.marks.find((mark) => mark.at === "2026-06-01T11:00")?.tone, "no");
  assert.equal(result.start, "2026-06-01T09:00");
  assert.equal(result.end, "2026-06-01T11:00");
  assert.equal(result.headline, "Now – 11 am");
});

test("spray window: sulfur flag uses the stored heat", () => {
  const hot = open([
    hour("2026-06-01T09:00", { tempF: 101, wetBulbF: 93 }),
    hour("2026-06-01T10:00", { tempF: 99, wetBulbF: 91 }),
  ]);
  assert.equal(hot.sulfur, "Over 100° in the window. No sulfur.");
  const cooler = open(
    [hour("2026-06-01T09:00", { tempF: 96, wetBulbF: 88 }), hour("2026-06-01T10:00", { tempF: 94, wetBulbF: 86 })],
    { limits: { ...limits, sulfurHeatF: 95 } },
  );
  assert.equal(cooler.sulfur, "Over 95° in the window. No sulfur.");
  const under = open([
    hour("2026-06-01T09:00", { tempF: 99, wetBulbF: 91 }),
    hour("2026-06-01T10:00", { tempF: 98, wetBulbF: 90 }),
  ]);
  assert.equal(under.sulfur, null);
});

test("spray window: an empty forecast is named, not filled", () => {
  const result = open([]);
  assert.equal(result.gap, "Forecast not in yet");
  assert.equal(result.start, null);
});

test("weather book: absent spray fields read as the defaults", () => {
  const book = normalizeWeatherBook({});
  assert.equal(book.sprayWindMin, 3);
  assert.equal(book.sprayWindMax, 10);
  assert.equal(book.sprayDeltaTMinF, 3.6);
  assert.equal(book.sprayDeltaTMaxF, 14.4);
  assert.equal(book.sulfurHeatF, 100);
  assert.equal(book.calmWarn, true);
  assert.equal(book.lightAlerts.mildew, false);
  assert.equal(book.lightAlerts.botrytis, false);
  assert.equal(book.thresholds.frostWarnF, DEFAULT_THRESHOLDS.frostWarnF);
});

test("weather prefs keep a saved wind max when a later prefs op omits it", () => {
  const doc = blankField({
    id: "spray",
    name: "Block",
    rows: 2,
    vinesPerRow: 2,
    vineFt: 6,
    rowFt: 8,
    headlandFt: 12,
    lat: 33,
    lon: -112,
    weatherZip: null,
    now: "2026-06-01T00:00:00.000Z",
  });
  const first = applyOp(doc, {
    id: "a",
    fieldId: doc.id,
    type: "weather.prefs",
    baseVersion: doc.version,
    gddMode: "apr1",
    gddModified: false,
    budBreak: null,
    stageMode: "auto",
    thresholds: { ...DEFAULT_THRESHOLDS },
    sprayWindMax: 8,
    calmWarn: false,
    lightAlerts: { mildew: true, botrytis: false },
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.doc.weatherBook.sprayWindMax, 8);
  assert.equal(first.doc.weatherBook.sprayWindMin, 3);
  assert.equal(first.doc.weatherBook.calmWarn, false);
  assert.equal(first.doc.weatherBook.lightAlerts.mildew, true);
  const second = applyOp(first.doc, {
    id: "b",
    fieldId: doc.id,
    type: "weather.prefs",
    baseVersion: first.doc.version,
    gddMode: "apr1",
    gddModified: false,
    budBreak: null,
    stageMode: "bud",
    thresholds: { ...DEFAULT_THRESHOLDS, frostWarnF: 33 },
  });
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(second.doc.weatherBook.sprayWindMax, 8);
  assert.equal(second.doc.weatherBook.calmWarn, false);
  assert.equal(second.doc.weatherBook.lightAlerts.mildew, true);
  assert.equal(second.doc.weatherBook.thresholds.frostWarnF, 33);
  const cleared = normalizeWeatherBook({ ...second.doc.weatherBook, thresholds: { ...second.doc.weatherBook.thresholds, frostWarnF: undefined as unknown as number } });
  assert.equal(cleared.thresholds.frostWarnF, DEFAULT_THRESHOLDS.frostWarnF);
  assert.deepEqual(sprayLimits(first.doc.weatherBook).windMaxMph, 8);
  assert.equal(DEFAULT_WEATHER_BOOK.lightAlerts.botrytis, false);
});

test("rain-free warning names rain inside the product hours", () => {
  const hours = [hour("2026-06-01T12:00", { rainIn: 0.1 }), hour("2026-06-01T14:00", { rainIn: 0.2 })];
  assert.equal(rainFreeWarning(hours, "2026-06-01T09:00", 4), "Rain Mon noon · inside 4 h rain-free time");
  assert.equal(rainFreeWarning([hour("2026-06-01T14:00", { rainIn: 0.2 })], "2026-06-01T09:00", 4), null);
});

test("light alerts stay off and Home does not render them", () => {
  const day: ResolvedDay = {
    date: "2026-07-15",
    tmaxF: 95,
    tminF: 70,
    precipIn: 0.2,
    et0Mm: null,
    humidityPct: 70,
    rainChancePct: 40,
    windMph: 4,
    source: "open-meteo",
    hail: false,
    note: "",
    rainManual: false,
    lowManual: false,
    windManual: false,
  };
  const off = normalizeWeatherBook({});
  assert.equal(lightRiskLine([day], off, "2026-07-15", 12), null);
  const on = normalizeWeatherBook({ lightAlerts: { mildew: true, botrytis: false } });
  assert.match(lightRiskLine([day], on, "2026-07-15", 12) ?? "", /Mildew and rot risk/);
  const focus = readFileSync(new URL("../../components/field/focus.tsx", import.meta.url), "utf8");
  const body = focus.slice(focus.indexOf("function homeAlerts"), focus.indexOf("function conditionWord"));
  assert.doesNotMatch(body, /mildew|botrytis|monsoon|lightAlerts/i);
  assert.match(focus, /onWeather:\s*\(\)\s*=>\s*go\(\{\s*name:\s*"weather"\s*\}\)/);
  assert.match(focus, /WeatherPage/);
  assert.doesNotMatch(focus, /WeatherSheet/);
});

test("threshold numbers have one editor", () => {
  const roots = ["src/components", "src/lib"];
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${name.name}`;
      if (name.isDirectory()) {
        if (name.name === "node_modules") continue;
        walk(path);
      } else if (/\.(tsx|ts)$/.test(name.name) && !name.name.endsWith(".test.ts")) {
        const text = readFileSync(path, "utf8");
        if (/Rain skip threshold|Save thresholds|function Thresholds\(/.test(text)) hits.push(path);
      }
    }
  };
  for (const root of roots) walk(root);
  assert.deepEqual(hits, []);
});

test("sun minutes are astronomy, sunrise before sunset", () => {
  const sun = sunMinutes(33.4, -112.1, "2026-06-21", -7 * 60);
  assert.ok(sun);
  if (!sun) return;
  assert.ok(sun.sunriseMin > 4 * 60 && sun.sunriseMin < 8 * 60);
  assert.ok(sun.sunsetMin > 17 * 60 && sun.sunsetMin < 21 * 60);
});
