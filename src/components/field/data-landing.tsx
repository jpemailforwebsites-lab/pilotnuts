import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, CircleAlert, Clock, Droplets, FlaskConical, Grape, Sprout, Upload, Waves } from "lucide-react";
import { seasonOf, sendSeason, type Nutrient } from "@/lib/field/budget";
import { creditOf, formatShownNumber, scopedNutrient, shareLogNote } from "@/lib/field/season-plan";
import { formatLedgerAmount } from "@/lib/field/nutrient-ledger";
import { GRAMS_PER_LB } from "@/lib/field/grape-metrics";
import { activeVarietals, fieldLabel } from "@/lib/field/doc";
import { canWriteBook } from "./labor-sheet";
import { formatBudget } from "@/lib/field/budget";
import { STOCK_NUTRIENTS } from "@/lib/field/stock";
import type { BookSettings, FertilizerEntry, FieldDoc, LaborEntry, Op, Spray } from "@/lib/field/types";
import { acreFigure, blockStampedStage, stampedSendStage, usedFace, wentToShares } from "@/lib/field/send-record";
import { formatDay } from "@/lib/field/units";
import type { GddReport } from "@/lib/field/weather";
import { jarDraft, labSeason, listenEvidence, reportsFor, type JarDraft } from "@/lib/field/plan-evidence";
import { dataSeasonYears } from "@/lib/field/phenology";
import { readStageLog } from "@/lib/field/stage-log";
import { filterTimeline, groupTimeline, splitIssueFeed, timelineRows, timelineTotals, type TimelineBlock, type TimelineFilter, type TimelineRow } from "@/lib/field/timeline";
import { ElementMark } from "./element-mark";
import { SendSheet } from "./send-sheet";
import { FinishToast } from "@/components/home/FinishToast";
import { restoreSendStock, type Movement } from "@/lib/stock/ledger";
import { TestsHistory } from "./tests-history";
import { SeasonCompareView } from "./season-compare";
import { HarvestReadSheet } from "./harvest-sheet";
import { NReportView } from "./n-report";
import { ReportsDesk, SetupTiles } from "./data-reports";
import { WaterTests } from "./water-tests";
import { VarietalChips, useChipScroller } from "./varietal-chips";
import { useBackLayer } from "./use-back";
import { DATA_TIPS, TipsButton } from "./tips-sheet";
import { PageTitle } from "./page-title";

/** Session-only Data view. Not written onto the field doc. */
type FeedFilter = Exclude<TimelineFilter, "stage">;
type DataSpot = { scope: string; logId: string | null; season: number | null; scroll: number; filter: FeedFilter; compare: number | null; report: boolean };
const dataSpots = new Map<string, DataSpot>();

function readSpot(id: string): DataSpot {
  const saved = dataSpots.get(id);
  return { scope: "field", logId: null, season: null, scroll: 0, filter: "all", ...saved, compare: saved?.compare ?? null, report: saved?.report ?? false };
}

function writeSpot(id: string, patch: Partial<DataSpot>) {
  dataSpots.set(id, { ...readSpot(id), ...patch });
}

const scopeListeners = new Set<() => void>();

/** Varietal scope shared by the Data feed and every Data sub-page. */
export function readDataScope(fieldId: string): string {
  return readSpot(fieldId).scope;
}

export function writeDataScope(fieldId: string, scope: string) {
  if (readSpot(fieldId).scope === scope) return;
  writeSpot(fieldId, { scope });
  for (const listener of scopeListeners) listener();
}

export function subscribeDataScope(listener: () => void) {
  scopeListeners.add(listener);
  return () => { scopeListeners.delete(listener); };
}

/** Seasons that already have a record on this field. The current season stays listed unless includeEmptyCurrent is false. */
export function seasonsWithRecords(doc: FieldDoc, current: number, includeEmptyCurrent = true): number[] {
  const found = new Set<number>();
  const addDate = (date?: string | null) => {
    if (!date || date.length < 10) return;
    const season = seasonOf(date, doc.lat);
    if (Number.isFinite(season)) found.add(season);
  };
  for (const row of doc.sprays) {
    addDate(row.date);
    if (typeof row.planSeason === "number" && Number.isInteger(row.planSeason)) found.add(row.planSeason);
  }
  for (const row of doc.fertilizers) {
    addDate(row.date);
    if (typeof row.planSeason === "number" && Number.isInteger(row.planSeason)) found.add(row.planSeason);
  }
  for (const row of doc.labor) {
    if (row.deletedAt) continue;
    addDate(row.date);
    if (typeof row.planSeason === "number" && Number.isInteger(row.planSeason)) found.add(row.planSeason);
  }
  for (const row of doc.soils) addDate(row.date);
  for (const row of doc.harvests) addDate(row.date);
  for (const row of doc.runs) {
    addDate(row.date);
    if (typeof row.planSeason === "number" && Number.isInteger(row.planSeason)) found.add(row.planSeason);
  }
  for (const row of doc.waterTests ?? []) addDate(row.date);
  for (const row of doc.scouts) {
    addDate(row.date);
    if (typeof row.planSeason === "number" && Number.isInteger(row.planSeason)) found.add(row.planSeason);
  }
  for (const row of doc.phenology) addDate(row.date);
  for (const row of doc.seasonStages ?? []) if (Number.isFinite(row.season)) found.add(row.season);
  for (const row of doc.vigor ?? []) {
    if (Number.isFinite(row.season)) found.add(row.season);
    addDate(row.date);
  }
  for (const row of doc.varietals) {
    if (row.deletedAt) continue;
    if (row.stage && Number.isFinite(row.stage.season)) found.add(row.stage.season);
    if (row.blockStage && Number.isInteger(row.blockStage.season)) found.add(row.blockStage.season);
  }
  if (typeof doc.seasonView === "number" && Number.isInteger(doc.seasonView)) found.add(doc.seasonView);
  if (includeEmptyCurrent) found.add(current);
  const rest = [...found].filter((year) => year !== current).sort((a, b) => b - a);
  return found.has(current) ? [current, ...rest] : rest;
}

type SendLog = {
  id: string;
  date: string;
  title: string;
  kind: string;
  varietal: string;
  total: number;
  unit: "g" | "lb";
  note: string;
  bottle: string;
  containers: number;
  nutrients: Partial<Record<Nutrient, number>>;
  products: { name: string; detail: string }[];
  where: string;
  /** Pounds already inside Applied. Selecting a log does not add this again. */
  highlightLb: Partial<Record<Nutrient, number>>;
  /** Plan stage recorded on the send. Empty on older rows. */
  stage?: string;
  /** LOG-TRACE-2. Set on a test log row (no nutrients, total 0). */
  test?: { value: number | null; method: string };
};

export function DataLanding(props: {
  doc: FieldDoc;
  fields: FieldDoc[];
  settings: BookSettings;
  today: string;
  zone: string;
  onActive: (id: string) => void;
  onInfoField: () => void;
  onInfoVarietal: (id: string) => void;
  onValve: (id: string) => void;
  onAddValve: () => void;
  onAddVarietal: () => void;
  onPostLabor: (varietalId?: string) => void;
  onOpenLabor?: () => void;
  onOpenExport?: (scopeId: string) => void;
  onCommit?: (op: Op) => unknown;
  onSettings?: (next: BookSettings) => void;
  gdd?: GddReport | null;
  footer?: ReactNode;
  /** Real labor rows. The doc passed in may carry only this week's total. */
  labor?: LaborEntry[];
  onOpenPlan?: (scopeId: string) => void;
  onPast?: (past: boolean, season: number) => void;
  onOpenLaborEntry?: (id: string) => void;
  onOpenRun?: (valveId: string) => void;
  onOpenIssue?: (id: string) => void;
  onOpenHarvest?: (varietalId: string, id: string) => void;
  onOpenValves?: () => void;
  onOpenWaterPlan?: () => void;
  onShowOnMap?: (keys: string[], opts?: { flagTitle?: string; flagId?: string }) => void;
  editor?: boolean;
  signedIn?: boolean;
  dataView?: "list" | "n" | "tests" | "harvest" | "export" | "compare";
  compareYear?: number | null;
  onDataView?: (view: "list" | "n" | "tests" | "harvest" | "export" | "compare", year?: number) => void;
}) {
  const { doc, settings, today } = props;
  const spot = readSpot(doc.id);
  const [open, setOpen] = useState(false);
  const [yearOpen, setYearOpen] = useState(false);
  const [scope, setScope] = useState<string>(spot.scope);
  const [filter, setFilter] = useState<FeedFilter>(spot.filter ?? "all");
  const [logId, setLogId] = useState<string | null>(spot.logId?.startsWith("send:") ? null : spot.logId);
  const [seasonPick, setSeasonPick] = useState<number | null>(spot.season);
  const [compare, setCompare] = useState<number | null>(spot.compare);
  const [report, setReport] = useState(spot.report);
  const [openFolds, setOpenFolds] = useState<string[]>([]);
  const [sheet, setSheet] = useState<{ route: "foliar" | "soil"; id: string } | null>(null);
  const [sendUndo, setSendUndo] = useState<null | {
    id: string;
    label: string;
    route: "foliar" | "soil";
    rows: { fieldId: string; row: Spray | FertilizerEntry }[];
    movements: Movement[];
  }>(null);
  const sendUndoRef = useRef(sendUndo);
  sendUndoRef.current = sendUndo;
  const clearSendUndo = useCallback(() => setSendUndo(null), []);
  const undoSend = useCallback((id: string) => {
    const current = sendUndoRef.current;
    if (!current || current.id !== id) return;
    for (const item of current.rows) {
      const op: Op = current.route === "foliar"
        ? { id: crypto.randomUUID(), fieldId: item.fieldId, type: "spray.upsert", spray: item.row as Spray, baseVersion: doc.version, releaseDrop: true }
        : { id: crypto.randomUUID(), fieldId: item.fieldId, type: "fert.upsert", entry: item.row as FertilizerEntry, baseVersion: doc.version, releaseDrop: true };
      props.onCommit?.(op);
    }
    restoreSendStock(current.movements);
    setSendUndo(null);
  }, [doc.version, props.onCommit]);
  const [harvestId, setHarvestId] = useState<string | null>(null);
  const [water, setWater] = useState(false);
  const [desk, setDesk] = useState<"feed" | "reports">("feed");
  const pageRef = useRef<HTMLElement>(null);
  const filterBefore = useRef<FeedFilter>(spot.filter === "test" ? "all" : spot.filter ?? "all");
  const view = props.dataView ?? "list";
  const { ref: typeRef, more: typeMore } = useChipScroller(filter);
  const closeReport = () => {
    setReport(false);
    setOpen(false);
    setYearOpen(false);
    props.onDataView?.("list");
  };
  useBackLayer("pop", open, () => setOpen(false));
  useBackLayer("pop", yearOpen, () => setYearOpen(false));
  useBackLayer("page", view === "n" || desk !== "feed", () => {
    if (desk !== "feed") setDesk("feed");
    else closeReport();
  });
  const seenField = useRef(doc.id);
  useEffect(() => {
    const changed = seenField.current !== doc.id;
    seenField.current = doc.id;
    const next = readSpot(doc.id);
    setScope(next.scope);
    setLogId(next.logId?.startsWith("send:") ? null : next.logId);
    setSeasonPick(next.season);
    setCompare(next.compare);
    setReport(changed ? false : next.report);
    setFilter(next.filter ?? "all");
    setSheet(null);
    setHarvestId(null);
    setWater(false);
    setOpen(false);
    setYearOpen(false);
    setOpenFolds([]);
    if (changed) props.onDataView?.("list");
  }, [doc.id]);
  useEffect(() => {
    writeSpot(doc.id, { scope, logId, season: seasonPick, filter, compare, report });
  }, [doc.id, scope, logId, seasonPick, filter, compare, report]);
  useLayoutEffect(() => {
    const page = pageRef.current;
    const scroller = page?.closest(".tab-scroll");
    if (!(scroller instanceof HTMLElement)) return;
    scroller.scrollTop = readSpot(doc.id).scroll;
    const onScroll = () => writeSpot(doc.id, { scroll: scroller.scrollTop });
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      writeSpot(doc.id, { scroll: scroller.scrollTop });
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [doc.id]);

  const varietals = activeVarietals(doc);
  const varietal = scope === "field" ? null : varietals.find((item) => item.id === scope) ?? null;
  const scopeId = varietal?.id ?? "field";
  const labor = props.labor ?? doc.labor;
  const current = seasonOf(today, doc.lat);
  const [evidenceRev, setEvidenceRev] = useState(0);
  useEffect(() => listenEvidence(() => setEvidenceRev((value) => value + 1)), []);
  const evidence = useMemo(() => {
    const reports = reportsFor(doc.id, "field");
    const jars = [jarDraft(doc.id, "field"), ...activeVarietals(doc).map((item) => jarDraft(doc.id, item.id))].filter((item): item is JarDraft => !!item);
    return { reports, jars };
  }, [doc, evidenceRev]);
  const seasons = useMemo(() => {
    const found = new Set(seasonsWithRecords({ ...doc, labor }, current));
    for (const report of evidence.reports) {
      if (!report.date) continue;
      const year = labSeason(report, doc.lat);
      if (year != null && Number.isFinite(year)) found.add(year);
    }
    for (const jar of evidence.jars) {
      const date = (jar.savedAt || jar.started || "").slice(0, 10);
      if (date.length >= 10) found.add(seasonOf(date, doc.lat));
    }
    const rest = [...found];
    return dataSeasonYears(current, rest);
  }, [doc, labor, current, evidence]);
  const recorded = useMemo(() => {
    const found = new Set(seasonsWithRecords({ ...doc, labor }, current, false));
    for (const report of evidence.reports) {
      if (!report.date) continue;
      const year = labSeason(report, doc.lat);
      if (year != null && Number.isFinite(year)) found.add(year);
    }
    for (const jar of evidence.jars) {
      const date = (jar.savedAt || jar.started || "").slice(0, 10);
      if (date.length < 10) continue;
      const year = seasonOf(date, doc.lat);
      if (Number.isFinite(year)) found.add(year);
    }
    return [...found].sort((a, b) => b - a);
  }, [doc, labor, current, evidence]);
  const season = seasonPick != null && seasons.includes(seasonPick) ? seasonPick : current;
  const past = season < current;
  const canDeleteSend = !past && canWriteBook(!!props.editor, props.signedIn);
  const other = view === "compare" ? (compare != null && compare !== season ? compare : (props.compareYear != null && props.compareYear !== season ? props.compareYear : null)) : null;
  useEffect(() => {
    props.onPast?.(past, season);
  }, [past, season]);
  useEffect(() => {
    setReport(view === "n");
    if (view === "compare") {
      const year = props.compareYear;
      setCompare((current) => {
        if (typeof year === "number" && year !== season) return year;
        if (current != null && current !== season) return current;
        return recorded.find((item) => item !== season) ?? current;
      });
    } else setCompare(null);
    if (view === "tests") {
      setFilter((current) => {
        if (current !== "test") filterBefore.current = current;
        return "test";
      });
    } else if (view === "list") {
      setFilter((current) => {
        if (current !== "test") return current;
        const back = filterBefore.current;
        return back !== "test" ? back : "all";
      });
    }
    if (view !== "harvest") setHarvestId(null);
  }, [view, props.compareYear, season, recorded]);
  const year = String(season);
  const visible = props.fields.filter((field) => !field.deletedAt && (!field.archivedAt || field.id === doc.id));
  const allRows = useMemo(
    () => timelineRows(doc, scopeId, season, { labor, reports: evidence.reports, jars: evidence.jars, volumeUnit: settings.volumeUnit, stages: readStageLog() }),
    [doc, labor, scopeId, season, evidence, settings.volumeUnit],
  );
  const totals = useMemo(() => timelineTotals(allRows, settings.volumeUnit, { doc, scopeId, season }), [allRows, settings.volumeUnit, doc, scopeId, season]);
  const blocks = useMemo(() => groupTimeline(filterTimeline(allRows, filter), today), [allRows, filter, today]);
  const openLog = useMemo(() => openDetail(doc, scopeId, season, logId, allRows), [doc, scopeId, season, logId, allRows]);

  const pickScope = (id: string) => {
    writeDataScope(doc.id, id);
    setScope(id);
    setLogId(null);
  };
  const pickSeason = (next: number) => {
    setSeasonPick(next);
    setLogId(null);
    setYearOpen(false);
    if (next === compare) setCompare(null);
  };
  const pickCompare = (next: number) => {
    const on = compare === next ? null : next;
    setCompare(on);
    setLogId(null);
    setSheet(null);
    setHarvestId(null);
    setYearOpen(false);
    props.onDataView?.(on == null ? "list" : "compare", on ?? undefined);
  };
  const pickFilter = (next: FeedFilter) => {
    if (next === "test") {
      if (filter !== "test") filterBefore.current = filter;
      setFilter(next);
      setLogId(null);
      props.onDataView?.("tests");
      return;
    }
    if (filter === "test") filterBefore.current = next;
    setFilter(next);
    setLogId(null);
    if (view === "tests") props.onDataView?.("list");
    if (next === "harvest") {
      setHarvestId((id) => id ?? "");
      props.onDataView?.("harvest");
    }
  };
  const tap = (row: TimelineRow) => {
    const ref = row.ref;
    if (ref.kind === "stage" || (ref.kind === "test" && ref.source !== "log")) return;
    if (ref.kind === "send") {
      setHarvestId(null);
      setSheet({ route: ref.route, id: ref.id });
      return;
    }
    if (ref.kind === "test") {
      setLogId((currentId) => currentId === row.id ? null : row.id);
      return;
    }
    if (ref.kind === "labor") props.onOpenLaborEntry?.(ref.id);
    else if (ref.kind === "water") props.onOpenRun?.(ref.valveId);
    else if (ref.kind === "issue") props.onOpenIssue?.(ref.id);
    else if (ref.kind === "harvest") {
      setSheet(null);
      setHarvestId(ref.id);
      props.onDataView?.("harvest");
    }
  };
  const toggleFold = (id: string) => {
    setOpenFolds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };

  if (desk === "reports") {
    return (
      <section className="fx-page dt-page" aria-label="Reports" ref={pageRef}>
        <ReportsDesk
          doc={doc}
          fields={props.fields}
          labor={labor}
          scopeId={scopeId}
          season={season}
          seasons={seasons}
          today={today}
          editor={!!props.editor}
          onCommit={props.onCommit}
          onBack={() => setDesk("feed")}
          onActive={props.onActive}
          onScope={pickScope}
          onSeason={pickSeason}
          onSetupWater={() => props.onOpenValves?.()}
          onOpenWater={() => setWater(true)}
          onShowOnMap={props.onShowOnMap}
        />
        {water ? (
          <WaterTests
            doc={doc}
            season={season}
            today={today}
            writable={!!props.editor && !past}
            onClose={() => setWater(false)}
            onCommit={props.onCommit}
          />
        ) : null}
      </section>
    );
  }

  return (
    <section className="fx-page dt-page" aria-label="Data" ref={pageRef}>
      <header className="dt-top">
        <PageTitle>Data</PageTitle>
        <TipsButton tab="Data" tips={DATA_TIPS} />
        <button type="button" className="dt-export" aria-label="Export" onClick={() => props.onOpenExport?.(scopeId)}>
          <Upload size={18} />
        </button>
      </header>
      <div className="fx-body">
        <div className="dt-switch">
          <button type="button" className="dt-field" aria-expanded={open} aria-haspopup="listbox" onClick={() => { setYearOpen(false); setOpen((value) => !value); }}>
            <b>{fieldLabel(doc)}</b>
            <ChevronDown size={22} />
          </button>
          <button type="button" className="dt-year" aria-expanded={yearOpen} aria-haspopup="listbox" aria-label={other != null ? `Year ${year} versus ${other}` : `Year ${year}`} onClick={() => { setOpen(false); setYearOpen((value) => !value); }}>
            <span className="sc-this">{year}</span>
            {other != null ? <><span className="sc-vs-label">vs</span><span className="sc-other">{other}</span></> : null}
            <ChevronDown size={16} />
          </button>
        </div>
        {open ? (
          <div className="dt-menu" role="listbox" aria-label="Fields">
            {visible.map((field) => (
              <button key={field.id} type="button" role="option" aria-selected={field.id === doc.id} onClick={() => { props.onActive(field.id); setOpen(false); }}>
                {fieldLabel(field)}
              </button>
            ))}
          </div>
        ) : null}
        {yearOpen ? (
          <div className="dt-menu dt-years" role="listbox" aria-label="Seasons">
            {other != null ? (
              <button type="button" onClick={() => { props.onDataView?.("list"); setYearOpen(false); }}>Timeline</button>
            ) : null}
            {seasons.map((item) => (
              <div key={item} className="sc-pick">
                <button type="button" role="option" aria-selected={item === season} onClick={() => pickSeason(item)}>
                  {item}
                </button>
                {recorded.includes(item) && item !== season ? (
                  <button type="button" className="sc-vs" aria-pressed={other === item} aria-label={`Compare with ${item}`} onClick={() => pickCompare(item)}>vs</button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
        <VarietalChips doc={doc} mode="single" selected={scopeId} onSelect={pickScope} whole="start" />

        {view !== "n" ? (
          <SetupTiles
            doc={doc}
            onField={() => props.onInfoField()}
            onValves={() => props.onOpenValves?.()}
            onReports={() => setDesk("reports")}
            scopeId={scopeId}
            onSetup={(id) => props.onInfoVarietal(id)}
          />
        ) : null}
        {view === "n" ? (
          <NReportView doc={doc} scopeId={scopeId} season={season} editor={!!props.editor} onCommit={props.onCommit} onOpenWater={() => setWater(true)} onBack={closeReport} />
        ) : view === "compare" && other != null ? (
          <SeasonCompareView
            doc={doc}
            labor={labor}
            scopeId={scopeId}
            season={season}
            other={other}
            volumeUnit={settings.volumeUnit}
          />
        ) : (
          <>
        <div className="tl-totals">
          <p><b>{totals.sends}</b><span>sends</span></p>
          <p><b>{totals.hours}</b><span>labor</span></p>
          <p><b>{totals.gallons}</b><span>water</span></p>
          <p><b>{totals.tons}</b><span>harvest</span></p>
        </div>
        <div className={typeMore ? "tl-types-wrap is-more" : "tl-types-wrap"}>
          <div className="tl-types" role="group" aria-label="Record type" ref={typeRef}>
            {FEED_FILTERS.map((item) => (
              <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => pickFilter(item.id)}>{item.label}</button>
            ))}
          </div>
        </div>
        {filter === "labor" ? (
          <div className="tl-tools">
            {past ? null : <button type="button" className="dt-post" onClick={() => props.onPostLabor(varietal?.id)}>Post labor</button>}
            <button type="button" className="tl-book" onClick={() => props.onOpenLabor?.()}>Labor book</button>
          </div>
        ) : null}
        {filter === "test" ? (
          <>
            <div className="tl-tools">
              <button type="button" className="dt-plan-link" onClick={() => setWater(true)}>Water test</button>
            </div>
            <TestsHistory
              doc={doc}
              scopeId={scopeId}
              season={season}
              reports={evidence.reports}
              jars={evidence.jars}
              areaUnit={settings.areaUnit}
            />
          </>
        ) : filter === "issue" ? (
          <IssueFeed rows={filterTimeline(allRows, "issue")} onOpen={tap} />
        ) : (
          <div className="tl-feed">
            {blocks.map((block) => block.kind === "week" ? (
              <WeekBlock key={block.week.start} block={block} logId={logId} openLog={openLog} onOpen={tap} />
            ) : (
              <div key={block.fold.id} className="tl-fold-block">
                <button type="button" className="tl-fold" aria-expanded={openFolds.includes(block.fold.id)} onClick={() => toggleFold(block.fold.id)}>
                  <span>{block.fold.label}</span>
                  <ChevronDown size={14} className={openFolds.includes(block.fold.id) ? "is-up" : ""} />
                </button>
                {openFolds.includes(block.fold.id) ? block.fold.weeks.map((week) => (
                  <WeekBlock key={`${block.fold.id}:${week.start}`} block={{ kind: "week", week }} logId={logId} openLog={openLog} onOpen={tap} />
                )) : null}
              </div>
            ))}
          </div>
        )}
        {filter === "water" ? (
          <div className="tl-tools">
            {blocks.length === 0 ? <p className="tl-quiet">No water recorded this year.</p> : null}
            <button type="button" className="dt-plan-link" onClick={() => setWater(true)}>Water test</button>
            <button type="button" className="tl-valves" onClick={() => props.onOpenValves?.()}>Valves and varietals</button>
          </div>
        ) : null}
          </>
        )}
        {props.footer}
      </div>
      {sheet ? (
        <SendSheet
          doc={doc}
          fields={props.fields}
          route={sheet.route}
          eventKey={sheet.id}
          scopeId={scopeId}
          today={today}
          editor={!!props.editor && !past}
          canDelete={canDeleteSend}
          onClose={() => setSheet(null)}
          onCommit={props.onCommit}
          onDeleted={(payload) => {
            setSheet(null);
            setSendUndo({ id: sheet.id, ...payload });
          }}
        />
      ) : null}
      {view === "harvest" ? (
        <HarvestReadSheet
          doc={doc}
          scopeId={scopeId}
          season={season}
          focusId={harvestId || undefined}
          onClose={() => props.onDataView?.("list")}
          onOpenPlan={() => props.onOpenPlan?.(scopeId)}
        />
      ) : null}
      {water ? (
        <WaterTests
          doc={doc}
          season={season}
          today={today}
          writable={!!props.editor && !past}
          onClose={() => setWater(false)}
          onCommit={props.onCommit}
        />
      ) : null}
      {sendUndo ? (
        <FinishToast projectId={sendUndo.id} tone="bar" label={sendUndo.label} onUndo={undoSend} onExpire={clearSendUndo} />
      ) : null}
    </section>
  );
}

const FEED_FILTERS: { id: FeedFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "send", label: "Sends" },
  { id: "labor", label: "Labor" },
  { id: "test", label: "Tests" },
  { id: "water", label: "Water" },
  { id: "issue", label: "Issues" },
  { id: "harvest", label: "Harvest" },
];

const ROW_ICON = {
  send: Droplets,
  labor: Clock,
  test: FlaskConical,
  water: Waves,
  issue: CircleAlert,
  harvest: Grape,
  stage: Sprout,
} as const;

function openDetail(doc: FieldDoc, scopeId: string, season: number, logId: string | null, rows: TimelineRow[]): SendLog | null {
  if (!logId) return null;
  const row = rows.find((item) => item.id === logId);
  if (!row) return null;
  const varietalId = scopeId === "field" ? "" : scopeId;
  if (row.ref.kind === "send") {
    const ref = row.ref;
    return applicationLogs(doc, varietalId, ref.route, season).find((item) => item.id === ref.id) ?? null;
  }
  if (row.ref.kind === "test" && row.ref.source === "log") {
    const id = row.ref.id;
    const entry = doc.soils.find((item) => item.id === id);
    if (!entry || (entry.kind !== "soil" && entry.kind !== "petiole")) return null;
    return testLogs(doc, varietalId, entry.kind, season).find((item) => item.id === id) ?? null;
  }
  return null;
}

function canOpen(row: TimelineRow): boolean {
  if (row.ref.kind === "stage") return false;
  if (row.ref.kind === "test") return row.ref.source === "log";
  return true;
}

function WeekBlock(props: { block: Extract<TimelineBlock, { kind: "week" }>; logId: string | null; openLog: SendLog | null; onOpen: (row: TimelineRow) => void }) {
  const week = props.block.week;
  return (
    <section className="tl-week-block">
      <header className="tl-week">
        <span>{week.title}</span>
        {week.aside ? <span>{week.aside}</span> : null}
      </header>
      <ul className="tl-rows">
        {week.rows.map((row) => (
          <li key={row.id}>
            <FeedLine row={row} pressed={props.logId === row.id} onOpen={() => props.onOpen(row)} />
            {props.logId === row.id && props.openLog?.test ? <LogDetail log={props.openLog} /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function IssueFeed(props: { rows: TimelineRow[]; onOpen: (row: TimelineRow) => void }) {
  const groups = splitIssueFeed(props.rows);
  if (groups.open.length === 0 && groups.resolved.length === 0) return <div className="tl-feed"><p className="tl-quiet">No issues</p></div>;
  return (
    <div className="tl-feed">
      {groups.open.length ? (
        <section>
          <p className="tl-split">OPEN · {groups.open.length}</p>
          <ul className="tl-rows">
            {groups.open.map((row) => (
              <li key={row.id}><FeedLine row={row} pressed={false} onOpen={() => props.onOpen(row)} /></li>
            ))}
          </ul>
        </section>
      ) : null}
      {groups.resolved.length ? (
        <section>
          <p className="tl-split">RESOLVED · {groups.resolved.length}</p>
          <ul className="tl-rows">
            {groups.resolved.map((row) => (
              <li key={row.id}><FeedLine row={row} pressed={false} onOpen={() => props.onOpen(row)} /></li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function DesignationMark(props: { kind: "fertigation" | "broadcast" | "foliar" }) {
  const common = { width: 12, height: 12, viewBox: "0 0 12 12", fill: "none", stroke: "#a9b5aa", strokeWidth: 1.2, "aria-hidden": true as const };
  if (props.kind === "fertigation") {
    return <svg {...common}><path d="M6 1.4c1.8 2.2 2.8 3.6 2.8 5.1a2.8 2.8 0 1 1-5.6 0c0-1.5 1-2.9 2.8-5.1Z" /></svg>;
  }
  if (props.kind === "broadcast") {
    return <svg {...common}><circle cx="2.2" cy="6" r="1" fill="#a9b5aa" stroke="none" /><circle cx="6" cy="6" r="1" fill="#a9b5aa" stroke="none" /><circle cx="9.8" cy="6" r="1" fill="#a9b5aa" stroke="none" /></svg>;
  }
  return <svg {...common}><path d="M6.2 10.4C3.4 8.2 2.2 6 3.2 4.2 4.6 5 5.4 5.2 6.2 4.4 7 3.4 7.2 2.2 6.8 1.6c2.4.6 3.8 2.6 3.2 5.2-.4 1.6-1.6 2.8-3.8 3.6Z" /></svg>;
}

function FeedLine(props: { row: TimelineRow; pressed: boolean; onOpen: () => void }) {
  const row = props.row;
  const Icon = ROW_ICON[row.type];
  const body = (
    <>
      <i className={`tl-ico is-${row.type}`} aria-hidden="true"><Icon size={15} /></i>
      <span className="tl-main">
        <b className="tl-title">{row.title}</b>
        <span className="tl-sub">
          {row.mark ? <DesignationMark kind={row.mark} /> : null}
          <span className="tl-scope"><i style={{ background: row.scope.color }} />{row.scope.name}</span>
          {row.sub ? <em>{row.sub}</em> : null}
          {row.recovered ? <em className="tl-recovered">Recovered</em> : null}
        </span>
        {row.note ? <span className="tl-note">{row.note}</span> : null}
      </span>
      <span className={`tl-right${row.type === "stage" ? " is-stage" : ""}${row.type === "issue" ? " is-issue" : ""}`}>{row.right}</span>
    </>
  );
  const toggles = row.ref.kind === "send" || (row.ref.kind === "test" && row.ref.source === "log");
  const className = `tl-row${props.pressed && toggles ? " is-on" : ""}${row.resolved ? " is-resolved" : ""}`;
  if (!canOpen(row)) return <div className={className}>{body}</div>;
  return (
    <button type="button" className={className} aria-pressed={toggles ? props.pressed : undefined} onClick={props.onOpen}>
      {body}
    </button>
  );
}

function LogDetail(props: { log: SendLog }) {
  const log = props.log;
  return (
    <div className="dt-inline">
      <p>{formatDay(log.date)} · {log.kind}{log.stage ? ` · ${log.stage}` : ""}</p>
      {log.test ? (
        <>
          <p>Reading · <b>{log.test.value ?? "—"}</b> · {log.test.method || "—"}</p>
          <p>Cap · {log.note.replace(/^cap /, "") || "—"}</p>
        </>
      ) : (
        <>
          <p>Products</p>
          {log.products.map((product) => <p key={`${product.name}-${product.detail}`}><b>{product.name}</b>{product.detail ? ` · ${product.detail}` : ""}</p>)}
          <p>Where it was used</p>
          <p>{log.where || "—"}</p>
          <p>This log’s credit</p>
          {STOCK_NUTRIENTS.filter((key) => (log.nutrients[key] ?? 0) > 0).length === 0 ? <p>No stored nutrient credit.</p> : STOCK_NUTRIENTS.filter((key) => (log.nutrients[key] ?? 0) > 0).map((key) => (
            <p key={key}><ElementMark nutrient={key} /> {log.unit === "g" ? `${formatShownNumber(log.nutrients[key] ?? 0)} g` : `${formatLedgerAmount(log.nutrients[key] ?? 0)} ${log.unit}`}</p>
          ))}
          <p>Already inside Applied. Choosing this log does not add it again.</p>
        </>
      )}
    </div>
  );
}

function varietalName(doc: FieldDoc, id: string): string {
  if (!id) return "Whole field";
  return doc.varietals.find((item) => item.id === id)?.name || "Varietal";
}

function sumVector(nutrients: Partial<Record<Nutrient, number>>): number {
  return STOCK_NUTRIENTS.reduce((sum, key) => sum + (nutrients[key] ?? 0), 0);
}

function drawnLabel(n: number): string {
  if (!(n > 0)) return "";
  const rounded = Math.round(n * 1000) / 1000;
  if (rounded <= 0) return "";
  const text = rounded >= 10
    ? formatBudget(rounded)
    : String(rounded).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  return ` · ${text} drawn`;
}

function plainNote(note: string): string {
  if (/fvsend\s+[0-9.,\s]+/.test(note)) return "";
  return note.trim();
}

function foliarLogs(doc: FieldDoc, varietalId: string, season: number): SendLog[] {
  return applicationLogs(doc, varietalId, "foliar", season).concat(testLogs(doc, varietalId, "petiole", season));
}

function soilLogs(doc: FieldDoc, varietalId: string, season: number): SendLog[] {
  return applicationLogs(doc, varietalId, "soil", season).concat(testLogs(doc, varietalId, "soil", season));
}

function applicationLogs(doc: FieldDoc, varietalId: string, route: "foliar" | "soil", season: number): SendLog[] {
  const scopeId = varietalId || "field";
  const source = route === "foliar" ? doc.sprays : doc.fertilizers;
  const creditRows = source.map((row) => ({ ...row, route }));
  const groups = new Map<string, typeof creditRows>();
  for (const row of creditRows) {
    if (!row.date || sendSeason(row, doc.lat) !== season) continue;
    const credit = creditOf(doc, row, scopeId, creditRows);
    if (!(credit.factor > 0)) continue;
    const key = row.eventId || row.id;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const unit = route === "foliar" ? "g" as const : "lb" as const;
  const logs: SendLog[] = [];
  for (const [key, list] of groups) {
    const nutrients: Partial<Record<Nutrient, number>> = {};
    const highlightLb: Partial<Record<Nutrient, number>> = {};
    const products: { name: string; detail: string }[] = [];
    const notes: string[] = [];
    const marks: string[] = [];
    let containers = 0;
    for (const row of list) {
      const credit = creditOf(doc, row, scopeId, creditRows);
      const factor = credit.factor;
      const mark = shareLogNote(credit, scopeId);
      if (mark && !marks.includes(mark)) marks.push(mark);
      for (const nutrient of STOCK_NUTRIENTS) {
        const raw = scopedNutrient(row, scopeId, nutrient, factor);
        if (!(raw > 0)) continue;
        nutrients[nutrient] = (nutrients[nutrient] ?? 0) + raw;
        const pounds = route === "foliar" ? raw / GRAMS_PER_LB : raw;
        highlightLb[nutrient] = (highlightLb[nutrient] ?? 0) + pounds;
      }
      const storedQty = scopeId === "field" ? undefined : row.allocations?.find((item) => item.varietalId === scopeId)?.quantity;
      const shownQty = storedQty != null ? storedQty : (row.containers ?? 0) * factor;
      containers += shownQty;
      const name = ("bottleName" in row && row.bottleName) || row.product || (route === "foliar" ? "Spray" : "Fertilizer");
      const drawn = shownQty > 0 ? drawnLabel(shownQty).replace(/^ · /, "") : "";
      const note = plainNote(row.note);
      const rate = route === "soil" && "lbNPerAcre" in row && typeof row.lbNPerAcre === "number"
        ? `${row.lbNPerAcre} lb N/ac`
        : "";
      if (!products.some((item) => item.name === name)) {
        const qty = usedFace(row);
        const copies = list.filter((item) => (("bottleName" in item && item.bottleName) || item.product || "") === name);
        const sameTotal = copies.length > 1 && qty !== "—" && copies.every((item) => usedFace(item) === qty);
        products.push({
          name,
          detail: sameTotal ? qty : [drawn, rate, note].filter(Boolean).join(" · "),
        });
      }
      if (note && !notes.includes(note)) notes.push(note);
    }
    const names = [...new Set(products.map((item) => item.name))];
    const eventRows = creditRows.filter((row) => (row.eventId || row.id) === key);
    const went = wentToShares(doc, eventRows);
    const listed = !went.estimated && went.shares.length > 0
      ? went.shares.map((share) => {
          const shareStage = blockStampedStage(eventRows, share.varietalId);
          return `${share.name} ${acreFigure(share.acres)} ac${shareStage ? ` · ${shareStage}` : ""}`;
        }).join(", ")
      : "";
    const place = listed || notes.filter((note) => / ac · /.test(note)).join(" · ") || (scopeId === "field" ? "Whole field" : varietalName(doc, scopeId));
    const method = list.map((row) => ("method" in row ? String(row.method ?? "") : "")).find((item) => item) ?? "";
    const word = route === "foliar" ? "Foliar" : /fertig/i.test(method) ? "Fertigation" : /broadcast/i.test(method) ? "Broadcast" : "Soil";
    const stage = stampedSendStage(eventRows, scopeId);
    logs.push({
      id: key,
      date: list.map((row) => row.date).sort().at(-1) || "",
      title: names.join(" + ") || (route === "foliar" ? "Spray" : "Fertilizer"),
      kind: word,
      varietal: scopeId === "field" ? "Whole field" : varietalName(doc, scopeId),
      total: sumVector(nutrients),
      unit,
      note: notes.join(" · "),
      bottle: names.join(", "),
      containers,
      nutrients,
      products,
      where: [place, ...marks].filter(Boolean).join(" · "),
      highlightLb,
      ...(stage ? { stage } : {}),
    });
  }
  return logs.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.title.localeCompare(b.title)));
}

/** LOG-TRACE-2. Test logs (soil.upsert with testId): soil side in Soil logs, plant side in Foliar logs. */
function testLogs(doc: FieldDoc, varietalId: string, kind: "soil" | "petiole", season: number): SendLog[] {
  return doc.soils
    .filter((entry) => !!entry.testId && entry.kind === kind && (!varietalId || !entry.varietalId || entry.varietalId === varietalId) && seasonOf(entry.date, doc.lat) === season)
    .map((entry) => ({
      id: entry.id,
      date: entry.date,
      title: `Test: ${entry.test ?? ""} ${entry.element ?? ""}`.replace(/\s+/g, " ").trim(),
      kind: kind === "soil" ? "Soil" as const : "Petiole" as const,
      varietal: varietalName(doc, entry.varietalId),
      total: 0,
      unit: kind === "soil" ? "lb" as const : "g" as const,
      note: entry.note,
      bottle: "",
      containers: 0,
      nutrients: {},
      products: [],
      where: varietalName(doc, entry.varietalId),
      highlightLb: {},
      test: { value: entry.value ?? null, method: entry.method ?? "" },
    }));
}