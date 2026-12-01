/**
 * Nitrogen report for Data. Applied is the shared ledger.
 * Fruit N is the crop default, or this field's override. No P or K removal.
 * Irrigation N is included only when a water test has already credited pounds.
 */
import { sendSeason } from "./budget.ts";
import { seasonTons } from "./harvest-picks.ts";
import { FRUIT_N_LB_PER_SHORT_TON } from "./crop-pack.ts";
import { activeVarietals, cleanFruitN } from "./doc.ts";
import { theoryAcres } from "./plan-basis.ts";
import type { FieldReport } from "./report.ts";
import { creditOf, formatPlanLb, scopedNutrient } from "./season-plan.ts";
import type { FieldDoc, NutrientShare, NutrientVector } from "./types.ts";
import { convertMass } from "../units.ts";
import { irrigationCredit } from "./water-credit.ts";

export type NSourceKind = "product" | "foliar" | "irrigation";

export type NSource = {
  id: string;
  name: string;
  kind: NSourceKind;
  /** Null when the line is missing, not zero. */
  lb: number | null;
  text: string;
  color: string;
  /** Test date, source, and units. Empty when nothing was used. */
  detail?: string;
  /** lb N/ac for irrigation. Empty when there is no credit. */
  perAcre?: string;
};

export type NScopeRow = {
  id: string;
  name: string;
  color: string;
  appliedLb: number;
  appliedText: string;
  estimated: boolean;
  tons: number | null;
  removedLb: number | null;
  removedText: string;
  netLb: number | null;
  netText: string;
};

export type NReport = {
  season: number;
  scopeId: string;
  acres: number;
  appliedLb: number;
  appliedText: string;
  perAcreText: string;
  estimated: boolean;
  sources: NSource[];
  /** Bar segments. Missing irrigation is not one of them. */
  segments: { id: string; lb: number; color: string }[];
  /** 0–100 across the applied bar. Null when there is no harvest or no applied N. */
  removedAt: number | null;
  removedLabel: string;
  harvest: boolean;
  removedLb: number | null;
  removedText: string;
  tons: number | null;
  tonsText: string;
  netLb: number | null;
  netText: string;
  factor: number;
  factorText: string;
  override: boolean;
  sourcePlain: string;
  rows: NScopeRow[];
};

const SOURCE_COLOR = ["#3E9A62", "#C4A46A", "#7B61C9", "#4C8FE8", "#C45A4A", "#9A7BE0"];
const FOLIAR_COLOR = "#7FA36B";
const IRRIGATION_COLOR = "#5AA2F0";
const UNASSIGNED_COLOR = "#8d897c";

type LogRow = {
  id: string;
  date: string;
  varietalId: string;
  allocations?: NutrientShare[];
  nutrients?: NutrientVector;
  eventId?: string;
  route: "soil" | "foliar";
  product: string;
  planSeason?: number;
};

function logsOf(doc: FieldDoc): LogRow[] {
  return [
    ...doc.fertilizers.map((row) => ({
      id: row.id,
      date: row.date,
      varietalId: row.varietalId,
      allocations: row.allocations,
      nutrients: row.nutrients,
      eventId: row.eventId,
      route: "soil" as const,
      product: row.product,
      planSeason: row.planSeason,
    })),
    ...doc.sprays.map((row) => ({
      id: row.id,
      date: row.date,
      varietalId: row.varietalId,
      allocations: row.allocations,
      nutrients: row.nutrients,
      eventId: row.eventId,
      route: "foliar" as const,
      product: row.product,
      planSeason: row.planSeason,
    })),
  ];
}

type ScopeN = { soilLb: number; foliarG: number; estimated: boolean; products: { name: string; lb: number }[] };

/** Soil pounds and foliar grams for one scope. Same credit path as the shared ledger. */
function scopeN(doc: FieldDoc, scopeId: string, season: number): ScopeN {
  const rows = logsOf(doc);
  const seen = new Set<string>();
  let soilLb = 0;
  let foliarG = 0;
  let estimated = false;
  const products = new Map<string, number>();
  for (const row of rows) {
    if (!row.id || seen.has(row.id)) continue;
    seen.add(row.id);
    if (!row.date || sendSeason(row, doc.lat) !== season) continue;
    const credit = creditOf(doc, row, scopeId, rows);
    if (!(credit.factor > 0)) continue;
    if (!row.nutrients) continue;
    const raw = scopedNutrient(row, scopeId, "N", credit.factor);
    if (!(raw > 0)) continue;
    if (credit.estimated) estimated = true;
    if (row.route === "soil") {
      soilLb += raw;
      const name = row.product.trim() || "Send";
      products.set(name, (products.get(name) ?? 0) + raw);
    } else foliarG += raw;
  }
  return {
    soilLb,
    foliarG,
    estimated,
    products: [...products].map(([name, lb]) => ({ name, lb })),
  };
}

function foliarLb(grams: number): number {
  if (!(grams > 0)) return 0;
  return convertMass(grams, "g", "lb");
}

function ledgerLb(read: ScopeN): number {
  return read.soilLb + foliarLb(read.foliarG);
}

/** Crop default, unless this field stored an override. */
export function fruitNFactor(doc: FieldDoc): { lbPerTon: number; override: boolean } {
  const typed = cleanFruitN(doc.fruitNLbPerTon);
  if (typed == null) return { lbPerTon: FRUIT_N_LB_PER_SHORT_TON.value, override: false };
  return { lbPerTon: typed, override: true };
}

/**
 * Harvest tons for removal.
 * A varietal is its own picks. Whole field is the sum of varietal picks.
 * A block pick counts only when no varietal pick was stored, so the same fruit is not added twice.
 * Unassigned is not a harvest.
 */
export function harvestTons(doc: FieldDoc, scopeId: string, season: number): number | null {
  return seasonTons(doc, scopeId, season);
}

function signedLb(n: number): string {
  const text = formatPlanLb(n);
  if (text === "—" || text === "0" || text.startsWith("-")) return text;
  return `+${text}`;
}

function tonsLabel(tons: number): string {
  return `${formatPlanLb(tons)} t`;
}

function rowOf(doc: FieldDoc, season: number, id: string, name: string, color: string, factor: number): NScopeRow {
  const read = scopeN(doc, id, season);
  const water = irrigationCredit(doc, id, season, theoryAcres(doc, id));
  const waterLb = water.status === "credit" && water.lb != null ? water.lb : 0;
  const appliedLb = ledgerLb(read) + waterLb;
  const tons = harvestTons(doc, id, season);
  const removedLb = tons == null ? null : tons * factor;
  const netLb = removedLb == null ? null : appliedLb - removedLb;
  return {
    id,
    name,
    color,
    appliedLb,
    appliedText: `${formatPlanLb(appliedLb)}${read.estimated ? " est." : ""}`,
    estimated: read.estimated,
    tons,
    removedLb,
    removedText: removedLb == null ? "No harvest yet" : formatPlanLb(removedLb),
    netLb,
    netText: netLb == null ? "" : signedLb(netLb),
  };
}

export function nReport(input: {
  doc: FieldDoc;
  scopeId: string;
  season: number;
  /** Pounds a water test already credited. Omit until that test exists. Whole field only. */
  irrigationLb?: number | null;
}): NReport {
  const scopeId = input.scopeId || "field";
  const water = irrigationCredit(input.doc, scopeId, input.season, theoryAcres(input.doc, scopeId));
  const override = scopeId === "field" && input.irrigationLb != null && Number.isFinite(input.irrigationLb) ? input.irrigationLb : null;
  const fromTest = water.status === "credit" && water.lb != null;
  const irrigation = fromTest ? water.lb : override;
  const irrigationText = irrigation != null ? formatPlanLb(irrigation) : water.status === "needs-volume" ? "Needs water volume" : "Needs water test";
  const read = scopeN(input.doc, scopeId, input.season);
  const foliar = foliarLb(read.foliarG);
  const appliedLb = ledgerLb(read) + (irrigation ?? 0);
  const acres = theoryAcres(input.doc, scopeId);
  const factor = fruitNFactor(input.doc);
  const tons = harvestTons(input.doc, scopeId, input.season);
  const removedLb = tons == null ? null : tons * factor.lbPerTon;
  const netLb = removedLb == null ? null : appliedLb - removedLb;
  const sources: NSource[] = read.products.map((product, index) => ({
    id: `product:${product.name}`,
    name: product.name,
    kind: "product",
    lb: product.lb,
    text: formatPlanLb(product.lb),
    color: SOURCE_COLOR[index % SOURCE_COLOR.length]!,
  }));
  if (foliar > 0) {
    sources.push({
      id: "foliar",
      name: "Foliar",
      kind: "foliar",
      lb: foliar,
      text: formatPlanLb(foliar),
      color: FOLIAR_COLOR,
    });
  }
  sources.push(irrigation != null ? {
    id: "irrigation",
    name: "Irrigation water",
    kind: "irrigation",
    lb: irrigation,
    text: irrigationText,
    color: IRRIGATION_COLOR,
    ...(fromTest ? { detail: water.detail, perAcre: water.perAcreText } : {}),
  } : {
    id: "irrigation",
    name: "Irrigation water",
    kind: "irrigation",
    lb: null,
    text: irrigationText,
    color: IRRIGATION_COLOR,
    ...(water.detail ? { detail: water.detail } : {}),
  });
  const segments = sources.flatMap((source) => (source.lb != null && source.lb > 0 ? [{ id: source.id, lb: source.lb, color: source.color }] : []));
  const rows = [
    ...activeVarietals(input.doc).map((item) => rowOf(input.doc, input.season, item.id, item.name, item.color, factor.lbPerTon)),
    rowOf(input.doc, input.season, "", "Unassigned", UNASSIGNED_COLOR, factor.lbPerTon),
  ];
  return {
    season: input.season,
    scopeId,
    acres,
    appliedLb,
    appliedText: formatPlanLb(appliedLb),
    perAcreText: acres > 0 ? (appliedLb / acres).toFixed(2) : "—",
    estimated: read.estimated,
    sources,
    segments,
    removedAt: removedLb != null && appliedLb > 0 ? Math.max(0, Math.min(100, (removedLb / appliedLb) * 100)) : null,
    removedLabel: removedLb == null ? "" : `Removed ${formatPlanLb(removedLb)}`,
    harvest: tons != null,
    removedLb,
    removedText: removedLb == null ? "No harvest yet" : formatPlanLb(removedLb),
    tons,
    tonsText: tons == null ? "" : tonsLabel(tons),
    netLb,
    netText: netLb == null ? "" : signedLb(netLb),
    factor: factor.lbPerTon,
    factorText: formatPlanLb(factor.lbPerTon),
    override: factor.override,
    sourcePlain: FRUIT_N_LB_PER_SHORT_TON.plain,
    rows,
  };
}

/** Same paper report as the field print. Missing lines stay as words. */
export function nReportPrint(report: NReport, fieldName: string): FieldReport {
  const factor = `${report.factorText} lb N per short ton (${report.override ? "field override" : "crop default"})`;
  return {
    title: `Nitrogen · ${fieldName} · ${report.season}`,
    subtitle: `${factor}. ${report.sourcePlain}`,
    sections: [
      {
        title: "Applied",
        lines: [
          { label: "Applied lb N", value: report.appliedText },
          { label: "lb/ac", value: report.perAcreText },
          { label: "Acres", value: report.acres > 0 ? formatPlanLb(report.acres) : "—" },
        ],
      },
      {
        title: "By source",
        lines: [
          ...report.sources.map((source) => ({
            label: source.detail ? `${source.name} · ${source.detail}` : source.name,
            value: source.perAcre ? `${source.text} · ${source.perAcre} lb/ac` : source.text,
          })),
          {
            label: report.harvest ? `Removed by crop · ${report.tonsText}` : "Removed by crop",
            value: report.harvest ? report.removedText : "No harvest yet",
          },
          { label: "Factor", value: factor },
          { label: "Applied minus removed", value: report.harvest ? report.netText : "—" },
        ],
      },
      {
        title: "By scope",
        lines: report.rows.map((row) => ({
          label: row.name,
          value: `${row.appliedText} applied · ${row.removedText} removed${row.netText ? ` · ${row.netText} net` : ""}`,
        })),
      },
    ],
  };
}
