import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { nearestAzmet } from "./azmet.ts";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { DEFAULT_WEATHER_BOOK, DEFAULT_THRESHOLDS, type WeatherBook } from "./types.ts";
import {
  buildAlerts,
  catchTag,
  dailyGdd,
  diseasePressure,
  forecastStrip,
  dayWeatherForCalendar,
  frostEvents,
  gddReport,
  lookWindow,
  mergeDays,
  archiveDaysToStore,
  parseAzmet,
  parseOpenMeteo,
  rainChanceLabel,
  resolveDays,
  seasonCatchup,
  weatherEmptyLine,
  weatherPageLine,
  weekStrip,
  winklerRegion,
  yearStats,
  type GridDay,
  type ResolvedDay,
} from "./weather.ts";

function book(patch: Partial<WeatherBook> = {}): WeatherBook {
  return {
    ...DEFAULT_WEATHER_BOOK,
    thresholds: { ...DEFAULT_WEATHER_BOOK.thresholds },
    manuals: [],
    frostNotes: [],
    ...patch,
  };
}

function day(partial: Partial<GridDay> & { date: string }): GridDay {
  return {
    tmaxF: null,
    tminF: null,
    precipIn: null,
    et0Mm: null,
    humidityPct: null,
    rainChancePct: null,
    windMph: null,
    source: "open-meteo",
    ...partial,
  };
}

function resolved(partial: Partial<ResolvedDay> & { date: string }): ResolvedDay {
  return {
    ...day(partial),
    hail: false,
    note: "",
    rainManual: false,
    lowManual: false,
    windManual: false,
    ...partial,
  };
}

test("archive backfill keeps station days and yesterday", () => {
  const stored = [
    day({ date: "2023-07-04", tmaxF: 110, tminF: 80, precipIn: 0, source: "azmet" }),
    day({ date: "2026-10-01", tmaxF: 96, tminF: 70, precipIn: 0.12, source: "open-meteo" }),
  ];
  const incoming = [
    day({ date: "2023-07-04", tmaxF: 90, tminF: 60, precipIn: 1 }),
    day({ date: "2023-07-05", tmaxF: 91, tminF: 61, precipIn: 0.2 }),
    day({ date: "2026-10-01", tmaxF: 50, tminF: 40, precipIn: 9 }),
    day({ date: "2026-10-02", tmaxF: 40, tminF: 30, precipIn: 9 }),
  ];
  const write = archiveDaysToStore(stored, incoming, "2026-10-02");
  assert.equal(write.some((row) => row.date === "2023-07-04"), false);
  assert.equal(write.some((row) => row.date === "2026-10-01"), false);
  assert.equal(write.some((row) => row.date === "2026-10-02"), false);
  const added = write.find((row) => row.date === "2023-07-05");
  assert.equal(added?.tmaxF, 91);
  assert.equal(added?.precipIn, 0.2);
  assert.equal(added?.source, "open-meteo");
});

test("daily GDD rounds to 0.1 and the modified form caps 86 / 50", () => {
  assert.equal(dailyGdd(87.2, 51.3, false), 19.3);
  assert.equal(dailyGdd(100, 40, false), 20);
  assert.equal(dailyGdd(100, 40, true), 18);
  assert.equal(dailyGdd(40, 30, false), 0);
  assert.equal(dailyGdd(60, 40, true), 5);
});

test("Winkler regions use the rounded total", () => {
  assert.equal(winklerRegion(2500), "I");
  assert.equal(winklerRegion(2500.4), "I");
  assert.equal(winklerRegion(2501), "II");
  assert.equal(winklerRegion(3000), "II");
  assert.equal(winklerRegion(3001), "III");
  assert.equal(winklerRegion(3500), "III");
  assert.equal(winklerRegion(3501), "IV");
  assert.equal(winklerRegion(4000), "IV");
  assert.equal(winklerRegion(4001), "V");
});

test("running GDD is a whole number and compares the same date last year", () => {
  const days = [
    resolved({ date: "2025-04-01", tmaxF: 80, tminF: 50 }),
    resolved({ date: "2025-04-02", tmaxF: 80, tminF: 50 }),
    resolved({ date: "2026-04-01", tmaxF: 90, tminF: 50 }),
    resolved({ date: "2026-04-02", tmaxF: 70, tminF: 40 }),
    resolved({ date: "2026-10-01", tmaxF: 90, tminF: 60 }),
  ];
  const report = gddReport(days, book(), "2026-04-02", 12);
  assert.equal(report.start, "2026-04-01");
  assert.equal(report.through, "2026-04-01");
  assert.equal(Math.round(report.total ?? -1), 20);
  assert.equal(Math.round(report.lastYear ?? -1), 15);
  const later = gddReport(days, book({ gddMode: "jan1" }), "2026-10-01", 19);
  assert.equal(later.through, "2026-10-01");
  assert.equal(later.winklerFinal, false);
  assert.equal(later.region, "I");
  const bio = gddReport(days, book({ gddMode: "biofix", budBreak: "2026-04-02" }), "2026-04-02", 18);
  assert.equal(bio.start, "2026-04-02");
  assert.equal(Math.round(bio.total ?? -1), 5);
  const missing = gddReport(days, book({ gddMode: "biofix", budBreak: null }), "2026-04-02", 18);
  assert.equal(missing.start, null);
  assert.equal(missing.total, null);
});

test("rain chance hides under 30 and rounds to 5", () => {
  assert.equal(rainChanceLabel(29), null);
  assert.equal(rainChanceLabel(30), 30);
  assert.equal(rainChanceLabel(32), 30);
  assert.equal(rainChanceLabel(33), 35);
  assert.equal(rainChanceLabel(null), null);
});

test("manual rain and low replace the grid", () => {
  const grid = [day({ date: "2026-07-04", tmaxF: 100, tminF: 70, precipIn: 0, windMph: 4, et0Mm: 7 })];
  const [resolvedDay] = resolveDays(grid, [
    { date: "2026-07-04", rainIn: 0.2, lowF: 28, hail: true, windMph: 30, note: "gauge" },
  ]);
  assert.equal(resolvedDay.precipIn, 0.2);
  assert.equal(resolvedDay.tminF, 28);
  assert.equal(resolvedDay.windMph, 30);
  assert.equal(resolvedDay.tmaxF, 100);
  assert.equal(resolvedDay.et0Mm, 7);
  assert.equal(resolvedDay.hail, true);
  assert.equal(resolvedDay.rainManual, true);
});

test("year book hides today before 6 pm and counts wet days at 0.01 in", () => {
  const days = [
    resolved({ date: "2026-10-01", tmaxF: 70, tminF: 10, precipIn: 0.009 }),
    resolved({ date: "2026-10-02", tmaxF: 118, tminF: 60, precipIn: 0.01 }),
  ];
  const early = yearStats(days, 2026, "2026-10-02", 17);
  assert.equal(early.hiddenToday, true);
  assert.equal(early.months[0].days.length, 1);
  assert.equal(early.wetDays, 0);
  assert.equal(early.axisMin, 10);
  assert.equal(early.axisMax, 115);
  const late = yearStats(days, 2026, "2026-10-02", 18);
  assert.equal(late.hiddenToday, false);
  assert.equal(late.wetDays, 1);
  assert.equal(late.hottest?.f, 118);
  assert.equal(late.coldest?.f, 10);
  assert.equal(late.axisMax, 118);
  const mild = yearStats([resolved({ date: "2026-06-01", tmaxF: 100, tminF: 60, precipIn: 0 })], 2026, "2026-06-02", 12);
  assert.equal(mild.axisMin, 15);
  assert.equal(mild.axisMax, 115);
});

test("forecast strip is today plus six days", () => {
  const strip = forecastStrip([resolved({ date: "2026-10-01", tmaxF: 90, tminF: 60, rainChancePct: 40 })], "2026-10-01");
  assert.equal(strip.length, 7);
  assert.equal(strip[0].date, "2026-10-01");
  assert.equal(strip[6].date, "2026-10-07");
  assert.equal(strip[6].tmaxF, null);
});

test("dayWeatherForCalendar labels past days recorded and missing as no weather recorded", () => {
  const today = "2026-11-25";
  const stored = resolved({ date: "2026-11-20", tmaxF: 55, tminF: 32, precipIn: 0.1 });
  const past = dayWeatherForCalendar("2026-11-20", today, stored);
  assert.equal(past.label, "Recorded");
  assert.equal(past.temps.tmaxF, 55);
  const missing = dayWeatherForCalendar("2026-11-21", today, undefined);
  assert.equal(missing.label, "No weather recorded");
  const future = dayWeatherForCalendar("2026-11-26", today, undefined);
  assert.equal(future.label, "Forecast");
});

test("week strip shares one sample fill and leaves a real field blank", () => {
  const today = "2026-11-10";
  const sample = weekStrip({ property: "Sample data" }, [], today);
  assert.equal(sample.length, 7);
  assert.equal(sample.every((day) => day.sample === true && day.tmaxF != null && day.tminF != null), true);
  const highs = sample.map((day) => day.tmaxF);
  const again = weekStrip({ property: "Sample data" }, [], today).map((day) => day.tmaxF);
  assert.deepEqual(again, highs);

  const stored = weekStrip(
    { property: "Block" },
    [resolved({ date: today, tmaxF: 71, tminF: 44, precipIn: 0 })],
    today,
  );
  assert.equal(stored[0].tmaxF, 71);
  assert.equal(stored[0].tminF, 44);
  assert.equal(stored[0].sample, false);
  assert.equal(stored.slice(1).every((day) => day.tmaxF == null && day.tminF == null && day.sample === false), true);

  const empty = weekStrip({ property: "Block" }, [], today);
  assert.equal(empty.every((day) => day.tmaxF == null && day.tminF == null && day.sample === false), true);
  const bare = { property: "Block", lat: null, lon: null, weatherZip: null, weatherPoint: { kind: "grid" } };
  assert.equal(weatherEmptyLine(bare, empty, "", false), "Sign in to load weather.");
  assert.equal(weatherEmptyLine(bare, empty, "", true), "Add a ZIP or station in Edit field.");
  assert.equal(weatherEmptyLine({ ...bare, weatherZip: "85001" }, empty, "Weather did not answer. Showing the copy on this phone.", true), "Weather did not answer. Showing the copy on this phone.");
  assert.equal(weatherEmptyLine(bare, stored, "", true), null);
  assert.equal(weatherEmptyLine({ property: "Sample data" }, sample, "", false), null);

  const src = readFileSync(new URL("./weather.ts", import.meta.url), "utf8");
  assert.equal(src.split("sampleArizonaDay(").length - 1, 2);
  const body = src.slice(src.indexOf("export function weekStrip"));
  const callAt = body.indexOf("sampleArizonaDay(");
  assert.ok(callAt > body.indexOf('doc?.property === "Sample data"'));
});

test("alerts follow frost, heat, monsoon, and rain thresholds", () => {
  const prefs = book({ stageMode: "shoot" });
  const shoot = buildAlerts(
    [resolved({ date: "2026-04-11", tminF: 29, tmaxF: 60, precipIn: 0, rainChancePct: 0 })],
    prefs,
    "2026-04-10",
    12,
  );
  assert.equal(shoot[0].kind, "frost-critical");
  const warn = buildAlerts(
    [resolved({ date: "2026-04-11", tminF: 33, tmaxF: 60, precipIn: 0, rainChancePct: 10 })],
    prefs,
    "2026-04-10",
    12,
  );
  assert.equal(warn.some((alert) => alert.kind === "frost-warn"), true);
  const bud = buildAlerts(
    [resolved({ date: "2026-03-12", tminF: 28, tmaxF: 50, precipIn: 0, rainChancePct: 0 })],
    book({ stageMode: "bud" }),
    "2026-03-12",
    8,
  );
  assert.equal(bud[0].title, "Critical frost at bud break");
  const heat = buildAlerts(
    [resolved({ date: "2026-07-02", tminF: 80, tmaxF: 112, precipIn: 0.2, humidityPct: 60, rainChancePct: 40 })],
    book({ stageMode: "season" }),
    "2026-07-01",
    12,
  );
  assert.equal(heat.some((alert) => alert.kind === "shutdown"), true);
  assert.equal(heat.some((alert) => alert.kind === "sunburn"), false);
  assert.equal(heat.some((alert) => alert.kind === "monsoon"), true);
  assert.equal(heat.some((alert) => alert.kind === "rain"), true);
  const winter = buildAlerts(
    [resolved({ date: "2026-01-12", tminF: 4, tmaxF: 45, precipIn: 0, rainChancePct: 0 })],
    book({ stageMode: "winter" }),
    "2026-01-11",
    12,
  );
  assert.equal(winter.some((alert) => alert.kind === "bud-injury"), true);
  assert.equal(winter.some((alert) => alert.kind === "frost-warn"), false);
  const fall = buildAlerts(
    [resolved({ date: "2026-10-20", tminF: 27, tmaxF: 55, precipIn: 0, rainChancePct: 0 })],
    book({ stageMode: "fall" }),
    "2026-10-20",
    20,
  );
  assert.equal(fall[0].kind, "hard-freeze");
});

test("frost log keeps the date and the low, not a forecast day", () => {
  const events = frostEvents(
    [
      resolved({ date: "2026-01-05", tminF: 3, tmaxF: 40 }),
      resolved({ date: "2026-01-08", tminF: 20, tmaxF: 50 }),
    ],
    book({ stageMode: "winter", frostNotes: [{ id: "n1", date: "2026-01-05", note: "cordon" }] }),
    "2026-01-06",
    10,
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].date, "2026-01-05");
  assert.equal(events[0].lowF, 3);
  assert.equal(events[0].note, "cordon");
});

test("a Celsius-looking winter low is not stored as 4 F", () => {
  const [fixed] = resolveDays([day({ date: "2026-01-10", tmaxF: 68, tminF: 4 })], []);
  assert.ok((fixed.tminF ?? 0) > 30);
  const events = frostEvents([fixed], book(), "2026-10-02", 12);
  assert.equal(events.some((event) => event.date === "2026-01-10" && event.kind === "bud-injury"), false);
  const [kept] = resolveDays([day({ date: "2026-01-10", tmaxF: 40, tminF: 3 })], []);
  assert.equal(kept.tminF, 3);
});

test("disease indicators use daily weather only", () => {
  const mild = [1, 2, 3].map((day) =>
    resolved({ date: `2026-05-0${day}`, tmaxF: 84, tminF: 70, precipIn: 0, humidityPct: 45 }),
  );
  const powdery = diseasePressure(mild, "2026-05-04", 12);
  assert.equal(powdery.powdery, "moderate");
  assert.match(powdery.powderyDetail, /low confidence/i);
  const downy = diseasePressure(
    [resolved({ date: "2026-05-02", tmaxF: 75, tminF: 55, precipIn: 0.5, humidityPct: 80 })],
    "2026-05-03",
    12,
  );
  assert.equal(downy.downy, "moderate");
  assert.match(downy.downyDetail, /low confidence/i);
  const dry = diseasePressure(
    [resolved({ date: "2026-05-02", tmaxF: 105, tminF: 78, precipIn: 0, humidityPct: 15 })],
    "2026-05-03",
    12,
  );
  assert.equal(dry.powdery, "low");
  assert.equal(dry.downy, "low");
});

test("Open-Meteo inches of ET0 become millimeters and AZMET parsing keeps Fahrenheit", () => {
  const parsed = parseOpenMeteo({
    current: { temperature_2m: 82.2 },
    daily_units: { et0_fao_evapotranspiration: "inch", wind_speed_10m_max: "mp/h" },
    daily: {
      time: ["2026-10-01"],
      temperature_2m_max: [93.5],
      temperature_2m_min: [69.8],
      precipitation_sum: [0],
      precipitation_probability_max: [12],
      et0_fao_evapotranspiration: [0.2],
      relative_humidity_2m_mean: [45],
      wind_speed_10m_max: [8],
    },
  });
  assert.equal(parsed.currentF, 82.2);
  assert.equal(parsed.days[0].et0Mm, 5.08);
  assert.equal(parsed.days[0].precipIn, 0);
  assert.equal(rainChanceLabel(parsed.days[0].rainChancePct), null);
  const az = parseAzmet({
    data: [{ datetime: "2026-09-28", temp_air_maxF: "81.5", temp_air_minF: "69.4", precip_total_in: "0.12", eto_pen_mon: "3.0", relative_humidity_mean: "49", wind_spd_max_mph: "13.0" }],
  });
  assert.equal(az[0].tmaxF, 81.5);
  assert.equal(az[0].et0Mm, 3);
  assert.equal(az[0].source, "azmet");
  const merged = mergeDays([parsed.days, az]);
  assert.equal(merged.find((item) => item.date === "2026-09-28")?.source, "azmet");
});

test("nearest AZMET station to the sample block is Phoenix Encanto", () => {
  const nearest = nearestAzmet(33.4484, -112.074, 1);
  assert.equal(nearest[0].station.id, "az15");
  assert.ok(nearest[0].miles < 5);
});

test("gauge readings sync through the field edit", () => {
  const doc = blankField({
    id: "f1",
    name: "North",
    rows: 1,
    vinesPerRow: 1,
    vineFt: 6,
    rowFt: 10,
    headlandFt: 12,
    lat: 33.4,
    lon: -112,
    weatherZip: null,
    now: "2026-10-01T00:00:00.000Z",
  });
  doc.version = 1;
  const applied = applyOp(doc, {
    id: "op1",
    fieldId: doc.id,
    type: "weather.manual",
    baseVersion: 1,
    entry: { date: "2026-10-01", rainIn: 0.05, lowF: 31, hail: false, windMph: null, note: "can" },
  });
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  const [reading] = resolveDays([], applied.doc.weatherBook.manuals);
  assert.equal(reading.precipIn, 0.05);
  assert.equal(reading.tminF, 31);
  assert.equal(reading.lowManual, true);
});

test("a freezing wet day tags Freeze, not Wet", () => {
  const thresholds = { ...DEFAULT_THRESHOLDS };
  const both = { tminF: 28, tmaxF: 40, precipIn: 0.2 };
  assert.equal(catchTag(both, thresholds), "Freeze");
  assert.equal(catchTag({ tminF: 32, tmaxF: 70, precipIn: 0.2 }, thresholds), "Frost");
  assert.equal(catchTag({ tminF: 50, tmaxF: 101, precipIn: 0.2 }, thresholds), "Hot");
  assert.equal(catchTag({ tminF: 50, tmaxF: 80, precipIn: 0.05 }, thresholds), "Wet");
  assert.equal(catchTag({ tminF: 33, tmaxF: 60, precipIn: 0 }, { ...thresholds, frostWarnF: 32 }), null);
  const window = lookWindow(
    [resolved({ date: "2026-11-10", tminF: 28, tmaxF: 40, precipIn: 0.2 })],
    "2026-11-10",
    7,
    thresholds,
    { kind: "grid" },
  );
  assert.equal(window.rows[0].tag, "Freeze");
  assert.equal(window.rows[1].missing, true);
  assert.equal(window.rows[1].tminF, null);
});

test("last spring freeze is the latest hard freeze before Jul 1", () => {
  const days = [
    resolved({ date: "2026-03-01", tminF: 27, tmaxF: 50, precipIn: 0 }),
    resolved({ date: "2026-04-03", tminF: 28, tmaxF: 55, precipIn: 0 }),
    resolved({ date: "2026-07-15", tminF: 27, tmaxF: 70, precipIn: 0 }),
  ];
  const caught = seasonCatchup(days, book(), [], "2026-11-10", 18, 33);
  assert.equal(caught.thisSeason.springFreeze, "2026-04-03");
  assert.notEqual(caught.thisSeason.springFreeze, "2026-07-15");
});

test("season rain total excludes missing-value sentinels and stays non-negative", () => {
  const days = [
    resolved({ date: "2025-06-15", tminF: 55, tmaxF: 90, precipIn: 0.25 }),
    resolved({ date: "2025-06-16", tminF: -999, tmaxF: 9999, precipIn: -999 }),
    resolved({ date: "2026-06-15", tminF: 50, tmaxF: 85, precipIn: 0.1 }),
    resolved({ date: "2026-06-16", tminF: 48, tmaxF: 88, precipIn: -989.44 }),
    resolved({ date: "2026-04-10", tminF: -999, tmaxF: 60, precipIn: 0 }),
  ];
  const caught = seasonCatchup(days, book(), [], "2026-11-10", 18, 33);
  assert.equal(caught.thisSeason.rainIn, 0.1);
  assert.equal(caught.lastSeason.rainIn, 0.25);
  assert.ok((caught.thisSeason.rainIn ?? 0) >= 0);
  assert.ok((caught.lastSeason.rainIn ?? 0) >= 0);
  assert.equal(caught.thisSeason.springFreeze, null);
  assert.equal(caught.lastSeason.springFreeze, null);
  const report = gddReport(days, book(), "2026-06-16", 18);
  assert.ok((report.total ?? 0) >= 0);
  assert.ok((report.lastYear ?? 0) >= 0);
});

test("first fall freeze is blank until it happens", () => {
  const days = [
    resolved({ date: "2026-04-03", tminF: 28, tmaxF: 55, precipIn: 0 }),
    resolved({ date: "2026-11-06", tminF: 30, tmaxF: 60, precipIn: 0 }),
  ];
  const before = seasonCatchup(days, book(), [], "2026-10-01", 18, 33);
  assert.equal(before.thisSeason.fallFreeze, null);
  assert.equal(before.thisSeason.springFreeze, "2026-04-03");
  const after = seasonCatchup(days, book(), [], "2026-11-10", 18, 33);
  assert.equal(after.thisSeason.fallFreeze, "2026-11-06");
});

test("weather page points an empty field at Field setup", () => {
  const bare = { property: "Block", lat: null, lon: null, weatherZip: null, weatherPoint: { kind: "grid" } };
  assert.equal(weatherPageLine(bare, [], "", false), "Sign in to load weather.");
  assert.equal(weatherPageLine(bare, [], "", true), "Add a ZIP or station in Field setup.");
  assert.equal(weatherEmptyLine(bare, [], "", true), "Add a ZIP or station in Edit field.");
});
