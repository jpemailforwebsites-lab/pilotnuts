/**
 * Season plan. Acreage, crop, and stage come from Field and Data.
 * Planned / Applied / Left come from the shared season ledger.
 * Choosing a stage here only previews it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ElementMark, ELEMENT_COLOR } from "./element-mark";
import { analyzeSample } from "@/lib/lab-analyzer/engine";
import { LabResults, PlanChipFlight, sheetForReport } from "./lab-results";
import { SoilLabImport, type SoilSpotHandlers } from "./soil-lab-import";
import { HeatStrip, MetRead } from "./heat-strip";
import { suggestedSoilMethod, soilBandWord, soilReportMethod, soilResultMethod, soilResultText, SOIL_BANDS, SOIL_METHOD_PICKS, readSoilMethod } from "@/lib/field/soil-class";
import { ELEMENT_NAME } from "@/lib/field/soil-status";
import { seasonOf, sendSeason, type Nutrient } from "@/lib/field/budget";
import { acresToArea, areaSuffix, formatDay } from "@/lib/field/units";
import { formatFixed } from "@/lib/field/math";
import { activeVarietals, fieldLabel } from "@/lib/field/doc";
import { nextStrip, planYieldChip, soilFact, testChips, theoryAcres as theoryAcreNumber, theoryLine, type TestChip, type TheoryLine } from "@/lib/field/plan-basis";
import { planSeasonYears, viewSeason, fieldStage, stageIconSrc } from "@/lib/field/phenology";
import { grapePack } from "@/lib/field/crop-pack";
import { chooseSeasonOp, StageBar } from "./stage-bar";
import { VarietalChips } from "./varietal-chips";
import { Sheet } from "./panels";
import { PLAN_TIPS, TipsButton } from "./tips-sheet";
import { PageTitle } from "./page-title";
import { InsightLockCard } from "@/components/insight/InsightLockCard";
import { SetupFieldCard } from "./setup-field-card";
import {
  formatPlanLb,
  formatPlanShown,
  formattedExceeds,
  formatScopeTotal,
  metParts,
  overPrints,
  shownMet,
  planCue,
  planSoilWarnings,
  rowMemo,
  scopeCrop,
  stageLine,
  stripModel,
  foliarSentLine,
  type StripModel,
  planYieldLine,
  missingYields,
  parseYieldText,
  saveSeasonTarget,
  seasonTarget,
  typedYieldTons,
  withSeasonYield,
  markYieldFieldMigrated,
  yieldBoxText,
  scopeSummary,
  seasonRunsNote,
  seasonTable,
  soilPicture,
  PACE,
  planQuietLine,
  planMixLine,
  youngOnlyLine,
  vineUseLine,
  type PlanFact,
} from "@/lib/field/season-plan";
import { formatMass, seasonScopeFigures } from "@/lib/field/nutrient-ledger";
import { deleteReport, labDuplicateOf, labEditOf, labEditUnchanged, labSeason as reportSeason, listenEvidence, reportTitle, reportsFor, saveReport, type LabReport } from "@/lib/field/plan-evidence";
import { getLabFile } from "@/lib/field/device-sync";
import { getLabFileLocal } from "@/lib/field/lab-files";
import { readActiveFarmId } from "@/lib/field/account-scope";
import type { BookSettings, FieldDoc, Op } from "@/lib/field/types";
import type { StockBottle } from "@/lib/field/stock";
import { labBudgetContext, vigorPromptOf } from "@/lib/field/vigor";
import { consumePlanChipFlight, foliarLeafLines, foliarLeafText, peekPlanChipFlight, planLabChips } from "@/lib/lab-analyzer/plan-chips";
import { evidenceLines, type EvidenceLine } from "@/lib/lab-analyzer/plan-evidence-lines";
import { VigorCaptureSheet, VigorCheckCard } from "./vigor-sheet";
import { WaterHome } from "./water-home";
import { irrigationCredit, nitrogenLeftAfterWater } from "@/lib/field/water-credit";
import type { ResolvedDay } from "@/lib/field/weather";
import { FinishToast } from "@/components/home/FinishToast";
import { AgeHeader, BabyRows, GrowCheck, GrowLine, QuietLines } from "./baby-plan";
import { blockStageOf, effectiveAge, isBaby } from "@/lib/field/baby-block";

type Page = "plan" | "tests" | "lab" | "report" | "soilreview" | "petiolereview";
type SheetName = "soil" | "yield" | "petiole";
type PlanSide = "nutrients" | "water";

const NUTRIENTS: Nutrient[] = ["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"];
const ADVISORY_KEYS = ["pH", "ECe", "Cl", "Na", "SAR", "ESP"] as const;
type AdvisoryKey = (typeof ADVISORY_KEYS)[number];
const ADVISORY_UNIT: Record<AdvisoryKey, string> = { pH: "", ECe: "dS/m", Cl: "ppm", Na: "ppm", SAR: "", ESP: "" };

function emptyAdvisory(): Record<AdvisoryKey, string> {
  return { pH: "", ECe: "", Cl: "", Na: "", SAR: "", ESP: "" };
}

function splitLabRows(results: { nutrient: string; value: string; unit: string; method?: string; rangeText?: string }[]): { rows: { nutrient: string; value: string; unit: string; method: string; rangeText?: string }[]; advisory: Record<AdvisoryKey, string> } {
  const advisory = emptyAdvisory();
  const rows: { nutrient: string; value: string; unit: string; method: string; rangeText?: string }[] = [];
  for (const row of results) {
    if ((ADVISORY_KEYS as readonly string[]).includes(row.nutrient)) advisory[row.nutrient as AdvisoryKey] = row.value;
    else rows.push({ nutrient: row.nutrient, value: row.value, unit: row.unit, method: row.method ?? "", ...(row.rangeText ? { rangeText: row.rangeText } : {}) });
  }
  return { rows: rows.length ? rows : [{ nutrient: "K", value: "", unit: "", method: "" }], advisory };
}

function reviewBand(nutrient: string, method: string): { low: number; high: number | null } | null {
  if (!(NUTRIENTS as readonly string[]).includes(nutrient)) return null;
  const band = SOIL_BANDS.find((row) => row.nutrient === nutrient && row.method === readSoilMethod(method));
  return band ? { low: band.low, high: band.high } : null;
}

function reviewUse(nutrient: string, value: string, unit: string, method: string): string {
  if (nutrient.trim() === "N") return "Plan uses soil N only as early-season credit until bloom petiole; does not set foliar budget from soil alone.";
  const level = soilBandWord({ nutrient, value, unit, method });
  if (!level) return "Method not matched";
  if (level === "Low") return "Soil low · wait for petiole";
  return "";
}

const PLAN_SIDE_KEY = "fv.plan.side";
/** Requests already applied. Plan unmounts off this tab, so a ref inside it cannot see a new open. */
let appliedWaterAsk = 0;

function readPlanSide(): PlanSide {
  try {
    return localStorage.getItem(PLAN_SIDE_KEY) === "water" ? "water" : "nutrients";
  } catch {
    return "nutrients";
  }
}

export function PlanScreen(props: {
  doc: FieldDoc | null;
  fields: FieldDoc[];
  settings: BookSettings;
  today: string;
  bottles?: StockBottle[];
  onActive: (id: string) => void;
  onGap?: (nutrient: Nutrient) => void;
  onPostLabor?: (varietalId?: string) => void;
  onOpenPlace?: (place: "field" | "data") => void;
  onCommit?: (op: Op) => unknown;
  /** Set when Data opens Plan on a chip. Cleared by onScopeApplied. */
  scopeRequest?: string | null;
  onScopeApplied?: () => void;
  days?: ResolvedDay[];
  editor?: boolean;
  signedIn?: boolean;
  /** Increments when Field or Data asks for Water. The choice then persists on this device. */
  waterRequest?: number;
  /** Opens the existing lab entry for a varietal. Cleared by onLabApplied. */
  labRequest?: { kind: "soil" | "tissue"; scopeId: string; nonce: number } | null;
  onLabApplied?: () => void;
  /** Data opened this importer. Back and Done return there instead of Plan. */
  onImportDismiss?: () => void;
  onOpenValve?: (id: string) => void;
  onOpenVarietal?: (id: string, seg?: "crop" | "tests") => void;
  onNewField?: () => void;
  /** Unpaid farm: real page, locked rows after N, no writes through those rows. */
  sneak?: boolean;
  insightUnlocked?: boolean;
  onUnlock?: () => void;
  onPickSoilSpot?: (pick: SoilSpotHandlers) => void;
}) {
  const { doc } = props;
  const [scope, setScope] = useState(() => {
    const ask = peekPlanChipFlight();
    if (ask?.scopeId && ask.scopeId !== "field") return ask.scopeId;
    if (props.scopeRequest && props.scopeRequest !== "field") return props.scopeRequest;
    const key = `fv.plan.lastScope.${props.doc?.id ?? ""}`;
    const stored = typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
    const vars = props.doc ? activeVarietals(props.doc) : [];
    if (stored && stored !== "field" && vars.some((item) => item.id === stored)) return stored;
    if (vars.length === 0) return "field";
    const largest = vars.reduce((a, b) => (scopeSummary(props.doc!, b.id).acres > scopeSummary(props.doc!, a.id).acres ? b : a));
    return largest.id;
  });
  const [season, setSeason] = useState(() => Number(props.today.slice(0, 4)) || 2026);
  const [open, setOpen] = useState<Nutrient | null>(null);
  const openingLab = !!(props.labRequest && props.labRequest.scopeId && props.labRequest.scopeId !== "field");
  const [page, setPage] = useState<Page>(() => (peekPlanChipFlight() ? "plan" : openingLab ? "lab" : "plan"));
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const [vigorFor, setVigorFor] = useState<string | null>(null);
  const [growOpen, setGrowOpen] = useState(false);
  const waterRequest = props.waterRequest ?? 0;
  const [side, setSide] = useState<PlanSide>(() => {
    if (peekPlanChipFlight()) return "nutrients";
    return waterRequest > appliedWaterAsk ? "water" : readPlanSide();
  });
  const [labKind, setLabKind] = useState<"soil" | "tissue">(props.labRequest?.kind === "tissue" ? "tissue" : "soil");
  const [labTissue, setLabTissue] = useState<"" | "petiole" | "blade">(props.labRequest?.kind === "tissue" ? "petiole" : "");
  const [labTiming, setLabTiming] = useState<"" | "bloom" | "veraison">(props.labRequest?.kind === "tissue" ? "bloom" : "");
  const [labBack, setLabBack] = useState<Page>("tests");
  const [reportId, setReportId] = useState<string | null>(null);
  const [reportFrom, setReportFrom] = useState<Page>("tests");
  const [editingReport, setEditingReport] = useState<LabReport | null>(null);
  const [reviewReport, setReviewReport] = useState<LabReport | null>(null);
  const [handSoil, setHandSoil] = useState(false);
  const [pickFor, setPickFor] = useState<null | "soil" | "tissue" | "yield" | "vigor">(null);
  const [tick, setTick] = useState(0);
  const [flight, setFlight] = useState<{ nonce: number; chips: ReturnType<typeof planLabChips>; foliar?: boolean } | null>(() => {
    const ask = peekPlanChipFlight();
    if (!ask || !props.doc) return null;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
    const report = reportsFor(props.doc.id, ask.scopeId).find((row) => row.id === ask.reportId) ?? null;
    return report ? { nonce: ask.nonce, chips: planLabChips(report), foliar: report.kind === "tissue" } : null;
  });
  const flightTaken = useRef(false);
  const finishFlight = useCallback(() => setFlight(null), []);
  useEffect(() => {
    if (flightTaken.current) return;
    const ask = peekPlanChipFlight();
    if (!ask || !props.doc) return;
    const found = reportsFor(props.doc.id, ask.scopeId).some((row) => row.id === ask.reportId);
    if (!found) return;
    consumePlanChipFlight();
    flightTaken.current = true;
  }, [flight, props.doc]);
  type EvidenceUndo = { kind: "report"; id: string; label: string; report: LabReport };
  const [undo, setUndo] = useState<EvidenceUndo | null>(null);
  const undoRef = useRef<EvidenceUndo | null>(null);
  undoRef.current = undo;
  const clearUndo = useCallback(() => setUndo(null), []);
  const undoDelete = useCallback((id: string) => {
    const current = undoRef.current;
    if (!current || current.id !== id) return;
    if (current.kind === "report") saveReport(current.report);
    setUndo(null);
    setTick((value) => value + 1);
  }, []);

  useEffect(() => listenEvidence(() => setTick((value) => value + 1)), []);

  useEffect(() => {
    if (!props.scopeRequest) return;
    if (props.scopeRequest !== "field") setScope(props.scopeRequest);
    props.onScopeApplied?.();
  }, [props.scopeRequest]);

  useEffect(() => {
    const req = props.labRequest;
    if (!req) return;
    if (req.scopeId && req.scopeId !== "field") {
      setScope(req.scopeId);
      setSheet(null);
      setEditingReport(null);
      setLabKind(req.kind);
      setLabTissue(req.kind === "tissue" ? "petiole" : "");
      setLabTiming(req.kind === "tissue" ? "bloom" : "");
      setLabBack("plan");
      setPage("lab");
      setHandSoil(false);
    } else {
      setPickFor(req.kind === "tissue" ? "tissue" : "soil");
    }
    props.onLabApplied?.();
  }, [props.labRequest]);

  useEffect(() => {
    try { localStorage.setItem(PLAN_SIDE_KEY, side); } catch { /* this device keeps the last choice in memory */ }
  }, [side]);

  useEffect(() => {
    if (waterRequest > appliedWaterAsk) {
      appliedWaterAsk = waterRequest;
      setSide("water");
    }
  }, [waterRequest]);

  useEffect(() => {
    if (doc) setSeason(viewSeason(doc, props.today));
  }, [doc?.id, doc?.seasonView, props.today, doc?.lat]);

  const summary = doc ? scopeSummary(doc, scope === "field" || activeVarietals(doc).some((item) => item.id === scope) ? scope : "field") : null;
  const rows = useMemo(() => (doc && summary ? seasonTable(doc, summary.id, season) : []), [doc, summary?.id, season, tick]);
  const reports = doc && summary ? reportsFor(doc.id, summary.id) : [];
  const theory = doc && summary ? theoryLine(doc, summary.id, season) : null;
  const theoryArea = theory ? acresToArea(theory.acres, props.settings.areaUnit) : 0;
  const theoryAcres = `${formatFixed(theoryArea, theoryArea >= 10 ? 1 : 2)} ${areaSuffix(props.settings.areaUnit)}${summary?.override ? "" : " est."}`;
  const chipSettings = useMemo(() => {
    if (!doc || !summary) return { soilRetestYears: null as number | null, labReports: [] as LabReport[] };
    return { soilRetestYears: grapePack(doc.weatherZip).valid.soil_pk_ph_cec_yr, labReports: reportsFor(doc.id, summary.id), today: props.today, vigorPrompt: vigorPromptOf(props.settings) };
  }, [doc, summary?.id, tick, props.today, props.settings]);
  const chips = doc && summary ? testChips(doc, summary.id, season, chipSettings).map((chip) => chip.id === "yield" ? planYieldChip(doc, summary.id, season, chipSettings) : chip) : [];
  const soil = doc && summary ? soilFact(doc, summary.id, season, chipSettings) : null;
  const vigor = doc && summary
    ? (summary.id === "field" ? activeVarietals(doc) : activeVarietals(doc).filter((item) => item.id === summary.id)).map((item) => ({
        id: item.id,
        name: item.name,
        state: testChips(doc, item.id, season, chipSettings).find((chip) => chip.id === "vigor")!.state,
      }))
    : [];
  const strip = theory ? nextStrip({ scopeId: summary?.id ?? "field", vigor, theoryMissing: theory.missing, soil: chips.find((chip) => chip.id === "soil")?.state ?? "missing" }) : null;

  if (!doc || !summary) {
    return <SetupFieldCard title="Plan" onNewField={props.onNewField} signedIn={props.signedIn} />;
  }

  const scopeName = summary.id === "field" ? "Whole field" : summary.name;
  const planVarietal = summary.id === "field" ? null : doc.varietals.find((item) => item.id === summary.id && !item.deletedAt) ?? null;
  const ageCls = planVarietal ? effectiveAge(planVarietal, season) : null;
  const babyCls = ageCls && isBaby(ageCls) ? ageCls : null;
  const babyStage = planVarietal && babyCls ? blockStageOf(planVarietal, season, fieldStage(doc, season)) : null;
  const varietalTables = summary.id === "field"
    ? activeVarietals(doc).map((item) => ({ item, acres: scopeSummary(doc, item.id).acres, rows: seasonTable(doc, item.id, season) }))
    : [];
  const carried = chips.filter((chip) => chip.group === "carried" && !(babyCls && chip.id === "yield"));
  const seasonChips = chips.filter((chip) => chip.group === "season");
  const petioleRows = [
    ...doc.soils.filter((row) => row.kind === "petiole" && row.date && seasonOf(row.date, doc.lat) === season && (summary.id === "field" || !row.varietalId || row.varietalId === summary.id)).map((row) => ({ id: row.id, date: row.date, label: "Petiole", sub: "" })),
    ...reports.filter((row) => row.kind === "tissue" && (row.tissue === "petiole" || row.tissue === "blade") && reportSeason(row, doc.lat) === season).map((row) => ({
      id: row.id,
      date: row.date,
      label: row.tissue === "blade" ? "Leaf blade" : "Petiole",
      sub: row.timing === "bloom" ? "Bloom" : row.timing === "veraison" ? "Veraison" : "",
    })),
  ];
  const budget = labBudgetContext(doc, summary.id, season);
  function beginFlight(report: LabReport) {
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setReviewReport(null);
    setSheet(null);
    setPage("plan");
    setSide("nutrients");
    setFlight(reduce ? null : { nonce: Date.now(), chips: planLabChips(report, budget), foliar: report.kind === "tissue" });
  }
  const soilLab = reports
    .filter((row) => row.kind === "soil" && row.date)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0] ?? null;
  const petioleRead = reports
    .filter((row) => row.kind === "tissue" && reportSeason(row, doc.lat) === season)
    .sort((a, b) => (b.savedAt || b.editedAt || "").localeCompare(a.savedAt || a.editedAt || "") || (b.date || "").localeCompare(a.date || ""))[0] ?? null;
  const foliarByKey = new Map(petioleRead ? foliarLeafLines(petioleRead).map((leaf) => [leaf.key, leaf] as const) : []);

  function openSavedLab(report: LabReport, page: "soilreview" | "petiolereview") {
    setReviewReport(report);
    setSheet(null);
    setPage(page);
  }

  function openLab(kind: "soil" | "tissue", back: Page, tissue: "" | "petiole" | "blade" = "", timing: "" | "bloom" | "veraison" = "") {
    if (summary?.id === "field") {
      setLabTiming(kind === "tissue" ? (timing || "bloom") : "");
      setLabTissue(tissue);
      setPickFor(kind === "tissue" ? "tissue" : "soil");
      return;
    }
    setSheet(null);
    setEditingReport(null);
    setHandSoil(false);
    setLabKind(kind);
    setLabTissue(tissue);
    setLabTiming(kind === "tissue" ? (timing || "bloom") : "");
    setLabBack(back);
    setPage("lab");
  }

  const openReport = reports.find((row) => row.id === reportId) ?? null;

  if (page === "lab" && (labKind === "soil" || labKind === "tissue") && !editingReport && !handSoil) {
    return (
      <SoilLabImport
        varietalName={scopeName}
        scopeId={summary.id}
        varietals={activeVarietals(doc).map((item) => ({ id: item.id, name: item.name, color: item.color }))}
        fieldId={doc.id}
        today={props.today}
        kind={labKind}
        initialTissue={labTissue}
        initialTiming={labKind === "tissue" ? (labTiming || "bloom") : ""}
        onBack={() => {
          setHandSoil(false);
          if (props.onImportDismiss) props.onImportDismiss();
          else setPage(labBack);
        }}
        onManual={() => setHandSoil(true)}
        field={{ rows: doc.rows, vinesPerRow: doc.vinesPerRow, edges: doc.edges }}
        fieldName={doc.name}
        onPickSoilSpot={props.onPickSoilSpot}
        budget={budget}
        ledger={{ doc, scopeId: summary.id, season }}
        onAddToPlan={beginFlight}
        onSave={(report, ctx) => {
          const stamped = { ...report, season };
          const result = saveReport(stamped, doc.lat);
          if (!result.ok) return result;
          if (ctx?.more) {
            setTick((value) => value + 1);
            return result;
          }
          setReviewReport(stamped);
          setPage(stamped.kind === "tissue" ? "petiolereview" : "soilreview");
          setTick((value) => value + 1);
          return result;
        }}
      />
    );
  }

  if ((page === "soilreview" || page === "petiolereview") && reviewReport) {
    const sheet = sheetForReport(reviewReport, scopeName);
    return (
      <div className="lab-sheet">
        <LabResults
          sheet={sheet}
          analysis={analyzeSample(sheet, budget)}
          ledger={{ doc, scopeId: summary.id, season }}
          onDone={() => { if (props.onImportDismiss) props.onImportDismiss(); else { setReviewReport(null); setPage("tests"); } }}
          onAddToPlan={() => beginFlight(reviewReport)}
        />
      </div>
    );
  }

  return (
    <section className={props.sneak ? "sp-page is-sneak" : "sp-page"} aria-label="Plan">
      <header className="sp-head">
        <div>
          {page === "plan" ? null : (theory && !theory.missing.includes("crop") ? <p className="sp-kicker">{theory.cropLabel}</p> : null)}
          <div className="sp-title-line">
            <PageTitle>{page === "plan" ? "Plan" : page === "tests" ? "Tests" : page === "report" ? (reports.find((row) => row.id === reportId) ? reportTitle(reports.find((row) => row.id === reportId)!) : "Lab report") : "Lab"}</PageTitle>
            {page === "plan" ? (
              <div className="sp-pickers">
                <label>
                  <span className="sr-only">Field</span>
                  <select className="sp-select sp-year" aria-label="Field" value={doc.id} onChange={(event) => props.onActive(event.target.value)}>
                    {props.fields.map((field) => <option key={field.id} value={field.id}>{fieldLabel(field)}</option>)}
                  </select>
                </label>
                <label>
                  <span className="sr-only">Season</span>
                  <select className="sp-select sp-year" aria-label="Season" value={season} onChange={(event) => {
                    const year = Number(event.target.value);
                    if (!props.onCommit) { setSeason(year); return; }
                    props.onCommit(chooseSeasonOp(doc, year, props.today));
                    setSeason(year);
                  }}>
                    {planSeasonYears(seasonOf(props.today, doc.lat), season).map((year) => (
                      <option key={year} value={year}>{year}</option>
                    ))}
                  </select>
                </label>
              </div>
            ) : null}
          </div>
          {page === "plan" ? (
            <p className="sp-meta sp-subtitle">
              <span>{seasonRunsNote(doc.lat) || ""}</span>
              <TipsButton tab="Plan" tips={PLAN_TIPS} />
            </p>
          ) : null}
        </div>
        {page === "plan" ? null : (
          <label>
            <span className="sr-only">Season</span>
            <select className="sp-select sp-year" aria-label="Season" value={season} onChange={(event) => {
              const year = Number(event.target.value);
              if (!props.onCommit) { setSeason(year); return; }
              props.onCommit(chooseSeasonOp(doc, year, props.today));
              setSeason(year);
            }}>
              {planSeasonYears(seasonOf(props.today, doc.lat), season).map((year) => (
                <option key={year} value={year}>{year}</option>
              ))}
            </select>
          </label>
        )}
      </header>
      {page === "plan" ? (
        <div className="wh-side" role="tablist" aria-label="Plan view">
          <button type="button" role="tab" aria-selected={side === "nutrients"} onClick={() => setSide("nutrients")}>Nutrients</button>
          <button type="button" role="tab" aria-selected={side === "water"} onClick={() => setSide("water")}>
            <svg className="wh-drop" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1.4c2.4 2.8 4.4 5.2 4.4 7.6A4.4 4.4 0 1 1 3.6 9C3.6 6.6 5.6 4.2 8 1.4z" /></svg>
            Water
          </button>
        </div>
      ) : null}
      {page === "plan" && side === "water" ? (
        <WaterHome
          doc={doc}
          settings={props.settings}
          today={props.today}
          season={season}
          days={props.days ?? []}
          editor={!!props.editor}
          signedIn={props.signedIn}
          onCommit={props.onCommit}
          onOpenValve={(id) => props.onOpenValve?.(id)}
          onOpenVarietal={(id) => props.onOpenVarietal?.(id)}
          onShowNutrients={() => setSide("nutrients")}
        />
      ) : (
      <>
      <VarietalChips
        doc={doc}
        mode="single"
        selected={summary.id}
        onSelect={(id) => {
          setScope(id);
          if (id !== "field" && typeof localStorage !== "undefined") localStorage.setItem(`fv.plan.lastScope.${doc.id}`, id);
          setOpen(null);
          setSheet(null);
        }}
      />
      {page === "plan" ? <StageBar doc={doc} season={season} today={props.today} onCommit={props.onCommit} varietalId={planVarietal?.id ?? null} settings={props.settings} onGrow={() => setGrowOpen(true)} /> : null}
      {page !== "plan" ? (
        props.fields.length > 1 ? (
          <label className="sp-meta sp-field">
            Field
            <select className="sp-select" aria-label="Field" value={doc.id} onChange={(event) => props.onActive(event.target.value)}>
              {props.fields.map((field) => <option key={field.id} value={field.id}>{fieldLabel(field)}</option>)}
            </select>
          </label>
        ) : (
          <p className="sp-meta">{fieldLabel(doc)}</p>
        )
      ) : null}

      {page === "plan" ? (
        <>
          <style>{`
            .sp-basis-row {
              display: flex;
              gap: 8px;
              margin: 12px 0 16px;
              background: transparent;
              border: none;
              border-radius: 0;
              padding: 0;
            }
            .sp-basis-row .sp-chip {
              flex: 1 1 0;
              min-width: 0;
              display: flex;
              flex-direction: column;
              align-items: center;
              gap: 0;
              background: #16140F;
              border: 1px solid #3A3428;
              border-radius: 12px;
              padding: 12px 6px 10px;
              text-align: center;
              position: relative;
              box-shadow: none;
              min-height: 0;
            }
            .sp-basis-row .sp-chip.is-done,
            .sp-basis-row .sp-chip.is-due,
            .sp-basis-row .sp-chip.is-missing,
            .sp-basis-row .sp-chip.is-stale {
              background: #16140F;
              border: 1px solid #3A3428;
              box-shadow: none;
            }
            .sp-basis-row .sp-chip svg { width: 18px; height: 18px; }
            .sp-basis-row .sp-chip .sp-chip-check,
            .sp-basis-row .sp-chip i { display: none; }
            .sp-basis-row .sp-chip b {
              display: block;
              font-size: 13px;
              font-weight: 500;
              margin-top: 4px;
            }
            .sp-basis-row .sp-chip small {
              display: block;
              font-size: 11px;
              color: #C9A227;
              margin-top: 2px;
            }
            .sp-age-line .bb-head > span { display: none; }
            .sp-age-line .bb-head { margin: 0; background: transparent; border: 0; padding: 0; }
          `}</style>
          {summary.id !== "field" ? (
          <div className="sp-tests sp-basis-row">
            {["soil", "petiole", "yield", "vigor"].flatMap((id) => {
              const chip = [...carried, ...seasonChips].find((item) => item.id === id);
              return chip ? [chip] : [];
            }).map((chip) => (
              <TestChipButton
                key={chip.id}
                chip={chip}
                onOpen={chip.id === "soil" ? () => {
                  const id = summary.id !== "field" ? summary.id : activeVarietals(doc)[0]?.id;
                  if (id) props.onOpenVarietal?.(id, "tests");
                } : chip.id === "yield" ? () => {
                  const missing = missingYields(doc, summary.id, season);
                  const id = missing[0]?.id ?? (summary.id !== "field" ? summary.id : null);
                  if (id) props.onOpenVarietal?.(id, "crop");
                } : chip.id === "petiole" ? () => {
                  const id = summary.id !== "field" ? summary.id : activeVarietals(doc)[0]?.id;
                  if (id) props.onOpenVarietal?.(id, "tests");
                } : chip.id === "vigor" ? () => {
                  const id = summary.id !== "field" ? summary.id : activeVarietals(doc)[0]?.id;
                  if (id) props.onOpenVarietal?.(id, "crop");
                } : undefined}
              />
            ))}
          </div>
          ) : null}
          {summary.id !== "field" ? (() => {
            const petioleMissing = chips.find((chip) => chip.id === "petiole")?.state === "missing";
            const yieldMissing = chips.find((chip) => chip.id === "yield")?.state === "missing";
            const soilMissing = !soil?.present;
            const stripStyle = { display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", padding: "14px 16px", margin: "0 0 16px", border: "1px solid #C9A227", borderRadius: 14, background: "transparent", color: "#E8DFD0" } as const;
            const strips = [];
            if (petioleMissing) {
              strips.push(
                <button key="petiole" type="button" className="sp-next-strip" onClick={() => {
                  const id = summary.id !== "field" ? summary.id : activeVarietals(doc)[0]?.id;
                  if (id) props.onOpenVarietal?.(id, "tests");
                }} style={stripStyle}>
                  <span>Add a bloom petiole to sharpen N and K</span>
                  <b style={{ color: "#C9A227" }}>Add</b>
                </button>
              );
            }
            if (yieldMissing) {
              const yieldChip = chips.find((chip) => chip.id === "yield");
              const label = yieldChip ? `${yieldChip.name} ${yieldChip.sub}` : "Yield not saved";
              strips.push(
                <button key="yield" type="button" className="sp-next-strip" onClick={() => {
                  const missing = missingYields(doc, summary.id, season);
                  const id = missing[0]?.id ?? (summary.id !== "field" ? summary.id : null);
                  if (id) props.onOpenVarietal?.(id, "crop");
                }} style={stripStyle}>
                  <span>{label}</span>
                  <b style={{ color: "#C9A227" }}>Enter</b>
                </button>
              );
            }
            if (soilMissing) {
              strips.push(<EvidenceStrip key="soil" lead="Upload your soil lab report" note="Until then, numbers are research baselines." action="Upload" onOpen={() => openLab("soil", "plan")} />);
            }
            if (strip && strip.action !== "Add") {
              strips.push(
                <button key="next" type="button" className="sp-next" onClick={() => {
                  if (strip.action === "Rate") {
                    const pool = summary.id === "field" ? vigor : vigor.filter((item) => item.id === summary.id);
                    const hit = pool.find((item) => item.state === "due");
                    if (hit) setVigorFor(hit.id);
                  }
                  else if (strip.action === "Fix" && theory) props.onOpenPlace?.(theory.missing.includes("crop") || theory.missing.includes("acres") ? "field" : "data");
                }}>
                  <span><em>Next</em> {strip.label}</span>
                  <b>{strip.action}</b>
                </button>
              );
            }
            return strips.length ? <>{strips}</> : null;
          })() : null}
          {rows.some((row) => row.nutrient === "N" && row.nHold) ? (
            <p className="sp-hold" role="status">
              <b>Vigor says vigorous</b>
              <span>1 row changed</span>
            </p>
          ) : null}
          {planSoilWarnings(doc, summary.id).map((text) => <p key={text} className="sp-meta">{text}</p>)}
          {soilPicture(doc, summary.id).nitrate ? <p className="sp-meta">{soilPicture(doc, summary.id).nitrate}</p> : null}
          {planVarietal && ageCls ? (
            babyCls ? <AgeHeader doc={doc} varietal={planVarietal} season={season} cls={ageCls} vines={summary.vines} acres={summary.acres} onCommit={props.onCommit} /> : (
              <div className="sp-age-line" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "0 0 12px", fontSize: 13 }}>
                <span>{planVarietal.name} · {summary.vines.toLocaleString("en-US")} {summary.vines === 1 ? "vine" : "vines"} · {summary.acres.toFixed(2)} ac{summary.override ? "" : " est."}</span>
                <AgeHeader doc={doc} varietal={planVarietal} season={season} cls={ageCls} vines={summary.vines} acres={summary.acres} onCommit={props.onCommit} />
              </div>
            )
          ) : (
            <div style={{ margin: "0 0 12px", fontSize: 13 }}>{scopeName} · {summary.vines.toLocaleString("en-US")} {summary.vines === 1 ? "vine" : "vines"} · {summary.acres.toFixed(2)} ac{summary.override ? "" : " est."}</div>
          )}
          <QuietLines doc={doc} varietal={planVarietal} season={season} stage={babyStage ?? fieldStage(doc, season) ?? ""} />
          {babyCls && planVarietal && babyStage ? (
            <GrowLine doc={doc} varietal={planVarietal} cls={babyCls} season={season} stage={babyStage} vines={summary.vines} onAnswer={() => setGrowOpen(true)} onCommit={props.onCommit} />
          ) : null}
          {babyCls && planVarietal && babyStage ? (
            <BabyRows doc={doc} varietal={planVarietal} cls={babyCls} season={season} stage={babyStage} vines={summary.vines} lowN={rows.some((row) => row.nutrient === "N" && row.plan.level === "Low")} />
          ) : (
          <>
          <style>{`
            .sp-budget .sp-label,
            .sp-budget .sp-row {
              display: grid;
              grid-template-columns: minmax(7.5rem, 1fr) 4.25rem 4.25rem 4.25rem 1.5rem;
              align-items: center;
              column-gap: 8px;
            }
            .sp-budget .sp-label > span:nth-child(n+2) {
              text-align: right;
              font-variant-numeric: tabular-nums;
            }
            .sp-budget .sp-name {
              min-width: 0;
              overflow: visible;
            }
            .sp-budget .sp-title {
              display: flex;
              align-items: baseline;
              gap: 6px;
              min-width: 0;
            }
            .sp-budget .sp-title > b,
            .sp-budget .sp-name small {
              overflow: visible;
              text-overflow: clip;
              white-space: nowrap;
            }
            .sp-budget .sp-num,
            .sp-budget .sp-left {
              text-align: right;
              font-variant-numeric: tabular-nums;
              justify-self: end;
            }
            .sp-budget .sp-heat {
              grid-column: 1 / -1;
              width: 100%;
              margin-top: 4px;
            }
            .sp-budget .sp-heat .hs-wrap,
            .sp-budget .sp-heat .hs {
              width: 100%;
            }
          `}</style>
          <div className="sp-budget">
          <div className="sp-label">
            <span>Season</span>
            <span>Planned</span>
            <span>Applied</span>
            <span>Left</span>
            <span />
          </div>
          {(() => {
            const renderRow = (row: (typeof rows)[number]) => {
            const isWhole = summary.id === "field";
            const rolled = isWhole && varietalTables.length > 0 ? (() => {
              let plannedLb = 0;
              let appliedLb = 0;
              let totalAcres = 0;
              const tags: { id: string; name: string; color: string; tag: string }[] = [];
              for (const entry of varietalTables) {
                const vRow = entry.rows.find((item) => item.nutrient === row.nutrient);
                if (!vRow) continue;
                const f = seasonScopeFigures(doc, "soil", entry.item.id, season, vRow.plannedLb, vRow.nHold?.recordId ? 0 : vRow.plan.lbPerAc, row.nutrient);
                plannedLb += (f.planned ?? 0) * entry.acres;
                appliedLb += (f.applied ?? 0) * entry.acres;
                totalAcres += entry.acres;
                const tag = (f.left ?? 0) < 0 || (f.over != null && f.over > 0) ? "Over" : vRow.plan.level === "Low" ? "Low" : "";
                tags.push({ id: entry.item.id, name: entry.item.name, color: entry.item.color, tag });
              }
              const rate = totalAcres > 0 ? 1 / totalAcres : 0;
              const planned = plannedLb * rate;
              const applied = appliedLb * rate;
              const left = row.leftLb != null && summary.acres > 0 ? Math.max(0, row.leftLb / summary.acres) : Math.max(0, planned - applied);
              return { figures: { planned, applied, left, over: planned - applied < 0 ? applied - planned : null }, tags };
            })() : null;
            const figures = rolled ? rolled.figures : seasonScopeFigures(doc, "soil", summary.id, season, row.plannedLb, row.nHold?.recordId ? 0 : row.plan.lbPerAc, row.nutrient);
            const planned = figures.planned;
            const unit = "lb";
            const shown = (value: number | null) => formatPlanShown(value, row.nutrient);
            const labeled = (value: number | null) => row.plan.unit === "lb/100 gal" && value != null && Math.abs(value) > 1e-9
              ? `${shown(value)} lb/100 gal`
              : shown(value);
            const appliedText = shown(figures.applied);
            const plannedText = labeled(planned);
            const name = ELEMENT_NAME[row.nutrient];
            const held = row.nutrient === "N" && row.nHold?.recordId ? row.nHold : null;
            const was = held && held.wasLb != null && summary.acres > 0 ? held.wasLb / summary.acres : null;
            const stageName = fieldStage(doc, season) ?? "Dormant";
            const staged = stageName ? stageLine(doc, summary.id, season, stageName, row.nutrient) : null;
            const baseLine = row.plan.basis || staged?.memo || planCue(doc, summary.id, season, row.nutrient).line;
            const timed = rowMemo(row, baseLine);
            const rate = row.plan.lbPerAc;
            const skipWord = timed === "Skip" || timed.startsWith("Skip");
            const basisLine = row.plan.basis === "No sourced rate"
              || row.plan.basis.includes("lb/100 gal")
              || row.plan.basis.includes("pre-plant only");
            const line = row.plan.source === "own"
              ? "Your target"
              : basisLine
                ? row.plan.basis
                : rate != null && rate > 1e-9 && skipWord
                  ? (row.plan.basis || timed)
                  : timed;
            const foliar = line === baseLine ? staged?.foliar ?? null : null;
            const ledgerLeft = row.leftLb != null && summary.acres > 0 ? row.leftLb / summary.acres : figures.left;
            const overShown = planned != null && figures.over != null && formattedExceeds(appliedText, plannedText);
            const dustOver = (planned ?? 0) > 1e-9 && (ledgerLeft ?? 1) <= 1e-9 && (row.overLb ?? 0) > 0 && !overPrints(row.overLb);
            const met = shownMet(planned, ledgerLeft, row.nutrient, figures.applied) || dustOver;
            const overLook = !met && overShown && overPrints(row.overLb) && planned != null && planned > 1e-9;
            const metRead = met ? metParts(row.appliedLb, row.nutrient, summary.acres) : null;
            const rawStrip = stripModel(row, stageName ?? "", scopeCrop(doc, summary.id));
            const strip = rawStrip ? { ...rawStrip, met, fill: met || overLook ? 1 : rawStrip.fill } : rawStrip;
            const overPlan = line === "over plan";
            const estimate = !held && planned != null && row.plan.source === "estimate";
            const leaf = foliarByKey.get(row.nutrient);
            const statusWord = leaf ? (leaf.status === "LOW" ? "Low" : leaf.status === "HIGH" ? "High" : "OK") : (row.plan.level === "Low" ? "Low" : row.plan.level === "High" ? "High" : null);
            const waterN = row.nutrient === "N" ? irrigationCredit(doc, summary.id, season, theoryAcreNumber(doc, summary.id)) : null;
            const waterRate = waterN?.status === "credit" ? waterN.lbPerAc : null;
            const leftAfter = nitrogenLeftAfterWater(ledgerLeft, waterRate);
            const insightLocked = props.insightUnlocked === false && row.nutrient !== "N";
            const locked = (!!props.sneak || insightLocked) && row.nutrient !== "N";
            const opened = !locked && open === row.nutrient;
            const planClass = planned == null ? "sp-num is-unset" : estimate ? "sp-num is-est" : "sp-num is-plan";
            return (
              <div key={row.nutrient} data-plan-nutrient={row.nutrient} className={[opened ? "sp-open" : "", locked ? "is-locked-row" : ""].filter(Boolean).join(" ") || undefined}>
                <button type="button" className={held ? "sp-row is-n-held" : "sp-row"} aria-expanded={opened} onClick={() => { if (locked) return; setOpen(open === row.nutrient ? null : row.nutrient); }}>
                  <span className="sp-name">
                    <ElementMark nutrient={row.nutrient} />
                    <span style={{ display: "block", minWidth: 0 }}>
                      <span className="sp-title">
                        <b>{name}</b>
                        {estimate && !isWhole ? <em className="sp-default">default</em> : null}
                        {row.plan.source === "own" && !isWhole ? <small>Your target</small> : null}
                        {statusWord && !isWhole ? <em className={statusWord === "Low" ? "sp-low" : statusWord === "High" ? "sp-high" : "sp-ok"}>{statusWord}</em> : null}
                      </span>
                      {(() => {
                        const leaf = foliarByKey.get(row.nutrient);
                        return leaf ? (
                          <span className={`sp-leaf is-${leaf.status.toLowerCase()}`} data-plan-chip={row.nutrient}>
                            <img src={stageIconSrc("Shoot")} alt="" />
                            <em>{foliarLeafText(leaf)}</em>
                          </span>
                        ) : <span data-plan-chip={row.nutrient} aria-hidden="true" style={{ display: "block", width: 0, height: 0, overflow: "hidden" }} />;
                      })()}
                        {rolled ? (
                          <span className="sp-whole-dots" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
                            {rolled.tags.map((tag) => (
                              <span key={tag.id} title={tag.tag ? `${tag.name} ${tag.tag}` : tag.name} style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 11 }}>
                                <i style={{ background: tag.color, width: 7, height: 7, borderRadius: 99, display: "inline-block" }} />
                                {tag.tag ? <em style={{ fontStyle: "normal", color: tag.tag === "Over" ? "#E07A5F" : "#C9A227" }}>{tag.tag}</em> : null}
                              </span>
                            ))}
                          </span>
                        ) : null}
                      <small className={met ? "is-met" : line === "Skip" ? "is-skip" : row.nHold ? "is-hold" : undefined} style={{ display: "block", whiteSpace: "normal" }} title={met ? "Met" : overPlan ? "over plan" : line}>
                        {met ? "Met" : overPlan ? <em className="is-overplan">over plan</em> : line}
                      </small>
                      {foliar != null ? <small className="sp-foliar">Foliar · <b>{line === "Skip" || line.startsWith("Skip") ? "Skip" : "Spray now"}</b>{line === "Skip" || line.startsWith("Skip") ? "" : foliar ? ` · ${foliar}` : ""}</small> : null}
                    </span>
                  </span>
                  <span className={planClass}>
                    {planned == null ? "—" : plannedText}
                    {was != null ? <small className="sp-was">was {formatMass(was, unit)}</small> : null}
                  </span>
                  <span className={overPlan ? "sp-num is-overplan" : "sp-num"} style={{ marginRight: 8 }}>{planned == null ? "—" : appliedText}</span>
                  <span className="sp-left" style={{ marginLeft: 8 }}>
                    {metRead ? (
                      <span className="met-stack">
                        <MetRead amount={metRead.amount} place={metRead.place} color={ELEMENT_COLOR[row.nutrient]} />
                        {overLook ? <small className="sp-over">+{formatPlanShown(row.overLb, row.nutrient)} over</small> : null}
                      </span>
                    ) : planned == null ? <span className="sp-num is-unset">—</span> : overShown ? <span className="sp-num is-over">+{shown(figures.over)} over</span> : leftAfter === 0 ? <span className="sp-num is-zero">0</span> : <span className="sp-num is-left">{labeled(leftAfter)}</span>}
                  </span>
                  <span className="sp-chev" aria-hidden="true">{opened ? "⌄" : "›"}</span>
                  {strip && !opened ? <span className="sp-heat"><HeatStrip model={strip} stage={stageName} height={8} /></span> : null}
                </button>
                {opened && held ? (
                  <NitrogenHoldNote
                    name={summary.name}
                    recordId={held.recordId!}
                    onDelete={(recordId) => {
                      props.onCommit?.({
                        id: crypto.randomUUID(),
                        fieldId: doc.id,
                        type: "vigor.delete",
                        baseVersion: doc.version,
                        recordId,
                      });
                      setTick((value) => value + 1);
                    }}
                  />
                ) : opened ? (
                  <PlanFold
                    docId={doc.id}
                    season={season}
                    scopeId={summary.id}
                    acres={summary.acres}
                    nutrient={row.nutrient}
                    name={name}
                    planned={planned}
                    plannedTotal={row.plannedLb}
                    applied={figures.applied}
                    plan={row.plan}
                    petiole={petioleRows[0]?.date ? monthYear(petioleRows[0].date) : null}
                    soilWhen={soil?.present ? monthYear(soil.date) : null}
                    onPetiole={() => {
                      const id = summary.id !== "field" ? summary.id : activeVarietals(doc)[0]?.id;
                      if (id) props.onOpenVarietal?.(id, "tests");
                    }}
                    onSoil={() => {
                      const id = summary.id !== "field" ? summary.id : activeVarietals(doc)[0]?.id;
                      if (id) props.onOpenVarietal?.(id, "tests");
                    }}
                    onYield={() => {
                      const missing = missingYields(doc, summary.id, season);
                      const id = missing[0]?.id ?? (summary.id !== "field" ? summary.id : null);
                      if (id) props.onOpenVarietal?.(id, "crop");
                    }}
                    onSaved={() => setTick((value) => value + 1)}
                    strip={strip}
                    stage={stageName}
                    foliarSent={foliarSentLine(doc, summary.id, season, row.nutrient)}
                    sentLine={row.nutrient === "N" && (nSendCount(doc, summary.id, season) > 0 || waterRate != null) ? { count: nSendCount(doc, summary.id, season), amount: appliedText } : null}
                    waterLine={waterRate != null ? formatPlanShown(waterRate, "N") : null}
                    lines={evidenceLines(reports, season, row.nutrient, doc.lat)}
                  />
                ) : null}
              </div>
            );
            };
            const insightOn = props.insightUnlocked === false && rows.some((row) => row.nutrient !== "N");
            const sharp = insightOn ? rows.filter((row) => row.nutrient === "N") : rows;
            const blurred = insightOn ? rows.filter((row) => row.nutrient !== "N") : [];
            return (
              <>
                {sharp.map(renderRow)}
                {blurred.length ? (
                  <div className="insight-lock-wrap">
                    <div className="insight-blur-rows">
                      {blurred.map(renderRow)}
                    </div>
                    {props.onUnlock ? <InsightLockCard onUnlock={props.onUnlock} /> : null}
                  </div>
                ) : null}
              </>
            );
          })()}
          {flight ? <PlanChipFlight chips={flight.chips} foliar={flight.foliar} onDone={finishFlight} /> : null}
          </div>
          </>
          )}
          <div className={props.sneak ? "sneak-lower" : undefined}>
          {props.fields.length > 1 ? (
            <label className="sp-meta sp-field">
              Field
              <select className="sp-select" aria-label="Field" value={doc.id} onChange={(event) => props.onActive(event.target.value)}>
                {props.fields.map((field) => <option key={field.id} value={field.id}>{fieldLabel(field)}</option>)}
              </select>
            </label>
          ) : (
            <p className="sp-meta">{fieldLabel(doc)}</p>
          )}
          <VigorCheckCard doc={doc} season={season} today={props.today} settings={props.settings} selectedId={summary.id} onRate={(id) => props.onOpenVarietal?.(id, "crop")} />
          <div className="sp-foot">
            <button type="button" className="sp-link" onClick={() => setPage("tests")}>Tests & reports</button>
          </div>
          </div>
        </>
      ) : null}

      {page === "tests" ? (
        <TestsHub
          reports={reports}
          onBack={() => setPage("plan")}
          onOpen={(id) => {
            const rep = reports.find((row) => row.id === id);
            setReportId(id);
            setReportFrom("tests");
            if (rep?.kind === "soil") {
              setReviewReport(rep);
              setPage("soilreview");
            } else if (rep?.kind === "tissue") {
              setReviewReport(rep);
              setPage("petiolereview");
            } else {
              setPage("report");
            }
          }}
          onLab={(kind) => { setEditingReport(null); setLabTissue(""); setLabTiming(kind === "tissue" ? "bloom" : ""); setLabBack("tests"); setLabKind(kind); setPage("lab"); }}
        />
      ) : null}
      {page === "report" ? (
        <ReportDetail
          key={reportId ?? "gone"}
          report={openReport}
          {...(openReport ? { onEdit: () => { setEditingReport(openReport); setPage("lab"); } } : {})}
          onBack={() => setPage("tests")}
          onDeleted={(report) => {
            deleteReport(report.id);
            setUndo({ kind: "report", id: report.id, label: `${reportTitle(report)} deleted`, report });
            setReportId(null);
            setSheet(null);
            setPage(reportFrom === "plan" ? "plan" : "tests");
            setTick((value) => value + 1);
          }}
        />
      ) : null}
      {page === "lab" ? (
        <LabEntry
          key={editingReport ? `edit-${editingReport.id}-${summary.id}` : `${labKind}-${labTissue}-${summary.id}`}
          doc={doc}
          scopeId={summary.id}
          season={season}
          today={props.today}
          initialKind={editingReport ? editingReport.kind : labKind}
          initialTissue={editingReport ? editingReport.tissue : labTissue}
          {...(editingReport ? { initialReport: editingReport } : {})}
          backLabel={labBack === "tests" ? "‹ Tests & reports" : "‹ Plan"}
          onBack={() => { if (editingReport) { setEditingReport(null); setPage("report"); return; } setPage(labBack); }}
          onSaved={(id) => { setTick((value) => value + 1); if (editingReport) { setReportId(id ?? editingReport.id); setEditingReport(null); setPage("report"); return; } setPage(labBack === "plan" ? "plan" : "tests"); }}
        />
      ) : null}
      {sheet === "soil" && soil ? (
        <Sheet title={`Soil · ${scopeName} · one test that lasts years`} onClose={() => setSheet(null)} hug readOnly className="sp-soil-sheet">
          <div className="sp-soil-head">
            {soil.state === "stale" ? <span className="sp-aging">Aging</span> : null}
          </div>
          {soil.present ? (
            <article className="sp-card">
              <header className="sp-card-head"><b>{soil.title || (soil.year ? `Lab report ${soil.year}` : "Lab report")}</b><span>{soil.year}</span></header>
              <p>{monthYear(soil.date)}{soil.depth ? ` · ${soil.depth}` : ""} · {soil.values} {soil.values === 1 ? "value" : "values"}</p>
              <div className={soil.state === "stale" ? "sp-age is-stale" : "sp-age"} aria-hidden="true"><i style={{ width: `${ageWidth(soil.seasonsOld)}%` }} /></div>
              <p className="sp-age-line"><span>{ageLine(soil.seasonsOld)}</span></p>
              {soil.nutrients.length ? <p><b>Soil says</b> {soil.nutrients.join(", ")}</p> : null}
              {soilLab ? <button type="button" className="sp-link" onClick={() => openSavedLab(soilLab, "soilreview")}>View results</button> : null}
            </article>
          ) : <p>No soil report yet.</p>}
          <article className="sp-card">
            <header className="sp-card-head"><b>Texture</b>{soil.year ? <span>{soil.year}</span> : null}</header>
            <p>{soil.texture ? soil.texture : "No texture yet"}{soil.textureFrom === "lab" ? " · from the lab report" : ""}</p>
            {soil.texture ? <div className="sp-age is-short" aria-hidden="true"><i style={{ width: "22%" }} /></div> : null}
            <p className="sp-meta">Texture rarely changes</p>
          </article>
          <button type="button" className="sp-primary sp-block" onClick={() => openLab("soil", "plan")}>Add a new soil report</button>
          <p className="sp-meta sp-center">Upload PDF or photo, confirm each value</p>
        </Sheet>
      ) : null}
      {pickFor ? (
        <Sheet title="Choose a varietal" onClose={() => setPickFor(null)} hug>
          {activeVarietals(doc).map((item) => (
            <button
              key={item.id}
              type="button"
              className="sp-link"
              onClick={() => {
                const kind = pickFor;
                setScope(item.id);
                if (typeof localStorage !== "undefined") localStorage.setItem(`fv.plan.lastScope.${doc.id}`, item.id);
                setPickFor(null);
                if (kind === "yield") props.onOpenVarietal?.(item.id, "crop");
                else if (kind === "vigor") setVigorFor(item.id);
                else if (kind === "tissue") {
                  setSheet(null);
                  setEditingReport(null);
                  setHandSoil(false);
                  setLabKind("tissue");
                  setLabTissue("petiole");
                  setLabTiming(labTiming || "bloom");
                  setLabBack("plan");
                  setPage("lab");
                } else {
                  setSheet(null);
                  setEditingReport(null);
                  setHandSoil(false);
                  setLabKind("soil");
                  setLabTissue("");
                  setLabTiming("");
                  setLabBack("plan");
                  setPage("lab");
                }
              }}
            >
              {item.name}
            </button>
          ))}
        </Sheet>
      ) : null}
      {sheet === "petiole" ? (
        <Sheet title="Petiole" onClose={() => setSheet(null)} hug readOnly>
          <p className="sp-meta">This season.</p>
          {petioleRows.length === 0 ? <p>No petiole reports yet.</p> : petioleRows.map((row) => (
            <button
              key={row.id}
              type="button"
              className="sp-link"
              style={{ display: "block", width: "100%", textAlign: "left" }}
              onClick={() => {
                const report = reports.find((item) => item.id === row.id);
                if (!report) return;
                openSavedLab(report, "petiolereview");
              }}
            >
              <b>{row.label}</b> <span className="sp-meta">{[formatDay(row.date), row.sub].filter(Boolean).join(" · ")}</span>
            </button>
          ))}
          <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
            <button type="button" className="sp-link" onClick={() => openLab("tissue", "plan", "petiole", "bloom")}>Add bloom petiole</button>
            <button type="button" className="sp-link" onClick={() => openLab("tissue", "plan", "petiole", "veraison")}>Add veraison petiole</button>
          </div>
        </Sheet>
      ) : null}
      {vigorFor ? (
        <VigorCaptureSheet
          key={vigorFor}
          doc={doc}
          varietalId={vigorFor}
          season={season}
          today={props.today}
          settings={props.settings}
          onClose={() => setVigorFor(null)}
          onCommit={props.onCommit}
        />
      ) : null}
      {growOpen && babyCls && planVarietal ? (
        <GrowCheck doc={doc} varietal={planVarietal} cls={babyCls} season={season} vines={summary.vines} onClose={() => setGrowOpen(false)} onCommit={props.onCommit} />
      ) : null}
      </>
      )}
      {undo ? <FinishToast projectId={undo.id} tone="bar" label={undo.label} onUndo={undoDelete} onExpire={clearUndo} /> : null}
    </section>
  );
}

function monthYear(iso: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  if (!months[month - 1] || !year) return iso;
  return `${months[month - 1]} ${year}`;
}

function nSendCount(doc: FieldDoc, scopeId: string, season: number): number {
  const seen = new Set<string>();
  let count = 0;
  for (const row of doc.fertilizers) {
    if (!row.id || seen.has(row.id) || !row.date) continue;
    seen.add(row.id);
    if (sendSeason(row, doc.lat) !== season) continue;
    if (!((row.nutrients?.N ?? 0) > 0)) continue;
    if (scopeId !== "field" && row.varietalId && row.varietalId !== scopeId) continue;
    count += 1;
  }
  return count;
}

function ageLine(age: number | null): string {
  if (age == null) return "";
  if (age === 0) return "This season";
  if (age === 1) return "1 season old";
  return `${age} seasons old`;
}

function ageWidth(age: number | null): number {
  if (age == null) return 0;
  return Math.max(8, Math.min(100, (age / 8) * 100));
}

const MICRO = new Set<Nutrient>(["Zn", "B", "Mn", "Fe", "Cu"]);

function clean(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function PlanFold(props: {
  docId: string;
  season: number;
  scopeId: string;
  acres: number;
  nutrient: Nutrient;
  name: string;
  planned: number | null;
  plannedTotal: number | null;
  applied: number | null;
  plan: PlanFact;
  petiole: string | null;
  soilWhen: string | null;
  onPetiole: () => void;
  onSoil: () => void;
  onYield: () => void;
  onSaved: () => void;
  strip: StripModel | null;
  stage: string | null;
  foliarSent: string | null;
  sentLine?: { count: number; amount: string } | null;
  waterLine?: string | null;
  lines: EvidenceLine[];
}) {
  const [target, setTarget] = useState(false);
  const plan = props.plan;
  const micro = MICRO.has(props.nutrient);
  const panelUnit = plan.unit ?? "lb/ac";
  const panelAmount = plan.lbPerAc == null ? "—" : `${clean(plan.lbPerAc)} ${panelUnit}`;
  const rate = plan.lbPerAc != null && Number.isFinite(plan.lbPerAc) ? plan.lbPerAc : props.planned;
  const estimate = plan.source === "estimate" && rate != null && Math.abs(rate) >= 5e-7;
  const quiet = rate == null || Math.abs(rate) < 5e-7;
  const totalLb = !quiet && props.acres > 0 && rate != null
    ? (props.plannedTotal != null && Math.abs(props.plannedTotal) >= 5e-7 ? props.plannedTotal : rate * props.acres)
    : props.plannedTotal;
  const total = quiet ? (plan.basis || "nothing to add yet") : formatScopeTotal(totalLb, props.nutrient, props.acres);
  const removal = plan.removalPerTon;
  const usesRemoval = plan.source !== "own" && removal != null && plan.yieldTons != null && plan.lbPerAc != null
    && Math.abs(plan.lbPerAc - removal * plan.yieldTons) < 1e-6;
  const mixLine = planMixLine(props.nutrient, plan, props.planned);
  const vine = vineUseLine(props.nutrient);
  const sentence = plan.sentence.startsWith("Crop says:")
    ? { lead: "Crop says:", rest: plan.sentence.slice("Crop says:".length).trim() }
    : null;
  const firmTitle = micro ? "What would change this" : "What would firm this up";
  const firms = plan.firm.map((kind) => {
    if (kind === "petiole") {
      const judged = props.nutrient === "K" ? "K is judged by tissue" : props.petiole ? `${props.petiole} · see its ${props.name.toLowerCase()} line` : "not yet";
      return { key: kind, title: props.nutrient === "K" ? "Bloom or veraison petiole" : "Bloom petiole", note: judged, action: props.petiole ? "Open" : "Add", onClick: props.onPetiole };
    }
    if (kind === "soil") {
      const little = props.nutrient === "Zn" || props.nutrient === "Cu" ? `of little value for ${props.nutrient} in old vines` : props.soilWhen ?? "not yet";
      const soilTitle = "Soil test";
      return { key: kind, title: soilTitle, note: little, action: props.soilWhen ? "Open" : "Add", onClick: props.onSoil };
    }
    const yieldNote = plan.yieldLabel; // QF-6: no guessed "using … t/ac"
    return { key: kind, title: "This season's yield", note: yieldNote, action: "Set", onClick: props.onYield };
  });
  return (
    <div className="sp-fold sp-detail">
      {props.lines.length ? (
        <div className="sp-lab-lines" style={{ display: "flex", flexDirection: "column", gap: 4, margin: "8px 0 12px", fontSize: 13, color: "#C9A227" }}>
          {props.lines.map((line) => (
            <div key={line.label} className="sp-evidence-line" style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <span>{line.label}:</span>
              {line.chip ? <span className={`pl-chip is-${line.chip.status.toLowerCase()}`}>{line.chip.label}</span> : null}
            </div>
          ))}
        </div>
      ) : null}
      {props.sentLine || props.waterLine ? (
        <div className="sp-water-account">
          {props.sentLine ? <p><span>Sent</span><small>{props.sentLine.count} {props.sentLine.count === 1 ? "send" : "sends"}</small><b>{props.sentLine.amount}</b></p> : null}
          {props.waterLine ? <p><span className="sp-water-name"><svg className="wh-drop" viewBox="0 0 16 16" aria-hidden="true"><path fill="#7eb6d8" d="M8 1.4c2.4 2.8 4.4 5.2 4.4 7.6A4.4 4.4 0 1 1 3.6 9C3.6 6.6 5.6 4.2 8 1.4z" /></svg>Water</span><small>counted from Plan · Water</small><b>{props.waterLine}</b></p> : null}
        </div>
      ) : null}
      <div className="sp-big">
        <strong className={estimate ? "is-est" : undefined}>
          {panelAmount}
        </strong>
        <em>{total}</em>
      </div>
      {plan.youngOnly ? <p className="sp-quiet">{youngOnlyLine(plan.youngOnly.youngVines)}</p> : null}
      {props.strip ? <HeatStrip model={props.strip} stage={props.stage} height={12} caption /> : null}
      <p className="sp-tap">{PACE[props.nutrient].tap}</p>
      {props.foliarSent ? <p className="sp-foliar-sent">{props.foliarSent}</p> : null}
      {sentence ? <p className="sp-sentence"><b>{sentence.lead}</b> <span>{sentence.rest}</span></p> : <p className="sp-sentence"><span>{plan.sentence}</span></p>}
      {(usesRemoval || mixLine) && (mixLine || plan.equation) ? (
        <div className="sp-math">
          <div><span>Expected yield</span><b>{plan.yieldLabel}</b></div>
          <div><span>Fruit takes</span><b>{removal == null ? "—" : `${removal.toFixed(1)} lb ${props.nutrient} per ton · WSU 2026`}</b></div>
          <div><span>Plan</span><b>{mixLine ?? plan.equation}</b></div>
        </div>
      ) : null}
      {plan.would.length ? (
        <div className="sp-math">
          {plan.would.map((line) => (
            <div key={line.label}><span>{line.label}</span><b>{line.text}</b></div>
          ))}
        </div>
      ) : null}
      <div className="sp-math">
        <div><span>Vine uses</span><b>{vine}</b></div>
        {micro ? <div><span>Applied this season</span><b>{props.applied == null ? "—" : `${clean(props.applied)} ${panelUnit}`}</b></div> : null}
      </div>
      <p className="sp-quiet">{planQuietLine(props.nutrient)}</p>
      <div className="sp-firm">
        <h3>{firmTitle}</h3>
        {firms.map((row) => (
          <div key={row.key} className="sp-firm-row">
            <b>{row.title}</b>
            <span>{row.note}</span>
            <button type="button" className="sp-link" onClick={row.onClick}>{row.action}</button>
          </div>
        ))}
      </div>
      <div className="sp-fold-actions">
        <button type="button" className="sp-link" onClick={() => setTarget((value) => !value)}>Set my own target</button>
      </div>
      {target ? <TargetLine docId={props.docId} season={props.season} scopeId={props.scopeId} nutrient={props.nutrient} onSaved={props.onSaved} /> : null}
      {plan.links.length ? (
        <div className="sp-sources">
          {plan.links.map((link) => <a key={link.href} href={link.href} target="_blank" rel="noreferrer">{link.label}</a>)}
        </div>
      ) : null}
    </div>
  );
}

function NitrogenHoldNote(props: { name: string; recordId: string; onDelete: (recordId: string) => void }) {
  const [ask, setAsk] = useState(false);
  return (
    <div className="sp-fold sp-n-hold">
      <p>No more soil N this season for {props.name}. Vigorous vines don't get N even if a petiole reads low.</p>
      <div className="sp-n-src">
        <p>
          <b>Source</b> CDFA vigor table · Oregon State
        </p>
        {ask ? (
          <span className="sp-undo-ask">
            <span>Delete this vigor class?</span>
            <button type="button" onClick={() => props.onDelete(props.recordId)}>Delete</button>
            <button type="button" onClick={() => setAsk(false)}>Cancel</button>
          </span>
        ) : (
          <button type="button" className="sp-undo" onClick={() => setAsk(true)}>Undo</button>
        )}
      </div>
    </div>
  );
}

function TestChipButton(props: { chip: TestChip; onOpen?: () => void }) {
  const body = (
    <>
      <ChipGlyph id={props.chip.id} />
      <span>
        <b>{props.chip.name}</b>
        <small>{props.chip.sub}</small>
      </span>
    </>
  );
  if (!props.onOpen) {
    return <div className={`sp-chip is-${props.chip.state}`} aria-label={`${props.chip.name}, ${props.chip.sub}`}>{body}</div>;
  }
  return (
    <button type="button" className={`sp-chip is-${props.chip.state}`} onClick={props.onOpen} aria-label={`${props.chip.name}, ${props.chip.sub}`}>
      {body}
    </button>
  );
}

function ChipGlyph(props: { id: TestChip["id"] }) {
  if (props.id === "yield") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3M8 21h8M9 6h6l1 8a4 4 0 0 1-8 0z" /></svg>;
  }
  if (props.id === "petiole") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19c8-1 12-8 14-14-6 2-13 6-14 14zM9 14c2-2 4-3 7-4" /></svg>;
  }
  if (props.id === "vigor") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21V10M12 14c-4-1-6-4-6-8 5 0 8 3 8 8M12 12c3-2 6-2 8-1-1 5-4 7-8 7" /></svg>;
  }
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6M10 3v5l-4 8a4 4 0 0 0 3.5 6h5a4 4 0 0 0 3.5-6l-4-8V3" /></svg>;
}

function ReportLine(props: { report: LabReport; onOpen: () => void }) {
  return (
    <button type="button" onClick={props.onOpen}>
      <b>{reportTitle(props.report)}</b>
      <span className="sp-meta">{props.report.date ? formatDay(props.report.date) : "—"} · {reportKind(props.report)}{props.report.fileName ? ` · ${props.report.fileName}` : ""}</span>
    </button>
  );
}

function reportKind(report: LabReport): string {
  if (report.kind === "soil") return "Soil";
  if (report.tissue === "blade") return "Crop";
  return "Petiole";
}

function OriginalReport(props: { report: LabReport }) {
  const [fetched, setFetched] = useState("");
  const [fetchedName, setFetchedName] = useState("");
  useEffect(() => {
    if (props.report.fileData) return;
    let live = true;
    if (props.report.fileId) {
      void getLabFileLocal(props.report.fileId).then((data) => {
        if (live && data) setFetched(data);
      });
      return () => {
        live = false;
      };
    }
    if (!props.report.hasFile && !props.report.fileName) return;
    void getLabFile({ data: { reportId: props.report.id, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } }).then((file) => {
      if (!live || !file.ok || !file.data) return;
      setFetched(file.data);
      setFetchedName(file.fileName || "");
    });
    return () => {
      live = false;
    };
  }, [props.report.id, props.report.fileData, props.report.fileName, props.report.hasFile, props.report.fileId]);
  const href = props.report.fileData || fetched;
  const name = props.report.fileName || fetchedName || "report";
  if (href) return <a href={href} download={name}>Original report</a>;
  return (
    <a
      href="#report"
      download={name}
      onClick={(event) => {
        event.preventDefault();
        void getLabFile({ data: { reportId: props.report.id, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } }).then((file) => {
          if (!file.ok || !file.data) return;
          const link = document.createElement("a");
          link.href = file.data;
          link.download = file.fileName || props.report.fileName || "report";
          link.click();
        });
      }}
    >
      Original report
    </a>
  );
}

function ReportDetail(props: { report: LabReport | null; onBack: () => void; onDeleted: (report: LabReport) => void; onEdit?: () => void }) {
  const [ask, setAsk] = useState(false);
  const report = props.report;
  if (!report) {
    return (
      <div>
        <button type="button" className="sp-link" onClick={props.onBack}>‹ Tests & reports</button>
        <p>—</p>
      </div>
    );
  }
  const results = report.results ?? [];
  return (
    <div>
      <button type="button" className="sp-link" onClick={props.onBack}>‹ Tests & reports</button>
      <article className="sp-card">
        <header className="sp-card-head"><b>{reportTitle(report)}</b><span>{reportKind(report)}</span></header>
        <p>{report.date ? formatDay(report.date) : "—"}{report.timing === "bloom" ? " · Bloom" : report.timing === "veraison" ? " · Veraison" : ""}</p>
        <p>Method · {report.method.trim() || "—"}</p>
        <p>Depth · {report.depth.trim() || "—"}</p>
        {results.length === 0 ? <p>—</p> : results.map((row) => (
          <p key={`${row.nutrient}-${row.value}-${row.unit}`}><b>{row.nutrient || "—"}</b> {row.value.trim() || "—"} {row.unit.trim()}</p>
        ))}
        {report.fileData || report.fileName || report.hasFile ? <OriginalReport report={report} /> : null}
      </article>
      {ask ? (
        <div className="sp-card">
          <p>Delete this lab report?</p>
          <div className="sp-foot">
            <button type="button" className="sp-link" onClick={() => setAsk(false)}>Cancel</button>
            <button type="button" className="sp-primary" onClick={() => props.onDeleted(report)}>Delete</button>
          </div>
        </div>
      ) : props.onEdit ? (
        <div className="sp-report-actions">
          <button type="button" className="sp-link" onClick={props.onEdit}>Edit</button>
          <button type="button" className="sp-link" onClick={() => setAsk(true)}>Delete</button>
        </div>
      ) : (
        <button type="button" className="sp-link" onClick={() => setAsk(true)}>Delete</button>
      )}
    </div>
  );
}

function EvidenceStrip(props: { lead: string; note?: string; action: string; onOpen: () => void }) {
  return (
    <button type="button" className="sp-evidence" onClick={props.onOpen}>
      <span>
        <b>{props.lead}</b>
        {props.note ? <small>{props.note}</small> : null}
      </span>
      <em>{props.action}</em>
    </button>
  );
}

function YieldStrip(props: { doc: FieldDoc; season: number; scope: string | readonly string[]; onOpen: () => void }) {
  const missing = missingYields(props.doc, props.scope, props.season);
  if (missing.length === 0) return null;
  const lead = missing.length === 1
    ? `Enter last season's ${missing[0]!.name} yield`
    : `Enter last season's yield · ${missing.length} varietals`;
  return <EvidenceStrip lead={lead} action="Enter" onOpen={props.onOpen} />;
}

export function YieldSheet(props: {
  doc: FieldDoc;
  season: number;
  yieldSeason: number;
  scopeId: string;
  scopeIds?: readonly string[];
  onClose: () => void;
  onSaved: () => void;
  onCommit?: (op: Op) => unknown;
}) {
  const ids = props.scopeIds?.length ? props.scopeIds : null;
  const entered = typedYieldTons(props.doc, props.scopeId, props.season);
  const rows = props.doc.harvests.filter((row) => {
    if (!row.date || seasonOf(row.date, props.doc.lat) !== props.yieldSeason) return false;
    if (ids) return ids.includes(row.varietalId);
    if (props.scopeId === "field") return true;
    return row.varietalId === props.scopeId;
  });
  return (
    <Sheet title={`Yield ${props.yieldSeason}`} onClose={props.onClose} hug readOnly>
      <p className="sp-meta">Saved picks for {props.yieldSeason}. Earlier seasons stay on their own year.</p>
      {rows.length === 0 && entered == null ? <p>not saved</p> : null}
      {entered != null ? <p><b>{entered} t/ac</b> <span className="sp-meta">your estimate</span></p> : null}
      {rows.length === 0 ? null : rows.map((row) => (
        <p key={row.id}><b>{row.tons} t</b> <span className="sp-meta">{formatDay(row.date)} · {row.varietalId ? (activeVarietals(props.doc).find((item) => item.id === row.varietalId)?.name || "Varietal") : "Whole field"}{row.note ? ` · ${row.note}` : ""}</span></p>
      ))}
      <YieldEntryForm doc={props.doc} season={props.season} scopeId={props.scopeId} scopeIds={props.scopeIds} onSaved={props.onSaved} onCommit={props.onCommit} />
    </Sheet>
  );
}

function YieldEntryForm(props: { doc: FieldDoc; season: number; scopeId: string; scopeIds?: readonly string[]; onSaved: () => void; onCommit?: (op: Op) => unknown }) {
  const varietals = props.scopeId === "field" ? activeVarietals(props.doc) : [];
  const ids = props.scopeIds?.length ? [...props.scopeIds] : varietals.length ? varietals.map((item) => item.id) : [props.scopeId];
  return (
    <>
      {ids.map((id) => {
        const line = planYieldLine(props.doc, id, props.season);
        if (!line.canEnter) return null;
        const name = id === "field" ? "Whole field" : (activeVarietals(props.doc).find((item) => item.id === id)?.name || "Varietal");
        return (
          <YieldTonsInput
            key={id}
            doc={props.doc}
            season={props.season}
            scopeId={id}
            entered={line.entered}
            label={line.prompt ?? `Last season's tons/ac for ${name}`}
            onSaved={props.onSaved}
            onCommit={props.onCommit}
          />
        );
      })}
    </>
  );
}

function YieldTonsInput(props: { doc: FieldDoc; season: number; scopeId: string; entered: number | null; label: string; onSaved: () => void; onCommit?: (op: Op) => unknown }) {
  const [text, setText] = useState(props.entered == null ? "" : String(props.entered));
  const [note, setNote] = useState("");
  const [focused, setFocused] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const stored = props.entered == null ? "" : String(props.entered);
    if (dirty && !focused && stored === text) {
      setDirty(false);
      return;
    }
    const next = yieldBoxText({ text, focused, dirty }, props.entered);
    if (next !== text) setText(next);
  }, [props.entered, focused, dirty, text]);
  function commit(tons: number | null) {
    const next = withSeasonYield(props.doc, props.scopeId, props.season, tons, new Date().toISOString());
    markYieldFieldMigrated(props.doc.id);
    if (props.scopeId !== "field") {
      const varietal = next.varietals.find((item) => item.id === props.scopeId);
      if (varietal) props.onCommit?.({ id: crypto.randomUUID(), fieldId: props.doc.id, type: "varietal.patch", varietal, baseVersion: props.doc.version });
    }
    const patch: { yieldMigrated: true; lastYield?: FieldDoc["lastYield"] | null } = { yieldMigrated: true };
    if (props.scopeId === "field") patch.lastYield = next.lastYield ?? null;
    props.onCommit?.({ id: crypto.randomUUID(), fieldId: props.doc.id, type: "field.meta", patch, baseVersion: props.doc.version });
  }
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      const trimmed = text.trim();
      if (trimmed === "") {
        setNote("Type tons per acre. Clear removes a saved yield.");
        return;
      }
      const parsed = parseYieldText(trimmed);
      if (!parsed.ok) {
        setNote(parsed.reason);
        return;
      }
      commit(parsed.tons);
      setText(String(parsed.tons));
      setDirty(true);
      setNote("Saved");
      props.onSaved();
    }}>
      <label className="sp-meta">
        {props.label}
        <input
          className="sp-input"
          inputMode="decimal"
          aria-label={props.label}
          value={text}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(event) => { setText(event.target.value); setDirty(true); setNote(""); }}
          placeholder="tons/ac"
        />
      </label>
      <button type="submit" className="sp-link">Save yield</button>
      <button type="button" className="sp-link" onClick={() => { commit(null); setText(""); setDirty(true); setNote("Cleared"); props.onSaved(); }}>Clear</button>
      {note ? <p className="sp-meta">{note}</p> : null}
    </form>
  );
}

function TargetLine(props: { docId: string; season: number; scopeId: string; nutrient: Nutrient; onSaved: () => void }) {
  const saved = seasonTarget(props.docId, props.season, props.scopeId, props.nutrient);
  const [text, setText] = useState(saved == null ? "" : String(saved));
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      const value = text.trim() === "" ? null : Number(text);
      if (value != null && (!Number.isFinite(value) || value < 0)) return;
      saveSeasonTarget(props.docId, props.season, props.scopeId, props.nutrient, value);
      props.onSaved();
      setText(value == null ? "" : String(value));
    }}>
      <label className="sp-meta">
        Season target, lb/ac. Blank does not invent one.
        <input className="sp-input" inputMode="decimal" aria-label="Season target pounds per acre" value={text} onChange={(event) => setText(event.target.value)} placeholder="Only if you are setting one" />
      </label>
      <button type="submit" className="sp-primary">Save target</button>
    </form>
  );
}

function TestsHub(props: { reports: LabReport[]; onBack: () => void; onOpen: (id: string) => void; onLab: (kind: "soil" | "tissue") => void }) {
  return (
    <div className="sp-list">
      <p>All evidence for this scope, in one place. Soil lab and tissue lab. No home nutrient kit.</p>
      <button type="button" onClick={() => props.onLab("soil")}><b>Soil lab</b><span className="sp-meta">Nutrients and texture from your lab.</span></button>
      <button type="button" onClick={() => props.onLab("tissue")}><b>Petiole / crop lab</b><span className="sp-meta">Tissue results, with sample stage.</span></button>
      <h2>Saved evidence</h2>
      {props.reports.length === 0 ? <p>No lab reports saved for this scope yet.</p> : props.reports.map((report) => <ReportLine key={report.id} report={report} onOpen={() => props.onOpen(report.id)} />)}
      <button type="button" className="sp-link" onClick={props.onBack}>Back to season plan</button>
    </div>
  );
}

function LabEntry(props: { doc: FieldDoc; scopeId: string; season: number; today: string; initialKind?: "soil" | "tissue"; initialTissue?: "" | "petiole" | "blade"; initialReport?: LabReport; backLabel: string; onBack: () => void; onSaved: (id?: string) => void }) {
  const seed = props.initialReport;
  const [kind, setKind] = useState<"soil" | "tissue">(seed?.kind ?? props.initialKind ?? "soil");
  const [tissue, setTissue] = useState<"" | "petiole" | "blade">(seed ? seed.tissue : (props.initialTissue ?? ""));
  const [timing, setTiming] = useState<"" | "bloom" | "veraison">(seed?.timing ?? "");
  const [date, setDate] = useState(seed?.date ?? "");
  const [lab, setLab] = useState(seed?.lab ?? "");
  const [method, setMethod] = useState(seed?.method ?? "");
  const [depth, setDepth] = useState(seed?.depth ?? "");
  const [fileName, setFileName] = useState(seed?.fileName ?? "");
  const [fileData, setFileData] = useState(seed?.fileData ?? "");
  const seeded = seed && seed.results.length ? splitLabRows(seed.results) : null;
  const [rows, setRows] = useState(seeded ? seeded.rows : [{ nutrient: "K", value: "", unit: "", method: "" }]);
  const [advisory, setAdvisory] = useState<Record<AdvisoryKey, string>>(seeded ? seeded.advisory : emptyAdvisory());
  const [review, setReview] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [labSeason, setLabSeason] = useState(seed ? (seed.season ?? reportSeason(seed, props.doc.lat) ?? props.season) : props.season);
  const [seasonOpen, setSeasonOpen] = useState(false);
  const [duplicate, setDuplicate] = useState<LabReport | null>(null);
  const [error, setError] = useState("");
  const dirty = !!(date || lab || fileData || rows.some((row) => row.value) || ADVISORY_KEYS.some((key) => advisory[key].trim()));
  const ready = !!date && (kind === "soil" || tissue !== "") && (!!fileData || !!(seed?.hasFile && fileName === seed.fileName) || rows.some((row) => row.value.trim() && row.unit.trim()));

  function back() {
    if (dirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    props.onBack();
  }

  function save() {
    const reportMethod = kind === "soil" ? soilReportMethod(method, rows.map((row) => row.method)) : method.trim();
    const stored = props.initialReport;
    const now = new Date().toISOString();
    const report: LabReport = {
      id: stored?.id ?? crypto.randomUUID(),
      fieldId: stored?.fieldId ?? props.doc.id,
      scopeId: stored?.scopeId ?? props.scopeId,
      kind,
      tissue: kind === "tissue" ? tissue : "",
      timing: kind === "tissue" ? timing : "",
      season: labSeason,
      date,
      lab: lab.trim(),
      method: reportMethod,
      depth: depth.trim(),
      fileName,
      fileData,
      results: [
        ...rows.filter((row) => row.value.trim()).map((row) => {
          const resultMethod = kind === "soil" ? soilResultMethod(reportMethod, row.method) : "";
          return {
            nutrient: row.nutrient,
            value: row.value.trim(),
            unit: row.unit.trim(),
            ...(resultMethod ? { method: resultMethod } : {}),
            ...(row.rangeText?.trim() ? { rangeText: row.rangeText.trim() } : {}),
          };
        }),
        ...(kind === "soil" ? ADVISORY_KEYS.filter((key) => advisory[key].trim()).map((key) => ({
          nutrient: key,
          value: advisory[key].trim(),
          unit: ADVISORY_UNIT[key],
        })) : []),
      ],
      savedAt: now,
    };
    if (!stored) {
      const result = saveReport(report, props.doc.lat);
      if (!result.ok) {
        setError(result.reason);
        return;
      }
      props.onSaved();
      return;
    }
    const keepFile = !!stored.hasFile && report.fileName === stored.fileName && report.fileData === stored.fileData;
    const edited: LabReport = labEditOf(report, stored, now, keepFile);
    if (!report.fileData && stored.fileId) edited.fileId = stored.fileId;
    if (labEditUnchanged(edited, stored, props.doc.lat)) {
      props.onSaved(stored.id);
      return;
    }
    const other = labDuplicateOf(edited, props.doc.lat);
    if (other) {
      setDuplicate(other);
      return;
    }
    const result = saveReport(edited, props.doc.lat);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    props.onSaved(stored.id);
  }

  if (review) {
    const shownMethod = kind === "soil" ? soilReportMethod(method, rows.map((row) => row.method)) : method.trim();
    const shownDepth = depth.trim();
    return (
      <div>
        <h2>Review results</h2>
        <p className="sp-meta">{kind} · {date} · {reportTitle({ lab, date })} · scope {props.scopeId === "field" ? "Whole field" : props.scopeId}</p>
        {duplicate ? <p className="sp-meta">Already saved as {reportTitle(duplicate)} · {formatDay(duplicate.date)}.</p> : null}
        {fileName ? <p>Original file kept: {fileName}. Unread files are not turned into numbers.</p> : <p>No file attached. Only the values you typed are saved.</p>}
        <p>Method · {shownMethod || "—"}</p>
        <p>Depth · {shownDepth || "—"}</p>
        {rows.filter((row) => row.value.trim()).map((row) => {
          const method = kind === "soil" ? soilResultMethod(shownMethod, row.method) : "";
          const line = kind === "soil"
            ? soilResultText({ nutrient: row.nutrient, value: row.value, unit: row.unit, method: soilResultMethod(shownMethod, row.method), missingUnit: true })
            : `${row.nutrient} ${row.value} ${row.unit || "unit missing"}`;
          const band = kind === "soil" ? reviewBand(row.nutrient, method) : null;
          const use = kind === "soil" ? reviewUse(row.nutrient, row.value, row.unit, method) : "";
          const range = band ? ` · Normal ${band.low}${band.high == null ? "" : `–${band.high}`}` : "";
          return (
            <p key={`${row.nutrient}-${row.value}`}>
              {line}{range}
              {use ? <span className="sp-meta"> {use}</span> : null}
            </p>
          );
        })}
        {kind === "soil" ? ADVISORY_KEYS.filter((key) => advisory[key].trim()).map((key) => (
          <p key={key}>{key} {advisory[key].trim()} {ADVISORY_UNIT[key]}<span className="sp-meta"> Advisory only.</span></p>
        )) : null}
        <p className="sp-meta">Saving stores the report. It does not calculate a fertilizer rate.</p>
        {error ? <p className="note warn">{error}</p> : null}
        <button type="button" className="sp-primary" onClick={save}>Save results</button>
        <button type="button" className="sp-link" onClick={() => { setDuplicate(null); setReview(false); }}>Back to entry</button>
      </div>
    );
  }

  return (
    <div>
      <button type="button" className="sp-link" onClick={back}>{props.backLabel}</button>
      {confirmDiscard ? (
        <p className="sp-card">Discard this draft?
          <button type="button" className="sp-link" onClick={props.onBack}>Discard</button>
          <button type="button" className="sp-link" onClick={() => setConfirmDiscard(false)}>Keep editing</button>
        </p>
      ) : null}
      <div className="sp-says">
        <button type="button" className={kind === "soil" ? "is-on" : ""} onClick={() => setKind("soil")}>Soil lab</button>
        <button type="button" className={kind === "tissue" ? "is-on" : ""} onClick={() => setKind("tissue")}>Petiole / crop lab</button>
      </div>
      <div className="sp-says">
        <button
          type="button"
          className="is-on"
          onClick={() => setSeasonOpen((open) => !open)}
          aria-label={`Season ${labSeason}`}
        >
          Season {labSeason} <span aria-hidden="true">▾</span>
        </button>
      </div>
      {seasonOpen ? (
        <div className="sp-says">
          {planSeasonYears(seasonOf(props.today, props.doc.lat), labSeason).map((year) => (
            <button
              key={year}
              type="button"
              className={year === labSeason ? "is-on" : ""}
              onClick={() => {
                setLabSeason(year);
                setSeasonOpen(false);
              }}
            >
              {year}
            </button>
          ))}
        </div>
      ) : null}
      {kind === "soil" ? <p className="sp-meta">Prefills from the current plan season. Tap to change.</p> : null}
      {kind === "tissue" ? (
        <>
          <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: "10px 0" }} />
          <div className="sp-says">
            <button
              type="button"
              className={timing === "bloom" ? "is-on" : ""}
              onClick={() => setTiming(timing === "bloom" ? "" : "bloom")}
            >
              Bloom
            </button>
            <button
              type="button"
              className={timing === "veraison" ? "is-on" : ""}
              onClick={() => setTiming(timing === "veraison" ? "" : "veraison")}
            >
              Veraison
            </button>
          </div>
          <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: "10px 0" }} />
          <div className="sp-says">
            <button
              type="button"
              className={tissue === "petiole" ? "is-on" : ""}
              onClick={() => setTissue(tissue === "petiole" ? "" : "petiole")}
            >
              Petiole
            </button>
            <button
              type="button"
              className={tissue === "blade" ? "is-on" : ""}
              onClick={() => setTissue(tissue === "blade" ? "" : "blade")}
            >
              Blade
            </button>
          </div>
          <p className="sp-meta">Stage stays optional.</p>
        </>
      ) : null}
      <label className="sp-meta">Sample date
        <input className="sp-input" type="date" aria-label="Sample date" value={date} onChange={(event) => setDate(event.target.value)} />
      </label>
      <label className="sp-meta">Lab / report name
        <input className="sp-input" aria-label="Lab name" value={lab} onChange={(event) => setLab(event.target.value)} placeholder="Enter lab name" />
      </label>
      <label className="sp-upload">
        <span>Upload report</span>
        <input aria-label="Upload report" type="file" accept="application/pdf,image/*" onChange={(event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          if (file.size > 1_500_000) {
            setFileName("");
            setFileData("");
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            setFileName(file.name);
            setFileData(typeof reader.result === "string" ? reader.result : "");
          };
          reader.readAsDataURL(file);
        }} />
        <span className="sp-meta">{fileName || "PDF or photo. The original is kept with the results. Files over 1.5 MB need a smaller copy."}</span>
      </label>
      <p>Or enter results. Nothing is inferred from an unread report.</p>
      {rows.map((row, index) => (
        <div key={index} className="sp-lab-grid">
          <select className="sp-select" aria-label="Nutrient" value={row.nutrient} onChange={(event) => {
            const next = event.target.value;
            if (rows.some((item, at) => at !== index && item.nutrient === next)) return;
            setRows(rows.map((item, at) => at === index ? { ...item, nutrient: next } : item));
          }}>
            {NUTRIENTS.map((nutrient) => <option key={nutrient} value={nutrient}>{ELEMENT_NAME[nutrient]}</option>)}
          </select>
          <input className="sp-input" aria-label="Result" inputMode="decimal" placeholder="Value" value={row.value} onChange={(event) => setRows(rows.map((item, at) => at === index ? { ...item, value: event.target.value } : item))} />
          <input className="sp-input" aria-label="Unit" placeholder="Unit" list={kind === "soil" ? "soil-result-units" : undefined} value={row.unit} onChange={(event) => setRows(rows.map((item, at) => at === index ? { ...item, unit: event.target.value } : item))} />
          {kind === "soil" ? (
            <select className="sp-select sp-lab-method" aria-label="Result method" value={row.method || suggestedSoilMethod(method)} onChange={(event) => setRows(rows.map((item, at) => at === index ? { ...item, method: event.target.value } : item))}>
              <option value="">Report method</option>
              {SOIL_METHOD_PICKS.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          ) : null}
          <button type="button" className="sp-link" aria-label={`Remove ${row.nutrient}`} onClick={() => setRows(rows.filter((_, at) => at !== index))}>Remove</button>
        </div>
      ))}
      {kind === "soil" ? (
        <datalist id="soil-result-units">
          <option value="ppm" />
          <option value="mg/kg" />
          <option value="meq/100g" />
        </datalist>
      ) : null}
      <button type="button" className="sp-link" onClick={() => {
        const used = new Set(rows.map((row) => row.nutrient));
        const next = NUTRIENTS.find((nutrient) => !used.has(nutrient));
        if (!next) return;
        setRows([...rows, { nutrient: next, value: "", unit: "", method: "" }]);
      }}>Add another result</button>
      {kind === "soil" ? (
        <div>
          <p className="sp-meta">Optional. Advisory only. Not used as a nutrient.</p>
          {ADVISORY_KEYS.map((key) => (
            <label key={key} className="sp-meta">{key}
              <input className="sp-input" aria-label={key} inputMode="decimal" value={advisory[key]} onChange={(event) => setAdvisory({ ...advisory, [key]: event.target.value })} />
            </label>
          ))}
        </div>
      ) : null}
      <label className="sp-meta">Method
        <input className="sp-input" aria-label="Method" value={method} onChange={(event) => setMethod(event.target.value)} placeholder="As printed on the report" />
      </label>
      <label className="sp-meta">Sample depth
        <input className="sp-input" aria-label="Sample depth" value={depth} onChange={(event) => setDepth(event.target.value)} placeholder="As printed on the report" />
      </label>
      <button type="button" className="sp-primary" disabled={!ready} onClick={() => setReview(true)}>Review results</button>
      {!ready ? <p className="sp-meta">Add the date, tissue type when needed, and a file or a result with its unit. A blank name is saved as Lab report and the year.</p> : null}
      <p className="sp-meta">Season {props.season}. Today is {props.today}. A matched soil result can change this season's Planned number.</p>
    </div>
  );
}

function TheoryText(props: { theory: TheoryLine; acres: string }) {
  const { theory } = props;
  return (
    <>
      <span className="sp-theory-mark" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="13" height="13">
          <g fill="currentColor">
            <circle cx="8" cy="2.6" r="1.35" />
            <circle cx="8" cy="13.4" r="1.35" />
            <circle cx="2.6" cy="8" r="1.35" />
            <circle cx="13.4" cy="8" r="1.35" />
            <circle cx="4.4" cy="4.4" r="1.05" />
            <circle cx="11.6" cy="4.4" r="1.05" />
            <circle cx="4.4" cy="11.6" r="1.05" />
            <circle cx="11.6" cy="11.6" r="1.05" />
            <circle cx="8" cy="8" r="1.15" />
          </g>
        </svg>
      </span>
      <span>
        Theory
        {" · "}
        <span className={theory.missing.includes("crop") ? "is-miss" : ""}>{theory.cropLabel}</span>
        {" · "}
        <span className={theory.missing.includes("acres") ? "is-miss" : ""}>{props.acres}</span>
        {" · "}
        <span className={theory.missing.includes("stage") ? "is-miss" : ""}>
          {theory.stageDots && theory.stageDots.length > 0 ? (
            <span className="sp-stage-dots" aria-label={theory.stageDots.map((dot) => `${dot.name} ${dot.stage}`).join(", ")}>
              {theory.stageDots.map((dot) => <i key={dot.id || dot.name} style={{ background: dot.color }} />)}
            </span>
          ) : (theory.stage || "Dormant")}
        </span>
        {" · "}
        <span>{theory.sends === 1 ? "1 send" : `${theory.sends} sends`}</span>
      </span>
    </>
  );
}

