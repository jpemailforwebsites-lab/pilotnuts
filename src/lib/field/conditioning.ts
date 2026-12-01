import { MACRO, type Nutrient } from "./budget.ts";
import { GRAPE_PACK, type CropPack } from "./crop-pack.ts";
import rawRules from "./croppack-rules.json" with { type: "json" };

/**
 * Conditioning rules. The JSON file is the source (16 rules).
 * Sulfur is appended here — it is not in the file — per the pack decision.
 * A missing crop ref does not match and does not throw.
 */

type TriggerNode = {
  any?: TriggerNode[];
  all?: TriggerNode[];
  and_not?: TriggerNode;
  test?: string;
  op?: string;
  ref?: string;
  value?: unknown;
  nutrients?: string[];
  rule_fired?: string;
};

export type ConditioningRule = {
  id: string;
  priority: number;
  channel: "broadcast" | "fertigation";
  trigger: TriggerNode;
  confidence?: string;
  amendment?: string;
  output?: { type?: string; counts_toward_broadcast_cap?: boolean };
  blockers?: string[];
  blockers_applied_to?: string[];
  why?: string;
  rate?: { mode?: string; placeholder?: boolean; note?: string; needs?: string };
  source?: string;
  placement?: Record<string, string>;
  note?: string;
};

const SULFUR_RULE: ConditioningRule = {
  id: "COND-ALKALINE-SULFUR",
  priority: 18,
  channel: "broadcast",
  trigger: {
    all: [
      { test: "soil.pH", op: ">", ref: "crop.pH.max" },
      { test: "fizz.positive", op: "==", value: false },
      { test: "soil.calcareous", op: "==", value: false },
    ],
  },
  confidence: "home_ok (fizz negative)",
  amendment: "sulfur",
  blockers: ["soil.calcareous", "fizz.positive"],
  why: "pH is above this crop and the soil did not fizz, so sulfur is the broadcast to look up. Chalky ground is not a sulfur job, and the rate comes from the source.",
  rate: { mode: "from_source", placeholder: true, note: "source table; never invent lb/ac" },
  source: "https://ask.ifas.ufl.edu/publication/SS651",
};

const file = rawRules as {
  principles: { max_broadcast_amendments: number };
  mutex_pairs: string[][];
  practice_flags_not_counted: string[];
  rules: ConditioningRule[];
};

export const CROP_PACK_RULES_JSON_COUNT = file.rules.length;
export const CONDITIONING_RULES: ConditioningRule[] = [...file.rules, SULFUR_RULE];
export const MAX_BROADCAST = file.principles.max_broadcast_amendments;

const AMENDMENT_NAME: Record<string, string> = {
  compost: "Compost",
  cover_crop: "Cover crop",
  cover: "Cover crop",
  mulch: "Mulch",
  lime: "Lime",
  gypsum: "Gypsum",
  sulfur: "Sulfur",
  manure: "Manure",
  biochar: "Biochar",
};

export type ConditionFacts = {
  crop: string;
  texture: { name: string; source?: string; date?: string } | null;
  fizzPositive?: boolean | null;
  ph?: number | null;
  ec?: number | null;
  sodic?: boolean | null;
  lowNutrients?: readonly Nutrient[];
  sar?: number | null;
  esp?: number | null;
  om?: number | null;
  cec?: number | null;
  calcareous?: boolean | null;
  tissue?: Partial<Record<Nutrient, number | null>>;
};

export type ConditionTip = {
  id: "lime" | "gypsum" | "compost" | "mulch" | "sulfur" | "cover" | "manure" | "biochar";
  name: string;
  rate: string;
  because: string;
};

export type ConditionResult =
  | { locked: true; missing: Array<"crop" | "texture"> }
  | { locked: false; broadcast: ConditionTip[]; fertigation: Nutrient[]; salty: boolean };

/** JAR-PLUS C6. Twelve USDA classes on the spec Pick column. Exact names keep their own rule. */
export function textureClass(name: string): "clay" | "silt" | "sand" | "loam" | null {
  const key = name.trim().toLowerCase();
  if (key === "sand" || key === "loamy sand") return "sand";
  if (key === "sandy loam" || key === "loam" || key === "silt loam") return "loam";
  if (key === "silt") return "silt";
  if (key === "sandy clay loam" || key === "clay loam" || key === "silty clay loam" || key === "sandy clay" || key === "silty clay" || key === "clay") return "clay";
  return null;
}

function refValue(ref: string, pack: CropPack, nutrient?: string): number | boolean | null {
  if (ref === "crop.pH.min") return pack.pH.min;
  if (ref === "crop.pH.max") return pack.pH.max;
  if (ref === "crop.ec.max") return pack.ec.max;
  if (ref === "crop.sar.sodic_min") return pack.sar.sodic_min;
  if (ref === "crop.esp.sodic_min") return pack.esp.sodic_min;
  if (ref === "crop.om.min") return pack.om.min;
  if (ref === "crop.cec.min") return pack.cec.min;
  if (ref === "crop.tissue.min[nutrient]") {
    if (!nutrient) return null;
    return pack.tissue.min[nutrient as Nutrient] ?? null;
  }
  if (ref === "pack.biochar_allowed") return pack.biochar_allowed;
  return null;
}

type Ctx = {
  pack: CropPack;
  facts: ConditionFacts;
  textureClass: "clay" | "silt" | "sand" | "loam" | null;
  short: boolean;
  macros: Nutrient[];
};

function compare(left: unknown, op: string, right: unknown): boolean {
  if (left == null || right == null) return false;
  if (op === "==") return left === right;
  if (op === "in") return Array.isArray(right) && right.includes(left);
  if (typeof left !== "number" || typeof right !== "number") return false;
  if (op === ">=") return left >= right;
  if (op === ">") return left > right;
  if (op === "<") return left < right;
  if (op === "<=") return left <= right;
  return false;
}

function factValue(test: string, ctx: Ctx): unknown {
  const facts = ctx.facts;
  if (test === "lab.SAR") return facts.sar ?? null;
  if (test === "lab.ESP") return facts.esp ?? null;
  if (test === "soil.EC") return facts.ec ?? null;
  if (test === "soil.pH") return facts.ph ?? null;
  if (test === "fizz.positive") return facts.fizzPositive ?? null;
  if (test === "soil.calcareous") return facts.calcareous ?? null;
  if (test === "texture.class") return ctx.textureClass;
  if (test === "lab.CEC") return facts.cec ?? null;
  if (test === "lab.OM") return facts.om ?? null;
  if (test === "crop.system") return ctx.pack.system;
  if (test === "pack.biochar_allowed") return ctx.pack.biochar_allowed;
  if (test === "apply.budget.nutrient_short") return ctx.short;
  if (test === "conditioning.cannot_supply_as_broadcast") return true;
  return null;
}

function matches(node: TriggerNode, ctx: Ctx, fired: ReadonlySet<string>): boolean {
  if (node.any || node.all || node.and_not) {
    const anyOk = node.any ? node.any.some((child) => matches(child, ctx, fired)) : true;
    const allOk = node.all ? node.all.every((child) => matches(child, ctx, fired)) : true;
    const notOk = node.and_not ? !matches(node.and_not, ctx, fired) : true;
    if (node.any && !node.all) return anyOk && notOk;
    return anyOk && allOk && notOk;
  }
  if (node.rule_fired) return fired.has(node.rule_fired);
  if (!node.test || !node.op) return false;
  if (node.test === "tissue.nutrient") {
    const names = (node.nutrients ?? []) as Nutrient[];
    return names.some((nutrient) => {
      const value = ctx.facts.tissue?.[nutrient];
      const min = refValue(node.ref ?? "crop.tissue.min[nutrient]", ctx.pack, nutrient);
      return compare(value ?? null, node.op ?? "<", min);
    });
  }
  if (node.test === "sodic") {
    if (node.op === "in") {
      const word = ctx.facts.sodic === true ? "positive" : ctx.facts.sodic === false ? "negative" : "unknown";
      return Array.isArray(node.value) && (node.value as unknown[]).includes(word);
    }
    if (ctx.facts.sodic == null) return false;
    return compare(ctx.facts.sodic, node.op, node.value);
  }
  const left = factValue(node.test, ctx);
  const right = node.ref ? refValue(node.ref, ctx.pack) : node.value;
  return compare(left, node.op, right ?? null);
}

function blockerActive(token: string, ctx: Ctx): boolean {
  if (token === "fizz.positive") return ctx.facts.fizzPositive === true;
  if (token === "soil.calcareous") return ctx.facts.calcareous === true;
  if (token === "sodicity_not_lab_confirmed") return ctx.facts.sodic !== true;
  if (token === "pH_at_or_above_min") {
    const min = ctx.pack.pH.min;
    return ctx.facts.ph != null && min != null && ctx.facts.ph >= min;
  }
  if (token === "salinity_only_high_EC") {
    const max = ctx.pack.ec.max;
    return ctx.facts.sodic !== true && ctx.facts.ec != null && max != null && ctx.facts.ec >= max;
  }
  return false;
}

function amendmentId(rule: ConditioningRule): ConditionTip["id"] | null {
  const raw = rule.amendment;
  if (!raw || raw === "none") return null;
  if (raw === "cover_crop") return "cover";
  if (raw in AMENDMENT_NAME) return raw as ConditionTip["id"];
  return null;
}

function hardBlocked(rule: ConditioningRule, ctx: Ctx): boolean {
  const id = amendmentId(rule);
  if (id === "gypsum" && ctx.facts.sodic !== true) return true;
  if (id === "lime" && (ctx.facts.fizzPositive === true || ctx.facts.calcareous === true)) return true;
  if (id === "sulfur" && (ctx.facts.fizzPositive === true || ctx.facts.calcareous === true)) return true;
  if (id === "biochar" && ctx.pack.biochar_allowed !== true) return true;
  return false;
}

function shortMicros(ctx: Ctx, nutrients: readonly string[]): Nutrient[] {
  return nutrients.filter((name): name is Nutrient => {
    const nutrient = name as Nutrient;
    const value = ctx.facts.tissue?.[nutrient];
    const min = ctx.pack.tissue.min[nutrient];
    return typeof value === "number" && typeof min === "number" && value < min;
  });
}

/**
 * Match → block → fertigation aside → drop gates → priority → dedupe → mutex → top 2.
 * Practice flags stay off the tip. Rates stay "from source".
 */
export function runConditioning(facts: ConditionFacts, pack: CropPack = GRAPE_PACK): ConditionResult {
  const missing: Array<"crop" | "texture"> = [];
  if (!facts.crop.trim()) missing.push("crop");
  if (!facts.texture) missing.push("texture");
  if (missing.length) return { locked: true, missing };

  const macros = (facts.lowNutrients ?? []).filter((nutrient) => (MACRO as readonly string[]).includes(nutrient));
  const ctx: Ctx = {
    pack,
    facts,
    textureClass: facts.texture ? textureClass(facts.texture.name) : null,
    short: macros.length > 0,
    macros,
  };

  const fired = new Set<string>();
  for (let pass = 0; pass < CONDITIONING_RULES.length; pass += 1) {
    let changed = false;
    for (const rule of CONDITIONING_RULES) {
      if (fired.has(rule.id)) continue;
      if (!matches(rule.trigger, ctx, fired)) continue;
      fired.add(rule.id);
      changed = true;
    }
    if (!changed) break;
  }

  const blockedIds = new Set<string>();
  for (const rule of CONDITIONING_RULES) {
    if (!fired.has(rule.id)) continue;
    for (const id of rule.blockers_applied_to ?? []) blockedIds.add(id);
  }

  const alive = CONDITIONING_RULES.filter((rule) => {
    if (!fired.has(rule.id)) return false;
    if (blockedIds.has(rule.id)) return false;
    if ((rule.blockers ?? []).some((token) => blockerActive(token, ctx))) return false;
    if (hardBlocked(rule, ctx)) return false;
    return true;
  });

  const fertigation: Nutrient[] = [];
  const seenNutrient = new Set<Nutrient>();
  const pushNutrient = (nutrient: Nutrient) => {
    if (seenNutrient.has(nutrient)) return;
    seenNutrient.add(nutrient);
    fertigation.push(nutrient);
  };
  for (const rule of alive.filter((item) => item.channel === "fertigation").sort((a, b) => a.priority - b.priority)) {
    if (rule.id === "FERT-MACRO-NEED") {
      for (const nutrient of macros) pushNutrient(nutrient);
    } else if (rule.id === "FERT-MICRONUTRIENT") {
      const names = rule.trigger.all?.flatMap((node) => node.nutrients ?? node.any?.flatMap((child) => child.nutrients ?? []) ?? []) ?? [];
      for (const nutrient of shortMicros(ctx, names.length ? names : ["Fe", "Zn", "Mn"])) pushNutrient(nutrient);
    }
  }

  const mutex = new Map<string, string>();
  for (const pair of file.mutex_pairs) {
    const [a, b] = pair;
    if (!a || !b) continue;
    mutex.set(a, b);
    mutex.set(b, a);
  }

  const broadcastRules = alive
    .filter((rule) => rule.channel === "broadcast" && amendmentId(rule))
    .sort((a, b) => a.priority - b.priority);
  const deduped: ConditioningRule[] = [];
  const seenAmendment = new Set<string>();
  for (const rule of broadcastRules) {
    const id = amendmentId(rule);
    if (!id || seenAmendment.has(id)) continue;
    seenAmendment.add(id);
    deduped.push(rule);
  }
  const kept: ConditioningRule[] = [];
  for (const rule of deduped) {
    const id = amendmentId(rule);
    if (!id) continue;
    const partner = mutex.get(id);
    if (partner && kept.some((item) => amendmentId(item) === partner)) continue;
    kept.push(rule);
  }

  const broadcast: ConditionTip[] = kept.slice(0, MAX_BROADCAST).map((rule) => {
    const id = amendmentId(rule) ?? "compost";
    return {
      id,
      name: AMENDMENT_NAME[id] ?? id,
      rate: "from source",
      because: rule.why ?? "",
    };
  });

  const salty = pack.ec.max != null && facts.ec != null && facts.ec >= pack.ec.max && facts.sodic !== true;
  return { locked: false, broadcast, fertigation, salty };
}
