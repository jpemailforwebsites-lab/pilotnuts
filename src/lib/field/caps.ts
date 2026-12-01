/**
 * Copper and boron cap warnings. A cap is not a need: it never changes a plan
 * budget and it never blocks Send. 80% is a display threshold, not an agronomic number.
 *
 * Copper: Commission Implementing Regulation (EU) 2018/1981, Annex I,
 * "maximum 28 kg of copper per hectare over a period of 7 years".
 * Recital 15: sprayed copper reaches the soil and stays there.
 * Also AWRI 2022 copper sprays note; Cornell copper fact sheet.
 *
 * Boron annual and per-spray: Peacock and Christensen NG8-99,
 * "Total annual application should not exceed 5 lbs product/acre (1 lb B)",
 * and UC 2006 California Agriculture 60(2), "annual recommended rate of
 * 1-pound boron per acre" and spring/summer "should not exceed 0.5 pound
 * per acre for each spray". Fall foliage "safely receiving up to 1 pound
 * per acre in a single application".
 * The 2-year line is NG8-99: "1 lb actual B/acre/year (5 lb of 20% product
 * annually; 10 lb every 2 years)".
 * Foliar, fertigation, and broadcast boron count toward one total.
 * App policy: no combined cap is published; sources treat the routes as alternatives.
 */
import { boronWindowLeft } from "./budget.ts";
import { activeVarietals, cleanFieldCaps } from "./doc.ts";
import { GRAMS_PER_LB } from "./grape-metrics.ts";
import { productMassLb, scopeSummary } from "./season-plan.ts";
import type { FieldCapSetting, FieldCaps, FieldDoc, NutrientVector } from "./types.ts";
import { waterBoronLines } from "./water-credit.ts";

/** International avoirdupois pound. Same constant as grape-metrics. */
export const LB_GRAMS = GRAMS_PER_LB;

/** International acre in hectares. 28 kg/ha × this is the copper cap in g/ac. */
export const HA_PER_AC = 0.40468564224;

/** 28,000 g/ha × ha/ac. Compare this exact product. Display rounds to 11,331 g/ac. */
export const CU_CAP_G_PER_AC = 28_000 * HA_PER_AC;

/** 1 lb B/ac over any rolling 366 days. Display rounds to 454 g/ac. The exact value is 453.59237. */
export const B_YEAR_G_PER_AC = LB_GRAMS;

/** 2 lb B/ac over any rolling 730 days. Display rounds to 907 g/ac. The exact value is 907.18474. */
export const B_TWO_YEAR_G_PER_AC = LB_GRAMS * 2;

/** 0.5 lb B/ac in one spray, Budbreak through Harvest. Display rounds to 227 g/ac. */
export const B_SPRAY_G_PER_AC = LB_GRAMS * 0.5;

/** 1 lb B/ac in one fall spray, Post only. Display rounds to 454 g/ac. */
export const B_FALL_G_PER_AC = LB_GRAMS;

const SPRAY_STAGES = new Set(["Budbreak", "Shoot", "Bloom", "Set", "Lag", "Veraison", "Harvest"]);

export type CapElement = "Cu" | "B";
export type CapLevel = "none" | "near" | "over";

export type CapLine = {
  date: string;
  when: string;
  product: string;
  gPerAc: number;
  pending: boolean;
  /** Irrigation boron, not a product send. */
  water?: boolean;
};

export type CapView = {
  element: CapElement;
  hidden: boolean;
  level: CapLevel;
  /** Historical g/ac on the varietal being shown, before the tank. */
  usedG: number;
  pendingG: number;
  capG: number;
  overG: number;
  /** Set when Whole field (or several blocks) shows the highest varietal. */
  scopeName: string;
  lines: CapLine[];
  lead: string;
  headline: string;
  nearText: string | null;
  overText: string | null;
  sprayText: string | null;
  sprayPill: string | null;
  sourceLabel: string;
  sourceLine: string;
  tankText: string | null;
  /** Binding 2-year boron check, only when it is tighter than the year. */
  twoYear: { usedG: number; capG: number; headline: string } | null;
  ring: number;
};

type BottleLike = {
  id: string;
  name: string;
  form: "liquid" | "dry";
  size: number;
  unit: string;
  density: number | null;
  analysis: { Cu?: number; B?: number };
  mceCu?: number;
};

type SendLike = {
  date: string;
  product?: string;
  bottleName?: string;
  bottleId?: string;
  varietalId?: string;
  nutrients?: NutrientVector;
  containers?: number;
  sentAcres?: number;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Calendar shift. A missing day (Feb 29 into a common year) clamps to the last real day. */
export function shiftCalendarYears(iso: string, years: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const year = (y || 1970) + years;
  const month = m || 1;
  const day = Math.min(d || 1, daysInMonth(year, month));
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Strictly after the date 7 calendar years back, through asOf. The anniversary itself is out. */
export function inCopperWindow(sendDate: string, asOf: string): boolean {
  const day = sendDate.slice(0, 10);
  const end = asOf.slice(0, 10);
  if (!day || !end || day > end) return false;
  return day > shiftCalendarYears(end, -7);
}

function dayNum(iso: string): number {
  return Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86400000);
}

/** Same edges as boronWindowLeft: span days inclusive of the end. */
export function inBoronWindow(sendDate: string, asOf: string, span: 366 | 730): boolean {
  const at = dayNum(sendDate);
  const end = dayNum(asOf);
  if (!Number.isFinite(at) || !Number.isFinite(end) || at > end) return false;
  return at >= end - (span - 1);
}

export function formatGramAmount(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (abs < 0.05) return "0";
  if (abs < 10) {
    const rounded = Math.round((abs + Number.EPSILON) * 10) / 10;
    return `${sign}${rounded.toFixed(1)}`;
  }
  return `${sign}${Math.round(abs).toLocaleString("en-US")}`;
}

export function formatGPerAc(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return `${formatGramAmount(n)} g/ac`;
}

function shortDate(iso: string): string {
  const month = MONTHS[Number(iso.slice(5, 7)) - 1] ?? "";
  const day = Number(iso.slice(8, 10));
  return month && day ? `${month} ${day}` : iso.slice(0, 10);
}

function trimNum(n: number): string {
  const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
  return String(rounded);
}

/** Kocide, Bordeaux, cupric, cuprous, or the word copper. Case-insensitive. */
export function copperName(name: string): boolean {
  return /copper|cupric|cuprous|kocide|bordeaux/i.test(name);
}

/**
 * Metallic copper % if the grower set one, otherwise guaranteed-analysis Cu.
 * Kocide 3000 lists copper hydroxide 46.1% and Metallic Copper Equivalent 30%
 * (EPA Reg. No. 91411-2, 2016 label). Copper hydroxide % is not copper %.
 */
export function copperPercent(bottle: { mceCu?: number; analysis?: { Cu?: number } } | null | undefined): number | null {
  if (!bottle) return null;
  if (bottle.mceCu != null && bottle.mceCu > 0) return bottle.mceCu;
  const cu = bottle.analysis?.Cu ?? 0;
  return cu > 0 ? cu : null;
}

/** Name looks like copper and neither percent is set. Send still works. */
export function needsCopperPercent(bottle: { name: string; mceCu?: number; analysis?: { Cu?: number } } | null | undefined): boolean {
  if (!bottle || !copperName(bottle.name)) return false;
  return copperPercent(bottle) == null;
}

/** Metallic copper % already stored on a product. Omitted when unset. */
export function readMceCu(bottle: object | null | undefined): number | undefined {
  if (!bottle) return undefined;
  const n = (bottle as { mceCu?: unknown }).mceCu;
  return typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 100 ? n : undefined;
}

/**
 * Attach or clear Metallic copper % without touching guaranteed analysis.
 * Blank or 0 omits the field. Out of range is refused.
 */
export function applyMce<T extends object>(bottle: T, raw: number | string | null | undefined): { ok: true; bottle: T } | { ok: false; reason: string } {
  const text = typeof raw === "number" ? String(raw) : (raw ?? "").trim();
  const copy = { ...bottle } as T & { mceCu?: number };
  delete copy.mceCu;
  if (!text) return { ok: true, bottle: copy };
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0 || n > 100) return { ok: false, reason: "Metallic copper % is 0 to 100." };
  if (!(n > 0)) return { ok: true, bottle: copy };
  return { ok: true, bottle: { ...copy, mceCu: n } };
}

const TO_GAL: Record<string, number> = { gal: 1, qt: 0.25, L: 0.2641720524, "fl oz": 1 / 128 };
const TO_LB: Record<string, number> = { lb: 1, kg: 2.2046226218, oz: 1 / 16, g: 1 / LB_GRAMS };

/** Product pounds from the containers written on a send and the bottle as it reads now. */
export function sendProductLb(containers: number | undefined, bottle: BottleLike | undefined): number | null {
  if (!bottle || !(containers != null && containers > 0) || !(bottle.size > 0)) return null;
  if (bottle.form === "liquid") {
    const gal = containers * (TO_GAL[bottle.unit] ?? 1) * bottle.size;
    if (!(bottle.density != null && bottle.density > 0)) return null;
    return gal * bottle.density;
  }
  return containers * (TO_LB[bottle.unit] ?? 1) * bottle.size;
}

/**
 * Elemental copper grams for one send.
 * A stored nutrients.Cu is what Apply wrote from MCE, so it wins over the
 * rounded container count. Containers × MCE is only for an old send that
 * stored no copper and later gained a percent.
 */
export function copperGrams(row: SendLike, bottle: BottleLike | undefined, route: "soil" | "foliar"): number {
  const stored = row.nutrients?.Cu ?? 0;
  if (stored > 0) return route === "foliar" ? stored : stored * LB_GRAMS;
  const pct = copperPercent(bottle);
  if (bottle && pct != null) {
    const lb = sendProductLb(row.containers, bottle);
    if (lb != null && lb > 0) return lb * (pct / 100) * LB_GRAMS;
  }
  return 0;
}

function boronGrams(row: SendLike, route: "soil" | "foliar"): number {
  const stored = row.nutrients?.B ?? 0;
  if (!(stored > 0)) return 0;
  return route === "foliar" ? stored : stored * LB_GRAMS;
}

export function cleanCaps(value: unknown): FieldCaps | null {
  return cleanFieldCaps(value);
}

function settingOf(caps: FieldCaps | null | undefined, element: CapElement): FieldCapSetting {
  return caps?.[element] ?? { mode: "default" };
}

function capGrams(element: CapElement, setting: FieldCapSetting, which: "primary" | "two"): number {
  const published = element === "Cu" ? CU_CAP_G_PER_AC : which === "two" ? B_TWO_YEAR_G_PER_AC : B_YEAR_G_PER_AC;
  if (setting.mode === "own" && setting.ownGPerAc != null && setting.ownGPerAc >= 0) {
    if (element === "B" && which === "two") return setting.ownGPerAc * 2;
    return setting.ownGPerAc;
  }
  return published;
}

type VarietalHit = {
  id: string;
  name: string;
  acres: number;
  usedG: number;
  pendingG: number;
  lines: CapLine[];
  /** Every boron send on this varietal, in pounds, for boronWindowLeft. */
  boronLb: { date: string; lb: number }[];
  twoLb: number;
};

function coveredAcres(doc: FieldDoc, row: SendLike): number {
  if (row.sentAcres != null && row.sentAcres > 0) return row.sentAcres;
  if (row.varietalId) {
    const acres = scopeSummary(doc, row.varietalId).acres;
    if (acres > 0) return acres;
  }
  const field = scopeSummary(doc, "field").acres;
  return field > 0 ? field : 0;
}

function scopeIds(doc: FieldDoc, scope: "field" | string | readonly string[]): string[] {
  const live = activeVarietals(doc).map((item) => item.id);
  if (scope === "field" || (Array.isArray(scope) && scope.length === 0)) return live;
  if (typeof scope === "string") return scope === "field" ? live : [scope];
  return scope.filter((id) => live.includes(id));
}

/**
 * Cap picture for one element. Whole-field sends add their per-acre rate to every
 * varietal. At Whole field the highest varietal is the one named.
 */
export function capView(input: {
  doc: FieldDoc;
  bottles: readonly BottleLike[];
  element: CapElement;
  scope: "field" | string | readonly string[];
  asOf: string;
  stage: string;
  pending: readonly { product: string; route: "soil" | "foliar"; grams: number }[];
}): CapView {
  const element = input.element;
  const setting = settingOf(input.doc.caps, element);
  const hidden = setting.mode === "off";
  const primaryCap = capGrams(element, setting, "primary");
  const twoCap = element === "B" ? capGrams("B", setting, "two") : 0;
  const bottles = new Map(input.bottles.map((bottle) => [bottle.id, bottle]));
  const ids = scopeIds(input.doc, input.scope);
  const whole = input.scope === "field" || (Array.isArray(input.scope) ? input.scope.length !== 1 : input.scope === "field");
  const single = !whole && ids.length === 1 ? ids[0]! : "";
  const scopeAcres = single
    ? scopeSummary(input.doc, single).acres
    : ids.reduce((sum, id) => sum + scopeSummary(input.doc, id).acres, 0) || scopeSummary(input.doc, "field").acres;
  // A whole-field send records per-acre copper on field acres (sentAcres), not the planted sum.
  const fieldAcres = scopeSummary(input.doc, "field").acres;
  const fieldScope = input.scope === "field" || (Array.isArray(input.scope) && input.scope.length === 0);
  const pendingAcres = fieldScope && fieldAcres > 0 ? fieldAcres : scopeAcres;

  const hits = new Map<string, VarietalHit>();
  for (const id of ids) {
    const summary = scopeSummary(input.doc, id);
    hits.set(id, {
      id,
      name: summary.name || "Varietal",
      acres: summary.acres,
      usedG: 0,
      pendingG: 0,
      lines: [],
      boronLb: [],
      twoLb: 0,
    });
  }

  const rows: { route: "soil" | "foliar"; row: SendLike }[] = [
    ...input.doc.sprays.map((row) => ({ route: "foliar" as const, row })),
    ...input.doc.fertilizers.map((row) => ({ route: "soil" as const, row })),
  ];
  for (const item of rows) {
    const grams = element === "Cu" ? copperGrams(item.row, bottles.get(item.row.bottleId ?? ""), item.route) : boronGrams(item.row, item.route);
    if (!(grams > 0)) continue;
    const acres = coveredAcres(input.doc, item.row);
    if (!(acres > 0)) continue;
    const rate = grams / acres;
    const dated = item.row.date || input.asOf;
    const targets = item.row.varietalId ? [item.row.varietalId] : ids;
    const inWindow = element === "Cu" ? inCopperWindow(dated, input.asOf) : inBoronWindow(dated, input.asOf, 366);
    const inTwo = element === "B" && inBoronWindow(dated, input.asOf, 730);
    for (const id of targets) {
      const hit = hits.get(id);
      if (!hit) continue;
      if (inWindow) {
        hit.usedG += rate;
        hit.lines.push({
          date: dated,
          when: shortDate(dated),
          product: item.row.bottleName || item.row.product || "Send",
          gPerAc: rate,
          pending: false,
        });
        if (element === "B" && hit.acres > 0) hit.boronLb.push({ date: dated, lb: (rate * hit.acres) / LB_GRAMS });
      }
      if (element === "B" && hit.acres > 0 && !inWindow) {
        hit.boronLb.push({ date: dated, lb: (rate * hit.acres) / LB_GRAMS });
      }
      if (inTwo && hit.acres > 0) hit.twoLb += (rate * hit.acres) / LB_GRAMS;
    }
  }

  if (element === "B") {
    for (const hit of hits.values()) {
      if (!(hit.acres > 0)) continue;
      for (const line of waterBoronLines(input.doc, hit.id, hit.acres, input.asOf, 366)) {
        hit.usedG += line.gPerAc;
        hit.lines.push({
          date: line.date,
          when: shortDate(line.date),
          product: `${line.source} · ${trimNum(line.ppm)} ppm · ${trimNum(line.inches)} in`,
          gPerAc: line.gPerAc,
          pending: false,
          water: true,
        });
        hit.boronLb.push({ date: line.date, lb: line.lb });
      }
      for (const line of waterBoronLines(input.doc, hit.id, hit.acres, input.asOf, 730)) {
        hit.twoLb += line.lb;
      }
    }
  }

  const pendingGrams = input.pending.reduce((sum, row) => {
    if (element === "Cu" && row.grams > 0) return sum + row.grams;
    if (element === "B" && row.grams > 0) return sum + row.grams;
    return sum;
  }, 0);
  const pendingRate = pendingAcres > 0 ? pendingGrams / pendingAcres : 0;
  const pendingTargets = single ? [single] : ids;
  if (pendingRate > 0) {
    for (const id of pendingTargets) {
      const hit = hits.get(id);
      if (!hit) continue;
      hit.pendingG += pendingRate;
    }
  }

  let shown = [...hits.values()][0];
  for (const hit of hits.values()) {
    if (!shown || hit.usedG + hit.pendingG > shown.usedG + shown.pendingG) shown = hit;
  }
  if (!shown) {
    shown = { id: "", name: "", acres: 0, usedG: 0, pendingG: 0, lines: [], boronLb: [], twoLb: 0 };
  }

  let usedG = shown.usedG;
  const twoUsed = shown.acres > 0 ? (shown.twoLb / shown.acres) * LB_GRAMS : 0;
  if (element === "B" && shown.acres > 0 && shown.boronLb.length > 0) {
    const room = boronWindowLeft(shown.boronLb, input.asOf, shown.acres);
    const summedLeft = Math.max(0, B_YEAR_G_PER_AC - usedG);
    const helperLeft = (room / shown.acres) * LB_GRAMS;
    const twoLeft = Math.max(0, B_TWO_YEAR_G_PER_AC - twoUsed);
    // A tighter interior 366-day window raises the year total. The clamp and the 2-year check do not.
    if (summedLeft > 0 && helperLeft + 1e-6 < summedLeft && helperLeft + 1e-6 < twoLeft) {
      usedG = Math.max(usedG, B_YEAR_G_PER_AC - helperLeft);
    }
  }
  const yearCap = primaryCap;
  const pendingG = shown.pendingG;
  const total = usedG + pendingG;
  const overG = Math.max(0, total - yearCap);
  const fraction = yearCap > 0 ? total / yearCap : 0;
  const twoFraction = twoCap > 0 ? (twoUsed + pendingG) / twoCap : 0;
  const twoTighter = element === "B" && twoFraction > fraction && twoFraction > 0;
  const bindingTotal = twoTighter ? twoUsed + pendingG : total;
  const bindingCap = twoTighter ? twoCap : yearCap;
  const bindingOver = Math.max(0, bindingTotal - bindingCap);
  let level: CapLevel = "none";
  if (bindingCap > 0 && bindingTotal > bindingCap) level = "over";
  else if (bindingCap > 0 && bindingTotal >= bindingCap * 0.8) level = "near";

  const sprayCap = input.stage === "Post" ? B_FALL_G_PER_AC : SPRAY_STAGES.has(input.stage) ? B_SPRAY_G_PER_AC : 0;
  const foliarPending = input.pending.filter((row) => row.route === "foliar").reduce((sum, row) => sum + (element === "B" ? row.grams : 0), 0);
  const sprayRate = element === "B" && pendingAcres > 0 ? foliarPending / pendingAcres : 0;
  const sprayOver = sprayCap > 0 && sprayRate > sprayCap;
  if (sprayOver) level = "over";

  const history = shown.lines.filter((line) => !line.pending).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, 3);
  const pendingLines: CapLine[] = [];
  if (pendingG > 0) {
    const names = input.pending.filter((row) => row.grams > 0);
    if (names.length === 0) {
      pendingLines.push({ date: input.asOf, when: "Now", product: "In tank", gPerAc: pendingG, pending: true });
    } else {
      const sum = names.reduce((totalGrams, row) => totalGrams + row.grams, 0);
      for (const row of names) {
        const share = sum > 0 ? pendingG * (row.grams / sum) : pendingG;
        pendingLines.push({ date: input.asOf, when: "Now", product: row.product, gPerAc: share, pending: true });
      }
    }
  }

  const nameBit = whole && shown.name ? ` · ${shown.name}` : "";
  const headline = element === "Cu"
    ? `Copper, last 7 years${nameBit}: ${formatGramAmount(usedG)} of ${formatGramAmount(yearCap)} g/ac`
    : twoTighter
      ? `Boron, last 2 years${nameBit}: ${formatGramAmount(twoUsed)} of ${formatGramAmount(twoCap)} g/ac`
      : `Boron, last 366 days${nameBit}: ${formatGramAmount(usedG)} of ${formatGramAmount(yearCap)} g/ac`;

  const sprayText = sprayOver
    ? input.stage === "Post"
      ? "Max 454 g B/ac in one fall spray."
      : "Max 227 g B/ac per spray. Split into two sprays."
    : null;

  return {
    element,
    hidden,
    level: hidden ? "none" : level,
    usedG: twoTighter ? twoUsed : usedG,
    pendingG,
    capG: twoTighter ? twoCap : yearCap,
    overG: hidden ? 0 : bindingOver,
    scopeName: whole ? shown.name : "",
    lines: hidden ? [] : [...pendingLines, ...history],
    lead: element === "Cu"
      ? "Copper left in juice can slow the ferment, and copper stays in the soil."
      : "Boron sets the bunch, and the gap to too much is narrow.",
    headline,
    nearText: !hidden && level === "near"
      ? element === "Cu" ? "Close to the 7-year copper limit" : "Close to the boron limit"
      : null,
    overText: !hidden && level === "over" && bindingOver > 0
      ? element === "Cu"
        ? "This send goes past the 7-year copper limit"
        : pendingG > 0 || sprayOver
          ? "This send goes past the boron limit"
          : "Past the boron limit"
      : null,
    sprayText: hidden ? null : sprayText,
    sprayPill: !hidden && sprayOver ? `${formatGramAmount(sprayRate)} g in one spray` : null,
    sourceLabel: element === "Cu" ? "EU limit" : "UC limit",
    sourceLine: element === "Cu"
      ? "Commission Implementing Regulation (EU) 2018/1981, Annex I: maximum 28 kg of copper per hectare over a period of 7 years (11,331 g/ac)."
      : "UC 2006 and Peacock and Christensen NG8-99: 1 lb boron per acre in any 366 days (453.59 g/ac), and 2 lb over 730 days (907.18 g/ac). One spray stays at or under 0.5 lb from Budbreak to Harvest, or 1 lb at Post.",
    tankText: hidden ? null : bindingOver > 0
      ? element === "Cu" ? "Copper past 7-year limit" : "Boron past the limit"
      : sprayOver ? "Boron over per-spray max" : null,
    twoYear: element === "B" && twoTighter
      ? { usedG: twoUsed, capG: twoCap, headline: `Boron, last 2 years${nameBit}: ${formatGramAmount(twoUsed)} of ${formatGramAmount(twoCap)} g/ac` }
      : null,
    ring: hidden || !(bindingCap > 0) ? 0 : Math.max(0, Math.min(1, bindingTotal / bindingCap)),
  };
}

/** The row opens itself once when a tank send crosses a cap, or when water alone is already over the boron limit. Copper still waits for a send. */
export function pendingOpens(view: CapView): boolean {
  if (view.hidden || view.level !== "over") return false;
  if (view.element === "B") return true;
  return view.pendingG > 0 || view.sprayPill != null;
}

/** The cap never stops a send. A name-only copper product is sendable too. */
export function capBlocksSend(): false {
  return false;
}

export function missingAnalysisBlocks(nutrientCount: number, bottle: { name: string; mceCu?: number; analysis?: { Cu?: number } } | null | undefined): boolean {
  if (nutrientCount > 0) return false;
  if (needsCopperPercent(bottle)) return false;
  return true;
}

/** Product pounds through the same density path as a send, then the copper percent. */
export function copperFromProduct(bottle: BottleLike, amount: number): number {
  const pct = copperPercent(bottle);
  if (pct == null) return 0;
  const mass = productMassLb(bottle.form, bottle.unit, amount, bottle.density);
  if (mass.lb == null) return 0;
  return mass.lb * (pct / 100) * LB_GRAMS;
}
