import type { Nutrient } from "./budget.ts";

/**
 * Grape pack #1. Every number is copied from the cited table.
 * A slot with no published figure stays null. Nothing here is averaged or invented.
 */

export type CropSystem = "annual" | "preplant" | "perennial_established";

export type CapClass = "VL" | "L" | "M" | "H" | "VH" | "Excess" | "above_maintenance";

export type BandConfidence = "HIGH" | "MED" | "LOW";

export type RemovalCell = {
  value: number;
  min: number | null;
  max: number | null;
};

export type TheoryRegionId = "CA" | "WineWA" | "Eastern" | "Embrapa" | "Peacock" | "WineAustralia";

export type RegionCriticals = {
  id: TheoryRegionId;
  citation: string;
  note: string;
  pH: { min: number | null; max: number | null };
  ec: { max: number | null };
  sar: { sodic_min: number | null };
  esp: { sodic_min: number | null };
  om: { min: number | null };
  cec: { min: number | null };
  tissue: Partial<Record<Nutrient, number | null>>;
  soil: Record<string, never>;
  salinity: Record<string, never>;
};

const EMPTY_CRITICALS = {
  pH: { min: null, max: null },
  ec: { max: null },
  sar: { sodic_min: null },
  esp: { sodic_min: null },
  om: { min: null },
  cec: { min: null },
  tissue: {},
  soil: {},
  salinity: {},
} as const;

/** Regions sit side by side. Do not average them. Criticals stay null until a single published number is cited. */
export const THEORY_REGIONS: Record<TheoryRegionId, RegionCriticals> = {
  CA: {
    id: "CA",
    citation: "Christensen/CDFA bloom petiole",
    note: "UC publishes no soil NPK guidelines for established vines. Established Cap uses tissue or vigor, not soil VL–VH.",
    ...EMPTY_CRITICALS,
  },
  WineWA: {
    id: "WineWA",
    citation: "WineWA T5",
    note: "",
    ...EMPTY_CRITICALS,
  },
  Eastern: {
    id: "Eastern",
    citation: "Rutgers/Ohio",
    note: "",
    ...EMPTY_CRITICALS,
  },
  Embrapa: {
    id: "Embrapa",
    citation: "Ageitec+CQFS",
    note: "",
    ...EMPTY_CRITICALS,
  },
  Peacock: {
    id: "Peacock",
    citation: "Peacock IG3-96 ECe/ESP/Cl/B",
    note: "",
    ...EMPTY_CRITICALS,
  },
  WineAustralia: {
    id: "WineAustralia",
    citation: "Wine Australia T5–10 Colwell/DTPA",
    note: "",
    ...EMPTY_CRITICALS,
  },
};

/** ZIP prefixes are empty on purpose. Unknown ZIP falls back to CA. */
const ZIP_REGION: Record<string, TheoryRegionId> = {};

export function regionForZip(zip: string | null | undefined): TheoryRegionId {
  const key = (zip ?? "").trim();
  return (key && ZIP_REGION[key]) || "CA";
}

/** CDFA fruit removal, pounds per ton. Ranges are the published span, not a second guess. */
export const CDFA_REMOVAL_LB_PER_TON = {
  unit: "lb/ton" as const,
  source: "CDFA",
  N: { value: 2.9, min: 1.8, max: 4.1 },
  P: { value: 0.56, min: 0.44, max: 0.78 },
  K: { value: 4.9, min: 3.2, max: 7.4 },
};

/**
 * Fruit N taken off with harvested wine grapes. Every region uses this one figure.
 * It is not a Plan cap. The CDFA 2.9 cell above is unchanged.
 * WSU, Shcherbatyuk et al., AJEV 77:0770009 (2026).
 * https://www.ajevonline.org/content/ajev/77/1/0770009.full.pdf
 */
export const FRUIT_N_LB_PER_SHORT_TON = {
  value: 2.8,
  unit: "lb N/short ton" as const,
  crop: "wine grape" as const,
  regions: "every" as const,
  source: "WSU, Shcherbatyuk et al., AJEV 77:0770009 (2026)",
  plain: "WSU, nutrient removal from irrigated vineyards, AJEV 2026",
};

/** WineWA T4 fruit removal, kilograms per tonne. No silent conversion into pounds. */
export const WINEWA_REMOVAL_KG_PER_T = {
  unit: "kg/t" as const,
  source: "WineWA T4",
  N: { value: 1.5, min: null, max: null },
  P: { value: 0.3, min: null, max: null },
  K: { value: 3.1, min: null, max: null },
  S: { value: 0.1, min: null, max: null },
  Ca: { value: 0.5, min: null, max: null },
  Mg: { value: 0.1, min: null, max: null },
};

export type LocalRemovalUnit = "lb/ton" | "kg/t";

/** Pick the table that is already in the local unit. Never convert. */
export function removalForLocal(unit: LocalRemovalUnit) {
  return unit === "lb/ton" ? CDFA_REMOVAL_LB_PER_TON : WINEWA_REMOVAL_KG_PER_T;
}

const TISSUE_MIN: Record<Nutrient, number | null> = {
  N: null,
  P: null,
  K: null,
  Ca: null,
  Mg: null,
  S: null,
  Zn: null,
  B: null,
  Mn: null,
  Fe: null,
  Cu: null,
};

/** CAP-BANDS-1. CA petiole at bloom. From inclusive, to exclusive. */
const CA_GRAPE_BANDS: CropPack["cap"]["category_bands"] = {
  // T01 ppm NO3-N [U1] [U2]
  N: [
    { cat: "VL", from: 0, to: 350 },
    { cat: "L", from: 350, to: 500 },
    { cat: "M", from: 500, to: 1200 },
    { cat: "H", from: 1200, to: 2000 },
    { cat: "VH", from: 2000, to: Number.POSITIVE_INFINITY },
  ],
  // T05 ppm [U1]
  Zn: [
    { cat: "VL", from: 0, to: 15 },
    { cat: "L", from: 15, to: 26 },
    { cat: "M", from: 26, to: Number.POSITIVE_INFINITY },
  ],
  // T06 ppm [U1]
  Mn: [
    { cat: "VL", from: 0, to: 20 },
    { cat: "L", from: 20, to: 25 },
    { cat: "M", from: 25, to: 300 },
    { cat: "VH", from: 300, to: Number.POSITIVE_INFINITY },
  ],
  // T07 ppm [U1]
  B: [
    { cat: "VL", from: 0, to: 25 },
    { cat: "L", from: 25, to: 30 },
    { cat: "M", from: 30, to: 80 },
    { cat: "VH", from: 80, to: Number.POSITIVE_INFINITY },
  ],
};

const CA_GRAPE_META: CropPack["cap"]["category_meta"] = {
  N: { confidence: "HIGH", source: "T01 UC Christensen Table 1 [U1]; CDFA FREP Table 1 [U2]" },
  Zn: { confidence: "MED", source: "T05 UC Christensen Table 1 [U1]" },
  Mn: { confidence: "MED", source: "T06 UC Christensen Table 1 [U1]" },
  B: { confidence: "MED", source: "T07 UC Christensen Table 1 [U1]" },
  Cu: { confidence: "LOW", source: "T10 NOT FOUND: UC Table 1 says Cu is not confirmed as a problem in CA [U1]" },
};

export type CropPack = {
  id: string;
  crop: string;
  system: CropSystem;
  biochar_allowed: boolean;
  pH: { min: number | null; max: number | null };
  ec: { max: number | null };
  sar: { sodic_min: number | null };
  esp: { sodic_min: number | null };
  om: { min: number | null };
  cec: { min: number | null };
  tissue: { min: Record<Nutrient, number | null> };
  cap: {
    philosophy_by_class: {
      immobile_pk: "build_maintain";
      n_mobile: "tissue_class_x_yield" | "vigor_column" | "SLAN_pct";
      micro: "tissue_class_x_yield";
      salinity: "critical_zero";
    };
    category_bands: Partial<Record<Nutrient, { cat: CapClass; from: number; to: number }[]>>;
    /** CAP-BANDS-1. Source and confidence per element. */
    category_meta: Partial<Record<Nutrient, { confidence: BandConfidence; source: string }>>;
    multiplier_of_max: { VL: number | null; L: number | null; M: number | null; H: number | null; VH: number | null };
    build_equation: { years: number | null; factor_p: number | null; factor_k: number | null };
    maintain_equation: { removal_table: "cdfa_lb_per_ton" | "winewa_kg_per_t" | null };
    zero_above: "Excess|VH|above_maintenance";
    never_exceed: { wine_n_kg_ha: number | null };
    tissue_overlay: Record<string, never>;
    foliar_trigger: Record<string, never>;
    hooks: {
      embrapa_tissue: {
        source: string;
        excess_cap: 0;
        wine_n_max: { value: number; unit: "kg N/ha" };
        rows: null;
      };
      cdfa_n_vigor: {
        unit: "lb N/ac";
        furrow: readonly [0, readonly [number, number], readonly [number, number]];
        drip: readonly [0, readonly [number, number], readonly [number, number]];
      };
      embrapa_preplant: {
        p_kg_p2o5_ha: { VL: number | null; L: number | null; M: number | null; H: number | null; VH: number | null };
        k: { VL: number | null; L: number | null; M: number | null; H: number | null; VH: number | null };
        k_bump_if_p_below_half_vl: number | null;
      };
    };
  };
  valid: {
    soil_pk_ph_cec_yr: number;
    soil_pk_ph_cec_yr_range: readonly [number, number];
    soil_texture_om_yr: number;
    soil_nitrate: "season_only";
    tissue_petiole_blade: "season_and_stage";
    ec_salinity: "season_or_water_change";
    after_amendment: "force_resample";
  };
  theory: {
    active: TheoryRegionId;
    regions: typeof THEORY_REGIONS;
  };
  /** Empty on purpose until Jordin fills them. */
  gaps: {
    vineyard_lb_per_ppm: null;
    sap_to_cap: null;
    foliar_micro_rates: null;
    decay_curve: null;
    pruning_removal: null;
    micros_g_per_t: null;
  };
};

function criticalsOf(region: TheoryRegionId) {
  const row = THEORY_REGIONS[region];
  return {
    pH: { min: row.pH.min, max: row.pH.max },
    ec: { max: row.ec.max },
    sar: { sodic_min: row.sar.sodic_min },
    esp: { sodic_min: row.esp.sodic_min },
    om: { min: row.om.min },
    cec: { min: row.cec.min },
  };
}

export function grapePack(zip?: string | null): CropPack {
  const active = regionForZip(zip);
  return {
    id: "grape",
    crop: "Grape",
    system: "perennial_established",
    biochar_allowed: false,
    ...criticalsOf(active),
    tissue: { min: { ...TISSUE_MIN } },
    cap: {
      philosophy_by_class: {
        immobile_pk: "build_maintain",
        n_mobile: "tissue_class_x_yield",
        micro: "tissue_class_x_yield",
        salinity: "critical_zero",
      },
      category_bands: CA_GRAPE_BANDS,
      category_meta: CA_GRAPE_META,
      multiplier_of_max: { VL: null, L: null, M: null, H: null, VH: null },
      build_equation: { years: 4, factor_p: null, factor_k: null },
      maintain_equation: { removal_table: active === "WineWA" ? "winewa_kg_per_t" : "cdfa_lb_per_ton" },
      zero_above: "Excess|VH|above_maintenance",
      never_exceed: { wine_n_kg_ha: 15 },
      tissue_overlay: {},
      foliar_trigger: {},
      hooks: {
        embrapa_tissue: {
          source: "Embrapa Tabelas 6–8",
          excess_cap: 0,
          wine_n_max: { value: 15, unit: "kg N/ha" },
          rows: null,
        },
        cdfa_n_vigor: {
          unit: "lb N/ac",
          furrow: [0, [20, 40], [50, 60]] as const,
          drip: [0, [10, 25], [30, 40]] as const,
        },
        embrapa_preplant: {
          p_kg_p2o5_ha: { VL: 200, L: null, M: null, H: 0, VH: 0 },
          k: { VL: 120, L: null, M: null, H: null, VH: 0 },
          k_bump_if_p_below_half_vl: 0.3,
        },
      },
    },
    valid: {
      soil_pk_ph_cec_yr: 3,
      soil_pk_ph_cec_yr_range: [2, 4],
      soil_texture_om_yr: 3,
      soil_nitrate: "season_only",
      tissue_petiole_blade: "season_and_stage",
      ec_salinity: "season_or_water_change",
      after_amendment: "force_resample",
    },
    theory: { active, regions: THEORY_REGIONS },
    gaps: {
      vineyard_lb_per_ppm: null,
      sap_to_cap: null,
      foliar_micro_rates: null,
      decay_curve: null,
      pruning_removal: null,
      micros_g_per_t: null,
    },
  };
}

export const GRAPE_PACK: CropPack = grapePack(null);

/** CAP-BANDS-1. B and Cu with no band (no test, a gap, or no table) get no allowance. */
const NO_ALLOWANCE_UNBANDED = new Set<Nutrient>(["B", "Cu"]);

/**
 * Hybrid Cap as a multiplier on the placeholder budget.
 * 0 only when a published class is Excess, VH, or above maintenance.
 * Null stays 1, except B and Cu, which are 0. Grape VL–VH percents never scale the cap.
 */
export function capMultiplierForClass(nutrient: Nutrient, tableClass: CapClass | null, pack: CropPack = GRAPE_PACK): number {
  if (tableClass == null) return NO_ALLOWANCE_UNBANDED.has(nutrient) ? 0 : 1;
  if (pack.cap.zero_above.split("|").includes(tableClass)) return 0;
  if ((nutrient === "P" || nutrient === "K") && (pack.cap.build_equation.factor_p == null || pack.cap.build_equation.factor_k == null)) return 1;
  return 1;
}

/** Published cutpoints only. An empty band list is Theory, not the 0–100 display scale. */
export function classifyPublished(pack: CropPack, nutrient: Nutrient, value: number | null): CapClass | null {
  if (value == null || !Number.isFinite(value)) return null;
  const bands = pack.cap.category_bands[nutrient];
  if (!bands || bands.length === 0) return null;
  const found = bands.find((band) => value >= band.from && value < band.to);
  return found?.cat ?? null;
}

/** CAP-BANDS-1. OSU EC 1478 Table 7: soil Cl High 20-50 ppm and Excessive >50 ppm get 0 lb potassium chloride (0-0-60)/acre. */
export const KCL_MAX_SOIL_CL_PPM = 20;
/** True only when a soil Cl test is below 20 ppm. No Cl test means no KCl. */
export function kclAllowed(soilClPpm: number | null | undefined): boolean {
  if (soilClPpm == null || !Number.isFinite(soilClPpm)) return false;
  return soilClPpm < KCL_MAX_SOIL_CL_PPM;
}
