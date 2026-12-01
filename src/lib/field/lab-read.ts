/**
 * Turns a lab-reader JSON payload into the Check results rows.
 * Keeps printed numbers, including a leading decimal. Phosphorus matches
 * the lab's own name. Junk text is not kept as a unit. Each nutrient once.
 * No layout rules, no guessed numbers, no spot.
 */

export type LabKind = "soil" | "tissue";

export type LabReadNutrient = {
  field: string;
  value: string;
  unit: string;
  method: string;
  rangeText?: string;
};

export type LabReadSample = {
  label: string;
  nutrients: LabReadNutrient[];
};

export type LabDraft = {
  field: string;
  nutrient: string;
  value: string;
  unit: string;
  method: string;
  rangeText?: string;
};

export type LabLayer = {
  depth: string;
  fields: LabDraft[];
};

export type LabRead = {
  samples: { label: string; fields: LabDraft[]; layers?: LabLayer[]; date?: string }[];
  labName?: string;
  reportDate?: string;
  stage?: string;
};

const READER_VERSION = "2026-12-01-vision6";

const TISSUE_MACRO = new Set(["N", "P", "K", "Ca", "Mg", "S"]);
const TISSUE_MICRO = new Set(["Mn", "Fe", "Cu", "B", "Zn"]);

/** Petiole and leaf: macros are percent, micros are ppm. Anything else keeps the printed unit. */
export function tissueUnit(nutrient: string, printed: string): string {
  if (TISSUE_MICRO.has(nutrient)) return "ppm";
  if (TISSUE_MACRO.has(nutrient)) return "%";
  return printed;
}

type Canon = { field: string; nutrient: string };

/** Soil fields the Check results screen knows. The model must use these names. */
const SOIL_FIELDS: readonly Canon[] = [
  { field: "pH", nutrient: "pH" },
  { field: "Buffer pH", nutrient: "Buffer pH" },
  { field: "Soluble salts", nutrient: "Soluble salts" },
  { field: "Excess lime", nutrient: "Excess lime" },
  { field: "OM", nutrient: "OM" },
  { field: "Nitrate-N", nutrient: "N" },
  { field: "Depth nitrate", nutrient: "Depth nitrate" },
  { field: "Olsen P", nutrient: "P" },
  { field: "Bray P", nutrient: "P" },
  { field: "Mehlich P", nutrient: "P" },
  { field: "P", nutrient: "P" },
  { field: "K", nutrient: "K" },
  { field: "Ca", nutrient: "Ca" },
  { field: "Mg", nutrient: "Mg" },
  { field: "Na", nutrient: "Na" },
  { field: "Sulfate-S", nutrient: "S" },
  { field: "S", nutrient: "S" },
  { field: "Zn", nutrient: "Zn" },
  { field: "Fe", nutrient: "Fe" },
  { field: "Mn", nutrient: "Mn" },
  { field: "Cu", nutrient: "Cu" },
  { field: "B", nutrient: "B" },
  { field: "Cl", nutrient: "Cl" },
  { field: "CEC", nutrient: "CEC" },
  { field: "N lb/a", nutrient: "N" },
  { field: "Base sat H", nutrient: "Base sat H" },
  { field: "Base sat K", nutrient: "Base sat K" },
  { field: "Base sat Ca", nutrient: "Base sat Ca" },
  { field: "Base sat Mg", nutrient: "Base sat Mg" },
  { field: "Base sat Na", nutrient: "Base sat Na" },
];

/** Tissue fields on the same importer. No soil screen, no spot. */
const TISSUE_FIELDS: readonly Canon[] = [
  { field: "N", nutrient: "N" },
  { field: "P", nutrient: "P" },
  { field: "K", nutrient: "K" },
  { field: "Ca", nutrient: "Ca" },
  { field: "Mg", nutrient: "Mg" },
  { field: "S", nutrient: "S" },
  { field: "Na", nutrient: "Na" },
  { field: "Zn", nutrient: "Zn" },
  { field: "B", nutrient: "B" },
  { field: "Mn", nutrient: "Mn" },
  { field: "Fe", nutrient: "Fe" },
  { field: "Cu", nutrient: "Cu" },
];

const ONCE = new Set(["pH", "N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu", "Cl", "Na"]);

/** Full words a lab prints, mapped onto the symbol the screen already uses. */
const WORDS: Record<string, string> = {
  nitrogen: "N",
  phosphorus: "P",
  potassium: "K",
  calcium: "Ca",
  magnesium: "Mg",
  sulfur: "S",
  sulphur: "S",
  zinc: "Zn",
  boron: "B",
  manganese: "Mn",
  iron: "Fe",
  copper: "Cu",
  sodium: "Na",
  chloride: "Cl",
  chlorine: "Cl",
};

export function labFieldNames(kind: LabKind): string[] {
  return (kind === "tissue" ? TISSUE_FIELDS : SOIL_FIELDS).map((row) => row.field);
}

function catalog(kind: LabKind): readonly Canon[] {
  return kind === "tissue" ? TISSUE_FIELDS : SOIL_FIELDS;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function textOf(value: unknown, max: number): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value).replace(/\s+/g, " ").trim().slice(0, max);
}

/**
 * A printed number only. `.74` is kept as `0.74`. Ratings, blanks, and prose are dropped.
 * Decimal commas (5,2 or 94,6) become decimals; thousands (1,200) stay stripped.
 */
function numberOf(value: unknown): string {
  const raw = textOf(value, 24).replace(/\s/g, "");
  const signMatch = raw.match(/^([<>])?(.*)$/);
  const sign = signMatch?.[1] ?? "";
  let body = signMatch?.[2] ?? raw;
  if (/^\d+,\d{1,2}$/.test(body) && !body.includes(".")) body = body.replace(",", ".");
  else body = body.replace(/,/g, "");
  const match = body.match(/^(\d+(?:\.\d+)?|\.\d+)$/);
  if (!match) return "";
  const digits = match[1]!.startsWith(".") ? `0${match[1]}` : match[1]!;
  return `${sign}${digits}`;
}

/** Excess lime is often a letter rating (L, M, H), not a number. */
function excessLimeRating(field: string, value: unknown): string {
  if (field !== "Excess lime") return "";
  const raw = textOf(value, 16);
  if (!raw || raw.length > 12 || !/^[A-Za-z][A-Za-z .+-]*$/.test(raw)) return "";
  return raw;
}

function compactOf(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Phosphorus under the lab's own name: P2O5, Phosphorus-P2O5, Olsen P, and the rest. */
function phosphorusField(kind: LabKind, compact: string): Canon | null {
  const rows = catalog(kind);
  const isP = compact === "p"
    || compact === "p2o5"
    || compact.includes("p2o5")
    || compact.includes("phosphorus")
    || compact.includes("phosphate")
    || /olsenp|brayp|mehlichp/.test(compact);
  if (!isP) return null;
  const preferred = /olsen/.test(compact) ? "Olsen P" : /bray/.test(compact) ? "Bray P" : /mehlich/.test(compact) ? "Mehlich P" : "P";
  return rows.find((row) => row.field === preferred) ?? rows.find((row) => row.field === "P") ?? null;
}

function wordField(kind: LabKind, compact: string): Canon | null {
  const symbol = WORDS[compact];
  if (!symbol) return null;
  const rows = catalog(kind);
  return rows.find((row) => row.field === symbol) ?? rows.find((row) => row.nutrient === symbol) ?? null;
}

function methodField(kind: LabKind, text: string): Canon | null {
  const compact = compactOf(text);
  if (!compact) return null;
  const rows = catalog(kind);
  const pick = (symbol: string) => rows.find((row) => row.field === symbol) ?? rows.find((row) => row.nutrient === symbol) ?? null;
  const lower = text.toLowerCase();
  if (kind === "soil") {
    if (compact.includes("excesslime") || compact.includes("exlime") || /excess.?lime|lime.?rating/.test(lower)) return pick("Excess lime");
    if (compact.includes("organicmatter") || compact === "om" || compact.includes("loi")) return pick("OM");
    if (compact.includes("cationexchange") || compact === "cec") return pick("CEC");
    if (!compact.includes("nitrate") && !compact.includes("no3") && /^n/.test(compact) && /lb/.test(compact) && (/acre/.test(compact) || /lba/.test(compact))) return pick("N lb/a");
    if (compact.includes("depthnitrate") || compact.includes("nitratedepth") || /depth.?no3|no3.?depth/.test(lower)) return pick("Depth nitrate");
    if (compact.includes("nitraten") || compact.includes("no3n") || /nitrate[-\s]?n|no3[-\s]?n/.test(lower)) return pick("Nitrate-N");
  }
  if (compact.includes("k2o") || compact.includes("potassium")) return pick("K");
  if (compact.includes("so4") || compact.includes("sulfate") || compact.includes("sulphate")) return pick("S");
  if ((compact.includes("sulfur") || compact.includes("sulphur")) && !compact.includes("total")) return pick("S");
  if (kind === "soil" && (compact.includes("nitrate") || compact.includes("no3") || /no3.?n|nitrate.?n/.test(compact))) return pick("Nitrate-N");
  if (compact.includes("nitrate") || compact.includes("nitrogen")) return pick(kind === "soil" ? "Nitrate-N" : "N");
  if (compact.includes("calcium")) return pick("Ca");
  if (compact.includes("magnesium")) return pick("Mg");
  if (compact.includes("sodium")) return pick("Na");
  if (compact.includes("chloride") || compact.includes("chlorine")) return pick("Cl");
  if (compact.includes("zinc")) return pick("Zn");
  if (compact.includes("manganese")) return pick("Mn");
  if (compact.includes("copper")) return pick("Cu");
  if (compact.includes("boron")) return pick("B");
  if (compact === "iron" || /(^|[^a-z])iron([^a-z]|$)/.test(text.toLowerCase())) return pick("Fe");
  const parts = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const symbols = ["cec", "om", "ph", "ca", "mg", "zn", "fe", "mn", "cu", "na", "cl", "n", "p", "k", "s", "b"];
  const unitWords = new Set(["ppm", "mg", "kg", "percent", "pct"]);
  const methodWords = new Set(["dtpa", "exch", "exchangeable", "olsen", "bray", "mehlich", "aa", "acetate", "water", "inch", "in", "cm", "mm", "soluble", "extract", "extracted", "available", "total", "soil"]);
  const preferred = parts.filter((part) => symbols.includes(part) && !unitWords.has(part));
  const symbolsFound = preferred.length > 0 ? preferred : parts.filter((part) => symbols.includes(part));
  const extras = parts.filter((part) => !symbols.includes(part) && !methodWords.has(part) && !unitWords.has(part) && !/^\d+$/.test(part));
  if (symbolsFound.length === 1 && extras.length === 0) {
    const part = symbolsFound[0]!;
    const symbol = part === "ph" ? "pH" : part === "om" ? "OM" : part === "cec" ? "CEC" : part.length === 1 ? part.toUpperCase() : part[0]!.toUpperCase() + part.slice(1);
    return pick(symbol);
  }
  return null;
}

export function canonOf(kind: LabKind, field: string): Canon | null {
  const key = field.trim().toLowerCase();
  if (!key || key === "spot" || key === "row" || key === "vine") return null;
  const exact = catalog(kind).find((row) => row.field.toLowerCase() === key);
  if (exact) return exact;
  const compact = compactOf(key);
  return phosphorusField(kind, compact) ?? wordField(kind, compact) ?? methodField(kind, field);
}

const PAGE_CAP = 24;
const IMAGE_CHARS = 700_000;

/** JPEG or PNG data URLs only. Text payloads are ignored. */
export function pageImages(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const item of input) {
    if (typeof item !== "string") continue;
    const url = item.trim().replace(/\s/g, "");
    if (!/^data:image\/(?:jpeg|jpg|png);base64,[a-z0-9+/=]+$/i.test(url)) continue;
    if (url.length < 32 || url.length > IMAGE_CHARS) continue;
    out.push(url);
    if (out.length >= PAGE_CAP) break;
  }
  return out;
}

/**
 * A unit is a short measurement. Emails, dates, and multi-word labels are not units.
 * The nutrient stays; the bad unit is cleared.
 */
function cleanUnit(value: unknown): string {
  const raw = textOf(value, 40);
  if (!raw || raw.length > 32) return "";
  if (/@/.test(raw) || /https?:|www\./i.test(raw)) return "";
  if (/^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i.test(raw)) return "";
  if (/^\d{1,4}[\/.-]\d{1,2}([\/.-]\d{1,4})?$/.test(raw)) return "";
  if (/\b(?:19|20)\d{2}\b/.test(raw) && !/[a-z]{4,}/i.test(raw.replace(/\d/g, ""))) return "";
  if (/\s/.test(raw) && !/[%/]/.test(raw)) return "";
  if (raw.includes("/")) {
    const sides = raw.split("/").map((side) => side.replace(/[^a-z]/gi, ""));
    if (sides.some((side) => side.length > 6)) return "";
    if (!/\d/.test(raw) && sides.every((side) => side.length > 3)) return "";
  }
  return raw;
}

function isAcreUnit(unit: string): boolean {
  const u = unit.toLowerCase().replace(/\s+/g, "");
  return u === "lb/ac" || u === "lbs/acre" || u === "lbs/a" || u === "lbsperacre" || /lbs?\/acre/.test(u) || /lb\/ac/.test(u);
}

/**
 * Keep the first occurrence of each field. Elements that share one row
 * (Olsen P and P) also keep only the first, so a sample never lists Phosphorus twice.
 * Force soil nitrate patterns to Nitrate-N. Depth nitrate stays its own field.
 */
function fieldsFromNutrients(nutrients: unknown[], kind: LabKind): LabDraft[] {
  const fields: LabDraft[] = [];
  const seenField = new Set<string>();
  const seenNutrient = new Set<string>();
  for (const raw of nutrients) {
    const row = asRecord(raw);
    if (!row) continue;
    const rawField = textOf(row.field, 80);
    let canon = canonOf(kind, rawField);
    if (kind === "soil" && /nitrate|no3/i.test(rawField) && !/depth/i.test(rawField)) {
      canon = catalog(kind).find((entry) => entry.field === "Nitrate-N") ?? { field: "Nitrate-N", nutrient: "N" };
    }
    const value = numberOf(row.value) || (canon ? excessLimeRating(canon.field, row.value) : "");
    if (!canon || !value) continue;
    const fieldKey = canon.field.toLowerCase();
    if (seenField.has(fieldKey)) continue;
    if (ONCE.has(canon.nutrient) && canon.field !== "N lb/a" && seenNutrient.has(canon.nutrient)) continue;
    seenField.add(fieldKey);
    if (canon.field !== "N lb/a") seenNutrient.add(canon.nutrient);
    const printed = cleanUnit(row.unit);
    if (kind === "tissue" && isAcreUnit(printed)) continue;
    let unit = kind === "tissue" ? tissueUnit(canon.nutrient, printed) : printed;
    if (kind === "soil") {
      if (canon.field === "OM" && (!unit || /ppm/i.test(unit))) unit = "%";
      if (canon.field === "Soluble salts" && (!unit || /ppm/i.test(unit))) unit = "mmho/cm";
      if (canon.field === "CEC" && (!unit || /ppm/i.test(unit))) unit = "meq/100g";
      if (canon.field === "N lb/a" && (!unit || isAcreUnit(unit))) unit = "lb/ac";
    }
    const rangeText = printedRangeText(row.rangeText ?? row.range ?? row.sufficiency);
    fields.push({
      field: canon.field,
      nutrient: canon.nutrient,
      value,
      unit,
      method: textOf(row.method, 40),
      ...(rangeText ? { rangeText } : {}),
    });
  }
  return fields;
}

export function normalizeLabRead(input: unknown, kind: LabKind): LabRead {
  const root = asRecord(input);
  const list = Array.isArray(root?.samples) ? root.samples : [];
  const samples: LabRead["samples"] = [];
  for (const item of list) {
    const sample = asRecord(item);
    if (!sample) continue;
    const nutrients = Array.isArray(sample.nutrients) ? sample.nutrients : [];
    const fields = fieldsFromNutrients(nutrients, kind);
    const rawLayers = Array.isArray(sample.layers) ? sample.layers : [];
    const layers: LabLayer[] = sortLayers(rawLayers.flatMap((rawLayer) => {
      const layer = asRecord(rawLayer);
      if (!layer) return [];
      const depth = textOf(layer.depth, 40);
      const layerNutrients = Array.isArray(layer.nutrients) ? layer.nutrients : [];
      const layerFields = fieldsFromNutrients(layerNutrients, kind);
      if (!depth || !layerFields.length) return [];
      return [{ depth, fields: layerFields }];
    }));
    const sampleDate = textOf(sample.date, 40);
    samples.push({
      label: textOf(sample.label, 200),
      fields,
      ...(layers.length ? { layers } : {}),
      ...(sampleDate ? { date: sampleDate } : {}),
    });
  }
  const labName = textOf(root?.labName, 80);
  const reportDate = textOf(root?.reportDate, 40);
  const stage = textOf(root?.stage, 40);
  return {
    samples,
    ...(labName ? { labName } : {}),
    ...(reportDate ? { reportDate } : {}),
    ...(stage ? { stage } : {}),
  };
}

const DEPTH_RE = /(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*(?:"|''|in\b|inch|cm)?/i;

function markdownTables(text: string): string[][][] {
  const tables: string[][][] = [];
  let current: string[][] | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("|") && line.endsWith("|")) {
      if (/^\|\s*-+/.test(line)) continue;
      const cells = line.slice(1, -1).split("|").map((cell) => cell.trim());
      if (!current) current = [];
      current.push(cells);
    } else if (current) {
      if (current.length) tables.push(current);
      current = null;
    }
  }
  if (current?.length) tables.push(current);
  return tables;
}

function unitOf(text: string): string {
  const hit = text.match(/\b(ppm|%|mg\/kg|meq\/100g|mmho\/cm|dS\/m|lb\/acre|lb\/ac|lbs\/acre|mmolc)\b/i);
  return hit ? hit[1]! : "";
}

function depthOf(text: string): string {
  const hit = text.match(DEPTH_RE);
  return hit ? `${hit[1]}-${hit[2]}"` : "";
}

/** Shallow to deep. Surface totals (0-24") sort last. */
function sortLayers<T extends { depth: string }>(layers: T[]): T[] {
  const key = (depth: string): [number, number] => {
    const m = depth.match(/^(\d+)-(\d+)/);
    if (!m) return [9999, 0];
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (start === 0 && end > 12) return [1000 + end, 0];
    return [start, end];
  };
  return [...layers].sort((a, b) => {
    const ka = key(a.depth);
    const kb = key(b.depth);
    return ka[0] - kb[0] || ka[1] - kb[1];
  });
}

/** A printed number, including one that shares its cell with a unit or a rating. A depth cell is not a value. */
function measurement(cell: string): string {
  const direct = numberOf(cell);
  if (direct && !DEPTH_RE.test(cell)) return direct;
  if (DEPTH_RE.test(cell) && !/[a-z%]{2,}/i.test(cell.replace(DEPTH_RE, ""))) return "";
  const hit = cell.match(/[<>]?\s*(?:\d+(?:\.\d+)?|\.\d+)/);
  if (!hit) return "";
  return numberOf(hit[0]);
}

/**
 * Column-faithful soil/tissue table parse.
 * Pattern A: header columns are nutrients, each data row is a sample. Empty cell is omitted.
 * Pattern B: nutrient name in a row, depth sub-rows under it. Each depth is its own sample.
 * Returns null when no table yields a nutrient, so the caller can fall back.
 */
export function parseSoilTables(text: string, kind: LabKind): LabRead | null {
  const tables = markdownTables(text);
  if (!tables.length) return null;
  const samples: { label: string; nutrients: { field: string; value: string; unit: string; method: string }[]; layers?: { depth: string; nutrients: { field: string; value: string; unit: string; method: string }[] }[] }[] = [];

  for (const table of tables) {
    const header = table[0] ?? [];
    const nutrientCols = header
      .map((cell, index) => ({ index, canon: canonOf(kind, cell), unit: unitOf(cell) }))
      .filter((col) => col.canon);
    if (nutrientCols.length >= 2) {
      const idCol = header.findIndex((cell) => !canonOf(kind, cell));
      for (const row of table.slice(1)) {
        const labelCell = (idCol >= 0 ? row[idCol] : "")?.trim() ?? "";
        const nutrients = nutrientCols.flatMap((col) => {
          const raw = row[col.index] ?? "";
          const value = measurement(raw);
          if (!value || !col.canon) return [];
          return [{ field: col.canon.field, value, unit: unitOf(raw) || col.unit, method: "" }];
        });
        if (nutrients.length) samples.push({ label: labelCell || "", nutrients });
      }
      continue;
    }

    let current = "";
    const byDepth = new Map<string, { field: string; value: string; unit: string; method: string }[]>();
    const shared: { field: string; value: string; unit: string; method: string }[] = [];
    for (const row of table) {
      const joined = row.join(" ");
      const named = row.map((cell) => canonOf(kind, cell)).find(Boolean);
      if (named) current = named.field;
      const depth = depthOf(joined);
      const valueCell = row.find((cell) => measurement(cell));
      const value = valueCell ? measurement(valueCell) : "";
      if (!current || !value) continue;
      const entry = { field: current, value, unit: unitOf(joined), method: depth };
      if (depth) {
        const list = byDepth.get(depth) ?? [];
        list.push(entry);
        byDepth.set(depth, list);
      } else shared.push(entry);
    }
    const realDepths = [...byDepth.keys()].filter((d) => {
      const m = d.match(/^(\d+)-(\d+)"$/);
      if (!m) return false;
      const a = Number(m[1]), b = Number(m[2]);
      return a < 48 && b <= 48 && b > a;
    });
    if (realDepths.length >= 2) {
      // Depth report: one sample with layers. Shared (no-depth) values go only to 0-6".
      // Never copy 0-6" or shared values into deeper layers.
      const topDepth = realDepths.find((d) => d.startsWith("0-6")) ?? realDepths[0]!;
      const topList = [...(byDepth.get(topDepth) ?? []), ...shared];
      const layers = sortLayers(realDepths.map((depth) => ({
        depth,
        nutrients: depth === topDepth ? topList : (byDepth.get(depth) ?? []),
      })));
      if (topList.length || layers.length) {
        samples.push({ label: "", nutrients: topList, layers });
      }
    } else if (shared.length) {
      samples.push({ label: "", nutrients: shared });
    }
  }

  if (!samples.length) return null;
  return normalizeLabRead({ samples }, kind);
}

function normName(text: string): string {
  return text.replace(/[^a-z0-9]/gi, "").toLowerCase();
}

function fieldFromText(text: string): string | null {
  const lower = text.toLowerCase();
  const n = normName(text);
  if (!n) return null;
  const isSat = /sat|%|percent|base/.test(lower) && /[kmgcnah]/.test(n);
  if (isSat) {
    if (/k/.test(n)) return "Base sat K";
    if (/mg/.test(n)) return "Base sat Mg";
    if (/ca/.test(n)) return "Base sat Ca";
    if (/na/.test(n)) return "Base sat Na";
    if (/h/.test(n)) return "Base sat H";
  }
  if (/organic|orgmatter|^om$/.test(n)) return "OM";
  if (/bray/.test(n)) return "Bray P";
  if (/olsen/.test(n)) return "Olsen P";
  if (/^phosphorus|^p2o5|^p$/.test(n)) return "P";
  if (/^potassium|^k$/.test(n)) return "K";
  if (/^magnesium|^mg$/.test(n)) return "Mg";
  if (/^calcium|^ca$/.test(n)) return "Ca";
  if (/^sodium|^na$/.test(n)) return "Na";
  if (/buffer/.test(n)) return "Buffer pH";
  if (/^soilph|^soil$|^ph$/.test(n)) return "pH";
  if (/^cec|capacity/.test(n)) return "CEC";
  if (/nitrate|^no3/.test(n)) return "Nitrate-N";
  if (/^n$/.test(n)) return "N";
  if (/^sulfur|^sulphur|^s$|^sulfate|^sulphate|^so4/.test(n)) return "S";
  if (/^zinc|^zn$/.test(n)) return "Zn";
  if (/^manganese|^mn$/.test(n)) return "Mn";
  if (/^copper|^cu$/.test(n)) return "Cu";
  if (/^boron|^b$/.test(n)) return "B";
  if (/chloride|^cl$/.test(n)) return "Cl";
  if (/^iron|^fe$/.test(n)) return "Fe";
  if (/solublesalt|solsalt|^salts$|^soluble$/.test(n)) return "Soluble salts";
  return null;
}

export function numberIn(text: string): string {
  const raw = text.replace(/\s/g, "");
  // Pure whole-token path — identical decision to numberOf
  const signMatch = raw.match(/^([<>])?(.*)$/);
  const sign = signMatch?.[1] ?? "";
  let body = signMatch?.[2] ?? raw;
  if (/^\d+,\d{1,2}$/.test(body) && !body.includes(".")) body = body.replace(",", ".");
  else body = body.replace(/,/g, "");
  let match = body.match(/^(\d+(?:\.\d+)?|\.\d+)$/);
  if (match) {
    const digits = match[1]!.startsWith(".") ? `0${match[1]}` : match[1]!;
    return `${sign}${digits}`;
  }
  // Fallback: decimal commas → dots, strip remaining commas, extract first number
  const normalized = raw.replace(/(\d),(\d{1,2})(?!\d)/g, "$1.$2").replace(/,/g, "");
  match = normalized.match(/([<>])?(\d+(?:\.\d+)?|\.\d+)/);
  if (!match) return "";
  const digits = match[2]!.startsWith(".") ? `0${match[2]}` : match[2]!;
  return (match[1] ?? "") + digits;
}

function depthLabel(text: string): string {
  const match = text.match(/(\d+)\s*[-–]\s*(\d+)\s*(\d+)?/);
  if (!match) return "";
  return `${match[1]}-${match[3] ? match[2]! + match[3] : match[2]}"`;
}

type PosItem = { str: string; x: number; y: number; height?: number };

function rowsOfItems(items: PosItem[]): { y: number; items: PosItem[] }[] {
  const height = items.reduce((sum, item) => sum + (item.height || 10), 0) / (items.length || 1);
  const tolerance = 0.5 * height;
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: { y: number; items: PosItem[] }[] = [];
  for (const item of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.y - item.y) <= tolerance) last.items.push(item);
    else rows.push({ y: item.y, items: [item] });
  }
  for (const row of rows) row.items.sort((a, b) => a.x - b.x);
  return rows;
}

function parseDepthRows(rows: { y: number; items: PosItem[] }[]): { label: string; nutrients: { field: string; value: string; unit: string; method: string }[]; layers?: { depth: string; nutrients: { field: string; value: string; unit: string; method: string }[] }[] }[] {
  const names: { y: number; field: string }[] = [];
  for (const row of rows) {
    const left = row.items.filter((item) => item.x < 60).map((item) => item.str).join("");
    const field = fieldFromText(left);
    if (field) names.push({ y: row.y, field });
  }
  const byDepth = new Map<string, { field: string; value: string; unit: string; method: string }[]>();
  const shared: { field: string; value: string; unit: string; method: string }[] = [];
  for (const row of rows) {
    const depthItem = row.items.find((item) => DEPTH_RE.test(item.str) && item.x < 130);
    const valueItem = row.items.find((item) => {
      const n = numberIn(item.str);
      return n && item !== depthItem && !DEPTH_RE.test(item.str) && item.x > 40 && item.x < 220 && parseFloat(n) > 0;
    });
    if (!valueItem) continue;
    const nearest = names.filter((name) => name.y <= row.y + 8 && row.y - name.y < 55).sort((a, b) => (row.y - a.y) - (row.y - b.y))[0];
    if (!nearest) continue;
    const depth = depthItem ? depthLabel(depthItem.str) : "";
    const entry = { field: nearest.field, value: numberIn(valueItem.str), unit: "", method: "" };
    if (depth) {
      const list = byDepth.get(depth) ?? [];
      if (!list.some((row) => row.field === nearest.field)) list.push(entry);
      byDepth.set(depth, list);
    } else if (!shared.some((row) => row.field === nearest.field)) shared.push(entry);
  }
  for (const row of rows) {
    const phDepth = row.items.find((item) => DEPTH_RE.test(item.str) && item.x > 200 && item.x < 320);
    const phValue = row.items.find((item) => {
      const n = numberIn(item.str);
      return n && item !== phDepth && !DEPTH_RE.test(item.str) && item.x > 280 && item.x < 330 && parseFloat(n) > 5 && parseFloat(n) < 12;
    });
    if (!phDepth || !phValue) continue;
    const depth = depthLabel(phDepth.str);
    if (!depth) continue;
    const list = byDepth.get(depth) ?? [];
    if (!list.some((row) => row.field === "pH")) list.push({ field: "pH", value: numberIn(phValue.str), unit: "", method: "" });
    byDepth.set(depth, list);
  }
  // Depth report: one sample with layers. Shared (no-depth) and 0-6" values stay on the 0-6" layer only.
  // Never copy 0-6" values into deeper layers. 0-24" nitrate is kept as printed (not used for vine N).
  const topDepth = "0-6\"";
  const topNutrients = [...(byDepth.get(topDepth) ?? []), ...shared];
  const layers = sortLayers(Array.from(byDepth.entries()).map(([depth, list]) => ({
    depth,
    nutrients: depth === topDepth ? topNutrients : list,
  })));
  const samples: { label: string; nutrients: { field: string; value: string; unit: string; method: string }[]; layers?: { depth: string; nutrients: { field: string; value: string; unit: string; method: string }[] }[] }[] = [];
  if (topNutrients.length || layers.length) {
    samples.push({ label: "", nutrients: topNutrients, layers });
  }
  return samples;
}

/** A printed method name, for any lab. Blank when the text names none. */
function printedMethod(text: string): string {
  const raw = text.replace(/\s+/g, " ").trim();
  if (!raw) return "";
  if (/^(o\s*-?\s*p|olsen|bicarbonate)\b/i.test(raw)) return "Olsen";
  if (/^bray\b/i.test(raw)) return "Bray P1";
  if (/^(ammonium\s*acetate|nh4\s*-?\s*oac)\b/i.test(raw)) return "Ammonium acetate";
  if (/^dtpa\b/i.test(raw)) return "DTPA";
  if (/^sulfate\b/i.test(raw)) return "sulfate-S";
  if (/^(mehlich|m\s*-?\s*3)\b/i.test(raw)) return "Mehlich-3";
  if (/^hot\s*water\b/i.test(raw)) return "Hot water";
  return "";
}

function joinedPhrases(items: PosItem[]): { x: number; text: string }[] {
  const sorted = [...items].filter((item) => item.str.trim()).sort((a, b) => a.x - b.x);
  const out: { x: number; end: number; text: string }[] = [];
  for (const item of sorted) {
    const last = out[out.length - 1];
    if (last && item.x - last.end < 14) {
      last.text += item.str;
      last.end = item.x + Math.max(item.str.length * 3, 4);
    } else {
      out.push({ x: item.x, end: item.x + Math.max(item.str.length * 3, 4), text: item.str });
    }
  }
  return out.map((row) => ({ x: row.x, text: row.text }));
}

function methodForColumn(headerRows: { items: PosItem[] }[], x: number): string {
  const marks: { x: number; method: string }[] = [];
  for (const header of headerRows) {
    const phrases = joinedPhrases(header.items);
    for (const phrase of phrases) {
      const method = printedMethod(phrase.text);
      if (method) marks.push({ x: phrase.x, method });
    }
    for (let i = 0; i < phrases.length - 1; i += 1) {
      const here = phrases[i]!;
      const next = phrases[i + 1]!;
      if (next.x - here.x > 55) continue;
      const method = printedMethod(`${here.text} ${next.text}`);
      if (method) marks.push({ x: here.x, method });
    }
  }
  if (!marks.length) return "";
  marks.sort((a, b) => a.x - b.x);
  const group = new Set(["Ammonium acetate", "DTPA", "sulfate-S"]);
  for (let i = 0; i < marks.length; i += 1) {
    const here = marks[i]!;
    if (!group.has(here.method)) continue;
    const next = marks.slice(i + 1).find((mark) => group.has(mark.method))?.x ?? here.x + 90;
    if (x >= here.x - 16 && x < next) return here.method;
  }
  let best = "";
  let bestDist = 22;
  for (const mark of marks) {
    const dist = Math.abs(x - mark.x);
    if (dist < bestDist) { best = mark.method; bestDist = dist; }
  }
  return best;
}

function parseColumnTable(rows: { y: number; items: PosItem[] }[]): { label: string; nutrients: { field: string; value: string; unit: string; method: string }[] }[] {
  const found: { y: number; headerY: number; label: string; nutrients: { field: string; value: string; unit: string; method: string }[] }[] = [];
  const dataRows = rows.filter((row) => {
    const nums = row.items.filter((item) => /^\d/.test(item.str) && numberIn(item.str) && !DEPTH_RE.test(item.str));
    return nums.length >= 3 && nums.some((item) => { const n = parseFloat(numberIn(item.str)); return n >= 10 || numberIn(item.str).includes("."); });
  });
  for (const data of dataRows) {
    const headerRows = rows.filter((row) => Math.abs(row.y - data.y) > 2 && Math.abs(row.y - data.y) < 80 && row.items.filter((item) => numberIn(item.str)).length < 3);
    const cols: { x: number; field: string; unit: string }[] = [];
    for (const header of headerRows) {
      for (const item of header.items) {
        if (/%/.test(item.str) && !/sat|base/.test(item.str.toLowerCase())) continue;
        const field = fieldFromText(item.str);
        if (!field) continue;
        const unit = unitOf(item.str);
        const near = cols.find((col) => Math.abs(col.x - item.x) < 18);
        if (near) { if (field === "Buffer pH" || field === "Bray P" || field.startsWith("Base sat")) near.field = field; if (unit) near.unit = unit; }
        else cols.push({ x: item.x, field, unit });
      }
    }
    if (cols.length < 3) continue;
    cols.sort((a, b) => a.x - b.x);
    const label = data.items.find((item) => /^\d{1,2}$/.test(item.str) && item.x < 100)?.str || "";
    const nutrients: { field: string; value: string; unit: string; method: string }[] = [];
    const used = new Set<PosItem>();
    for (const col of cols) {
      const candidates = data.items.filter((item) => !used.has(item) && numberIn(item.str) && !DEPTH_RE.test(item.str) && Math.abs(item.x - col.x) < 22);
      if (!candidates.length) continue;
      const scored = candidates.map((item) => {
        const itemUnit = unitOf(item.str) || col.unit;
        const isSat = /%|meq|mmolc|sat/.test(itemUnit.toLowerCase()) || col.field.startsWith("Base sat");
        const val = parseFloat(numberIn(item.str));
        const isTinyPh = col.field === "pH" && val >= 1 && val <= 9 && !numberIn(item.str).includes(".");
        const dist = Math.abs(item.x - col.x);
        return { item, score: (isSat ? 10 : 0) + (isTinyPh ? 20 : 0) + dist };
      }).sort((a, b) => a.score - b.score);
      const hit = scored[0]!.item;
      used.add(hit);
      if (nutrients.some((row) => row.field === col.field)) continue;
      const near = rows.filter((row) => Math.abs(row.y - data.y) > 1 && Math.abs(row.y - data.y) < 80);
      const unit = unitOf(hit.str) || col.unit || "";
      nutrients.push({ field: col.field, value: numberIn(hit.str), unit, method: methodForColumn(near, col.x) });
    }
    if (nutrients.length >= 4) {
      const headerY = headerRows.reduce((best, row) => Math.abs(row.y - data.y) < Math.abs(best - data.y) ? row.y : best, headerRows[0]?.y ?? data.y);
      found.push({ y: data.y, headerY, label, nutrients });
    }
  }
  const down = found.length ? found[0]!.y - found[0]!.headerY : 1;
  found.sort((a, b) => down > 0 ? a.y - b.y : b.y - a.y);
  return found.map(({ label, nutrients }) => ({ label, nutrients }));
}

type TissueNutrient = { field: string; value: string; unit: string; method: string };
type TissueSample = { label: string; nutrients: TissueNutrient[] };

/** Tissue names include nitrogen. Soil fieldFromText stays as it is. */
function tissueField(text: string): string | null {
  const n = normName(text);
  if (/^nitrogen|^n$/.test(n)) return "N";
  return fieldFromText(text);
}

function isUnitToken(text: string): boolean {
  const t = text.trim().toLowerCase();
  return t === "%" || t === "ppm" || t === "percent" || t === "pct";
}

const SAMPLE_STOP = /range|ratio|actual|expected|normal|deficient|sufficient|excessive|analysis|element|basis|satisfactory|matter|test|plant|rating|high|low|very|percent|ppm/i;

type TissueHit = { y: number; field: string; nameX: number; nums: { x: number; value: string; unit: string }[] };

/** One nutrient name on the left, values to its right. Column headers (many names) are not rows. */
function tissueRowHits(rows: { y: number; items: PosItem[] }[]): TissueHit[] {
  const hits: TissueHit[] = [];
  const seen = new Set<string>();
  const ordered = [...rows].sort((a, b) => b.y - a.y);
  for (const row of ordered) {
    const names = row.items.flatMap((item) => {
      const field = tissueField(item.str);
      return field ? [{ item, field }] : [];
    });
    if (names.length !== 1) continue;
    const name = names[0]!;
    if (/:\s*$/.test(name.item.str.trim())) continue;
    if (seen.has(name.field)) continue;
    const nums = row.items
      .filter((item) => item.x > name.item.x + 6 && numberIn(item.str) && !DEPTH_RE.test(item.str))
      .sort((a, b) => a.x - b.x)
      .map((item) => {
        const between = row.items.find((other) => other.x > name.item.x && other.x <= item.x && isUnitToken(other.str));
        return { x: item.x, value: numberIn(item.str), unit: unitOf(item.str) || (between ? unitOf(between.str) : "") };
      });
    if (!nums.length) continue;
    seen.add(name.field);
    hits.push({ y: row.y, field: name.field, nameX: name.item.x, nums });
  }
  return hits;
}

/** Split a row report only when real sample names sit above the value columns. */
function tissueMultiSamples(rows: { y: number; items: PosItem[] }[], hits: TissueHit[]): TissueSample[] | null {
  const xs: number[] = [];
  for (const hit of hits) {
    for (const num of hit.nums) {
      if (!xs.some((x) => Math.abs(x - num.x) < 18)) xs.push(num.x);
    }
  }
  xs.sort((a, b) => a - b);
  if (xs.length < 2) return null;
  const top = Math.max(...hits.map((hit) => hit.y));
  const bot = Math.min(...hits.map((hit) => hit.y));
  const band = rows.filter((row) => (row.y > top + 4 && row.y - top < 90) || (row.y < bot - 4 && bot - row.y < 90));
  const labels: { x: number; label: string }[] = [];
  for (const x of xs) {
    let label = "";
    for (const row of band) {
      const item = row.items.find((entry) => Math.abs(entry.x - x) < 22 && /[A-Za-z]/.test(entry.str) && !tissueField(entry.str) && !isUnitToken(entry.str) && !SAMPLE_STOP.test(entry.str) && entry.str.trim().length <= 24);
      if (item) { label = item.str.trim(); break; }
    }
    if (label) labels.push({ x, label });
  }
  if (new Set(labels.map((row) => row.label.toLowerCase())).size < 2) return null;
  return labels.map((col) => {
    const nutrients: TissueNutrient[] = [];
    for (const hit of hits) {
      const num = hit.nums.filter((entry) => Math.abs(entry.x - col.x) < 22).sort((a, b) => Math.abs(a.x - col.x) - Math.abs(b.x - col.x))[0];
      if (!num || nutrients.some((row) => row.field === hit.field)) continue;
      nutrients.push({ field: hit.field, value: num.value, unit: num.unit, method: "" });
    }
    return { label: col.label, nutrients };
  }).filter((sample) => sample.nutrients.length >= 3);
}

/** Column layout. The nearest nutrient header wins, so a Na/Cl line under the values cannot steal K or Cu. */
function parseTissueColumns(rows: { y: number; items: PosItem[] }[]): TissueSample[] {
  const headers = rows.map((row) => {
    const cols: { x: number; field: string }[] = [];
    for (const item of row.items) {
      if (/%/.test(item.str) && !/[a-z]/i.test(item.str)) continue;
      const field = tissueField(item.str);
      if (!field) continue;
      if (!cols.some((col) => Math.abs(col.x - item.x) < 18)) cols.push({ x: item.x, field });
    }
    return { row, cols };
  }).filter((header) => header.cols.length >= 3);
  const found: { y: number; headerY: number; label: string; nutrients: TissueNutrient[] }[] = [];
  for (const data of rows) {
    const nums = data.items.filter((item) => numberIn(item.str) && !DEPTH_RE.test(item.str));
    if (nums.length < 4) continue;
    const header = headers.filter((entry) => Math.abs(entry.row.y - data.y) > 2).sort((a, b) => Math.abs(a.row.y - data.y) - Math.abs(b.row.y - data.y))[0];
    if (!header || Math.abs(header.row.y - data.y) > 160) continue;
    const cols = [...header.cols].sort((a, b) => a.x - b.x);
    const nutrients: TissueNutrient[] = [];
    const used = new Set<PosItem>();
    for (const col of cols) {
      const hit = data.items.filter((item) => !used.has(item) && numberIn(item.str) && !DEPTH_RE.test(item.str) && Math.abs(item.x - col.x) < 22).sort((a, b) => Math.abs(a.x - col.x) - Math.abs(b.x - col.x))[0];
      if (!hit) continue;
      used.add(hit);
      if (nutrients.some((row) => row.field === col.field)) continue;
      nutrients.push({ field: col.field, value: numberIn(hit.str), unit: unitOf(hit.str), method: "" });
    }
    if (nutrients.length < 3) continue;
    const labelItem = data.items.filter((item) => !numberIn(item.str) && !isUnitToken(item.str) && /[A-Za-z]/.test(item.str)).sort((a, b) => a.x - b.x)[0];
    const label = labelItem && labelItem.x < 90 ? labelItem.str.trim() : "";
    found.push({ y: data.y, headerY: header.row.y, label, nutrients });
  }
  const down = found.length ? found[0]!.y - found[0]!.headerY : 1;
  found.sort((a, b) => down > 0 ? a.y - b.y : b.y - a.y);
  return found.map(({ label, nutrients }) => ({ label, nutrients }));
}

/** A page shift is 2000. A gap bigger than 500 starts the next page. */
function tissuePages(rows: { y: number; items: PosItem[] }[]): { y: number; items: PosItem[] }[][] {
  const ordered = [...rows].sort((a, b) => a.y - b.y);
  const pages: { y: number; items: PosItem[] }[][] = [];
  let current: { y: number; items: PosItem[] }[] = [];
  for (const row of ordered) {
    const prev = current[current.length - 1];
    if (prev && row.y - prev.y > 500) {
      pages.push(current);
      current = [];
    }
    current.push(row);
  }
  if (current.length) pages.push(current);
  return pages;
}

/** Description, then statement, then sample id. Stops before the next label on the row. */
function tissuePageLabel(rows: { y: number; items: PosItem[] }[]): string {
  const keys = ["description", "statement id", "sample id"];
  for (const key of keys) {
    for (const row of rows) {
      const items = [...row.items].sort((a, b) => a.x - b.x);
      const idx = items.findIndex((item) => item.str.toLowerCase().includes(key));
      if (idx < 0) continue;
      const right: string[] = [];
      let prevX = items[idx]!.x;
      for (const item of items.slice(idx + 1)) {
        if (item.x - prevX > 120 && right.length) break;
        if (/:\s*$/.test(item.str.trim()) && right.length) break;
        const text = item.str.trim();
        if (text) right.push(text);
        prevX = item.x;
      }
      const label = right.join(" ").trim();
      if (label) return label.slice(0, 80);
    }
  }
  return "";
}

/** When a row prints As Sampled and Dry Matter, keep the dry-matter number. */
function preferDryMatter(hit: TissueHit, rows: { y: number; items: PosItem[] }[]): TissueNutrient {
  let chosen = hit.nums[0]!;
  if (hit.nums.length >= 2) {
    let dryX: number | null = null;
    let sampledX: number | null = null;
    for (const row of rows) {
      if (Math.abs(row.y - hit.y) < 2 || Math.abs(row.y - hit.y) > 48) continue;
      for (const item of row.items) {
        const text = item.str.toLowerCase();
        if (/dry\s*matter/.test(text)) dryX = item.x;
        if (/as\s*sampled/.test(text)) sampledX = item.x;
      }
    }
    if (dryX != null && sampledX != null) {
      const near = hit.nums.filter((num) => Math.abs(num.x - dryX!) < 36).sort((a, b) => Math.abs(a.x - dryX!) - Math.abs(b.x - dryX!))[0];
      if (near) chosen = near;
    }
  }
  return { field: hit.field, value: chosen.value, unit: chosen.unit, method: "" };
}

/**
 * Tissue only. Pages stay separate (a 2000 shift is a new page).
 * A row report takes the first number to the right of each nutrient, or dry matter when both bases are printed.
 * Several samples on one page are kept only when their names sit above or below those columns.
 * Otherwise the closest nutrient header owns each value row, in print order.
 */
function parseTissueReport(rows: { y: number; items: PosItem[] }[]): TissueSample[] {
  const all: TissueSample[] = [];
  for (const page of tissuePages(rows)) {
    const hits = tissueRowHits(page);
    if (hits.length >= 3) {
      const multi = tissueMultiSamples(page, hits);
      if (multi && multi.length >= 2) { all.push(...multi); continue; }
      all.push({ label: tissuePageLabel(page), nutrients: hits.map((hit) => preferDryMatter(hit, page)) });
      continue;
    }
    all.push(...parseTissueColumns(page));
  }
  return all;
}

/** Label-then-value reports (one nutrient name, number to its right). Prefer this over column matching for free-form layouts. */
function parseLabelValue(rows: { y: number; items: PosItem[] }[]): { label: string; nutrients: { field: string; value: string; unit: string; method: string }[] }[] {
  const nutrients: { field: string; value: string; unit: string; method: string }[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const names = row.items.flatMap((item) => {
      const field = fieldFromText(item.str);
      return field && !field.startsWith("Base sat") ? [{ item, field }] : [];
    });
    if (names.length !== 1) continue;
    const name = names[0]!;
    if (seen.has(name.field)) continue;
    const right = row.items
      .filter((item) => item.x > name.item.x + 4 && numberIn(item.str) && !DEPTH_RE.test(item.str))
      .sort((a, b) => a.x - b.x);
    if (!right.length) continue;
    const hit = right[0]!;
    const value = numberIn(hit.str);
    if (!value) continue;
    const unit = unitOf(hit.str) || unitOf(name.item.str) || "";
    if (/%|meq|mmolc/.test(unit) && !name.field.startsWith("Base sat") && name.field !== "OM" && name.field !== "Soluble salts") continue;
    seen.add(name.field);
    nutrients.push({ field: name.field, value, unit, method: "" });
  }
  if (nutrients.length < 3) return [];
  return [{ label: "", nutrients }];
}

export function detectLayout(rows: { y: number; items: PosItem[] }[]): "table" | "namevalue" | null {
  const headerRows = rows.filter((row) => {
    const names = row.items.filter((item) => {
      const field = fieldFromText(item.str);
      return field && !field.startsWith("Base sat");
    });
    const nums = row.items.filter((item) => numberIn(item.str));
    return names.length >= 3 && nums.length < names.length / 2;
  });
  const headerBands: { y: number; items: PosItem[] }[][] = [];
  for (const row of [...headerRows].sort((a, b) => a.y - b.y)) {
    const band = headerBands.find((group) => Math.abs(group[0]!.y - row.y) < 20);
    if (band) band.push(row);
    else headerBands.push([row]);
  }

  if (headerBands.length === 1) {
    const band = headerBands[0]!;
    const header = { y: band[0]!.y, items: band.flatMap((row) => row.items) };
    const headerXs = header.items
      .filter((item) => {
        const field = fieldFromText(item.str);
        return field && !field.startsWith("Base sat");
      })
      .map((item) => item.x);
    const dataRows = rows.filter((row) => {
      if (band.some((headerRow) => headerRow.y === row.y)) return false;
      const nums = row.items.filter((item) => numberIn(item.str) && !DEPTH_RE.test(item.str));
      return nums.length >= 3;
    });
    if (dataRows.length >= 1) {
      let aligned = 0;
      for (const data of dataRows) {
        const nums = data.items.filter((item) => numberIn(item.str) && !DEPTH_RE.test(item.str));
        const hits = nums.filter((num) => headerXs.some((x) => Math.abs(num.x - x) < 22));
        if (hits.length >= Math.min(3, Math.ceil(nums.length * 0.6))) aligned += 1;
      }
      if (aligned >= Math.ceil(dataRows.length * 0.7)) return "table";
    }
  }

  // name-value only when there is no header row at all
  if (headerRows.length !== 0) return null;
  const nameValueRows = rows.filter((row) => {
    const names = row.items.filter((item) => fieldFromText(item.str));
    if (names.length < 1 || names.length > 2) return false;
    const nums = row.items.filter((item) => numberIn(item.str));
    if (nums.length < 1) return false;
    return names.some((name) => nums.some((num) => num.x > name.x + 4));
  });
  if (nameValueRows.length >= 4) return "namevalue";
  return null;
}

export function parseCleanTable(rows: { y: number; items: PosItem[] }[]): { label: string; nutrients: { field: string; value: string; unit: string; method: string }[] }[] {
  const headerField = (text: string): string | null => {
    const direct = fieldFromText(text);
    if (direct) return direct;
    return fieldFromText(text.replace(/\b(ppm|%|mg\/kg|meq\/100g|mmho\/cm|dS\/m|lb\/acre|lb\/ac|lbs\/acre|mmolc)\b/gi, " "));
  };
  const headerRows = rows.filter((row) => {
    const names = row.items.filter((item) => {
      const field = headerField(item.str);
      return field && !field.startsWith("Base sat");
    });
    const nums = row.items.filter((item) => numberIn(item.str));
    return names.length >= 3 && nums.length < names.length / 2;
  });
  const headerBands: { y: number; items: PosItem[] }[][] = [];
  for (const row of [...headerRows].sort((a, b) => a.y - b.y)) {
    const band = headerBands.find((group) => Math.abs(group[0]!.y - row.y) < 20);
    if (band) band.push(row);
    else headerBands.push([row]);
  }
  if (headerBands.length !== 1) return [];
  const headerBand = headerBands[0]!;
  const header = { y: headerBand[0]!.y, items: headerBand.flatMap((row) => row.items) };
  const cols = header.items
    .filter((item) => {
      const field = headerField(item.str);
      return field && !field.startsWith("Base sat");
    })
    .map((item) => ({ x: item.x, field: headerField(item.str)!, unit: unitOf(item.str) }))
    .sort((a, b) => a.x - b.x);
  if (cols.length < 3) return [];

  const firstColX = cols[0]!.x;
  const found: { y: number; label: string; nutrients: { field: string; value: string; unit: string; method: string }[] }[] = [];
  for (const data of rows) {
    if (headerBand.some((row) => row.y === data.y)) continue;
    const labelItem = data.items.find((item) => item.x < firstColX - 8 && !isUnitToken(item.str) && (!numberIn(item.str) || /^\d{1,3}$/.test(item.str.trim())));
    const label = labelItem?.str.trim() || "";
    const nutrients: { field: string; value: string; unit: string; method: string }[] = [];
    const used = new Set<PosItem>();
    for (const col of cols) {
      const candidates = data.items
        .filter((item) => !used.has(item) && numberIn(item.str) && !DEPTH_RE.test(item.str) && Math.abs(item.x - col.x) < 16)
        .sort((a, b) => Math.abs(a.x - col.x) - Math.abs(b.x - col.x));
      if (!candidates.length) continue;
      // Never let a leftmost 1-2 digit sample number become pH
      const hit = candidates.find((item) => !(col.field === "pH" && /^\d{1,2}$/.test(item.str.trim()) && item.x < 100));
      if (!hit) continue;
      used.add(hit);
      const unit = unitOf(hit.str) || col.unit || "";
      nutrients.push({ field: col.field, value: numberIn(hit.str), unit, method: "" });
    }
    if (nutrients.length >= 3) found.push({ y: data.y, label, nutrients });
  }
  found.sort((a, b) => a.y - b.y);
  return found.map(({ label, nutrients }) => ({ label, nutrients }));
}

export function parseNameValue(rows: { y: number; items: PosItem[] }[]): { label: string; nutrients: { field: string; value: string; unit: string; method: string }[] }[] {
  const nutrients: { field: string; value: string; unit: string; method: string }[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const named = row.items
      .map((item) => ({ item, field: fieldFromText(item.str) }))
      .filter((entry): entry is { item: PosItem; field: string } => !!entry.field && !entry.field.startsWith("Base sat"))
      .sort((a, b) => a.item.x - b.item.x);
    if (!named.length || named.length > 2 || row.items.length > 6) continue;
    for (let i = 0; i < named.length; i += 1) {
      const name = named[i]!;
      if (seen.has(name.field)) continue;
      const nextX = named[i + 1]?.item.x ?? Infinity;
      const right = row.items
        .filter((item) => item.x > name.item.x + 4 && item.x < nextX && numberIn(item.str) && !DEPTH_RE.test(item.str))
        .sort((a, b) => a.x - b.x);
      if (!right.length) continue;
      const hit = right[0]!;
      const value = numberIn(hit.str);
      if (!value) continue;
      const unit = unitOf(hit.str) || unitOf(name.item.str) || "";
      seen.add(name.field);
      nutrients.push({ field: name.field, value, unit, method: "" });
    }
  }
  if (nutrients.length < 3) return [];
  return [{ label: "", nutrients }];
}

function soilLocalIsSane(samples: { nutrients: { field: string; value: string; unit: string }[] }[]): boolean {
  if (!samples.length) return false;
  for (const sample of samples) {
    const ph = sample.nutrients.find((n) => n.field === "pH");
    if (ph) {
      const val = parseFloat(ph.value);
      if (!Number.isFinite(val) || val < 3 || val > 10 || /^\d{1,2}$/.test(ph.value.trim())) return false;
    }
    for (const n of sample.nutrients) {
      if (n.field === "pH" || n.field === "OM" || n.field === "Soluble salts" || n.field.startsWith("Base sat")) continue;
      if (/%|meq|mmolc/i.test(n.unit)) return false;
    }
  }
  return true;
}

/** Prefer stacked header (Ward) first. Partial reads return empty so the model reads it. */
function chooseSoilSamples(rows: { y: number; items: PosItem[] }[]): { label: string; nutrients: { field: string; value: string; unit: string; method: string }[] }[] {
  const stacked = parseStackedTable(rows);
  if (stacked.length && stacked.every((s) => s.nutrients.length >= 8)) return stacked;
  const layout = detectLayout(rows);
  if (layout === "table") {
    const table = parseCleanTable(rows);
    if (table.length && table.every((s) => s.nutrients.length >= 4) && soilLocalIsSane(table)) return table;
  }
  if (layout === "namevalue") {
    const named = parseNameValue(rows);
    if (named.length && named[0]!.nutrients.length >= 5 && soilLocalIsSane(named)) return named;
  }
  return [];
}

/** Stacked-header table (Ward): collect nutrient names from all nearby header rows, match by x. Accept only a full read. */
function parseStackedTable(rows: { y: number; items: PosItem[] }[]): { label: string; nutrients: { field: string; value: string; unit: string; method: string }[] }[] {
  const dataRows = rows.filter((row) => {
    const nums = row.items.filter((item) => numberIn(item.str) && !DEPTH_RE.test(item.str));
    return nums.length >= 6;
  });
  if (!dataRows.length) return [];
  const found: { y: number; headerY: number; nutrients: { field: string; value: string; unit: string; method: string }[] }[] = [];
  for (const data of dataRows) {
    const headerRows = rows.filter((row) => Math.abs(row.y - data.y) > 2 && Math.abs(row.y - data.y) < 100 && row.items.filter((item) => numberIn(item.str)).length < 4);
    const cols: { x: number; field: string; unit: string }[] = [];
    for (const header of headerRows) {
      for (const item of header.items) {
        const field = fieldFromText(item.str);
        if (!field) continue;
        const unit = unitOf(item.str);
        const near = cols.find((col) => Math.abs(col.x - item.x) < 16);
        if (near) { if (field === "Buffer pH" || field.startsWith("Base sat")) near.field = field; if (unit) near.unit = unit; }
        else cols.push({ x: item.x, field, unit });
      }
    }
    for (const header of headerRows) {
      for (const item of header.items) {
        const bare = item.str.trim();
        if (!/^(ppm|lb\/a|lbs\/acre|lb\/acre|lb\/ac|mg\/kg|mmho\/cm|dS\/m)$/i.test(bare)) continue;
        let best: { x: number; field: string; unit: string } | null = null;
        let bestDx = 18;
        for (const col of cols) {
          const dx = Math.abs(col.x - item.x);
          if (dx < bestDx) { best = col; bestDx = dx; }
        }
        if (best && !best.unit) best.unit = bare;
      }
    }
    if (cols.length < 6) continue;
    cols.sort((a, b) => a.x - b.x);
    const nutrients: { field: string; value: string; unit: string; method: string }[] = [];
    const used = new Set<PosItem>();
    for (const col of cols) {
      const candidates = data.items.filter((item) => !used.has(item) && numberIn(item.str) && Math.abs(item.x - col.x) < 20);
      if (!candidates.length) continue;
      const hit = candidates.sort((a, b) => Math.abs(a.x - col.x) - Math.abs(b.x - col.x))[0]!;
      used.add(hit);
      if (nutrients.some((row) => row.field === col.field)) continue;
      const unit = unitOf(hit.str) || col.unit || "";
      const near = rows.filter((row) => Math.abs(row.y - data.y) > 1 && Math.abs(row.y - data.y) < 100);
      nutrients.push({ field: col.field, value: numberIn(hit.str), unit, method: methodForColumn(near, col.x) });
    }
    if (nutrients.length >= 8) {
      const headerY = headerRows.reduce((best, row) => Math.abs(row.y - data.y) < Math.abs(best - data.y) ? row.y : best, headerRows[0]?.y ?? data.y);
      found.push({ y: data.y, headerY, nutrients });
    }
  }
  const down = found.length ? found[0]!.y - found[0]!.headerY : 1;
  found.sort((a, b) => down > 0 ? a.y - b.y : b.y - a.y);
  return found.map(({ nutrients }) => ({ label: "", nutrients }));
}

/** Positioned items to samples. Depth-row reports bind each value to the name below it. Free-form reports prefer label-then-value; multi-sample tables stay column-faithful. Blank cells omitted. */
export function parsePositionedLab(items: PosItem[], kind: LabKind): LabRead | null {
  const clean = items.filter((item) => item.str.trim());
  if (!clean.length) return null;
  const rows = rowsOfItems(clean);
  const depthLabels = new Set<string>();
  for (const item of clean) {
    if (!DEPTH_RE.test(item.str)) continue;
    const label = depthOf(item.str);
    if (!label || label.length > 10) continue;
    const m = label.match(/^(\d+)-(\d+)"$/);
    if (!m) continue;
    const a = Number(m[1]), b = Number(m[2]);
    if (a < 48 && b <= 48 && b > a) depthLabels.add(label);
  }
  const samples = kind === "tissue" ? parseTissueReport(rows) : (depthLabels.size >= 2 ? parseDepthRows(rows) : chooseSoilSamples(rows));
  if (!samples.length) return null;
  // Doubt on free-form or clean-table soil → null so the LLM runs
  if (kind === "soil" && depthLabels.size < 2 && !soilLocalIsSane(samples)) return null;
  return normalizeLabRead({ samples }, kind);
}

/**
 * Local read only for layouts already proven right:
 * - tissue (Agro-One style)
 * - depth-layer soil (Agvise style, 2+ real depth labels)
 * - stacked full table (Ward style, every sample has >=8 nutrients)
 * Everything else returns null so the AI reader runs.
 */
export function provenLocalRead(items: PosItem[], kind: LabKind): LabRead | null {
  const clean = items.filter((item) => item.str.trim());
  if (!clean.length) return null;
  const rows = rowsOfItems(clean);
  if (kind === "tissue") {
    const samples = parseTissueReport(rows);
    if (!samples.length) return null;
    const read = normalizeLabRead({ samples }, kind);
    // Petiole N, P, K, Ca, Mg, and S are printed in %. The soil unit rule does not apply.
    if (readIsSparse(read) || read.samples.length === 0 || read.samples.length > 40) return null;
    return read;
  }
  const depthLabels = new Set<string>();
  for (const item of clean) {
    if (!DEPTH_RE.test(item.str)) continue;
    if (item.str.trim().length > 24) continue;
    if (!/(?:"|''|\bin\b|inch|\bcm\b)/i.test(item.str)) continue;
    const label = depthOf(item.str);
    if (!label || label.length > 10) continue;
    const m = label.match(/^(\d+)-(\d+)"$/);
    if (!m) continue;
    const a = Number(m[1]), b = Number(m[2]);
    if (a < 48 && b <= 48 && b > a) depthLabels.add(label);
  }
  if (depthLabels.size >= 2) {
    const samples = parseDepthRows(rows);
    if (!samples.length) return null;
    const read = normalizeLabRead({ samples }, kind);
    return localReadPassesGate(read) ? read : null;
  }
  const stacked = parseStackedTable(rows);
  if (!(stacked.length && stacked.every((s) => s.nutrients.length >= 16))) return null;
  if (detectLayout(rows) !== "table") return null;
  const table = parseCleanTable(rows);
  if (table.length !== stacked.length) return null;
  const main = new Set(["P", "K", "Ca", "Mg", "Na", "S", "Zn", "Mn", "Fe", "Cu", "B"]);
  const same = (a: string, b: string) => {
    const na = numberIn(a), nb = numberIn(b);
    return na === nb || (na !== "" && nb !== "" && parseFloat(na) === parseFloat(nb));
  };
  const agrees = (rows: typeof table) => {
    for (let i = 0; i < stacked.length; i += 1) {
      for (const field of main) {
        const left = stacked[i]!.nutrients.find((n) => n.field === field);
        const right = rows[i]!.nutrients.find((n) => n.field === field);
        if (!left || !right) continue;
        if (!same(left.value, right.value)) return false;
      }
    }
    return true;
  };
  const ordered = agrees(table) ? table : [...table].reverse();
  if (!agrees(ordered)) return null;
  const named = parseNameValue(rows);
  if (named.length && named[0]!.nutrients.length) {
    for (const field of main) {
      const left = stacked[0]!.nutrients.find((n) => n.field === field);
      const right = named[0]!.nutrients.find((n) => n.field === field);
      if (!left || !right) continue;
      if (!same(left.value, right.value)) return null;
    }
  }
  const read = normalizeLabRead({ samples: stacked }, kind);
  if (!read.samples.length || read.samples.some((sample) => sample.fields.length < 16)) return null;
  const unitful = read.samples.every((sample) =>
    sample.fields.filter((f) => main.has(f.field) && f.unit.trim()).length >= 4,
  );
  if (!unitful) return null;
  return localReadPassesGate(read) ? read : null;
}

/**
 * Join page-sized reads. The same printed sample name stays one sample.
 * A page that does not name its sample stays on its own.
 * Propagates the first non-empty labName / reportDate / stage.
 */
export function combineLabReads(chunks: unknown[], kind: LabKind): LabRead {
  const samples: { label: string; nutrients: unknown[]; date?: string }[] = [];
  let labName = "";
  let reportDate = "";
  let stage = "";
  for (const chunk of chunks) {
    const root = asRecord(chunk);
    if (!labName) labName = textOf(root?.labName, 80);
    if (!reportDate) reportDate = textOf(root?.reportDate, 40);
    if (!stage) stage = textOf(root?.stage, 40);
    const list = Array.isArray(root?.samples) ? root.samples : [];
    for (const item of list) {
      const sample = asRecord(item);
      if (!sample) continue;
      const nutrients = Array.isArray(sample.nutrients) ? sample.nutrients.slice() : [];
      const label = textOf(sample.label, 200);
      const date = textOf(sample.date, 40);
      if (label) {
        const existing = samples.find((row) => row.label.toLowerCase() === label.toLowerCase());
        if (existing) {
          existing.nutrients.push(...nutrients);
          if (!existing.date && date) existing.date = date;
        } else samples.push({ label, nutrients, ...(date ? { date } : {}) });
        continue;
      }
      // A page that does not name its sample stays on its own. Do not attach it to a named sample.
      samples.push({ label, nutrients, ...(date ? { date } : {}) });
    }
  }
  const merged = { samples, ...(labName ? { labName } : {}), ...(reportDate ? { reportDate } : {}), ...(stage ? { stage } : {}) };
  return normalizeLabRead(merged, kind);
}

/** A text-model read with almost no nutrients is treated as NOT FOUND and sent to vision. */
export function readIsSparse(read: LabRead): boolean {
  return read.samples.reduce((count, sample) => count + sample.fields.length, 0) < 3;
}

const MAIN_NUTRIENTS = new Set(["P", "K", "Ca", "Mg", "Na", "S", "Zn", "Mn", "Fe", "Cu", "B", "Cl", "N", "Nitrate-N", "Olsen P", "Bray P", "Mehlich P"]);

/** True only when a local read is safe to show as confident. Otherwise the AI reader must run. */
export function localReadPassesGate(read: LabRead | null): boolean {
  if (!read || readIsSparse(read)) return false;
  if (read.samples.length === 0 || read.samples.length > 40) return false;
  let total = 0;
  for (const sample of read.samples) {
    total += sample.fields.length;
    const ph = sample.fields.find((f) => f.field === "pH");
    if (ph) {
      const val = parseFloat(ph.value);
      if (!Number.isFinite(val) || val < 3 || val > 10 || /^\d{1,2}$/.test(ph.value.trim())) return false;
    }
    for (const field of sample.fields) {
      if (MAIN_NUTRIENTS.has(field.field) && /%|meq|mmolc/i.test(field.unit)) return false;
    }
  }
  // Plausible sample count: average at least 3 nutrients per sample
  if (total / read.samples.length < 3) return false;
  return true;
}

const READ_CACHE = new Map<string, LabRead>();

export async function hashLabPdf(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data.slice(0));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function cacheStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function cacheKey(hash: string, kind: LabKind): string {
  return `${READER_VERSION}:${kind}:${hash}`;
}

/** A repeated upload of the same PDF. Only a model result is reused. A previous local read is recomputed. */
export function cachedLabRead(hash: string, kind: LabKind): LabRead | null {
  if (!/^[a-f0-9]{64}$/i.test(hash)) return null;
  const key = cacheKey(hash, kind);
  const memory = READ_CACHE.get(key);
  if (memory) {
    const source = (memory as LabRead & { source?: string }).source;
    if (source !== "model") return null;
    return memory;
  }
  const raw = cacheStorage()?.getItem(`fv-lab:${key}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { source?: string };
    if (parsed.source !== "model") return null;
    const read = normalizeLabRead(parsed, kind);
    if (readIsSparse(read)) return null;
    const tagged = Object.assign(read, { source: parsed.source });
    READ_CACHE.set(key, tagged);
    return tagged;
  } catch {
    return null;
  }
}

export function rememberLabRead(hash: string, kind: LabKind, read: LabRead, source: "proven" | "model" = "model"): void {
  if (!/^[a-f0-9]{64}$/i.test(hash) || readIsSparse(read)) return;
  const key = cacheKey(hash, kind);
  const tagged = { ...read, source };
  READ_CACHE.set(key, tagged as LabRead);
  const payload = JSON.stringify({
    source,
    ...(read.labName ? { labName: read.labName } : {}),
    ...(read.reportDate ? { reportDate: read.reportDate } : {}),
    ...(read.stage ? { stage: read.stage } : {}),
    samples: read.samples.map((sample) => ({
      label: sample.label,
      ...(sample.date ? { date: sample.date } : {}),
      nutrients: sample.fields.map((row) => ({
        field: row.field,
        value: row.value,
        unit: row.unit,
        method: row.method,
      })),
    })),
  });
  try {
    cacheStorage()?.setItem(`fv-lab:${key}`, payload);
  } catch {
    /* The in-memory copy is enough when storage is full. */
  }
}

/**
 * Detect petiole vs blade/leaf from the report's own wording.
 * Defaults to petiole if the report does not say.
 */
export function detectTissueType(text: string): "petiole" | "blade" {
  const lower = text.toLowerCase();
  if (/\bpetioles?\b/.test(lower)) return "petiole";
  if (/\b(blades?|leafs?|ear[\s-]?leafs?|leaf[\s-]?blades?)\b/.test(lower)) return "blade";
  return "petiole";
}

/** True when the extracted text looks like a soil report and not a petiole or blade report. */
export function looksLikeSoilReport(text: string): boolean {
  const lower = text.toLowerCase();
  const hasTissueWord = /\bpetioles?\b/.test(lower) || /\b(blades?|leafs?|ear[\s-]?leafs?|leaf[\s-]?blades?)\b/.test(lower);
  const soilIndicators = [
    /\bcec\b/,
    /organic matter/,
    /buffer ph/,
    /base sat/,
    /meq\/100g/,
    /mmho\/cm/,
    /soluble salts/,
    /\bolsen\b/,
    /\bbray\b/,
    /\bmehlich\b/,
    /soil analysis/,
    /soil report/,
    /soil health/,
    /soil test/,
  ];
  const soilHits = soilIndicators.filter((re) => re.test(lower)).length;
  if (soilHits >= 2) return true;
  if (hasTissueWord) return false;
  return /\bsoil report\b/.test(lower) || soilHits >= 1;
}

export const SOIL_IN_PETIOLE_WARNING = "This looks like a soil report, not a petiole report. Add it under Soil.";
export const PETIOLE_IN_SOIL_WARNING = "This looks like a petiole report. Add it under Petiole.";

const RANGE_RE = /(\d+(?:\.\d+)?)\s*[–-]\s*(\d+(?:\.\d+)?)/g;
const NAME_RE = /\b(nitrogen|phosphorus|potassium|calcium|magnesium|sulfur|sulphur|zinc|boron|manganese|iron|copper)\b|\(([npk]|ca|mg|s|zn|b|mn|fe|cu)\)/gi;

function keyOf(raw: string): string | null {
  const token = raw.toLowerCase().replace(/[()]/g, "");
  const map: Record<string, string> = {
    nitrogen: "N", n: "N",
    phosphorus: "P", p: "P",
    potassium: "K", k: "K",
    calcium: "Ca", ca: "Ca",
    magnesium: "Mg", mg: "Mg",
    sulfur: "S", sulphur: "S", s: "S",
    zinc: "Zn", zn: "Zn",
    boron: "B", b: "B",
    manganese: "Mn", mn: "Mn",
    iron: "Fe", fe: "Fe",
    copper: "Cu", cu: "Cu",
  };
  return map[token] ?? null;
}

const SYMBOL_RE = /(?:^|[\s|(])([NPK]|Ca|Mg|S|Zn|B|Mn|Fe|Cu)(?=[\s)|,]|$)/gi;

function rangesOn(line: string): RegExpMatchArray[] {
  return [...line.matchAll(new RegExp(RANGE_RE.source, "g"))];
}

function namesOn(line: string): { key: string; index: number }[] {
  const hits: { key: string; index: number }[] = [];
  for (const match of line.matchAll(new RegExp(NAME_RE.source, "gi"))) {
    const key = keyOf(match[1] || match[2] || match[0] || "");
    if (!key) continue;
    hits.push({ key, index: match.index ?? 0 });
  }
  for (const match of line.matchAll(new RegExp(SYMBOL_RE.source, "gi"))) {
    const raw = match[1] || "";
    const key = keyOf(raw);
    if (!key) continue;
    const index = (match.index ?? 0) + Math.max(0, match[0].lastIndexOf(raw));
    if (hits.some((hit) => hit.key === key && Math.abs(hit.index - index) <= 4)) continue;
    hits.push({ key, index });
  }
  hits.sort((a, b) => a.index - b.index);
  return hits;
}

function loneNumber(line: string): string | null {
  const match = line.match(/^\s*(\d+(?:\.\d+)?)\s*$/);
  return match?.[1] ?? null;
}

/** Drop trailing zeros so 5.00–6.00 and 2.25–4.00 read as 5–6 and 2.25–4. Dash ranges stay as printed. */
function trimPrintedNum(raw: string): string {
  if (!raw.includes(".")) return raw;
  return raw.replace(/0+$/, "").replace(/\.$/, "");
}

function isBlankOrRule(line: string): boolean {
  const trimmed = line.trim();
  return !trimmed || /^\|?\s*-{2,}/.test(trimmed);
}

/** A markdown continuation row (no nutrient name) is not the next sample line. */
function isSkippable(line: string): boolean {
  if (isBlankOrRule(line)) return true;
  const trimmed = line.trim();
  return trimmed.startsWith("|") && namesOn(line).length === 0 && !loneNumber(line);
}

function nearestLone(lines: string[], start: number, step: -1 | 1, limit = 6): string | null {
  for (let n = 1; n <= limit; n++) {
    const line = lines[start + step * n] ?? "";
    if (isSkippable(line)) continue;
    const lone = loneNumber(line);
    if (lone) return lone;
    return null;
  }
  return null;
}

function printedRangeText(value: unknown): string {
  const raw = textOf(value, 48);
  const match = raw.match(/(\d+(?:\.\d+)?)\s*[–-]\s*(\d+(?:\.\d+)?)/);
  if (!match) return "";
  return `${match[1]}–${match[2]}`;
}

/** A printed range stays with the nutrient named just before it, never the next name on the line. */
export function printedRangeMap(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = text.split(/\n/);
  const claim = (key: string, lo: string, hi: string) => {
    if (!key || out[key]) return;
    out[key] = `${lo}–${hi}`;
  };
  const isCommentRange = (line: string): boolean => {
    const l = line.toLowerCase();
    if (/\brange\b|\bsufficiency\b|\bnormal\b|\boptimum\b|\bdesired\b|\btarget\b/.test(l)) return false;
    return /\blbs?\b|\bgypsum\b|\brecommend\b|\bapply\b|\bapplication\b|\bton\b|\bacre\b|\bcomment\b/.test(l);
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (isCommentRange(line)) continue;
    const names = namesOn(line);
    const ranges = rangesOn(line);
    if (names.length && ranges.length) {
      for (const range of ranges) {
        const start = range.index ?? 0;
        const before = names.filter((name) => name.index < start);
        const name = before[before.length - 1];
        if (!name) continue;
        if (start - name.index > 48) continue;
        claim(name.key, range[1] ?? "", range[2] ?? "");
      }
      continue;
    }
    if (!ranges.length || names.length) continue;
    let prior: { key: string }[] | null = null;
    for (let j = i - 1; j >= 0 && i - j <= 3; j--) {
      const prevNames = namesOn(lines[j] ?? "");
      if (prevNames.length && !rangesOn(lines[j] ?? "").length) {
        prior = prevNames;
        break;
      }
    }
    if (!prior) continue;
    const keys: string[] = [];
    for (const hit of prior) if (!keys.includes(hit.key)) keys.push(hit.key);
    if (keys.length === ranges.length || (keys.length === 1 && ranges.length === 1)) {
      const width = Math.min(keys.length, ranges.length);
      for (let n = 0; n < width; n++) claim(keys[n] ?? "", ranges[n]?.[1] ?? "", ranges[n]?.[2] ?? "");
    }
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (isCommentRange(line)) continue;
    const names = namesOn(line);
    const keys: string[] = [];
    for (const hit of names) if (!keys.includes(hit.key)) keys.push(hit.key);
    if (keys.length !== 1) continue;
    const key = keys[0] ?? "";
    if (!key || out[key]) continue;
    const rowNums = line.match(/\d+(?:\.\d+)?/g) ?? [];
    const lo = (rowNums.length === 1 ? rowNums[0] : null) ?? nearestLone(lines, i, -1);
    const hi = nearestLone(lines, i, 1);
    if (!lo || !hi) continue;
    claim(key, trimPrintedNum(lo), trimPrintedNum(hi));
  }
  return out;
}

export function attachPrintedRanges(read: LabRead, text: string): LabRead {
  const found = printedRangeMap(text);
  if (!Object.keys(found).length) return read;
  return {
    ...read,
    samples: read.samples.map((sample) => ({
      ...sample,
      fields: sample.fields.map((field) => {
        if (field.rangeText?.trim()) return field;
        const rangeText = found[field.nutrient];
        return rangeText ? { ...field, rangeText } : field;
      }),
    })),
  };
}

/** Same positive matches as detectTissueType. Null when the report names neither tissue. */
export function detectTissue(text: string): "petiole" | "blade" | null {
  const lower = text.toLowerCase();
  if (/\bpetioles?\b/.test(lower)) return "petiole";
  if (/\b(blades?|leafs?|ear[\s-]?leafs?|leaf[\s-]?blades?)\b/.test(lower)) return "blade";
  return null;
}

/** Veraison wins over bloom. Empty when the stage text names neither. */
export function timingFromStage(stage: string | null | undefined): "bloom" | "veraison" | "" {
  const text = (stage ?? "").toLowerCase();
  if (text.includes("veraison")) return "veraison";
  if (text.includes("bloom")) return "bloom";
  return "";
}
