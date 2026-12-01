import type { WeatherWarn } from "./warn.ts";

export const CELL_STATES = ["live", "stunted", "dead", "baby", "vacant", "black"] as const;
export type CellState = (typeof CELL_STATES)[number];

export type Edge = {
  start: number;
  end: number;
  startLocked: boolean;
  endLocked: boolean;
};

/** Trellis T posts for one field. Optional on the doc: absent = show, every 4, primary on. */
export type PostSettings = { show: boolean; every: number; primary: boolean };

export type WireGauge = "14" | "12.5";
/** Free-text labels for the build list. No effect on counts. */
export type BuildLabels = { endPost: string; linePost: string; arm: string; bolt: string; stake: string; tube: string };
/** Box build list settings for one field. Optional on the doc: absent = BUILD_DEFAULTS (build.ts). All lengths in ft. */
export type BuildSettings = {
  endGap: number;
  tail: number;
  arms: number;
  topGauge: WireGauge;
  wrap: number;
  bracing: "anchor" | "hbrace";
  anchorH: number;
  anchorD: number;
  anchorGauge: WireGauge;
  roll125: number | null;
  roll14: number | null;
  wireWaste: number;
  polyWaste: number;
  stapleWaste: number;
  polyTail: number;
  headerEnd: "start" | "end";
  stakes: boolean;
  tubes: boolean;
  labels: BuildLabels;
  /** Run from the box header to each valve, ft, by valve id. Missing = not set. */
  runFt: Record<string, number>;
};

export type ValveSettings = {
  emitters: number;
  gph: number;
  from: string;
};

export type Valve = {
  id: string;
  name: string;
  color: string;
  notes: string;
  deletedAt: string | null;
  settings: ValveSettings[];
  /** Emitters per vine that are capped or off. Dead vines still count. */
  cappedEmitters?: number;
  /**
   * Set on valves created without a typed rate. Empty settings stay empty.
   * Absent on older valves, which still load the stored default.
   */
  noRate?: boolean;
};

export type BerryColor = "red" | "white";
export type GrapeUse = "wine" | "table";
export type WineStyle = "still" | "sparkling";

export type ShadeReading = { date: string; pct: number };

/** Last-season tons/ac for one plan season. The value typed for season S is the S-1 harvest. */
export type SeasonYield = { tons: number; savedAt: string };
export type RipenessTargets = {
  brixLo: number;
  brixHi: number;
  phLo: number | null;
  phHi: number | null;
  taLo: number | null;
  taHi: number | null;
};

export type Varietal = {
  id: string;
  name: string;
  /** Map swatch. Not the berry color. */
  color: string;
  berry: BerryColor;
  use: GrapeUse;
  style: WineStyle;
  clone: string;
  rootstock: string;
  yearPlanted: number | null;
  trellis: string;
  notes: string;
  deletedAt: string | null;
  targets: RipenessTargets;
  /** Stage Kc overrides. Missing keys use the field water book. */
  kc: Partial<Record<KcKey, number>>;
  /** Drippers per vine. Empty uses the valve setting. */
  emitters?: number;
  /** Gallons per hour from one dripper. Empty uses the valve setting. */
  gph?: number;
  /** Optional trellis. Absent means the field trellis. */
  trellisKind?: TrellisKind;
  /** Dated whole percents of ground shaded at solar noon. */
  shadeReadings?: ShadeReading[];
  /** Whole percent of the full water need, 10–99. Absent means 100. */
  waterSharePct?: number;
  /** MM-DD. Empty means no window. Never filled with August–October. */
  harvestFrom: string;
  harvestTo: string;
  /** Set by hand, or after the last pick once the harvest window has ended. */
  harvestComplete?: boolean;
  /** Phenology stage on the crop pack's rail. Only Plan writes it (ONE_RAIL P2.1, P4.1). */
  stage?: VarietalStage;
  /** Whole-block age. Absent means mature. yearPlanted does not set it, and nothing is written back. */
  ageClass?: { cls: "baby1" | "baby2" | "mature"; from: number };
  /** Earlier choices, so a season before the current `from` keeps its plan. */
  ageClassHistory?: { cls: "baby1" | "baby2" | "mature"; from: number }[];
  /** Oz of N per vine for a baby season. Null uses the default. */
  babyPlan?: Record<string, { ozPerVine: number | null }>;
  /** Grow check for a baby season. choice is Keep or Raise once that was offered. */
  growthCheck?: Record<string, { clustersDropped: boolean; green: "y" | "n" | null; internodes: "y" | "n" | null; wire: "y" | "n" | null; choice?: "keep" | "raise" }>;
  /** Baby rail for one season. Mature blocks keep the field stage. */
  blockStage?: { season: number; stage: "Dormant" | "Budbreak" | "Grow" | "Post"; setAt: string };
  /** This varietal's share of field.plantedSeason. Cell index to season. */
  cellYears?: Record<string, number>;
  /** Asked once about Young vines with no planted year. */
  ageAsked?: boolean;
  /** Quiet line after replants are painted Live. */
  turnedLive?: { season: number; n: number };
  /** Catalog crop class. Absent means unassigned, not grape. */
  cropId?: string;
  /** Plan-season tons/ac. Key is the plan season. Absent until someone types a yield. */
  lastYield?: Record<string, SeasonYield>;
};

/** One phenology stage for the whole field in one season. Shared by Plan, Apply, and Data. */
export type SeasonStage = {
  season: number;
  stage: string;
  setAt: string;
};

/** One stage per varietal. season is the year the stage was set; setAt is an ISO time. */
export type VarietalStage = {
  name: string;
  season: number;
  setAt: string;
  setBy: "user" | "migration";
  /** Fine display stage (Shoot/Lag/Harvest/…) when it maps to name. Optional; old records omit it. */
  display?: string;
};

export const PHENO_KINDS = ["budbreak", "bloom", "set", "veraison", "harvest"] as const;
export type PhenoKind = (typeof PHENO_KINDS)[number];

export type PhenoEntry = {
  id: string;
  varietalId: string;
  kind: PhenoKind;
  date: string;
  note: string;
};

/** Brix is stored as tenths (234 = 23.4). Range 0–40. Null only on a harvest sample saved without Brix. */
export type RipenessSample = {
  id: string;
  date: string;
  /** Empty means a block sample, not a varietal. */
  varietalId: string;
  brixTenths: number | null;
  ph: number | null;
  ta: number | null;
  berries: number | null;
  method: string;
  /** mg N/L. Absent on older samples. */
  yan?: number | null;
};

export type HarvestRecord = {
  id: string;
  date: string;
  /** Empty means the whole block. */
  varietalId: string;
  tons: number;
  /** Planted acres and vines at the time of the record. */
  plantedAcres: number;
  plantedVines: number;
  /** Optional pick note. Older records omit it. */
  note?: string;
  /** Brix stored as tenths (246 = 24.6). Range 0–40. Older records omit it. */
  brixTenths?: number | null;
};

export const LOG_KINDS = ["watch", "disease", "frost", "replant", "event"] as const;
export type LogKind = (typeof LOG_KINDS)[number];

export const PESTS = [
  ["powdery", "Powdery mildew"],
  ["downy", "Downy mildew"],
  ["botrytis", "Botrytis/sour rot"],
  ["root-rot", "Texas root rot"],
  ["pierces", "Pierce's disease"],
  ["leafroll", "Leafroll"],
  ["red-blotch", "Red blotch"],
  ["nematode", "Root-knot nematode"],
  ["phylloxera", "Phylloxera"],
  ["mealybug", "Mealybug"],
  ["leafhopper", "Leafhopper"],
  ["mites", "Spider mites"],
  ["birds", "Birds"],
  ["deer", "Deer/javelina"],
  ["other", "Other"],
] as const;

export type PestId = (typeof PESTS)[number][0];

export type ScoutLog = {
  id: string;
  kind: LogKind;
  date: string;
  scope: "field" | "varietal" | "valve" | "vines";
  varietalId: string;
  valveId: string;
  cells: { r: number; v: number }[];
  note: string;
  photos: string[];
  pest: string;
  pestOther: string;
  severityMode: "percent" | "scale" | "";
  incidencePct: number | null;
  severityPct: number | null;
  /** 0 none, 1 trace, 2 light, 3 moderate, 4 severe. */
  scale: number | null;
  replant: "needed" | "done" | "";
  /** Plan season stamped when a flag walk was saved. Older logs omit it. */
  season?: number;
  /** Flag walks only. Absent on every older row. Synced with the log. */
  archived?: boolean;
  /** Optional nutrient tags on a flag-walk report. Keys are N/P/K/Mg/B/Zn/Fe/?. Older rows and untagged saves omit it. */
  nutrientTags?: string[];
  /** Optional v2 issue fields. Older logs omit them. */
  title?: string;
  category?: LaborCategory;
  severity?: IssueSeverity;
  rowNum?: number | null;
  vineNum?: number | null;
  resolvedAt?: string | null;
  /** What was done, when the issue was resolved. Older logs omit it. */
  resolvedNote?: string | null;
  projectId?: string | null;
  /** Plan season stamped when the issue was posted. Older logs omit it and stay in their calendar year. */
  planSeason?: number;
};

export type SoilEntry = {
  id: string;
  date: string;
  kind: "soil" | "petiole";
  varietalId: string;
  lab: string;
  note: string;
  /** LOG-TRACE-2. Set only on a test log: the SoilReading.id in fv.soil.v1. Entry id is "test-" + testId. */
  testId?: string;
  /** reading.test, such as "kit", "nitrate", "ai-photo", "lab". */
  test?: string;
  /** Lab, Kit, Meter, AI or Theory. */
  method?: string;
  element?: NutrientKey;
  /** Reading value at log time, unitless like the reading. */
  value?: number;
  /** Soil side moves the Soil budget; plant side moves Foliar. */
  route?: "soil" | "foliar";
  /** Cap multiplier before and after the reading. Read only. */
  capBefore?: number;
  capAfter?: number;
};

/** Record only. The app does not turn this into a nutrient plan. */
export type NutrientKey = "N" | "P" | "K" | "Ca" | "Mg" | "S" | "Zn" | "B" | "Mn" | "Fe" | "Cu";
/** Foliar grams or soil pounds. Older rows omit it. */
export type NutrientVector = Partial<Record<NutrientKey, number>>;

export const NUTRIENT_KEYS: NutrientKey[] = ["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"];

export function cleanNutrientVector(raw: unknown): NutrientVector | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: NutrientVector = {};
  let any = false;
  for (const key of NUTRIENT_KEYS) {
    const value = Number((raw as Record<string, unknown>)[key]);
    if (!Number.isFinite(value) || value <= 0) continue;
    out[key] = Math.round(value * 1e6) / 1e6;
    any = true;
  }
  return any ? out : undefined;
}

export function cleanBottleMeta(raw: { bottleId?: unknown; bottleName?: unknown; containers?: unknown }): {
  bottleId?: string;
  bottleName?: string;
  containers?: number;
} {
  const bottleId = typeof raw.bottleId === "string" ? raw.bottleId.trim().slice(0, 80) : "";
  const bottleName = typeof raw.bottleName === "string" ? raw.bottleName.trim().slice(0, 80) : "";
  const containers = typeof raw.containers === "number" && Number.isFinite(raw.containers) && raw.containers > 0
    ? Math.round(Math.min(100000, raw.containers) * 1000) / 1000
    : 0;
  return {
    ...(bottleId ? { bottleId } : {}),
    ...(bottleName ? { bottleName } : {}),
    ...(containers ? { containers } : {}),
  };
}

/** Share of one application record. The record's nutrient mass is the full amount. Empty varietalId is the unassigned acres. */
export type NutrientShare = {
  varietalId: string;
  share: number;
  /** Acres used for this share at send time. Later acreage edits do not rewrite it. */
  acres?: number;
  /** This share's nutrient mass, in the record's unit (soil lb, foliar g). */
  nutrients?: NutrientVector;
  /** This share of the product quantity. */
  quantity?: number;
};

export type FertilizerEntry = {
  id: string;
  date: string;
  product: string;
  /** Pounds of nitrogen per acre, as written on the bag or the note. */
  lbNPerAcre: number;
  varietalId: string;
  note: string;
  /** Soil pounds by element. With allocations, this is the full amount, not a per-varietal copy. */
  nutrients?: NutrientVector;
  bottleId?: string;
  bottleName?: string;
  containers?: number;
  /** Present when the grower assigned this full amount across varietals at commit time. */
  allocations?: NutrientShare[];
  /** Acres of the receiving scope when this was sent. Older rows omit it. */
  sentAcres?: number;
  /** Links the stock deduction and this field record. A retry with the same id does not add another row. */
  eventId?: string;
  /** Local HH:MM. Missing on older soil rows. */
  time?: string;
  endTime?: string;
  windMph?: number | null;
  windDir?: string;
  tempF?: number | null;
  method?: string;
  applicator?: string;
  applicatorLicense?: string;
  epa?: string;
  reiHours?: number;
  phiDays?: number;
  /** Set when REI and PHI were copied from Stock at send. Absent on older rows. */
  reiPhiFromStock?: boolean;
  /** Set when wind and temperature were copied from the station. Absent when typed. */
  weatherFromStation?: boolean;
  /** Plan season this send belongs to. Absent on older rows, which still read as the calendar year. */
  planSeason?: number;
  /** Plan stage of each target block at send. Key is a varietal id. */
  planStages?: Record<string, string>;
};

export type WaterRun = {
  id: string;
  valveId: string;
  date: string;
  time: string;
  minutes: number;
  status: "ran" | "skipped";
  note: string;
  /** Named source, matched to a water test. Missing on older runs. */
  source?: string;
  /** Plan season this run belongs to. Absent on older runs, which still read as the calendar year. */
  planSeason?: number;
  /**
   * Gal/hr at the moment the run was logged, plus each varietal's gal/hr.
   * Later map edits and a deleted valve do not rewrite this. Absent on older runs.
   */
  flow?: { galHr: number; byVarietal: Record<string, number>; vines?: number };
};

export type Schedule = {
  id: string;
  valveId: string;
  monthFrom: number;
  monthTo: number;
  mode: "weekdays" | "every";
  weekdays: number[];
  everyN: number;
  anchor: string;
  startTime: string;
  minutes: number;
  active: boolean;
  reason: string;
};

export type MaintEntry = {
  id: string;
  valveId: string;
  date: string;
  kind: "emitter" | "line";
  note: string;
};

/** Hours only. No pay, overtime, or cost. */
export const LABOR_CATEGORIES = ["field", "canopy", "irrigation", "fertilizer", "pest", "plant", "harvest", "misc"] as const;
export type LaborCategory = (typeof LABOR_CATEGORIES)[number];
export type IssueSeverity = "urgent" | "watch" | "low";
export const LABOR_LABEL: Record<LaborCategory, string> = {
  field: "Field",
  canopy: "Canopy",
  irrigation: "Irrigation",
  fertilizer: "Fertilizer",
  pest: "Pest",
  plant: "Plant",
  harvest: "Harvest",
  misc: "Misc",
};

export type LaborEntry = {
  id: string;
  date: string;
  task: string;
  crew: number;
  workers: string;
  hours: number;
  /** Missing on older rows. Treated as Misc. */
  category?: LaborCategory;
  /** Empty means the whole field. */
  varietalId?: string;
  /** Set when the category is irrigation. The line stays on this field. */
  valveId?: string;
  projectId?: string | null;
  projectName?: string | null;
  note?: string;
  userId?: string;
  savedBy?: string;
  /** Browser that saved this line. Not a person. */
  deviceId?: string;
  deviceLabel?: string;
  updatedAt?: string;
  deletedAt?: string | null;
  /** Set when a Plant entry is logged from a replant issue. Older rows omit it. */
  issueId?: string;
  /** Plan season this line belongs to. Absent on older rows, which still read as the calendar year. */
  planSeason?: number;
};

export type ProjectStatus = "draft" | "active" | "done";

export type ProjectEntry = {
  id: string;
  name: string;
  category: LaborCategory;
  targetHours?: number | null;
  varietalId?: string | null;
  valveId?: string | null;
  notes?: string;
  status: ProjectStatus;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  /** YYYY-MM-DD. Optional. */
  startDate?: string | null;
  dueDate?: string | null;
  /** Names only. Not a crew roster. */
  people?: string[];
};

/** A spray. PHI and REI ends are derived, not typed in. */
export type Spray = {
  id: string;
  date: string;
  /** Local HH:MM. Empty is treated as 06:00. */
  time: string;
  product: string;
  target: string;
  /** Pre-harvest interval, whole days, 0–120. */
  phiDays: number;
  /** Restricted-entry interval, whole hours, 0–720. */
  reiHours: number;
  varietalId: string;
  note: string;
  /** EPA registration number. Empty if the label has none. */
  epa?: string;
  /** Rate per acre, with the unit in the text, such as "2 lb/ac". */
  rate?: string;
  /** Mix volume in gallons. Null if it was not written down. */
  volumeGal?: number | null;
  windMph?: number | null;
  tempF?: number | null;
  applicator?: string;
  /** Nearby 2,4-D. Combined with wind for the drift warning. */
  nearby24d?: boolean;
  /** Vines the spray covered. Empty uses the varietal, or the whole field. */
  cells?: { r: number; v: number }[];
  /** Foliar grams by element. With allocations, this is the full amount, not a per-varietal copy. */
  nutrients?: NutrientVector;
  bottleId?: string;
  bottleName?: string;
  containers?: number;
  /** Present when the grower assigned this full amount across varietals at commit time. */
  allocations?: NutrientShare[];
  /** Acres of the receiving scope when this was sent. Older rows omit it. */
  sentAcres?: number;
  /** Links the stock deduction and this field record. A retry with the same id does not add another row. */
  eventId?: string;
  endTime?: string;
  windDir?: string;
  method?: string;
  applicatorLicense?: string;
  /** Set when REI and PHI were copied from Stock at send. Absent on older rows. */
  reiPhiFromStock?: boolean;
  /** Set when wind and temperature were copied from the station. Absent when typed. */
  weatherFromStation?: boolean;
  /** Plan season this send belongs to. Absent on older rows, which still read as the calendar year. */
  planSeason?: number;
  /** Plan stage of each target block at send. Key is a varietal id. */
  planStages?: Record<string, string>;
};

export type KcKey = "dormant" | "bud" | "shoot" | "bloom" | "veraison" | "ripening" | "post";

export const WATER_SOURCE_TYPES = ["well", "city", "surface", "recycled", "other"] as const;
export type WaterSourceType = (typeof WATER_SOURCE_TYPES)[number];
export const NITRATE_UNITS = ["NO3-N", "NO3"] as const;
export type NitrateUnits = (typeof NITRATE_UNITS)[number];

/** One water test. Older books omit the collection. Optional suitability numbers are stored only. */
export type WaterTest = {
  id: string;
  date: string;
  sourceType: WaterSourceType;
  sourceName: string;
  nitratePpm: number;
  nitrateUnits: NitrateUnits;
  labName?: string;
  method?: "lab" | "meter";
  note?: string;
  ph?: number;
  ecDsM?: number;
  tdsPpm?: number;
  bicarbonateMeq?: number;
  carbonateMeq?: number;
  boronPpm?: number;
  chloridePpm?: number;
  sodiumPpm?: number;
  sar?: number;
  nh4nPpm?: number;
  /** Grower chose this test for its source instead of averaging. */
  picked?: boolean;
};

export type WaterPrefs = {
  efficiency: number;
  rainIn: number;
  /** When false, the rain-skip suggestion stays hidden. */
  rainSkip: boolean;
  canopyPct: number | null;
  kc: Record<KcKey, number>;
};

export const DEFAULT_WATER: WaterPrefs = {
  efficiency: 0.9,
  rainIn: 0.25,
  rainSkip: true,
  canopyPct: null,
  kc: {
    dormant: 0.15,
    bud: 0.25,
    shoot: 0.4,
    bloom: 0.6,
    veraison: 0.75,
    ripening: 0.65,
    post: 0.35,
  },
};

/** Fallback for a space with no valve, and for an older valve that has no stored row. New valves set noRate and do not receive this. */
export const DEFAULT_DRIP: ValveSettings = { emitters: 2, gph: 1, from: "1970-01-01" };

export type WeatherStage = "bud" | "shoot" | "season" | "fall" | "winter";
export type StageMode = "auto" | WeatherStage;
export type GddMode = "apr1" | "jan1" | "biofix";

export type AlertThresholds = {
  frostWarnF: number;
  frostShootF: number;
  frostBudF: number;
  fallEndF: number;
  hardFreezeF: number;
  winterHighF: number;
  winterLowF: number;
  heatSunburnF: number;
  heatShutdownF: number;
  rainIn: number;
  rainChancePct: number;
  monsoonRhPct: number;
};

export const DEFAULT_THRESHOLDS: AlertThresholds = {
  frostWarnF: 34,
  frostShootF: 30,
  frostBudF: 28,
  fallEndF: 32,
  hardFreezeF: 28,
  winterHighF: 5,
  winterLowF: 0,
  heatSunburnF: 100,
  heatShutdownF: 110,
  rainIn: 0.05,
  rainChancePct: 30,
  monsoonRhPct: 50,
};

/** On-farm readings. Null means "no gauge value" and the grid number stands. */
export type ManualWeather = {
  date: string;
  rainIn: number | null;
  lowF: number | null;
  hail: boolean;
  windMph: number | null;
  note: string;
};

export type FrostNote = {
  id: string;
  date: string;
  note: string;
};

export type LightAlerts = {
  mildew: boolean;
  botrytis: boolean;
};

export type WeatherBook = {
  gddMode: GddMode;
  gddModified: boolean;
  budBreak: string | null;
  stageMode: StageMode;
  thresholds: AlertThresholds;
  manuals: ManualWeather[];
  frostNotes: FrostNote[];
  /** Editable site note. Computed Winkler region still comes from degree days. */
  winklerContext: string;
  /** Spray window. Absent on older books reads as the defaults. */
  sprayWindMin: number;
  sprayWindMax: number;
  sprayDeltaTMinF: number;
  sprayDeltaTMaxF: number;
  sulfurHeatF: number;
  calmWarn: boolean;
  lightAlerts: LightAlerts;
};

export const DEFAULT_WEATHER_BOOK: WeatherBook = {
  gddMode: "apr1",
  gddModified: false,
  budBreak: null,
  stageMode: "auto",
  thresholds: { ...DEFAULT_THRESHOLDS },
  manuals: [],
  frostNotes: [],
  winklerContext: "",
  sprayWindMin: 3,
  sprayWindMax: 10,
  sprayDeltaTMinF: 3.6,
  sprayDeltaTMaxF: 14.4,
  sulfurHeatF: 100,
  calmWarn: true,
  lightAlerts: { mildew: false, botrytis: false },
};

export type WeatherPoint =
  | { kind: "grid" }
  | { kind: "azmet"; id: string }
  | { kind: "asos"; id: string; name: string; lat: number; lon: number };

/** Field default. Absent reads as VSP. Vertical trellis is VSP, not a separate kind. */
export type TrellisKind = "vsp" | "sprawl" | "quad" | "lyre" | "other";

/** One element's cap warning. Absent reads as the published default, on. */
export type FieldCapSetting = {
  mode: "default" | "own" | "off";
  /** Grams per acre over the same window. Used only when mode is own. */
  ownGPerAc?: number;
};

/** Per field. Missing Cu or B means that element's published limit is on. */
export type FieldCaps = {
  Cu?: FieldCapSetting;
  B?: FieldCapSetting;
};

export type BlockIrrigation = "none" | "drip" | "sprinkler" | "furrow";
export type BlockFloor = "legume" | "winter" | "summer" | "sod" | "bare";
export type BlockPrunings = "left" | "removed";
/** Optional block facts. One current object per field, upserted. Absent = unset. Deficit is kept only with drip, and only as true. Rootstock stays on Varietal. */
export type BlockFacts = { irrigation?: BlockIrrigation; deficit?: true; floor?: BlockFloor; prunings?: BlockPrunings; updatedAt?: string };
/** One block-facts edit carried by field.meta. Only the changed keys; null clears that key. */
export type BlockFactsChange = { irrigation?: BlockIrrigation | null; deficit?: true | null; floor?: BlockFloor | null; prunings?: BlockPrunings | null; updatedAt?: string };

/** Canonical units are feet, acres, gallons, and Fahrenheit. */
export type FieldDoc = {
  id: string;
  name: string;
  rows: number;
  vinesPerRow: number;
  vineFt: number;
  rowFt: number;
  headlandFt: number;
  acresOverride: number | null;
  /** Field-level last-season tons/ac when the field has no varietals. Same map as Varietal.lastYield. */
  lastYield?: Record<string, SeasonYield>;
  /** Set once local yield entries have been copied onto this field. The old key is left in place. */
  yieldMigrated?: boolean;
  lat: number | null;
  lon: number | null;
  /** Feet. Null until the vineyard's elevation is known. */
  elevationFt: number | null;
  weatherZip: string | null;
  /** IANA zone from the vineyard location. Empty uses the book setting. */
  timezone: string;
  /** Vineyard or property name. Empty groups the field as Unnamed vineyard. */
  property?: string;
  version: number;
  deletedAt: string | null;
  /** Set when trash is emptied. The row stays, with deleted_at. */
  purgedAt?: string | null;
  /** Hidden from Data > Fields. The map still lists it. */
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
  /** Cell key "row:vine" to the name of the person who last marked it. */
  markSavedBy?: Record<string, string>;
  /** Cell key "row:vine" to the device label that last marked it. */
  markDevice?: Record<string, string>;
  edges: Edge[];
  /** Trellis T posts. Optional. Absent = defaults (see posts.ts). */
  posts?: PostSettings;
  /** Box build list settings. Optional. Absent = defaults (see build.ts). */
  build?: BuildSettings;
  states: CellState[];
  valveIds: string[];
  varietalIds: string[];
  /** Parallel to the vine grid. Missing, or "", means no crop assignment. */
  cropIds?: string[];
  /** Wine or table. Absent means wine. Does not migrate older fields. */
  grapeUse?: "wine" | "table";
  /** Season the field was marked newly planted. Absent on older fields. */
  newPlanting?: number;
  valves: Valve[];
  varietals: Varietal[];
  phenology: PhenoEntry[];
  ripeness: RipenessSample[];
  harvests: HarvestRecord[];
  scouts: ScoutLog[];
  soils: SoilEntry[];
  fertilizers: FertilizerEntry[];
  runs: WaterRun[];
  schedules: Schedule[];
  maintenance: MaintEntry[];
  labor: LaborEntry[];
  /** Multi-day work such as Nets or Pruning. Missing on older books. */
  projects?: ProjectEntry[];
  sprays: Spray[];
  /** Gallons of spray mix per acre. Absent means a manganese plan stays lb/100 gal. */
  sprayGalPerAc?: number | null;
  /**
   * Ids of deleted Apply sends. A later upsert of the same id or event does not put the send back.
   * Missing on older books.
   */
  droppedSends?: { id: string }[];
  /** Vigor classes. Missing on older books. */
  vigor: VigorRecord[];
  /** Field phenology by season. Missing on older books. Does not change nutrient pace. */
  seasonStages?: SeasonStage[];
  /** Season Plan, Apply, and Data are reading. Missing uses the season of today. */
  seasonView?: number | null;
  /**
   * This field's lb N removed per short ton of harvested fruit.
   * Missing uses the crop default. Older docs omit it.
   */
  fruitNLbPerTon?: number | null;
  /** Optional block facts. One current object. Absent = unset. */
  blockFacts?: BlockFacts;
  /** Water tests for irrigation N. Missing on older books. */
  waterTests?: WaterTest[];
  water: WaterPrefs;
  weatherPoint: WeatherPoint;
  weatherBook: WeatherBook;
  /** Field trellis. Optional. Absent reads as VSP. */
  trellis?: TrellisKind;
  /** Weather warning prefs. Optional. Absent = normal, all hazards on, site defaults. */
  weatherWarn?: WeatherWarn;
  /** Cell index to the season a vine was painted Young. Absent on older books. */
  plantedSeason?: Record<string, number>;
  /** Cell index to the day a vine was painted Young, YYYY-MM-DD. Absent when no date was stored. */
  plantedDate?: Record<string, string>;
  /** Asked once about Young vines with no planted year. Key is a varietal id, or "none". */
  ageAsked?: Record<string, true>;
  /**
   * Copper and boron cap warnings. Missing means both limits are on.
   * Off hides the ring. Own replaces the default g/ac over the same window.
   */
  caps?: FieldCaps;
};

/** One vigor class for one varietal, one season, one read. It does not change a budget. */
export type VigorRecord = {
  id: string;
  varietalId: string;
  season: number;
  date: string;
  read: "bloom" | "veraison";
  vigor: "weak" | "medium" | "vigorous";
  tips: "growing" | "stopped" | null;
  laterals: "few" | "many" | null;
  canopy: "open" | "closed" | null;
  /** Notebook only. Same storage as a scout photo. Never a rate. */
  photos: string[];
  note: string;
  savedAt: string;
};

/** Book-level prompt. Days stay empty until someone types a number. */
export type VigorPrompt = {
  stage: "Bloom";
  daysAfterBudbreak: number | null;
  veraisonRead: boolean;
};

export const DEFAULT_VIGOR_PROMPT: VigorPrompt = {
  stage: "Bloom",
  daysAfterBudbreak: null,
  veraisonRead: false,
};

export type BookRole = "admin" | "editor" | "viewer";

export const BOOK_ROLES: BookRole[] = ["viewer", "editor", "admin"];

export type AreaUnit = "acres" | "ha";
export type VolumeUnit = "gal" | "L";
export type TempUnit = "F" | "C";
export type LengthUnit = "ft" | "m";

export type BookSettings = {
  timezone: string;
  areaUnit: AreaUnit;
  volumeUnit: VolumeUnit;
  tempUnit: TempUnit;
  lengthUnit: LengthUnit;
  waterSeasonStart: string;
  laborSeasonStart: string;
  headlandFt: number;
  /** When to ask for a vigor class. Absent on older books means Bloom, no day count, no second read. */
  vigorPrompt?: VigorPrompt;
  /** Farm display name. Empty until a later screen sets it. Older books read as "". */
  farmName?: string;
};

export const DEFAULT_SETTINGS: BookSettings = {
  timezone: "America/Phoenix",
  areaUnit: "acres",
  volumeUnit: "gal",
  tempUnit: "F",
  lengthUnit: "ft",
  waterSeasonStart: "01-01",
  laborSeasonStart: "01-01",
  headlandFt: 12,
  vigorPrompt: DEFAULT_VIGOR_PROMPT,
  farmName: "",
};

export const TIMEZONES = [
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Boise",
  "Europe/Paris",
  "Australia/Adelaide",
  "Pacific/Auckland",
  "UTC",
] as const;

/** Categorical outlines for valves and varietals. Mirrors --cat-1..8. */
export const CAT_COLORS = [
  "#3BB2CD",
  "#DD59CE",
  "#E0B84C",
  "#9A7BE0",
  "#E0873A",
  "#5AA2F0",
  "#A5D05A",
  "#F07A7A",
] as const;

export const MAP_COLORS = [
  "#7d9a78",
  "#6a8f8a",
  "#8a7560",
  "#6e7f99",
  "#8d6d78",
  "#6f8a55",
  "#9a8560",
  "#5f7d6a",
  ...CAT_COLORS,
] as const;

export type CellRef = { r: number; v: number };

export type PaintCell = CellRef & { state: CellState; before: CellState; plantedOn?: string; keepPlanted?: boolean };

/** Queued paint cell. Shared `state`, `before`, and `plantedOn` may live on the op instead. */
export type StoredPaintCell = CellRef & { before?: CellState; state?: CellState; plantedOn?: string; keepPlanted?: boolean };
export type AssignCell = CellRef & { before: string };
export type EdgeChange = { row: number; before: Edge; after: Edge };

export type MetaPatch = {
  name?: string;
  vineFt?: number;
  rowFt?: number;
  headlandFt?: number;
  acresOverride?: number | null;
  lat?: number | null;
  lon?: number | null;
  elevationFt?: number | null;
  weatherZip?: string | null;
  timezone?: string;
  property?: string;
  archivedAt?: string | null;
  /** Null clears the field's fruit-N override and returns to the crop default. */
  fruitNLbPerTon?: number | null;
  /** Null clears a saved trellis so the field reads as VSP again. */
  trellis?: TrellisKind | null;
  /** Field-level yield map. Null clears it. */
  lastYield?: Record<string, SeasonYield> | null;
  /** True after the one-time copy from the old device yield key. */
  yieldMigrated?: boolean;
  /** Merge into field.ageAsked. Does not clear keys that are omitted. */
  ageAsked?: Record<string, true>;
  /** Null clears both cap warnings. A partial object replaces the stored caps. */
  caps?: FieldCaps | null;
  /** One block-facts edit. Null on a key clears that key. */
  blockFacts?: BlockFactsChange;
};

type OpBody =
  | { id: string; fieldId: string; type: "field.create"; doc: FieldDoc; baseVersion: number }
  | { id: string; fieldId: string; type: "field.meta"; patch: MetaPatch; baseVersion: number }
  | { id: string; fieldId: string; type: "field.posts"; posts: PostSettings; baseVersion: number }
  | { id: string; fieldId: string; type: "field.build"; build: BuildSettings; baseVersion: number }
  | { id: string; fieldId: string; type: "field.delete"; baseVersion: number }
  | { id: string; fieldId: string; type: "field.purge"; baseVersion: number }
  | { id: string; fieldId: string; type: "field.restore"; baseVersion: number }
  | {
      id: string;
      fieldId: string;
      type: "field.expand";
      top: number;
      bottom: number;
      start: number;
      end: number;
      baseVersion: number;
    }
  | { id: string; fieldId: string; type: "field.replace"; doc: FieldDoc; baseVersion: number }
  | {
      id: string;
      fieldId: string;
      type: "paint";
      cells: StoredPaintCell[];
      baseVersion: number;
      at?: string;
      clientId?: string;
      savedBy?: string;
      season?: number;
      /** Chunk ids the server already applied or rejected. The queued paint stays until all of them are back. */
      ackedChunks?: string[];
      /** Set when every cell is painted this state. Those cells omit `state`. */
      state?: CellState;
      /** Set when every cell had this state. Those cells omit `before`. */
      before?: CellState;
      /** Set when every cell shares this planted day. Those cells omit `plantedOn`. */
      plantedOn?: string;
    }
  | { id: string; fieldId: string; type: "edges"; rows: EdgeChange[]; baseVersion: number }
  | {
      id: string;
      fieldId: string;
      type: "valve.create";
      valve: Valve;
      cells: AssignCell[];
      baseVersion: number;
    }
  | {
      id: string;
      fieldId: string;
      type: "varietal.create";
      varietal: Varietal;
      cells: AssignCell[];
      baseVersion: number;
    }
  | {
      id: string;
      fieldId: string;
      type: "assign";
      kind: "valve" | "varietal";
      targetId: string;
      cells: AssignCell[];
      baseVersion: number;
    }
  | {
      id: string;
      fieldId: string;
      type: "entity.delete";
      kind: "valve" | "varietal";
      entityId: string;
      baseVersion: number;
    }
  | {
      id: string;
      fieldId: string;
      type: "valve.patch";
      valveId: string;
      name?: string;
      color?: string;
      notes?: string;
      settings?: ValveSettings;
      cappedEmitters?: number;
      baseVersion: number;
    }
  | { id: string; fieldId: string; type: "run.upsert"; run: WaterRun; baseVersion: number }
  | { id: string; fieldId: string; type: "run.delete"; runId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "schedule.upsert"; schedule: Schedule; baseVersion: number }
  | { id: string; fieldId: string; type: "schedule.delete"; scheduleId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "maint.add"; entry: MaintEntry; baseVersion: number }
  | { id: string; fieldId: string; type: "maint.delete"; entryId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "labor.upsert"; entry: LaborEntry; baseVersion: number; at?: string; clientId?: string }
  | { id: string; fieldId: string; type: "labor.add"; entry: LaborEntry; baseVersion: number; at?: string; clientId?: string }
  | { id: string; fieldId: string; type: "labor.update"; entry: LaborEntry; baseVersion: number; at?: string; clientId?: string }
  | { id: string; fieldId: string; type: "labor.delete"; entryId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "labor.bulkAdd"; entries: LaborEntry[]; projects?: ProjectEntry[]; baseVersion: number; at?: string; clientId?: string }
  | { id: string; fieldId: string; type: "project.upsert"; project: ProjectEntry; baseVersion: number; at?: string }
  | { id: string; fieldId: string; type: "project.add"; project: ProjectEntry; baseVersion: number; at?: string }
  | { id: string; fieldId: string; type: "project.update"; project: ProjectEntry; baseVersion: number; at?: string }
  | { id: string; fieldId: string; type: "project.delete"; projectId: string; baseVersion: number; at?: string; quiet?: boolean }
  | { id: string; fieldId: string; type: "spray.upsert"; spray: Spray; baseVersion: number; releaseDrop?: boolean }
  | { id: string; fieldId: string; type: "spray.delete"; sprayId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "water.prefs"; prefs: WaterPrefs; baseVersion: number }
  | {
      id: string;
      fieldId: string;
      type: "weather.prefs";
      gddMode: GddMode;
      gddModified: boolean;
      budBreak: string | null;
      stageMode: StageMode;
      thresholds: AlertThresholds;
      winklerContext?: string;
      sprayWindMin?: number;
      sprayWindMax?: number;
      sprayDeltaTMinF?: number;
      sprayDeltaTMaxF?: number;
      sulfurHeatF?: number;
      calmWarn?: boolean;
      lightAlerts?: LightAlerts;
      baseVersion: number;
    }
  | { id: string; fieldId: string; type: "weather.manual"; entry: ManualWeather; baseVersion: number }
  | { id: string; fieldId: string; type: "weather.manual.delete"; date: string; baseVersion: number }
  | { id: string; fieldId: string; type: "weather.frost"; note: FrostNote; baseVersion: number }
  | { id: string; fieldId: string; type: "weather.point"; point: WeatherPoint; baseVersion: number }
  | { id: string; fieldId: string; type: "weather.warn"; warn: WeatherWarn; baseVersion: number }
  | { id: string; fieldId: string; type: "varietal.patch"; varietal: Varietal; baseVersion: number; stageMove?: boolean }
  | { id: string; fieldId: string; type: "pheno.upsert"; entry: PhenoEntry; baseVersion: number }
  | { id: string; fieldId: string; type: "pheno.delete"; entryId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "ripeness.upsert"; sample: RipenessSample; baseVersion: number }
  | { id: string; fieldId: string; type: "ripeness.delete"; sampleId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "harvest.upsert"; record: HarvestRecord; baseVersion: number }
  | { id: string; fieldId: string; type: "harvest.delete"; recordId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "scout.upsert"; log: ScoutLog; baseVersion: number }
  | { id: string; fieldId: string; type: "scout.delete"; logId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "soil.upsert"; entry: SoilEntry; baseVersion: number }
  | { id: string; fieldId: string; type: "soil.delete"; entryId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "fert.upsert"; entry: FertilizerEntry; baseVersion: number; releaseDrop?: boolean }
  | { id: string; fieldId: string; type: "fert.delete"; entryId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "vigor.upsert"; record: VigorRecord; baseVersion: number }
  | { id: string; fieldId: string; type: "vigor.delete"; recordId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "waterTest.upsert"; test: WaterTest; baseVersion: number }
  | { id: string; fieldId: string; type: "waterTest.delete"; testId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "stage.set"; season: number; stage: string; setAt: string; baseVersion: number }
  | { id: string; fieldId: string; type: "season.view"; season: number; baseVersion: number }
  | {
      id: string;
      fieldId: string;
      type: "crop.assign";
      cropId: string;
      /** null keeps each vine's varietal when the stored crop id differs. "" clears. An id sets it. */
      varietalId: string | null;
      /** Set when this save also creates the varietal. */
      varietal?: Varietal;
      cells: { r: number; v: number; beforeCrop: string; beforeVarietal: string }[];
      baseVersion: number;
    };

export type ProofKind =
  | "mark"
  | "box_mark"
  | "clear"
  | "undo"
  | "labor_add"
  | "labor_edit"
  | "labor_delete"
  | "field_create"
  | "field_edit"
  | "import"
  | "export";

export type Op = OpBody & {
  deviceId?: string;
  deviceLabel?: string;
  via?: "online" | "outbox_replay";
  /** Set when this edit was saved while the phone could not reach the server. */
  replay?: boolean;
  queuedAt?: string;
  proofKind?: ProofKind;
  /** Stays in the queue, out of a normal batch, until the slow lane or Retry. */
  held?: boolean;
  heldReason?: string;
  heldAt?: string;
  /** Set when this held edit was last offered to the server. */
  heldTriedAt?: string;
  /** Same non-network failure, in a row. Held at 5. */
  strikeReason?: string;
  strikeCount?: number;
};

export type SyncStatus = "view" | "local" | "offline" | "pending" | "live";
