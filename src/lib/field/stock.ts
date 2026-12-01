import { MACRO, MICRO, type Nutrient } from "./budget.ts";

export const STOCK_NUTRIENTS = [...MACRO, ...MICRO] as Nutrient[];

export type BottleForm = "liquid" | "dry";
export const LIQUID_UNITS = ["gal", "qt", "L", "fl oz"] as const;
export const DRY_UNITS = ["lb", "kg", "oz", "g"] as const;
export type LiquidUnit = (typeof LIQUID_UNITS)[number];
export type DryUnit = (typeof DRY_UNITS)[number];
export type SizeUnit = LiquidUnit | DryUnit;

export type StockBottle = {
  id: string;
  name: string;
  brand: string;
  form: BottleForm;
  size: number;
  unit: SizeUnit;
  /** Containers on hand. */
  onHand: number;
  /** Guaranteed analysis, percent by weight. Missing or blank is 0. */
  analysis: Record<Nutrient, number>;
  /** Pounds per gallon. Liquids only. */
  density: number | null;
  notes: string;
  sample: boolean;
  updatedAt: string;
  /** Stage name when this jug is on pace to run out. Shown only while stock is low. */
  runsOut?: string;
  /** Grower shelf photo. Never a product-label image. */
  photo?: string;
  /** Soft-delete stamp. Present means the product is removed from Stock. */
  deletedAt?: string | null;
  /** How the label states phosphorus and potassium. Missing means P and K stay off the plan. */
  pkBasis?: "elemental" | "oxide";
};

const SAMPLE_KELP = "sample-bottle-kelp";
const SAMPLE_GYPSUM = "sample-bottle-gypsum";
const SAMPLE_FISH = "sample-bottle-fish";
const SAMPLE_SOLUBOR = "sample-bottle-solubor";
const SAMPLE_CALCIUM = "sample-bottle-calcium";

function zeros(): Record<Nutrient, number> {
  return { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, S: 0, Zn: 0, B: 0, Mn: 0, Fe: 0, Cu: 0 };
}

function analysis(partial: Partial<Record<Nutrient, number>>): Record<Nutrient, number> {
  return { ...zeros(), ...partial };
}

/** Five inventory rows marked Sample. Missing ids are added. The original kelp jug is refreshed once. */
export function sampleBottles(now: string): StockBottle[] {
  return [
    {
      id: SAMPLE_KELP,
      name: "Kelp extract",
      brand: "Sample",
      form: "liquid",
      size: 2.5,
      unit: "gal",
      onHand: 0.16,
      analysis: analysis({ K: 1 }),
      density: 8.6,
      notes: "Sample",
      sample: true,
      updatedAt: now,
      runsOut: "veraison",
      pkBasis: "oxide",
    },
    {
      id: SAMPLE_GYPSUM,
      name: "Gypsum",
      brand: "Sample",
      form: "dry",
      size: 50,
      unit: "lb",
      onHand: 4,
      analysis: analysis({ Ca: 23, S: 18 }),
      density: null,
      notes: "Sample",
      sample: true,
      updatedAt: now,
      pkBasis: "elemental",
    },
    {
      id: SAMPLE_FISH,
      name: "Fish hydrolysate",
      brand: "Sample",
      form: "liquid",
      size: 5,
      unit: "gal",
      onHand: 0.46,
      analysis: analysis({ N: 2, P: 4, K: 1, Fe: 1 }),
      density: 9.2,
      notes: "Sample",
      sample: true,
      updatedAt: now,
      pkBasis: "oxide",
    },
    {
      id: SAMPLE_SOLUBOR,
      name: "Solubor",
      brand: "Sample",
      form: "dry",
      size: 25,
      unit: "lb",
      onHand: 0.12,
      analysis: analysis({ B: 20.5 }),
      density: null,
      notes: "Sample",
      sample: true,
      updatedAt: now,
      runsOut: "bloom",
      pkBasis: "elemental",
    },
    {
      id: SAMPLE_CALCIUM,
      name: "Calcium nitrate",
      brand: "Sample",
      form: "dry",
      size: 50,
      unit: "lb",
      onHand: 2,
      analysis: analysis({ N: 15.5, Ca: 19 }),
      density: null,
      notes: "Sample",
      sample: true,
      updatedAt: now,
      pkBasis: "elemental",
    },
  ];
}

export function seedSampleBottles(current: readonly StockBottle[], now: string): StockBottle[] {
  const samples = sampleBottles(now);
  const byId = new Map(current.map((bottle) => [bottle.id, bottle]));
  let changed = false;
  for (const sample of samples) {
    const have = byId.get(sample.id);
    if (!have) {
      byId.set(sample.id, sample);
      changed = true;
      continue;
    }
    if (sample.id === SAMPLE_KELP && have.sample && have.onHand === 3 && have.size === 2.5 && !have.runsOut) {
      byId.set(sample.id, sample);
      changed = true;
      continue;
    }
    if (have.sample && !have.pkBasis && sample.pkBasis) {
      byId.set(sample.id, { ...have, pkBasis: sample.pkBasis });
      changed = true;
    }
  }
  if (!changed) return current as StockBottle[];
  const sampleIds = new Set(samples.map((item) => item.id));
  const head = samples.map((item) => byId.get(item.id)).filter((item): item is StockBottle => !!item);
  const tail = current.filter((item) => !sampleIds.has(item.id));
  return [...head, ...tail];
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function percent(value: unknown): number {
  const n = num(value);
  if (n == null || n < 0 || n > 100) return 0;
  return n;
}

function unitFor(form: BottleForm, value: unknown): SizeUnit {
  const list = form === "liquid" ? LIQUID_UNITS : DRY_UNITS;
  return (list as readonly string[]).includes(String(value)) ? (value as SizeUnit) : list[0];
}

export function normalizeBottles(value: unknown): StockBottle[] {
  if (!Array.isArray(value)) return [];
  const out: StockBottle[] = [];
  for (const row of value) {
    if (!row || typeof row !== "object") continue;
    const raw = row as Partial<StockBottle> & { analysis?: Partial<Record<Nutrient, unknown>> };
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!id || !name) continue;
    const form: BottleForm = raw.form === "dry" ? "dry" : "liquid";
    const size = num(raw.size);
    const onHand = num(raw.onHand);
    if (size == null || size <= 0 || onHand == null || onHand < 0) continue;
    const nutrients = zeros();
    for (const key of STOCK_NUTRIENTS) nutrients[key] = percent(raw.analysis?.[key]);
    const density = form === "liquid" ? num(raw.density) : null;
    const pkBasis = raw.pkBasis === "elemental" || raw.pkBasis === "oxide" ? raw.pkBasis : undefined;
    out.push({
      id,
      name: name.slice(0, 80),
      brand: typeof raw.brand === "string" ? raw.brand.trim().slice(0, 40) : "",
      form,
      size,
      unit: unitFor(form, raw.unit),
      onHand,
      analysis: nutrients,
      density: density != null && density > 0 ? density : null,
      notes: typeof raw.notes === "string" ? raw.notes.trim().slice(0, 200) : "",
      sample: raw.sample === true,
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
      runsOut: typeof raw.runsOut === "string" && raw.runsOut.trim() ? raw.runsOut.trim().slice(0, 24) : undefined,
      photo: typeof raw.photo === "string" && raw.photo.startsWith("data:image/") && raw.photo.length < 180000 ? raw.photo : undefined,
      deletedAt: typeof raw.deletedAt === "string" ? raw.deletedAt : raw.deletedAt === null ? null : undefined,
      ...(pkBasis ? { pkBasis } : {}),
    });
  }
  return out;
}

/** Live stock only. A deleted product stays in the book so past Apply sends keep their history. */
export function activeBottles(bottles: readonly StockBottle[]): StockBottle[] {
  return bottles.filter((bottle) => !bottle.deletedAt);
}

export type BottleDraft = {
  name: string;
  brand: string;
  form: BottleForm;
  size: string;
  unit: SizeUnit;
  onHand: string;
  analysis: Record<Nutrient, string>;
  density: string;
  notes: string;
  pkBasis: "elemental" | "oxide" | "unknown";
};

export function emptyDraft(): BottleDraft {
  return {
    name: "",
    brand: "",
    form: "liquid",
    size: "",
    unit: "gal",
    onHand: "",
    analysis: analysisDraft(zeros()),
    density: "",
    notes: "",
    pkBasis: "unknown",
  };
}

export function analysisDraft(values: Record<Nutrient, number>): Record<Nutrient, string> {
  const out = {} as Record<Nutrient, string>;
  for (const key of STOCK_NUTRIENTS) out[key] = values[key] > 0 ? String(values[key]) : "";
  return out;
}

export function draftFromBottle(bottle: StockBottle): BottleDraft {
  return {
    name: bottle.name,
    brand: bottle.brand,
    form: bottle.form,
    size: String(bottle.size),
    unit: bottle.unit,
    onHand: String(bottle.onHand),
    analysis: analysisDraft(bottle.analysis),
    density: bottle.density != null ? String(bottle.density) : "",
    notes: bottle.notes,
    pkBasis: bottle.pkBasis === "elemental" || bottle.pkBasis === "oxide" ? bottle.pkBasis : "unknown",
  };
}

function parsePercent(raw: string): { ok: true; value: number } | { ok: false } {
  const text = raw.trim();
  if (!text) return { ok: true, value: 0 };
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0 || n > 100) return { ok: false };
  return { ok: true, value: n };
}

export function readBottle(draft: BottleDraft, id: string, now: string, sample = false): { ok: true; bottle: StockBottle } | { ok: false; reason: string } {
  const name = draft.name.trim();
  if (!name) return { ok: false, reason: "Name the product." };
  const size = Number(draft.size);
  if (!Number.isFinite(size) || size <= 0) return { ok: false, reason: "Container size must be greater than 0." };
  const onHand = draft.onHand.trim() === "" ? 0 : Number(draft.onHand);
  if (!Number.isFinite(onHand) || onHand < 0) return { ok: false, reason: "Amount on hand is 0 or more." };
  const nutrients = zeros();
  for (const key of STOCK_NUTRIENTS) {
    const parsed = parsePercent(draft.analysis[key] ?? "");
    if (!parsed.ok) return { ok: false, reason: "Percents are 0 to 100." };
    nutrients[key] = parsed.value;
  }
  let density: number | null = null;
  if (draft.form === "liquid" && draft.density.trim() !== "") {
    const n = Number(draft.density);
    if (!Number.isFinite(n) || n <= 0) return { ok: false, reason: "Density is pounds per gallon." };
    density = n;
  }
  const units = draft.form === "liquid" ? LIQUID_UNITS : DRY_UNITS;
  const unit = (units as readonly string[]).includes(draft.unit) ? draft.unit : units[0];
  const pkBasis = draft.pkBasis === "oxide" || draft.pkBasis === "elemental" ? draft.pkBasis : undefined;
  return {
    ok: true,
    bottle: {
      id,
      name: name.slice(0, 80),
      brand: draft.brand.trim().slice(0, 40),
      form: draft.form,
      size,
      unit,
      onHand,
      analysis: nutrients,
      density,
      notes: draft.notes.trim().slice(0, 200),
      sample,
      updatedAt: now,
      ...(pkBasis ? { pkBasis } : {}),
    },
  };
}

/** Missing or anything other than elemental or oxide is "not sure": P and K stay off the plan. */
export function basisForProduct(pkBasis: StockBottle["pkBasis"] | "unknown" | null | undefined): "elemental" | "oxide" | "unknown" {
  return pkBasis === "elemental" || pkBasis === "oxide" ? pkBasis : "unknown";
}

export function defaultPkBasis(name: string, analysis: { P?: number; K?: number }): "elemental" | "oxide" | "unknown" {
  if (/\d+\s*-\s*\d+\s*-\s*\d+/.test(name) || (analysis.P ?? 0) > 0 || (analysis.K ?? 0) > 0) return "oxide";
  return "unknown";
}

function trimNum(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

/** N-P-K plus any other nutrient that is not zero. */
export function nutrientSummary(bottle: Pick<StockBottle, "analysis">): string {
  const a = bottle.analysis;
  const npk = a.N > 0 || a.P > 0 || a.K > 0 ? `${trimNum(a.N)}-${trimNum(a.P)}-${trimNum(a.K)}` : "";
  const rest = (["Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"] as const)
    .filter((key) => a[key] > 0)
    .map((key) => `${key} ${trimNum(a[key])}%`);
  const text = [npk, ...rest].filter(Boolean).join(" · ");
  return text || "No analysis";
}

export function bottleSize(bottle: Pick<StockBottle, "size" | "unit" | "onHand">): string {
  return `${trimNum(bottle.size)} ${bottle.unit} · ${trimNum(bottle.onHand)} on hand`;
}

const MICRO_KEYS = ["Zn", "B", "Mn", "Fe", "Cu"] as const;
const SECONDARY_KEYS = ["Ca", "Mg", "S"] as const;

/** Shelf line: N-P-K, “K only” when that is the whole grade, percents for secondaries. */
export function shelfLine(bottle: Pick<StockBottle, "analysis">): string {
  const a = bottle.analysis;
  const npkOn = a.N > 0 || a.P > 0 || a.K > 0;
  const npk = npkOn ? `${trimNum(a.N)}-${trimNum(a.P)}-${trimNum(a.K)}` : "";
  const extras: string[] = [];
  for (const key of SECONDARY_KEYS) if (a[key] > 0) extras.push(`${key} ${trimNum(a[key])}%`);
  for (const key of MICRO_KEYS) if (a[key] > 0) extras.push(npkOn ? key : `${key} ${trimNum(a[key])}%`);
  if (npkOn && extras.length === 0) {
    const ones = (["N", "P", "K"] as const).filter((key) => a[key] > 0);
    if (ones.length === 1) return `${npk} · ${ones[0]} only`;
  }
  return [npk, ...extras].filter(Boolean).join(" · ") || "No analysis";
}

export function shelfFill(bottle: Pick<StockBottle, "size" | "unit" | "onHand" | "runsOut">): { label: string; pct: number; low: boolean; hint: string } {
  const partial = bottle.onHand > 0 && bottle.onHand < 1;
  const pct = partial ? Math.max(6, Math.round(bottle.onHand * 100)) : Math.min(94, Math.round(72 + Math.min(bottle.onHand, 6) * 4));
  const low = Boolean(bottle.runsOut) || (partial && pct <= 25);
  const label = partial
    ? `${trimNum(Math.round(bottle.onHand * bottle.size * 100) / 100)} / ${trimNum(bottle.size)} ${bottle.unit}`
    : `${trimNum(bottle.onHand)} × ${trimNum(bottle.size)} ${bottle.unit}`;
  return { label, pct, low, hint: low && bottle.runsOut ? `runs out ~${bottle.runsOut}` : "" };
}

const SAMPLE_RATE: Record<string, number> = {
  [SAMPLE_KELP]: 45,
  [SAMPLE_GYPSUM]: 0.2,
  [SAMPLE_FISH]: 20,
  [SAMPLE_SOLUBOR]: 22 / 3,
  [SAMPLE_CALCIUM]: 0.6,
};

/** Rough sample dollars for known sample bottles. Null when none of them are in the list. */
export function sampleOnHandValue(bottles: readonly Pick<StockBottle, "id" | "onHand" | "size">[]): number | null {
  let sum = 0;
  let any = false;
  for (const bottle of bottles) {
    const rate = SAMPLE_RATE[bottle.id];
    if (rate == null) continue;
    const amount = bottle.onHand < 1 ? bottle.onHand * bottle.size : bottle.onHand * bottle.size;
    sum += amount * rate;
    any = true;
  }
  return any ? Math.round(sum) : null;
}

export type CatalogProduct = {
  id: string;
  name: string;
  form: BottleForm;
  brand: string;
  analysis: Partial<Record<Nutrient, number>>;
  size: number;
  unit: SizeUnit;
  upc: string;
};

export const SAMPLE_CATALOG: CatalogProduct[] = [
  { id: "cat-fish-hydro", name: "Fish hydrolysate 2-4-1", form: "liquid", brand: "sample brand", analysis: { N: 2, P: 4, K: 1, Fe: 1 }, size: 5, unit: "gal", upc: "860000000011" },
  { id: "cat-fish-emul", name: "Fish emulsion 5-1-1", form: "liquid", brand: "sample brand", analysis: { N: 5, P: 1, K: 1 }, size: 2.5, unit: "gal", upc: "860000000012" },
  { id: "cat-fish-meal", name: "Fish meal 9-4-0", form: "dry", brand: "sample brand", analysis: { N: 9, P: 4, K: 0 }, size: 50, unit: "lb", upc: "860000000013" },
  { id: "cat-kelp", name: "Kelp extract 0-0-1", form: "liquid", brand: "sample brand", analysis: { K: 1 }, size: 2.5, unit: "gal", upc: "860000000021" },
  { id: "cat-gypsum", name: "Gypsum", form: "dry", brand: "sample brand", analysis: { Ca: 23, S: 18 }, size: 50, unit: "lb", upc: "860000000031" },
  { id: "cat-solubor", name: "Solubor", form: "dry", brand: "sample brand", analysis: { B: 20.5 }, size: 25, unit: "lb", upc: "860000000041" },
  { id: "cat-cal", name: "Calcium nitrate 15.5-0-0", form: "dry", brand: "sample brand", analysis: { N: 15.5, Ca: 19 }, size: 50, unit: "lb", upc: "860000000051" },
  { id: "cat-seaweed", name: "Seaweed meal", form: "dry", brand: "sample brand", analysis: { N: 1.5, P: 0.5, K: 2 }, size: 50, unit: "lb", upc: "860000000061" },
  { id: "cat-compost", name: "Compost tea", form: "liquid", brand: "sample brand", analysis: { N: 0.5, P: 0.2, K: 0.4 }, size: 5, unit: "gal", upc: "860000000071" },
  { id: "cat-humic", name: "Humic acid", form: "liquid", brand: "sample brand", analysis: { K: 2 }, size: 2.5, unit: "gal", upc: "860000000081" },
];

export function catalogMatches(query: string): CatalogProduct[] {
  const q = query.trim().toLowerCase();
  if (!q) return SAMPLE_CATALOG;
  return SAMPLE_CATALOG.filter((item) => item.name.toLowerCase().includes(q) || item.upc.includes(q));
}
