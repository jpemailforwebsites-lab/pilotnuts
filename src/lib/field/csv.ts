import { blankField, checkFieldShape, cleanFruitN, cleanTrellis, normalizeDoc } from "./doc.ts";
import { cellIndex, displayAcres, inField } from "./math.ts";
import { freshVarietal } from "./season.ts";
import { CELL_STATES, DEFAULT_DRIP, MAP_COLORS, type CellState, type FieldDoc, type LaborEntry, type WaterTest } from "./types.ts";
import { isDateOnly, parseHours } from "./units.ts";
import { cleanWaterTest } from "./water-test.ts";

const STATES = new Set<string>(CELL_STATES);

export function fieldToJson(doc: FieldDoc): string {
  return JSON.stringify(doc, null, 2);
}

export function fieldFromJson(text: string, now: string): { ok: true; doc: FieldDoc } | { ok: false; reason: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: "That file is not JSON." };
  }
  if (!raw || typeof raw !== "object") return { ok: false, reason: "That file is not a field." };
  const doc = normalizeDoc(raw as FieldDoc);
  const check = checkFieldShape(doc);
  if (!check.ok) return check;
  const next = structuredClone(doc);
  next.updatedAt = now;
  return { ok: true, doc: next };
}

export function fieldToCsv(doc: FieldDoc): string {
  const lines = [
    "fieldview,1",
    `name,${csvCell(doc.name)}`,
    `rows,${doc.rows}`,
    `vines_per_row,${doc.vinesPerRow}`,
    `vine_ft,${doc.vineFt}`,
    `row_ft,${doc.rowFt}`,
    `headland_ft,${doc.headlandFt}`,
    `acres_override,${doc.acresOverride ?? ""}`,
    `lat,${doc.lat ?? ""}`,
    `lon,${doc.lon ?? ""}`,
    `zip,${doc.weatherZip ?? ""}`,
    `elevation_ft,${doc.elevationFt ?? ""}`,
    `timezone,${doc.timezone ?? ""}`,
    ...(doc.fruitNLbPerTon != null ? [`fruit_n_lb_per_ton,${doc.fruitNLbPerTon}`] : []),
    ...(doc.trellis ? [`trellis,${doc.trellis}`] : []),
    "cells",
    "row,vine,state,in_field,valve,varietal",
  ];
  for (let r = 1; r <= doc.rows; r += 1) {
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      const index = cellIndex(doc.vinesPerRow, r, v);
      const valve = doc.valves.find((item) => item.id === doc.valveIds[index])?.name ?? "";
      const varietal = doc.varietals.find((item) => item.id === doc.varietalIds[index])?.name ?? "";
      const inside = inField(doc.edges[r - 1], v) ? "1" : "0";
      lines.push([r, v, doc.states[index], inside, csvCell(valve), csvCell(varietal)].join(","));
    }
  }
  lines.push("hours");
  lines.push("date,task,crew,workers,hours,category,target,valve,note");
  for (const entry of doc.labor) {
    lines.push([
      entry.date,
      csvCell(entry.task),
      entry.crew,
      csvCell(entry.workers),
      entry.hours,
      entry.category ?? "misc",
      csvCell(entry.varietalId ?? ""),
      csvCell(entry.valveId ?? ""),
      csvCell(entry.note ?? ""),
    ].join(","));
  }
  if (doc.waterTests?.length) {
    lines.push("water_tests");
    lines.push("id,date,source_type,source_name,nitrate_ppm,nitrate_units,lab,method,note,ph,ec,tds,hco3,co3,b,cl,na,sar,nh4,picked");
    for (const test of doc.waterTests) {
      lines.push([
        csvCell(test.id),
        test.date,
        test.sourceType,
        csvCell(test.sourceName),
        test.nitratePpm,
        test.nitrateUnits,
        csvCell(test.labName ?? ""),
        test.method ?? "",
        csvCell(test.note ?? ""),
        test.ph ?? "",
        test.ecDsM ?? "",
        test.tdsPpm ?? "",
        test.bicarbonateMeq ?? "",
        test.carbonateMeq ?? "",
        test.boronPpm ?? "",
        test.chloridePpm ?? "",
        test.sodiumPpm ?? "",
        test.sar ?? "",
        test.nh4nPpm ?? "",
        test.picked ? "1" : "",
      ].join(","));
    }
  }
  return lines.join("\n");
}

export function fieldFromCsv(
  text: string,
  id: string,
  now: string,
): { ok: true; doc: FieldDoc } | { ok: false; reason: string } {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines[0] !== "fieldview,1") return { ok: false, reason: "That CSV is not a FieldView file." };
  const meta = new Map<string, string>();
  let cursor = 1;
  for (; cursor < lines.length; cursor += 1) {
    if (lines[cursor] === "cells") {
      cursor += 1;
      break;
    }
    const cut = lines[cursor].indexOf(",");
    if (cut < 0) return { ok: false, reason: "A header row is missing a value." };
    meta.set(lines[cursor].slice(0, cut), uncsv(lines[cursor].slice(cut + 1)));
  }
  const rows = Number(meta.get("rows"));
  const vinesPerRow = Number(meta.get("vines_per_row"));
  const vineFt = Number(meta.get("vine_ft"));
  const rowFt = Number(meta.get("row_ft"));
  const headlandFt = Number(meta.get("headland_ft"));
  const name = meta.get("name") ?? "";
  const overrideRaw = meta.get("acres_override") ?? "";
  const latRaw = meta.get("lat") ?? "";
  const lonRaw = meta.get("lon") ?? "";
  const zip = meta.get("zip") ?? "";
  const elevRaw = meta.get("elevation_ft") ?? "";
  const zone = meta.get("timezone") ?? "";
  const doc = blankField({
    id,
    name,
    rows,
    vinesPerRow,
    vineFt,
    rowFt,
    headlandFt,
    lat: latRaw === "" ? null : Number(latRaw),
    lon: lonRaw === "" ? null : Number(lonRaw),
    elevationFt: elevRaw === "" ? null : Number(elevRaw),
    weatherZip: zip === "" ? null : zip,
    timezone: zone,
    now,
  });
  if (overrideRaw !== "") doc.acresOverride = Number(overrideRaw);
  const fruitRaw = meta.get("fruit_n_lb_per_ton") ?? "";
  if (fruitRaw !== "") {
    const fruitN = cleanFruitN(Number(fruitRaw));
    if (fruitN != null) doc.fruitNLbPerTon = fruitN;
  }
  const trellis = cleanTrellis(meta.get("trellis"));
  if (trellis) doc.trellis = trellis;
  const shape = checkFieldShape(doc);
  if (!shape.ok) return shape;
  if (lines[cursor] !== "row,vine,state,in_field,valve,varietal") {
    return { ok: false, reason: "The cell table header is missing." };
  }
  const valveIds = new Map<string, string>();
  const varietalIds = new Map<string, string>();
  const inside = Array.from({ length: rows }, () => Array<boolean>(vinesPerRow).fill(false));
  let valveN = 0;
  let varietalN = 0;
  const rest = lines.slice(cursor + 1);
  const hourAt = rest.findIndex((line) => line === "hours");
  const cellLines = hourAt < 0 ? rest : rest.slice(0, hourAt);
  for (const line of cellLines) {
    const cols = splitCsv(line);
    if (cols.length < 6) return { ok: false, reason: "A cell row is short." };
    const r = Number(cols[0]);
    const v = Number(cols[1]);
    const state = cols[2] as CellState;
    if (!STATES.has(state)) return { ok: false, reason: `Unknown state ${cols[2]}.` };
    if (!Number.isInteger(r) || !Number.isInteger(v) || r < 1 || v < 1 || r > rows || v > vinesPerRow) {
      return { ok: false, reason: "A cell sits outside the grid." };
    }
    const index = cellIndex(vinesPerRow, r, v);
    doc.states[index] = state;
    inside[r - 1][v - 1] = cols[3] === "1";
    const valve = cols[4];
    const varietal = cols[5];
    if (valve) {
      let valveId = valveIds.get(valve);
      if (!valveId) {
        valveId = `valve-${(valveN += 1)}`;
        valveIds.set(valve, valveId);
        doc.valves.push({
          id: valveId,
          name: valve,
          color: MAP_COLORS[(valveN - 1) % MAP_COLORS.length],
          notes: "",
          deletedAt: null,
          settings: [{ emitters: DEFAULT_DRIP.emitters, gph: DEFAULT_DRIP.gph, from: "1970-01-01" }],
        });
      }
      doc.valveIds[index] = valveId;
    }
    if (varietal) {
      let varietalId = varietalIds.get(varietal);
      if (!varietalId) {
        varietalId = `varietal-${(varietalN += 1)}`;
        varietalIds.set(varietal, varietalId);
        doc.varietals.push(freshVarietal({
          id: varietalId,
          name: varietal,
          color: MAP_COLORS[(varietalN + 3) % MAP_COLORS.length],
        }));
      }
      doc.varietalIds[index] = varietalId;
    }
  }
  doc.edges = inside.map((row) => {
    let start = 0;
    let end = 0;
    row.forEach((on, index) => {
      if (!on) return;
      if (!start) start = index + 1;
      end = index + 1;
    });
    if (!start) return { start: 1, end: 0, startLocked: false, endLocked: false };
    return { start, end, startLocked: false, endLocked: false };
  });
  if (hourAt >= 0) {
    const header = rest[hourAt + 1];
    const rich = header === "date,task,crew,workers,hours,category,target,valve,note";
    if (header !== "date,task,crew,workers,hours" && !rich) return { ok: false, reason: "The hours table header is missing." };
    const after = rest.slice(hourAt + 2);
    const waterAt = after.findIndex((line) => line === "water_tests");
    const laborLines = waterAt < 0 ? after : after.slice(0, waterAt);
    const labor: LaborEntry[] = [];
    for (const line of laborLines) {
      const cols = splitCsv(line);
      if (cols.length < 5) return { ok: false, reason: "An hours row is short." };
      const crew = Number(cols[2]);
      const hours = Number(cols[4]);
      if (!Number.isInteger(crew) || !Number.isFinite(hours)) return { ok: false, reason: "An hours row has a bad number." };
      if (!isDateOnly(cols[0]) || parseHours(hours) == null) return { ok: false, reason: "An hours row needs a date and hours above 0 through 24." };
      const category = cols[5];
      labor.push({
        id: `hours-${labor.length + 1}`,
        date: cols[0],
        task: cols[1],
        crew,
        workers: cols[3],
        hours,
        category: category === "field" || category === "canopy" || category === "irrigation" || category === "fertilizer" || category === "pest" || category === "plant" || category === "harvest" || category === "misc" ? category : "misc",
        varietalId: cols[6] ?? "",
        valveId: cols[7] ?? "",
        note: cols[8] ?? "",
      });
    }
    doc.labor = labor;
    if (waterAt >= 0) {
      const block = after.slice(waterAt + 1);
      if (block[0] !== "id,date,source_type,source_name,nitrate_ppm,nitrate_units,lab,method,note,ph,ec,tds,hco3,co3,b,cl,na,sar,nh4,picked") {
        return { ok: false, reason: "The water test table header is missing." };
      }
      const tests: WaterTest[] = [];
      for (const line of block.slice(1)) {
        const cols = splitCsv(line);
        if (cols.length < 6) return { ok: false, reason: "A water test row is short." };
        const optional = (value: string) => value === "" ? undefined : Number(value);
        const test = cleanWaterTest({
          id: cols[0],
          date: cols[1],
          sourceType: cols[2] as WaterTest["sourceType"],
          sourceName: cols[3],
          nitratePpm: Number(cols[4]),
          nitrateUnits: cols[5] as WaterTest["nitrateUnits"],
          labName: cols[6],
          method: cols[7] === "lab" || cols[7] === "meter" ? cols[7] : undefined,
          note: cols[8],
          ph: optional(cols[9] ?? ""),
          ecDsM: optional(cols[10] ?? ""),
          tdsPpm: optional(cols[11] ?? ""),
          bicarbonateMeq: optional(cols[12] ?? ""),
          carbonateMeq: optional(cols[13] ?? ""),
          boronPpm: optional(cols[14] ?? ""),
          chloridePpm: optional(cols[15] ?? ""),
          sodiumPpm: optional(cols[16] ?? ""),
          sar: optional(cols[17] ?? ""),
          nh4nPpm: optional(cols[18] ?? ""),
          picked: cols[19] === "1",
        });
        if (!test) return { ok: false, reason: "A water test row is missing a value." };
        tests.push(test);
      }
      if (tests.length) doc.waterTests = tests;
    }
  }
  return { ok: true, doc };
}

/** Hours spreadsheet. Per-acre uses the typed override when one is set. No pay or cost columns. */
export function hoursToCsv(doc: FieldDoc, range?: { start: string; end: string }): string {
  const shown = displayAcres(doc);
  const basis = shown.override ? "override" : "map";
  const lines = ["date,task,crew,workers,hours,hours_per_acre,acres,acres_basis,category,target,valve,note"];
  const labor = (range ? doc.labor.filter((entry) => entry.date >= range.start && entry.date <= range.end) : doc.labor).filter((entry) => !entry.deletedAt);
  for (const entry of [...labor].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const per = shown.acres > 0 ? entry.hours / shown.acres : "";
    lines.push([
      entry.date,
      csvCell(entry.task),
      entry.crew,
      csvCell(entry.workers),
      entry.hours,
      per,
      shown.acres,
      basis,
      entry.category ?? "misc",
      csvCell(entry.varietalId ?? ""),
      csvCell(entry.valveId ?? ""),
      csvCell(entry.note ?? ""),
    ].join(","));
  }
  return lines.join("\n");
}

/** Row-by-row, varietal, valve census + individual vine notes CSV export. */
export function censusToCsv(doc: FieldDoc): string {
  const lines: string[] = [
    "section,row_or_name,live,dead,young,weak,empty,not_counted,planted_total,notes",
  ];
  for (let r = 1; r <= doc.rows; r += 1) {
    const edge = doc.edges[r - 1];
    let live = 0;
    let dead = 0;
    let baby = 0;
    let stunted = 0;
    let vacant = 0;
    let black = 0;
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      if (edge && !inField(edge, v)) continue;
      const st = doc.states[cellIndex(doc.vinesPerRow, r, v)] ?? "vacant";
      if (st === "live") live += 1;
      else if (st === "dead") dead += 1;
      else if (st === "baby") baby += 1;
      else if (st === "stunted") stunted += 1;
      else if (st === "black") black += 1;
      else vacant += 1;
    }
    const planted = live + dead + baby + stunted;
    lines.push(["row", `Row ${r}`, live, dead, baby, stunted, vacant, black, planted, ""].join(","));
  }
  for (const varietal of doc.varietals) {
    if (varietal.deletedAt) continue;
    let live = 0;
    let dead = 0;
    let baby = 0;
    let stunted = 0;
    let vacant = 0;
    let black = 0;
    for (let i = 0; i < doc.varietalIds.length; i += 1) {
      if (doc.varietalIds[i] !== varietal.id) continue;
      const st = doc.states[i] ?? "vacant";
      if (st === "live") live += 1;
      else if (st === "dead") dead += 1;
      else if (st === "baby") baby += 1;
      else if (st === "stunted") stunted += 1;
      else if (st === "black") black += 1;
      else vacant += 1;
    }
    lines.push([
      "varietal",
      csvCell(varietal.name),
      live,
      dead,
      baby,
      stunted,
      vacant,
      black,
      live + dead + baby + stunted,
      csvCell(varietal.notes ?? ""),
    ].join(","));
  }
  for (const valve of doc.valves) {
    if (valve.deletedAt) continue;
    let live = 0;
    let dead = 0;
    let baby = 0;
    let stunted = 0;
    let vacant = 0;
    let black = 0;
    for (let i = 0; i < doc.valveIds.length; i += 1) {
      if (doc.valveIds[i] !== valve.id) continue;
      const st = doc.states[i] ?? "vacant";
      if (st === "live") live += 1;
      else if (st === "dead") dead += 1;
      else if (st === "baby") baby += 1;
      else if (st === "stunted") stunted += 1;
      else if (st === "black") black += 1;
      else vacant += 1;
    }
    lines.push([
      "valve",
      csvCell(valve.name),
      live,
      dead,
      baby,
      stunted,
      vacant,
      black,
      live + dead + baby + stunted,
      csvCell(valve.notes ?? ""),
    ].join(","));
  }
  for (const log of doc.scouts) {
    const loc = log.cells.length > 0
      ? log.cells.map((c) => `R${c.r}:V${c.v}`).join(" ")
      : log.valveId
        ? (doc.valves.find((v) => v.id === log.valveId)?.name ?? "Valve")
        : log.varietalId
          ? (doc.varietals.find((v) => v.id === log.varietalId)?.name ?? "Varietal")
          : "Field";
    lines.push([
      `log:${log.kind}`,
      csvCell(`${log.date} · ${loc}`),
      "",
      "",
      "",
      "",
      "",
      "",
      log.cells.length || "",
      csvCell(log.note ?? ""),
    ].join(","));
  }
  return lines.join("\n");
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function uncsv(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/""/g, '"');
  }
  return trimmed;
}

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}
