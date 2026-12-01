import { STOCK_NUTRIENTS, type SizeUnit, type StockBottle } from "./stock.ts";
import type { BudgetKind, Nutrient } from "./budget.ts";
import type { FertilizerEntry, FieldDoc, Op, Spray } from "./types.ts";
import { cleanNutrientVector } from "./types.ts";
import { isDateOnly } from "./units.ts";

const KEY = "fv.sends.v1";
const G_PER_LB = 453.59237;

export type SendRecord = {
  id: string;
  fieldId: string;
  kind: BudgetKind;
  varietalId: string;
  nutrients: Record<Nutrient, number>;
  /** Day the send was applied. Older rows may omit it. */
  date?: string;
};

function zeros(): Record<Nutrient, number> {
  return { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, S: 0, Zn: 0, B: 0, Mn: 0, Fe: 0, Cu: 0 };
}

function readAll(): SendRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || "[]") as SendRecord[];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function addSends(rows: SendRecord[]) {
  if (typeof window === "undefined" || rows.length === 0) return;
  const next = [...readAll(), ...rows].slice(-400);
  window.localStorage.setItem(KEY, JSON.stringify(next));
}

/** Applied so far for the selected varietals, from the phone cache only. Field records are the source. */
export function appliedAmount(fieldId: string, kind: BudgetKind, varietalIds: readonly string[], nutrient: Nutrient): number {
  const want = new Set(varietalIds);
  let total = 0;
  for (const row of readAll()) {
    if (row.fieldId !== fieldId || row.kind !== kind) continue;
    if (row.varietalId && !want.has(row.varietalId)) continue;
    total += row.nutrients?.[nutrient] ?? 0;
  }
  return total;
}

function inVarietal(varietalId: string, varietalIds: readonly string[]): boolean {
  if (!varietalId) return true;
  if (varietalIds.length === 0) return true;
  return varietalIds.includes(varietalId);
}

/** Single Applied source: field sprays (grams) and fertilizers (pounds). */
export function appliedFromDoc(doc: FieldDoc, kind: BudgetKind, varietalIds: readonly string[], nutrient: Nutrient): number {
  let total = 0;
  if (kind === "foliar") {
    for (const spray of doc.sprays) {
      if (!inVarietal(spray.varietalId, varietalIds)) continue;
      total += spray.nutrients?.[nutrient] ?? 0;
    }
  } else {
    for (const row of doc.fertilizers) {
      if (!inVarietal(row.varietalId, varietalIds)) continue;
      total += row.nutrients?.[nutrient] ?? 0;
    }
  }
  return total;
}

function vectorEntries(nutrients: Spray["nutrients"], kind: BudgetKind, date: string): { nutrient: Nutrient; amount: number; date: string; kind: BudgetKind }[] {
  const out: { nutrient: Nutrient; amount: number; date: string; kind: BudgetKind }[] = [];
  if (!nutrients) return out;
  for (const nutrient of STOCK_NUTRIENTS) {
    const amount = nutrients[nutrient] ?? 0;
    if (amount > 0) out.push({ nutrient, amount, date, kind });
  }
  return out;
}

function sendsFromDoc(doc: FieldDoc, varietalIds: readonly string[]) {
  const out: { nutrient: Nutrient; amount: number; date: string; kind: BudgetKind }[] = [];
  for (const spray of doc.sprays) {
    if (!inVarietal(spray.varietalId, varietalIds)) continue;
    out.push(...vectorEntries(spray.nutrients, "foliar", spray.date));
  }
  for (const row of doc.fertilizers) {
    if (!inVarietal(row.varietalId, varietalIds)) continue;
    out.push(...vectorEntries(row.nutrients, "soil", row.date));
  }
  return out;
}

/** Nutrient, amount, and date for roll-forward. Field records when a doc is passed. Cache only as a fallback. */
export function sendsFor(
  fieldId: string,
  varietalIds: readonly string[],
  doc?: FieldDoc,
): { nutrient: Nutrient; amount: number; date: string; kind: BudgetKind }[] {
  if (doc) return sendsFromDoc(doc, varietalIds);
  const want = new Set(varietalIds);
  const out: { nutrient: Nutrient; amount: number; date: string; kind: BudgetKind }[] = [];
  for (const row of readAll()) {
    if (row.fieldId !== fieldId) continue;
    if (row.varietalId && want.size > 0 && !want.has(row.varietalId)) continue;
    out.push(...vectorEntries(row.nutrients, row.kind, row.date ?? ""));
  }
  return out;
}

function noteVector(note: string) {
  const match = /fvsend ([0-9.,\s]+)/.exec(note);
  if (!match) return undefined;
  const parts = match[1].split(",");
  const raw: Record<string, number> = {};
  STOCK_NUTRIENTS.forEach((key, index) => {
    const value = Number(parts[index]);
    if (Number.isFinite(value)) raw[key] = value;
  });
  return cleanNutrientVector(raw);
}

function stripSendNote(note: string): string {
  return note.replace(/fvsend\s+[0-9.,\s]+/g, "").replace(/^[\s·]+|[\s·]+$/g, "").trim().slice(0, 200);
}

function knownVarietal(doc: FieldDoc, varietalId: string): string {
  if (!varietalId) return "";
  return doc.varietals.some((item) => item.id === varietalId && !item.deletedAt) ? varietalId : "";
}

/** One-time copy of the phone cache (and old fvsend notes) onto field records. */
export function sendImportOps(doc: FieldDoc): Op[] {
  const ops: Op[] = [];
  const cache = readAll().filter((row) => row.fieldId === doc.id);
  const seen = new Set<string>();
  const pushSpray = (spray: Spray) => {
    if (seen.has(`s:${spray.id}`)) return;
    seen.add(`s:${spray.id}`);
    ops.push({ id: `import-spray-${spray.id}`, fieldId: doc.id, type: "spray.upsert", spray, baseVersion: doc.version });
  };
  const pushFert = (entry: FertilizerEntry) => {
    if (seen.has(`f:${entry.id}`)) return;
    seen.add(`f:${entry.id}`);
    ops.push({ id: `import-fert-${entry.id}`, fieldId: doc.id, type: "fert.upsert", entry, baseVersion: doc.version });
  };
  for (const row of cache) {
    const nutrients = cleanNutrientVector(row.nutrients);
    if (!nutrients) continue;
    if (row.kind === "foliar") {
      const existing = doc.sprays.find((item) => item.id === row.id);
      if (existing?.nutrients && cleanNutrientVector(existing.nutrients)) continue;
      if (existing) {
        pushSpray({ ...existing, nutrients, note: stripSendNote(existing.note) });
        continue;
      }
      const date = row.date && isDateOnly(row.date) ? row.date : "";
      if (!date) continue;
      pushSpray({
        id: row.id.slice(0, 80),
        date,
        time: "06:00",
        product: "Applied mix",
        target: "Wall",
        phiDays: 0,
        reiHours: 0,
        varietalId: knownVarietal(doc, row.varietalId),
        note: "",
        nutrients,
      });
    } else {
      const existing = doc.fertilizers.find((item) => item.id === row.id);
      if (existing?.nutrients && cleanNutrientVector(existing.nutrients)) continue;
      if (existing) {
        pushFert({ ...existing, nutrients, note: stripSendNote(existing.note) });
        continue;
      }
      const date = row.date && isDateOnly(row.date) ? row.date : "";
      if (!date) continue;
      const n = nutrients.N ?? 0;
      pushFert({
        id: row.id.slice(0, 80),
        date,
        product: "Applied mix",
        lbNPerAcre: Math.max(0, Math.min(500, Math.round(n * 100) / 100)),
        varietalId: knownVarietal(doc, row.varietalId),
        note: "Drip",
        nutrients,
      });
    }
  }
  for (const spray of doc.sprays) {
    if (cleanNutrientVector(spray.nutrients)) continue;
    const nutrients = noteVector(spray.note);
    if (!nutrients) continue;
    pushSpray({ ...spray, nutrients, note: stripSendNote(spray.note) });
  }
  return ops;
}

const TO_GAL: Partial<Record<SizeUnit, number>> = { gal: 1, qt: 0.25, L: 0.2641720524, "fl oz": 1 / 128 };
const TO_LB: Partial<Record<SizeUnit, number>> = { lb: 1, kg: 2.2046226218, oz: 1 / 16, g: 1 / G_PER_LB };

export type MixInput = {
  kind: BudgetKind;
  bottle: StockBottle;
  /** Spray gallons on foliar. Product gallons or pounds on soil. */
  amount: number;
  /** Foliar strength. 200 means 1:200. */
  dilution: number;
};

export type MixResult = {
  nutrients: Record<Nutrient, number>;
  /** Fraction of one container taken off the shelf. */
  containers: number;
  productGal: number;
  productLb: number;
};

/** Nutrient mass this mix would apply, plus how much of the bottle it uses. */
export function mixNutrients(input: MixInput): MixResult {
  const nutrients = zeros();
  const amount = Number.isFinite(input.amount) && input.amount > 0 ? input.amount : 0;
  const dilution = input.dilution >= 1 ? input.dilution : 1;
  let productGal = 0;
  let productLb = 0;
  if (input.bottle.form === "liquid") {
    productGal = input.kind === "foliar" ? amount / dilution : amount;
    const density = input.bottle.density && input.bottle.density > 0 ? input.bottle.density : null;
    const perContainer = (TO_GAL[input.bottle.unit] ?? 1) * input.bottle.size;
    if (density == null) {
      return { nutrients, containers: perContainer > 0 ? productGal / perContainer : 0, productGal, productLb: 0 };
    }
    productLb = productGal * density;
  } else {
    productLb = input.kind === "foliar" ? amount / dilution : amount;
  }
  for (const key of STOCK_NUTRIENTS) {
    const lb = productLb * ((input.bottle.analysis[key] ?? 0) / 100);
    nutrients[key] = input.kind === "foliar" ? lb * G_PER_LB : lb;
  }
  const perContainer = input.bottle.form === "liquid"
    ? (TO_GAL[input.bottle.unit] ?? 1) * input.bottle.size
    : (TO_LB[input.bottle.unit] ?? 1) * input.bottle.size;
  const taken = input.bottle.form === "liquid" ? productGal : productLb;
  const containers = perContainer > 0 ? taken / perContainer : 0;
  return { nutrients, containers, productGal, productLb };
}
