import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Archive,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  Check,
  Cherry,
  ChevronDown,
  ClipboardList,
  CloudUpload,
  Droplets,
  Eraser,
  Eye,
  Expand,
  FileText,
  Flag,
  FolderDown,
  Footprints,
  Grape,
  History,
  House,
  Info,
  Layers,
  LayoutGrid,
  Lock,
  MoreHorizontal,
  Pencil,
  Package,
  Scan,
  Scissors,
  Settings,
  Shield,
  Shovel,
  SprayCan,
  Sprout,
  SquareDashed,
  SquarePlus,
  Triangle,
  Trash2,
  Undo2,
  Users,
  Wheat,
  Wrench,
  X,
} from "lucide-react";
import { GROK_PROVIDERS, getBearerToken, signIn, signOut } from "@/lib/auth/client";
import { isSignedIn } from "@/lib/auth/safe-server";
import { lastSignInProvider, signInFailed, stripSignInParams, SIGN_IN_ERROR_CALLBACK, SIGN_IN_FAIL_LINE } from "@/lib/auth/sign-in-return";
import { clearDeviceUser } from "@/lib/field/device-user";
import { switchLiveAccount, readActiveFarmId, LIVE_OWNER_KEY } from "@/lib/field/account-scope";
import { JOIN_MISSING_LINE, clearJoin, joinStep, readJoin, stashJoin } from "@/lib/field/join-link";
import { NameFarmSheet } from "./name-farm-sheet";
import { shouldOpenNameSheet, readSkipIds } from "@/lib/field/account-scope";
import { hasGateSessionMarker } from "@/lib/auth/gate-session-marker";
import { censusToCsv, fieldFromCsv, fieldFromJson } from "@/lib/field/csv";
import { withClimate } from "@/lib/field/climate";
import { activeFields, activeValves, activeVarietals, blankField, cellIds, expandField, FIELD_NAME_MAX, FIELD_SIZE_CAP, fieldLabel, fieldNameTaken, propertyLabel, renumberWarning, stateAt, valveName } from "@/lib/field/doc";
import { waitingChangeCount } from "@/lib/field/pre-gate-queue";
import { syncFace, syncPill, syncQueueCounts } from "@/lib/field/sync-face";
import { cellKey, countCells, displayAcres, formatFixed, inField, isFieldSpace, isPlanted, parseCellKey, selectionAcres, selectionCensus, statusShares, tallyField, vineCount } from "@/lib/field/math";
import "@/info-count.css";
import { summarizeOp } from "@/lib/field/ops";
import { compactMarkUndo, newestFieldMark, type MarkUndoSnap } from "@/lib/sync/local";
import { viewSeason } from "@/lib/field/phenology";
import { archiveFlagWalkOp, deleteFlagWalkOp, flagWalkTitle, isFlagWalkLog, normalizeNutrientTags, savedFlagReports } from "@/lib/field/flag-walk";
import { freshVarietal } from "@/lib/field/season";
import { rowsClash } from "@/lib/field/varietal-rows";
import { collapsePaintChunks } from "@/lib/field/paint-chunks";
import { fieldHistory } from "@/lib/field/server";
import { fromTransfer, toTransfer } from "@/lib/field/transfer";
import { firstWalkCell, nextWalkCell, prevWalkCell, type WalkDir } from "@/lib/field/walk";
import { postHint, postHintLabel } from "@/lib/field/posts";
import { CAT_COLORS, CELL_STATES, MAP_COLORS, type BookRole, type BookSettings, type CellState, type Edge, type FieldDoc, type MetaPatch, type Op, type ScoutLog, type WeatherPoint } from "@/lib/field/types";
import { acresToArea, areaSuffix, displayValveName, fieldZone, formatClock, formatDay, formatWhen, hourInZone, todayInZone } from "@/lib/field/units";
import { localDayOf } from "@/lib/field/local-day";
import { MapCanvas, type MapCanvasHandle, type MapTool, type MapView } from "./map-canvas";
import { FlagTagChips, FlagTagPicker } from "./flag-nutrient-tags";
import { BuildSheet } from "./build-sheet";
import { InfoSheet, type InfoScope } from "./info-sheet";
import { LabelPopover, type LabelAnchor } from "./label-popover";
import { WarnLine } from "./warn-sheet";
import { topFrost, topSoon, topWarning, useWarn } from "./use-warnings";
import { HoursForm as PostLaborSheet, NewIssueSheet, resolveIssue } from "./labor-sheet";
import {
  CountSheet,
  EdgesSheet,
  PendingSheet,
  PlaceFields,
  Sheet,
  Confirm,
  Hint,
  Wizard,
  type PlaceDraft,
} from "./panels";
import { fieldSummary, useBook } from "./use-book";
import { ApplyComposer } from "@/components/apply/ApplyComposer";
import { WaterSheet } from "./water-panel";
import { VineTray, type TrayPanel } from "./vine-tray";
import { ViewInfoCard } from "./info-card";
import { vineIssueLog } from "@/lib/field/vine-tray";
import { gddReport, resolveDays, toWaterDays } from "@/lib/field/weather";
import { useWeather } from "./use-weather";
import { WarnProvider } from "./use-warnings";
import { WarnSheet } from "./warn-sheet";
import { WeatherSheet } from "./weather-panel";
import { AddSheet, type AddKind, type QuickKind } from "./screens";
import { FocusHost, type FxRoute } from "./focus";
import type { SoilSpotHandlers } from "./soil-lab-import";
import { EditFieldScreen, ValveScreen } from "./book-pages";
import { VIEW_ONLY } from "@/lib/field/write-gate";
import { PlanScreen } from "./plan-screen";
import "../../plan-weather.css";
import "../../sneak-preview.css";
import "../../insight-lock.css";
import { readInsightUnlocked, writeInsightUnlocked } from "@/lib/insight/unlock";
import { nextInsightUnlocked, activeNavTab } from "@/lib/field/insight-persist-nav-qf49";
import { sendImportOps } from "@/lib/field/sends";
import { type Nutrient } from "@/lib/field/budget";
import { reopenedByOp, runStageMigration } from "@/lib/field/budget-stage";
import { ensureSoilRun } from "@/lib/field/soil-unit";
import { listenSoil, readBook, seedSample, type SoilTestId } from "@/lib/field/soil-status";
import { GRAPE_PACK } from "@/lib/field/crop-pack";
import { testLogEntries } from "@/lib/field/test-log";
import { enteredDensityToLbPerGal } from "@/lib/field/liquid-density";
import { type StockItem } from "@/components/stock/StockPage";
import { applyGate, sendClearance, type ApplyLine, type Shortfall } from "@/components/apply/ApplyPage";
import { convertMass, convertVolume, canConvert, formatAmount, type MassUnit, type VolumeUnit } from "@/lib/units";
import type { StockBottle } from "@/lib/field/stock";
import { normalizeReiBook, type ProductReiPhi } from "@/lib/field/rei-phi";
import { activeBottles, emptyDraft, readBottle } from "@/lib/field/stock";
import { applyMce } from "@/lib/field/caps";
import { queueApplyProduct } from "@/lib/field/apply-draft";
import { usualRoute } from "@/lib/field/stock-cover";
import { useBackLayer, installNav, followNav } from "./use-back";
import { normalizePlace, placeFromHash, type Place } from "@/lib/field/nav-hash";
import { NewFieldSheet } from "./new-field-sheet";
import { NoFieldCard } from "./no-field-card";
import { ensureFieldsVisible } from "@/lib/gate/pre-gate";
import { getAll } from "@/lib/offline/fieldCache";
import { greenhouseSiteIds, readGreenhouseRaw } from "@/types/greenhouse";
import { acceptConflict } from "@/lib/sync/client";
import { dropConflict, loadConflicts, saveConflict, type OutboxConflict } from "@/lib/sync/queue";
import { makeAudit } from "@/lib/db/audit";
import { FieldHeader } from "./FieldHeader";
import { BlockReiPhi } from "./BlockReiPhi";
import { SoilTrends } from "@/components/soil/SoilTrends";
import { SoilTests, type TestTile } from "@/components/soil/SoilTests";
import { testsForChart } from "@/lib/soil/tests";
import { SyncStatusSheet } from "@/components/sync/SyncStatusSheet";
import { FinishToast } from "@/components/home/FinishToast";
import { HomeAlerts } from "@/components/home/HomeAlerts";
import { ReportSheet as SeasonReport, buildReportData } from "@/components/reports/ReportSheet";
import { namedUndo, stripNamedUndo, withNamedUndo } from "@/lib/field/quiet-toast";
import { lotsForProduct } from "@/lib/stock/lots";
import { CABINET_PLACE_KEY, readPlacement } from "@/lib/stock/cabinets";
import { LEDGER_STORAGE_KEY, migrateOnHand, onHand, onHandByLot, readStoredLedger, recordAdjusted, type Lot, type Movement, type StorageLocation, type Supplier } from "@/lib/stock/ledger";
import { appendStoredLedger, appendStoredLots, bookFromRecords, BOTTLES_STORAGE_KEY, commitStoredBottles, commitStoredLedger, commitStoredLots, LOTS_STORAGE_KEY, mergeBooks, readStoredBottles, readStoredLots, recordsFromBook, sameStockBody, sweepIdenticalPayloadConflicts, type StockKind } from "@/lib/stock/merge";
import { syncStock } from "@/lib/stock/stock-sync";
import { adoptDocSends, projectSendsForDisplay, readSendLog, recoverSendsFromMovements, stampRecoveredClocks, SEND_LOG_KEY } from "@/lib/field/send-log";
import { syncSends } from "@/lib/field/send-sync";
import { readStageLog } from "@/lib/field/stage-log";
import { currentFieldSeason, flagWalkSeason } from "@/lib/field/field-season";
import { syncStages } from "@/lib/field/stage-sync";
import { sendBatches } from "@/lib/field/order-5a";
import { signedInStatus, viewerPhoneLine } from "@/lib/field/order-8";
import { resetToast } from "@/lib/field/reset-farm";
import { waitingTitle } from "@/lib/field/account-menu";
import { isUnreachable } from "@/lib/field/offline";
import { applyDevicePick, startDeviceSync } from "@/lib/field/device-sync-client";
import { FX7_SWEEP_FLAG, sweepFastForwardDeviceConflicts } from "@/lib/field/season-plan";
import { kick as kickTask, registerTask } from "@/lib/sync/scheduler";
import { runStageSync, type StageSyncState } from "@/lib/field/stage-pull";
import { noteDeviceWrite } from "@/lib/field/device-queue";
import { storageFullMessage, storageIsFull } from "@/lib/sync/storage-full";
import { sendOnce } from "@/lib/stock/send";
import { LaborBook } from "./labor-panel";
import { ExportSheet } from "./export-sheet";
import { SprayDiary } from "./spray-panel";
import { registerShellWorker } from "@/lib/field/cache-policy";
import { peekDevice } from "@/lib/sync/local";
import type { RejectedEdit } from "@/lib/sync/local";
import { HarvestSheet, LogSheet, PhenologySheet, RipenessSheet, SeasonMenu, SoilSheet, VarietalSheet } from "./season-panel";
import { ReportSheet } from "./report-panel";
import { ShortfallBlock } from "@/components/apply/ShortfallBlock";
import { seedSampleLots, repairSampleLotNumbers, type SampleProduct } from "@/lib/stock/seed-sample-lots";
import { MAP_MENU } from "./map-menu";
import { popMark as popMarkStack, pushMark, type MarkEntry } from "./mark-undo";
import { MarkUndo } from "./MarkUndo";
import { TabErrorBoundary } from "@/components/observability/TabErrorBoundary";
import { ConflictMerge } from "@/components/sync/ConflictMerge";
import type { StockItem as HomeStockItem } from "@/components/stock/StockHome";
import { StockCabinets } from "@/components/stock/StockCabinets";
import { ProductLotsSheet } from "@/components/stock/ProductLotsSheet";
import { ReceiveSheet, type NewReceiveProduct } from "@/components/stock/ReceiveSheet";
import { MovementLog } from "@/components/stock/MovementLog";
import { SendDeductionSheet, type Deduction } from "@/components/stock/SendDeductionSheet";

const MASS_UNITS = ["lb", "oz", "kg", "g"] as const;
const VOLUME_UNITS = ["gal", "L", "ml", "fl oz"] as const;

function isMassUnit(unit: string): unit is MassUnit {
  return (MASS_UNITS as readonly string[]).includes(unit);
}

function isVolumeUnit(unit: string): unit is VolumeUnit {
  return (VOLUME_UNITS as readonly string[]).includes(unit);
}

/** On-hand amount in the bottle's own unit. Quarts become gallons so the shared unit table can convert them. */
function stockItemsFromBottles(bottles: StockBottle[]): StockItem[] {
  return activeBottles(bottles).map((bottle) => {
    const raw = bottle.onHand * bottle.size;
    if (bottle.form === "dry") {
      return {
        id: bottle.id,
        name: bottle.name,
        kind: "mass" as const,
        amount: raw,
        unit: isMassUnit(bottle.unit) ? bottle.unit : "lb",
        productId: bottle.id,
      };
    }
    if (bottle.unit === "qt") {
      return { id: bottle.id, name: bottle.name, kind: "volume" as const, amount: raw * 0.25, unit: "gal" as const, productId: bottle.id };
    }
    return {
      id: bottle.id,
      name: bottle.name,
      kind: "volume" as const,
      amount: raw,
      unit: isVolumeUnit(bottle.unit) ? bottle.unit : "gal",
      productId: bottle.id,
    };
  });
}

function formatApplyBlock(problems: { shortfalls: { name: string; needed: number; onHand: number; short: number; unit: string }[]; rates: { name: string; reason: string }[] }): string {
  const rates = problems.rates.map((row) => `${row.name}: ${row.reason}`);
  const short = problems.shortfalls.map((row) => `${row.name}: need ${formatAmount(row.needed, row.unit)}, on hand ${formatAmount(row.onHand, row.unit)}, short ${formatAmount(row.short, row.unit)}`);
  return [...rates, ...short].join(" · ") || "Cannot send";
}

function sendLineFromOp(op: Op, bottles: StockBottle[]): ApplyLine | null {
  const src = op.type === "spray.upsert" ? op.spray : op.type === "fert.upsert" ? op.entry : null;
  if (!src) return null;
  const bottle = bottles.find((item) => item.id === src.bottleId);
  const containers = src.containers ?? 0;
  const name = bottle?.name || src.product || "Product";
  if (!bottle) {
    return { id: src.id, productId: src.bottleId || src.id, name, kind: "volume", amount: containers, unit: "" };
  }
  const raw = containers * bottle.size;
  if (!(containers > 0)) {
    return { id: src.id, productId: bottle.id, name, kind: bottle.form === "dry" ? "mass" : "volume", amount: containers, unit: bottle.form === "dry" ? "lb" : "gal" };
  }
  if (bottle.form === "dry") {
    return { id: src.id, productId: bottle.id, name, kind: "mass", amount: raw, unit: isMassUnit(bottle.unit) ? bottle.unit : "lb" };
  }
  if (bottle.unit === "qt") {
    return { id: src.id, productId: bottle.id, name, kind: "volume", amount: raw * 0.25, unit: "gal" };
  }
  return { id: src.id, productId: bottle.id, name, kind: "volume", amount: raw, unit: isVolumeUnit(bottle.unit) ? bottle.unit : "gal" };
}

const LEDGER_FLAG = "fieldview.stock.ledger.migrated.v1";
const LOTS_KEY = LOTS_STORAGE_KEY;
const SUPPLIERS_KEY = "fieldview.stock.suppliers.v1";
const LOCATIONS_KEY = "fieldview.stock.locations.v1";
const REI_KEY = "fieldview.stock.rei.v1";
const CLEAR_KEY = "fieldview.stock.clearance.v1";
const REORDER_KEY = "fieldview.stock.reorder.v1";

type Clearance = { reiUntil: string | null; phiUntil: string | null };
type ReiPhi = ProductReiPhi;

function readJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    noteDeviceWrite();
  } catch { /* private mode keeps the rows in memory */ }
}

function laterStamp(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

function readLedger(): Movement[] {
  return readStoredLedger();
}
const PAINTS: CellState[] = [...CELL_STATES];
const STATE_LABEL: Record<CellState, string> = {
  live: "Live",
  dead: "Dead",
  baby: "Young",
  stunted: "Weak",
  vacant: "Empty",
  black: "Not counted",
};

function stateName(state: string): string {
  return (CELL_STATES as readonly string[]).includes(state) ? STATE_LABEL[state as CellState] : "Empty";
}
type Tab = "home" | "field" | "stock" | "apply" | "soil" | "data";
const TABS: { id: Tab; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "field", label: "Field" },
  { id: "stock", label: "Stock" },
  { id: "apply", label: "Apply" },
  { id: "soil", label: "Plan" },
  { id: "data", label: "Data" },
];
type WalkPhase = "along" | "done";
type WalkStep = { kind: "paint" | "skip"; cell: { r: number; v: number }; dir: 1 | -1; phase: WalkPhase; state?: CellState; before?: CellState };
type BoxMode = "replace" | "add" | "cut" | "scatter";
type ExpandDraft = { kind: "rows" | "vines" | null; where: "top" | "bottom" | "start" | "end"; count: number; review: boolean };

function expandSpec(draft: ExpandDraft) {
  const n = Math.max(0, Math.floor(draft.count));
  if (draft.kind === "rows") return { top: draft.where === "top" ? n : 0, bottom: draft.where === "bottom" ? n : 0, start: 0, end: 0 };
  if (draft.kind === "vines") return { top: 0, bottom: 0, start: draft.where === "start" ? n : 0, end: draft.where === "end" ? n : 0 };
  return { top: 0, bottom: 0, start: 0, end: 0 };
}

function acreText(field: FieldDoc, settings: BookSettings) {
  const shown = displayAcres(field);
  return `${formatFixed(acresToArea(shown.acres, settings.areaUnit), 2)} ${areaSuffix(settings.areaUnit)}`;
}

function expandBandLabel(doc: FieldDoc, draft: ExpandDraft) {
  const n = Math.max(0, Math.floor(draft.count));
  if (!draft.kind || n < 1) return "";
  if (draft.kind === "rows") {
    if (draft.where === "top") return `R1–${n}`;
    return `R${doc.rows + 1}–${doc.rows + n}`;
  }
  if (draft.where === "start") return `V1–${n}`;
  return `V${doc.vinesPerRow + 1}–${doc.vinesPerRow + n}`;
}

function expandSpots(doc: FieldDoc, draft: ExpandDraft) {
  const n = Math.max(0, Math.floor(draft.count));
  if (!draft.kind || n < 1) return 0;
  return draft.kind === "rows" ? n * doc.vinesPerRow : n * doc.rows;
}

function expandWhere(draft: ExpandDraft) {
  if (draft.kind === "vines") return draft.where === "start" ? "at the start" : "at the end";
  return draft.where === "top" ? "at the top" : "at the bottom";
}

function expandNoun(draft: ExpandDraft) {
  const n = Math.max(0, Math.floor(draft.count));
  const one = n === 1;
  return draft.kind === "vines" ? (one ? "vine" : "vines") : (one ? "row" : "rows");
}

function expandAcres(before: FieldDoc, after: FieldDoc, settings: BookSettings) {
  const unit = areaSuffix(settings.areaUnit);
  const b = acresToArea(displayAcres(before).acres, settings.areaUnit);
  const a = acresToArea(displayAcres(after).acres, settings.areaUnit);
  const d = a - b;
  const sign = d < 0 ? "-" : "+";
  const delta = `${sign}${formatFixed(Math.abs(d), 2)} ${unit}`;
  return { delta, line: `${delta} (${formatFixed(b, 2)} → ${formatFixed(a, 2)})` };
}

function expandBandOf(doc: FieldDoc, draft: ExpandDraft) {
  if (!draft.kind || draft.count < 1) return null;
  if (draft.kind === "rows") {
    if (draft.where === "top") return { r0: 1 - draft.count, r1: 0, v0: 1, v1: doc.vinesPerRow };
    return { r0: doc.rows + 1, r1: doc.rows + draft.count, v0: 1, v1: doc.vinesPerRow };
  }
  if (draft.where === "start") return { r0: 1, r1: doc.rows, v0: 1 - draft.count, v1: 0 };
  return { r0: 1, r1: doc.rows, v0: doc.vinesPerRow + 1, v1: doc.vinesPerRow + draft.count };
}

function compactCount(n: number) {
  if (n >= 10000) {
    const k = Math.round(n / 100) / 10;
    return `${k}k`;
  }
  return n.toLocaleString("en-US");
}

function fieldMenuMeta(field: FieldDoc, settings: BookSettings) {
  const shown = displayAcres(field);
  const area = acresToArea(shown.acres, settings.areaUnit);
  const acres = area >= 10 ? formatFixed(area, 1) : formatFixed(area, 2);
  const vines = vineCount(tallyField(field));
  const est = shown.override ? "" : " est.";
  return `${acres}${est} ${areaSuffix(settings.areaUnit)} · ${vines.toLocaleString("en-US")} vines`;
}

function shortLabel(name: string, fallback: string) {
  const text = name.trim() || fallback;
  return text.length > 12 ? `${text.slice(0, 11)}…` : text;
}

function comma(n: number) {
  return n.toLocaleString("en-US");
}

function BoxKeyButton({
  pressed,
  marked,
  count,
  chips,
  onArm,
  onChips,
}: {
  pressed: boolean;
  marked: boolean;
  count?: number;
  chips: boolean;
  onArm: () => void;
  onChips: () => void;
}) {
  return (
    <span className="tool-slot">
      <button
        type="button"
        className={`tool-main is-box${marked && !pressed ? " has-box" : ""}`}
        aria-pressed={pressed}
        aria-expanded={chips}
        onClick={onArm}
      >
        <span className="tool-ico">
          <SquareDashed size={18} />
        </span>
        {MAP_MENU[0]}
      </button>
      {marked ? (
        <button
          type="button"
          className="box-mini"
          aria-pressed={chips}
          aria-label={chips ? "Hide cut and add" : "Cut and add"}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onChips();
          }}
        >
          <SquarePlus size={10} strokeWidth={2.5} aria-hidden="true" />
          <Scissors size={10} strokeWidth={2.5} aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}

function DockClose({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="dock-close" aria-label={label} onClick={onClick}>
      {children}
      <X className="dock-x" size={10} strokeWidth={3} aria-hidden="true" />
    </button>
  );
}

function ChipLine({ zig }: { zig?: boolean }) {
  return zig ? (
    <svg className="chip-line" viewBox="0 0 22 8" aria-hidden="true">
      <line x1="1" y1="4" x2="8" y2="4" stroke="currentColor" strokeWidth="3" strokeLinecap="butt" />
      <line x1="12" y1="4" x2="21" y2="4" stroke="currentColor" strokeWidth="3" strokeLinecap="butt" />
    </svg>
  ) : (
    <svg className="chip-line" viewBox="0 0 22 8" aria-hidden="true">
      <line x1="1" y1="4" x2="21" y2="4" stroke="currentColor" strokeWidth="3" />
    </svg>
  );
}

function rowCensus(doc: FieldDoc, row: number) {
  const edge = doc.edges[row - 1];
  const tally = { live: 0, dead: 0, baby: 0, stunted: 0, vacant: 0 };
  if (!edge) return tally;
  for (let v = 1; v <= doc.vinesPerRow; v += 1) {
    if (!inField(edge, v)) continue;
    const state = stateAt(doc, row, v);
    if (state === "live") tally.live += 1;
    else if (state === "dead") tally.dead += 1;
    else if (state === "baby") tally.baby += 1;
    else if (state === "stunted") tally.stunted += 1;
    else if (state !== "black") tally.vacant += 1;
  }
  return tally;
}

const recentPaint = { key: "", at: 0 };

function repeatMark(sig: string): boolean {
  const now = Date.now();
  if (recentPaint.key === sig && now - recentPaint.at < 800) return true;
  recentPaint.key = sig;
  recentPaint.at = now;
  return false;
}

function entityKeys(doc: FieldDoc, kind: "valve" | "varietal", id: string) {
  const ids = kind === "valve" ? doc.valveIds : doc.varietalIds;
  const keys: string[] = [];
  for (let i = 0; i < ids.length; i += 1) {
    if (ids[i] !== id) continue;
    keys.push(cellKey(Math.floor(i / doc.vinesPerRow) + 1, (i % doc.vinesPerRow) + 1));
  }
  return keys;
}

function readBoot(): { tab: Tab; data: Place["data"]; year: number | null } {
  if (typeof window === "undefined") return { tab: "home", data: "list", year: null };
  const place = normalizePlace(placeFromHash(window.location.hash) ?? { tab: "home", data: "list" });
  return {
    tab: place.tab === "plan" ? "soil" : place.tab,
    data: place.tab === "data" ? place.data : "list",
    year: place.tab === "data" && place.data === "compare" ? place.year ?? null : null,
  };
}

function stockConflictOpen(row: OutboxConflict): boolean {
  return row.collection.startsWith("stock-") && !sameStockBody(row.local.value, row.remote.value);
}

function countStockLook(): number {
  return loadConflicts().filter(stockConflictOpen).length;
}

function ViewReportRow(props: {
  name: string;
  line: string;
  tags?: readonly string[];
  current: boolean;
  editor: boolean;
  menuOpen: boolean;
  onOpen: () => void;
  onMenu: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; lock: "x" | "y" | null; base: number; last: number } | null>(null);
  const moved = useRef(false);
  const [shift, setShift] = useState(0);
  const [dragging, setDragging] = useState(false);
  if (!props.editor) {
    return (
      <button type="button" className={props.current ? "is-current" : undefined} aria-current={props.current ? "true" : undefined} onClick={props.onOpen}>
        <b>{props.name}{props.tags && props.tags.length > 0 ? <FlagTagChips tags={props.tags} /> : null}</b>
        <span>{props.line}</span>
      </button>
    );
  }
  function onDown(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button.hb-more, .hb-menu, .vr-acts")) return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, lock: null, base: shift, last: shift };
  }
  function onMove(event: ReactPointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.lock) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      current.lock = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (current.lock === "y") {
        drag.current = null;
        return;
      }
      track.current?.setPointerCapture(event.pointerId);
      setDragging(true);
    }
    if (current.lock !== "x") return;
    const width = track.current?.clientWidth ?? 320;
    const next = Math.max(-width, Math.min(0, current.base + dx));
    current.last = next;
    moved.current = true;
    setShift(next);
  }
  function onUp(event: ReactPointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (current.lock !== "x") return;
    const width = track.current?.clientWidth ?? 320;
    if (-current.last > width / 2) {
      setShift(0);
      props.onDelete();
      return;
    }
    setShift(-current.last > 40 ? -148 : 0);
  }
  return (
    <div
      className={props.menuOpen ? "hb-swipe is-menu" : "hb-swipe"}
      ref={track}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <div className="vr-acts" style={{ visibility: shift < 0 ? "visible" : "hidden" }}>
        <button type="button" onClick={(event) => { event.stopPropagation(); setShift(0); props.onArchive(); }}>
          <Archive size={14} aria-hidden="true" /> Archive
        </button>
        <button type="button" className="is-delete" onClick={(event) => { event.stopPropagation(); setShift(0); props.onDelete(); }}>
          <Trash2 size={14} aria-hidden="true" /> Delete
        </button>
      </div>
      <div className={dragging ? "vr-row is-drag" : "vr-row"} style={{ transform: `translateX(${shift}px)` }}>
        <button
          type="button"
          className={props.current ? "flag-open is-current" : "flag-open"}
          aria-current={props.current ? "true" : undefined}
          onClick={() => {
            if (moved.current) {
              moved.current = false;
              return;
            }
            props.onOpen();
          }}
        >
          <b>{props.name}{props.tags && props.tags.length > 0 ? <FlagTagChips tags={props.tags} /> : null}</b>
          <span>{props.line}</span>
        </button>
        <button
          type="button"
          className="hb-more"
          aria-label="Report options"
          aria-expanded={props.menuOpen}
          onClick={(event) => { event.stopPropagation(); props.onMenu(); }}
        >
          •••
        </button>
        {props.menuOpen ? (
          <div className="hb-menu" role="menu">
            <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); props.onArchive(); }}>
              <Archive size={16} aria-hidden="true" /> Archive
            </button>
            <button type="button" role="menuitem" className="is-discard" onClick={(event) => { event.stopPropagation(); props.onDelete(); }}>
              <Trash2 size={16} aria-hidden="true" /> Delete
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function FieldApp({ seed }: { seed: { settings: BookSettings; fields: FieldDoc[] } }) {
  const book = useBook(seed);
  const stockSyncRef = useRef(book);
  stockSyncRef.current = book;
  const doc = book.active;
  const mapRef = useRef<MapCanvasHandle>(null);
  /** qa-E: pan/zoom from just before Walk started; put back when Walk ends (End walk, Walk toggle, Clear, any exit). */
  const preWalk = useRef<{ view: MapView | null } | null>(null);
  const walkFramed = useRef(false);
  /** Flag walk opened from the vine tray keeps the current zoom and position. */
  const trayWalk = useRef(false);
  const boxHist = useRef<string[][]>([]);
  const [tool, setTool] = useState<MapTool>("vine");
  const [boot] = useState(() => readBoot());
  const [tab, setTab] = useState<Tab>(boot.tab);
  const farmPaid = book.farm ? book.farm.paid : null;
  const userId = book.user?.id;
  const insightLoading = book.isPending || !book.roleReady || farmPaid == null;
  const [insightUnlocked, setInsightUnlockedState] = useState(() =>
    nextInsightUnlocked({
      userId,
      paidFlag: farmPaid,
      loading: true,
      stored: readInsightUnlocked(userId),
    }),
  );
  const setInsightUnlocked = (next: boolean) => {
    writeInsightUnlocked(userId, next);
    setInsightUnlockedState(next);
  };
  useEffect(() => {
    // Paid-switch (fix 8) feeds the same value; does not replace the checkbox.
    if (farmPaid === true) {
      setInsightUnlocked(true);
      return;
    }
    const stored = readInsightUnlocked(userId);
    if (stored) {
      setInsightUnlockedState(true);
      return;
    }
    setInsightUnlockedState(
      nextInsightUnlocked({
        userId,
        paidFlag: farmPaid,
        loading: insightLoading,
        stored,
      }),
    );
  }, [userId, farmPaid, insightLoading]);
  const onUnlock = () => { writeInsightUnlocked(userId, true); setInsightUnlocked(true); };
  const [navFromField, setNavFromField] = useState(false);
  useBackLayer("pop", !!(book.removedFrom && book.farm && book.farm.id !== book.removedFrom.id), () => { if (book.farm) book.switchFarm(book.farm.id); });
  const [dataView, setDataView] = useState<Place["data"]>(boot.data);
  const [compareYear, setCompareYear] = useState<number | null>(boot.year);
  const [focusFieldId, setFocusFieldId] = useState<string | null>(null);
  const [mapOn, setMapOn] = useState(false);
  const [showValves, setShowValves] = useState(false);
  const [showVarietals, setShowVarietals] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const [cursor, setCursor] = useState<{ r: number; v: number } | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [weatherView, setWeatherView] = useState<"year" | "gauge" | "alerts">("year");
  const [exportScope, setExportScope] = useState("field");
  const [signInAsk, setSignInAsk] = useState(false);
  const [signInFailedLine, setSignInFailedLine] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !signInFailed(window.location.search)) return;
    setSignInFailedLine(true);
    const next = stripSignInParams(window.location.href);
    window.history.replaceState(window.history.state, "", next);
  }, []);
  const [seedDate, setSeedDate] = useState<string | null>(null);
  const [compose, setCompose] = useState<{ date: string; kind: AddKind } | null>(null);
  const [boxMode, setBoxMode] = useState<BoxMode>("replace");
  const [boxMenu, setBoxMenu] = useState(false);
  const [boxUndo, setBoxUndo] = useState(0);
  const [areaEdit, setAreaEdit] = useState<null | { kind: "valve" | "varietal"; id: string; name: string; baseline: string[] }>(null);
  const [areaHist, setAreaHist] = useState<string[][]>([]);
  const [holdRoute, setHoldRoute] = useState(false);
  const [boxCells, setBoxCells] = useState<string[]>([]);
  const [openRoute, setOpenRoute] = useState<FxRoute | null>(null);
  const [homeSoilRun, setHomeSoilRun] = useState<string | null>(null);
  const areaEditRef = useRef(areaEdit);
  areaEditRef.current = areaEdit;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const keepBoxRef = useRef(false);
  const priorSelection = useRef<string[]>([]);
  const overlayWas = useRef({ valves: false, varietals: false });
  const [snake, setSnakeState] = useState(true);
  const setSnake = (on: boolean) => {
    setSnakeState(on);
    try { window.localStorage.setItem("fv.walkSnake.v2", on ? "1" : "0"); } catch {}
  };
  const [walkDir, setWalkDir] = useState<WalkDir>(1);
  const [walkBox, setWalkBox] = useState<string[] | null>(null);
  const [previewEdges, setPreviewEdges] = useState<Edge[] | null>(null);
  const [notice, setNotice] = useState("");
  const [noticeUndo, setNoticeUndo] = useState(false);
  const resetUndoRef = useRef<{ ids: string[]; label: string } | null>(null);
  const [purgeId, setPurgeId] = useState<string | null>(null);
  const [vine, setVine] = useState<{ r: number; v: number } | null>(null);
  const [trayPanel, setTrayPanel] = useState<TrayPanel | null>(null);
  const liveFieldCount = book.fields.filter((field) => !field.deletedAt && !field.purgedAt).length;
  const [fieldsReady, setFieldsReady] = useState<"check" | "yes" | "no">(doc || liveFieldCount > 0 ? "yes" : "check");
  useEffect(() => {
    if (doc || liveFieldCount > 0) {
      setFieldsReady("yes");
      return;
    }
    let dead = false;
    setFieldsReady("check");
    void (async () => {
      try { await getAll("fields"); } catch { /* the cache opener creates the stores before the gate check */ }
      const yes = await ensureFieldsVisible().catch(() => false);
      if (!dead) setFieldsReady(yes ? "yes" : "no");
    })();
    return () => { dead = true; };
  }, [doc, liveFieldCount]);
  const [history, setHistory] = useState<{ op_id: string; actor_name: string; summary: string; created_at: string }[]>([]);
  const [groupKind, setGroupKind] = useState<"valve" | "varietal">("valve");
  const [groupName, setGroupName] = useState("");
  const [groupColor, setGroupColor] = useState<string>(CAT_COLORS[0]);
  const [armed, setArmed] = useState<CellState | null>(null);
  const [boxPick, setBoxPick] = useState<CellState | null>(null);
  const [bulkUndo, setBulkUndo] = useState<null | { kind: "mark" | "assign"; count: number }>(null);
  const [markHold, setMarkHold] = useState(false);
  const markStackRef = useRef<MarkEntry[]>([]);
  const [markStack, setMarkStack] = useState<MarkEntry[]>([]);
  const [signOutAsk, setSignOutAsk] = useState(false);
const [nameSheetOpen, setNameSheetOpen] = useState(false);
const nameSheetShown = useRef(false);
const nameSheetUid = useRef<string | null>(null);

useEffect(() => {
  if (nameSheetShown.current) return;
  if (!book.user || !book.farm || book.removed || book.removedFrom || !book.roleReady) return;
  const open = shouldOpenNameSheet({
    signedIn: true,
    roleFresh: book.roleReady,
    farm: book.farm,
    skipped: readSkipIds(book.user.id),
    otherSheetOpen: !!sheet || signOutAsk,
    route: location.pathname,
  });
  if (open) {
    nameSheetShown.current = true;
    nameSheetUid.current = book.user.id;
    setNameSheetOpen(true);
  }
}, [book.user, book.farm, book.removed, book.roleReady, sheet, signOutAsk, location.pathname]);

useEffect(() => {
  if (!nameSheetOpen) return;
  if (!book.farm?.needsName || !book.user || book.user.id !== nameSheetUid.current) {
    setNameSheetOpen(false);
  }
}, [nameSheetOpen, book.farm?.needsName, book.user]);
  const [popover, setPopover] = useState<null | "field" | "key" | "walkmenu" | "note" | "viewreports">(null);
  const [reportMenuId, setReportMenuId] = useState<string | null>(null);
  const [reportUndo, setReportUndo] = useState<null | { id: string; label: string; log: ScoutLog }>(null);
  const reportUndoRef = useRef(reportUndo);
  reportUndoRef.current = reportUndo;
  const deletedFlagRef = useRef<ScoutLog | null>(null);
  const clearReportUndo = useCallback(() => setReportUndo(null), []);
  const [fieldSetup, setFieldSetup] = useState(false);
  const [showCounts, setShowCounts] = useState(false);
  const [showMini, setShowMini] = useState(false);
  const [expand, setExpand] = useState<ExpandDraft | null>(null);
  const [expandText, setExpandText] = useState("1");
  const [expandNote, setExpandNote] = useState("");
  const [rowPhase, setRowPhase] = useState<WalkPhase>("along");
  const [walked, setWalked] = useState<string[]>([]);
  const [lastMark, setLastMark] = useState<{ r: number; v: number; state: CellState } | null>(null);
  const [walkNotes, setWalkNotes] = useState<Record<string, string>>({});
  const [noteDraft, setNoteDraft] = useState("");
  const [walkHist, setWalkHist] = useState<WalkStep[]>([]);
  const [walkMode, setWalkMode] = useState<"walk" | "flag">("walk");
  const [reportPick, setReportPick] = useState(false);
  const [flagKeys, setFlagKeys] = useState<string[]>([]);
  const [flagSaveOpen, setFlagSaveOpen] = useState(false);
  const [flagTitle, setFlagTitle] = useState("");
  const [flagNutrientTags, setFlagNutrientTags] = useState<string[]>([]);
  const [flagTagsOpen, setFlagTagsOpen] = useState(false);
  const [mapFlaggedKeys, setMapFlaggedKeys] = useState<string[]>([]);
  const [mapFlaggedTitle, setMapFlaggedTitle] = useState<string | null>(null);
  const [openReportId, setOpenReportId] = useState<string | null>(null);
  const openReportRef = useRef<string | null>(null);
  const flagKeysRef = useRef<string[]>([]);
  flagKeysRef.current = flagKeys;
  openReportRef.current = openReportId;
  const [waterValve, setWaterValve] = useState<string | null>(null);
  const [planScope, setPlanScope] = useState<string | null>(null);
  const [planLab, setPlanLab] = useState<{ kind: "soil" | "tissue"; scopeId: string; nonce: number } | null>(null);
  const [labelTap, setLabelTap] = useState<{ kind: "valve" | "varietal"; id: string; at: LabelAnchor } | null>(null);
  const [soilFocus, setSoilFocus] = useState<{ zoneId: string; nonce: number } | null>(null);
  const [applyFocus, setApplyFocus] = useState<{ nutrient: Nutrient; nonce: number } | null>(null);
  const [waterAsk, setWaterAsk] = useState(0);
  const [planValveId, setPlanValveId] = useState<string | null>(null);
  useEffect(() => {
    if (tab !== "soil") {
      setSoilFocus(null);
      setPlanValveId(null);
    }
    if (tab !== "apply") setApplyFocus(null);
  }, [tab]);
  const [dropVarietal, setDropVarietal] = useState<{ id: string; name: string } | null>(null);
  const [infoScope, setInfoScope] = useState<InfoScope | null>(null);
  const [viewInfo, setViewInfo] = useState(false);
  const [labelPost, setLabelPost] = useState<{ kind: "labor" | "issue"; varietalId: string; valveId: string; row?: number; vine?: number; label?: string; note?: string } | null>(null);
  const [labelShown, setLabelShown] = useState(false);
  const openLabel = (next: NonNullable<typeof labelPost>) => { setLabelPost(next); setLabelShown(true); };
  const [mapPick, setMapPick] = useState<((pin: { label: string; row?: number; vine?: number; varietalId?: string; valveId?: string; cells?: { r: number; v: number }[] }) => void) | null>(null);
  const [mapPin, setMapPin] = useState<{ label: string; row?: number; vine?: number; varietalId?: string; valveId?: string; cells?: { r: number; v: number }[] } | null>(null);
  const [spotPick, setSpotPick] = useState<SoilSpotHandlers | null>(null);
  const spotPickRef = useRef(spotPick);
  spotPickRef.current = spotPick;
  const spotOver = !!spotPick && tab !== "field";
  useEffect(() => {
    if (!spotOver) return;
    const saved = mapRef.current?.view() ?? null;
    const id = requestAnimationFrame(() => mapRef.current?.fit());
    return () => {
      cancelAnimationFrame(id);
      if (saved) mapRef.current?.restore(saved);
    };
  }, [spotOver]);
  const finishSpot = (kind: "done" | "clear" | "cancel") => {
    const cur = spotPickRef.current;
    setSpotPick(null);
    if (!cur) return;
    if (kind === "done" && cur.row && cur.vine) cur.onDone(cur.row, cur.vine);
    else if (kind === "clear") cur.onClear();
    else cur.onCancel();
  };
  const [waterRecord, setWaterRecord] = useState(false);
  const [waterFromVine, setWaterFromVine] = useState(false);
  const [logCells, setLogCells] = useState<{ r: number; v: number }[]>([]);
  const weather = useWeather(doc, { ...book.settings, timezone: fieldZone(doc, book.settings) });
  const [clock, setClock] = useState(() => new Date());
  const [gate, setGate] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    registerShellWorker();
    setGate(hasGateSessionMarker());
  }, []);

  useEffect(() => {
    if (!doc || !expand?.kind || expand.count < 1 || tab !== "field") return;
    const band = expandBandOf(doc, expand);
    if (!band) return;
    const rMin = Math.min(1, band.r0, band.r1);
    const rMax = Math.max(doc.rows, band.r0, band.r1);
    const vMin = Math.min(1, band.v0, band.v1);
    const vMax = Math.max(doc.vinesPerRow, band.v0, band.v1);
    mapRef.current?.frame(
      { r: (rMin + rMax) / 2, v: (vMin + vMax) / 2 },
      vMax - vMin + 3,
      rMax - rMin + 2,
    );
  }, [doc, expand, tab]);

  useEffect(() => {
    // The tray never moves the camera. No reveal, fit, or frame on open, panel change, or a tray flag walk.
    if (trayWalk.current) {
      if (tool !== "walk") {
        trayWalk.current = false;
        walkFramed.current = false;
      }
      return;
    }
    // TOOLBAR_CAMERA: Mark, Box, Walk, View, and Group keep the user's zoom and position.
    if (tool === "mark" || tool === "box" || tool === "walk" || tool === "view" || tool === "group") return;
    // TOOLBAR_CAMERA_END
    if (!cursor || tab !== "field") return;
    if (vine) return;
    walkFramed.current = false;
    mapRef.current?.reveal(cursor);
  }, [cursor, tab, tool, doc?.id, vine]);

  useEffect(() => {
    if (tool === "walk" || !preWalk.current) return;
    preWalk.current = null;
  }, [tool]);

  useEffect(() => {
    if (tool !== "edges") setPreviewEdges(null);
  }, [tool]);

  useEffect(() => {
    if (tool !== "box") setBoxMenu(false);
  }, [tool]);

  // G-5b: an invite link (?join=FARM_ID) waits on this device until the farm list is in.
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (!url.searchParams.has("join")) return;
      stashJoin(url.search, window.localStorage, Date.now());
      url.searchParams.delete("join");
      const query = url.searchParams.toString();
      window.history.replaceState(window.history.state, "", url.pathname + (query ? "?" + query : "") + url.hash);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const uid = book.user ? book.user.id : "";
    if (!uid || book.farms.length === 0) return;
    let owner = "";
    try {
      owner = window.localStorage.getItem(LIVE_OWNER_KEY) || "";
    } catch {
      owner = "";
    }
    if (owner !== uid) return;
    const pending = readJoin(window.localStorage, Date.now());
    if (!pending) return;
    clearJoin(window.localStorage);
    const step = joinStep(pending, book.farms, book.farm ? book.farm.id : "");
    if (step === "switch") book.switchFarm(pending);
    else if (step === "missing") setNotice(JOIN_MISSING_LINE);
  }, [book.user, book.farms, book.farm]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => {
      setNotice("");
      setNoticeUndo(false);
      resetUndoRef.current = null;
      deletedFlagRef.current = null;
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const orientation = screen.orientation as ScreenOrientation & { lock?: (type: string) => Promise<void> };
    if (!standalone || !orientation?.lock) return;
    void orientation.lock("portrait").catch(() => undefined);
  }, []);

  useEffect(() => {
    if (tab === "field" || spotPick) setMapOn(true);
  }, [tab, spotPick]);

  useEffect(() => {
    setShowMini(window.localStorage.getItem("fv.miniMap") === "1");
  }, []);

  useEffect(() => {
    try { setSnakeState(window.localStorage.getItem("fv.walkSnake.v2") !== "0"); } catch {}
  }, []);

  useEffect(() => {
    if (tab === "field" || !holdRoute) return;
    const timer = window.setTimeout(() => setHoldRoute(false), 0);
    return () => window.clearTimeout(timer);
  }, [tab, holdRoute]);

  useEffect(() => {
    setSelection([]);
    setAreaEdit(null);
    setPreviewEdges(null);
    setCursor(doc ? { r: 1, v: 1 } : null);
  }, [doc?.id]);

  const askedNew = useRef(false);
  const ghRedirected = useRef(false);
  useEffect(() => {
    if (!book.hydrated || !book.editor) return;
    if (book.realFields.length > 0) {
      if (askedNew.current) setSheet((current) => (current === "newfield" ? null : current));
      return;
    }
    if (askedNew.current) return;
    askedNew.current = true;
    setSheet("newfield");
  }, [book.hydrated, book.editor, book.realFields.length]);
  useEffect(() => {
    if (!book.hydrated || ghRedirected.current || !book.activeId) return;
    if (!greenhouseSiteIds(readGreenhouseRaw()).includes(book.activeId)) return;
    ghRedirected.current = true;
    const first = book.realFields[0];
    if (first && first.id !== book.activeId) book.selectField(first.id);
    else if (!first) setSheet("newfield");
  }, [book.hydrated, book.activeId, book.realFields, book.selectField]);
  useEffect(() => {
    if (book.needsSignIn) setSignInAsk(true);
  }, [book.needsSignIn]);
  const [storageFull, setStorageFull] = useState(false);
  useEffect(() => {
    const syncFlag = () => setStorageFull(storageIsFull());
    syncFlag();
    window.addEventListener("fv-storage-full", syncFlag);
    return () => window.removeEventListener("fv-storage-full", syncFlag);
  }, []);
  useEffect(() => {
    if (book.foreignNote > 0) setNotice("Updated from other device");
  }, [book.foreignNote]);
  useEffect(() => {
    if (tab !== "field" || areaEditRef.current) return;
    if (keepBoxRef.current) {
      keepBoxRef.current = false;
      return;
    }
    setSelection([]);
    setBoxPick(null);
    setBoxMenu(false);
    setMarkHold(false);
    setBulkUndo(null);
  }, [tab]);
  useEffect(() => {
    if (!doc) return;
    if (markStackRef.current.length > 0) return;
    const snaps = (book.markUndo ?? []).filter((snap) => snap.fieldId === doc.id);
    if (snaps.length === 0) return;
    const seeded = snaps.map(() => ({ keys: [] as string[], before: [] as string[] }));
    markStackRef.current = seeded;
    setMarkStack(seeded);
    setMarkHold(true);
  }, [doc?.id, book.markUndo]);

  const fail = (result: { ok: boolean; reason?: string }) => {
    if (!result.ok && result.reason !== "Sign in to save") setNotice(result.reason ?? "Not saved");
  };
  const applyLocal = book.applyLocal;
  const [reopen, setReopen] = useState<{ op: Op; names: string[] } | null>(null);
  const commit = (op: Op, confirmed = false, mark?: { push?: MarkUndoSnap; dropId?: string; dropRejectedId?: string }) => {
    // Gauge note 1: setting a stage back or deleting or editing a bloom, set or veraison log reopens windows. Ask first.
    const names = !confirmed && doc ? reopenedByOp(doc, op, todayInZone(fieldZone(doc, book.settings))) : [];
    if (names.length) {
      setReopen({ op, names });
      return { ok: false, reason: "" };
    }
    const quiet = op.type === "project.delete" && op.quiet === true;
    const skipRemoved = namedUndo(op);
    const stored = stripNamedUndo({ ...op });
    if (quiet && stored.type === "project.delete") delete stored.quiet;
    if (stored.type === "scout.delete" && doc) {
      const log = doc.scouts.find((item) => item.id === stored.logId);
      if (log && isFlagWalkLog(log)) {
        deletedFlagRef.current = {
          ...log,
          cells: log.cells.map((cell) => ({ r: cell.r, v: cell.v })),
          photos: [...log.photos],
        };
      }
    }
    const result = applyLocal(stored, mark);
    if (!result.ok) {
      if (result.reason) setNotice(result.reason);
      return result;
    }
    if (!quiet && !skipRemoved && (op.type.endsWith("delete") || op.type === "entity.delete" || op.type === "field.delete")) {
      setNoticeUndo(true);
      setNotice(op.type === "field.delete" ? "Moved to trash" : "Removed");
    }
    if (stored.type === "scout.delete" && openReportRef.current && stored.logId === openReportRef.current) hideReportMarks();
    return result;
  };
  const importKey = doc ? `${doc.id}:${doc.sprays.some((item) => /fvsend/.test(item.note) && !item.nutrients) ? "note" : "clean"}:${doc.version}` : "";
  useEffect(() => {
    if (!book.hydrated || !doc) return;
    const ops = sendImportOps(doc);
    if (ops.length === 0) return;
    for (const op of ops) commit(op);
    window.dispatchEvent(new Event("fv-soil"));
  }, [importKey, book.hydrated]);
  useEffect(() => {
    // ONE_RAIL P8: copy the old per-field stage onto unset varietals once, then drop it.
    if (!book.hydrated || !doc) return;
    runStageMigration(doc, commit, todayInZone(fieldZone(doc, book.settings)), new Date().toISOString());
  }, [doc?.id, book.hydrated]);

  const resizeBoxStart = () => {
    boxHist.current = [...boxHist.current.slice(-40), selectionRef.current];
    setBoxUndo(boxHist.current.length);
  };

  const resizeBox = (keys: string[]) => {
    if (keys.length === 0) return;
    setSelection(keys);
  };

  const onMapSelect = (keys: string[]) => {
    if (areaEditRef.current) {
      const prev = selectionRef.current;
      setAreaHist((list) => [...list.slice(-40), prev]);
    } else {
      boxHist.current = [...boxHist.current.slice(-40), selectionRef.current];
      setBoxUndo(boxHist.current.length);
    }
    setSelection(keys);
  };

  const beginArea = (kind: "valve" | "varietal", id: string) => {
    if (!doc) return;
    const keys = id ? entityKeys(doc, kind, id) : boxCells;
    const list = kind === "valve" ? doc.valves : doc.varietals;
    const found = list.find((item) => item.id === id);
    overlayWas.current = { valves: showValves, varietals: showVarietals };
    priorSelection.current = selectionRef.current;
    setAreaEdit({ kind, id, name: found?.name || "New", baseline: keys });
    setAreaHist([]);
    setSelection(keys);
    setShowValves(kind === "valve");
    setShowVarietals(kind === "varietal");
    setBoxMode("replace");
    setTool("box");
    setPopover(null);
    setHoldRoute(true);
    setTab("field");
  };

  const finishArea = () => {
    setSelection(priorSelection.current);
    setAreaEdit(null);
    setAreaHist([]);
    setTool("vine");
    setShowValves(overlayWas.current.valves);
    setShowVarietals(overlayWas.current.varietals);
    setHoldRoute(true);
    setTab("data");
  };

  const discardArea = () => {
    const edit = areaEditRef.current;
    if (edit && !edit.id) setBoxCells(edit.baseline);
    finishArea();
  };

  const saveArea = () => {
    const edit = areaEditRef.current;
    if (!doc || !edit) return;
    const chosen = selectionRef.current;
    if (!edit.id) {
      setBoxCells(chosen);
      finishArea();
      return;
    }
    const next = new Set(chosen);
    const base = new Set(edit.baseline);
    const removed = edit.baseline.filter((key) => !next.has(key));
    const added = chosen.filter((key) => !base.has(key));
    const cellsOf = (keys: string[]) => keys.flatMap((key) => {
      const cell = parseCellKey(key);
      if (!cell) return [];
      const index = (cell.r - 1) * doc.vinesPerRow + (cell.v - 1);
      const ids = edit.kind === "valve" ? doc.valveIds : doc.varietalIds;
      return [{ r: cell.r, v: cell.v, before: ids[index] ?? "" }];
    });
    if (edit.kind === "varietal" && added.length) {
      const rows = [...new Set(cellsOf(added).map((cell) => cell.r))];
      const clash = rowsClash(doc, rows, edit.id);
      if (clash) {
        setNotice(clash);
        return;
      }
    }
    if (removed.length) {
      const result = commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "assign", kind: edit.kind, targetId: "", baseVersion: doc.version, cells: cellsOf(removed) });
      if (!result.ok) return;
    }
    if (added.length) {
      const result = commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "assign", kind: edit.kind, targetId: edit.id, baseVersion: doc.version, cells: cellsOf(added) });
      if (!result.ok) return;
    }
    finishArea();
  };

  const openNewFromBox = (kind: "valve" | "varietal") => {
    if (selectionRef.current.length === 0) {
      setNotice("Select vines first.");
      return;
    }
    setBoxCells(selectionRef.current);
    setOpenRoute(kind === "valve" ? { name: "newvalve" } : { name: "newvar" });
    setTool("vine");
    setPopover(null);
    setHoldRoute(true);
    setTab("data");
  };

  const openCreate = (kind: "valve" | "varietal") => {
    setBoxCells([]);
    setOpenRoute(kind === "valve" ? { name: "newvalve", back: "hub" } : { name: "newvar", back: "hub" });
    setHoldRoute(true);
    setTab("data");
  };

  const openFirstVarietal = () => {
    setBoxCells(selectionRef.current);
    setOpenRoute({ name: "newvar" });
    setPopover(null);
    setHoldRoute(true);
    setTab("data");
  };

  const showReportOnMap = (id: string | null, title: string, keys: string[], fromWalk = false) => {
    setMapOn(true);
    setMapFlaggedKeys(keys);
    setMapFlaggedTitle(title);
    setOpenReportId(id);
    openReportRef.current = id;
    setFlagKeys(keys);
    flagKeysRef.current = keys;
    setFlagTitle(title);
    const log = doc && id ? doc.scouts.find((item) => item.id === id) : undefined;
    const existingTags = normalizeNutrientTags(log?.nutrientTags);
    setFlagNutrientTags(existingTags ?? []);
    setFlagTagsOpen(Boolean(existingTags));
    setShowCounts(false);
    setReportPick(false);
    setFlagSaveOpen(false);
    setPopover(null);
    setSheet(null);
    setTab("field");
    setBoxMenu(false);
    keepBoxRef.current = false;
    setSelection([]);
    setWalkBox(null);
    if (fromWalk) {
      setWalkMode("flag");
      return;
    }
    setVine(null);
    setTrayPanel(null);
    setCursor(null);
    setTool((current) => (current === "box" ? "vine" : current));
  };

  const openSavedReport = (id: string, fromWalk = false) => {
    if (!doc) return;
    const log = doc.scouts.find((item) => item.id === id);
    if (!log || !isFlagWalkLog(log)) return;
    showReportOnMap(log.id, flagWalkTitle(log.note), log.cells.map((cell) => cellKey(cell.r, cell.v)), fromWalk);
  };

  const showKeysOnMap = (keys: string[], opts?: { showValves?: boolean; showVarietals?: boolean; flagTitle?: string; flagId?: string }) => {
    if (!doc || keys.length === 0) return;
    setMapOn(true);
    if (opts?.showValves != null) setShowValves(opts.showValves);
    if (opts?.showVarietals != null) setShowVarietals(opts.showVarietals);
    setPopover(null);
    setSheet(null);
    setTab("field");
    if (opts?.flagTitle) {
      showReportOnMap(opts.flagId ?? null, opts.flagTitle, keys, false);
      setShowCounts(false);
      setSelection([]);
      return;
    } else {
    setMapFlaggedKeys([]);
    setMapFlaggedTitle(null);
    setOpenReportId(null);
    openReportRef.current = null;
    setShowCounts(true);
    setTool("box");
    setBoxMenu(false);
    keepBoxRef.current = true;
    setSelection(keys);
    window.setTimeout(() => {
      if (!opts?.flagTitle) setSelection(keys);
      const cells = keys.flatMap((k) => {
        const c = parseCellKey(k);
        return c ? [c] : [];
      });
      if (cells.length === 1) {
        setCursor(cells[0]);
        mapRef.current?.frame(cells[0], 12, 10);
      } else if (cells.length > 1) {
        let rMin = Infinity;
        let rMax = -Infinity;
        let vMin = Infinity;
        let vMax = -Infinity;
        for (const c of cells) {
          if (c.r < rMin) rMin = c.r;
          if (c.r > rMax) rMax = c.r;
          if (c.v < vMin) vMin = c.v;
          if (c.v > vMax) vMax = c.v;
        }
        mapRef.current?.frame(
          { r: (rMin + rMax) / 2, v: (vMin + vMax) / 2 },
          Math.max(12, vMax - vMin + 6),
          Math.max(10, rMax - rMin + 6),
        );
      }
    }, 30);
    }
  };

  const openIssueFromBox = () => {
    if (selectionRef.current.length === 0) {
      setNotice("Select vines first.");
      return;
    }
    setBoxCells(selectionRef.current);
    setOpenRoute({ name: "issue" });
    setTool("vine");
    setPopover(null);
    setHoldRoute(true);
    setTab("data");
  };

  const openQuick = (kind: QuickKind, date: string) => {
    if (kind === "log") {
      setSeedDate(date);
      setLogCells([]);
      setSheet("logs");
      return;
    }
    if (kind === "ripeness") {
      setSeedDate(date);
      setSheet("ripeness");
      return;
    }
    setCompose({ date, kind });
  };

  const rejectedSource = (item: RejectedEdit): string => {
    const op = item.op;
    if (!op) return "Unknown field";
    const known = book.fields.find((f) => f.id === op.fieldId);
    let line = `${known ? known.name : "Unknown field"} · ${op.fieldId.slice(0, 8)}`;
    if (op.type === "paint" && op.cells.length) {
      let lo = op.cells[0].r, hi = op.cells[0].r;
      for (const c of op.cells) { if (c.r < lo) lo = c.r; if (c.r > hi) hi = c.r; }
      const rows = lo === hi ? `Row ${lo}` : `Rows ${lo}–${hi}`;
      line += ` · ${rows} · ${op.cells.length} ${op.cells.length === 1 ? "vine" : "vines"}`;
    }
    return line;
  };

  const applyRejectedHere = (item: RejectedEdit): string | null => {
    const src = item.op;
    if (!doc || doc.deletedAt) return "Open a field first.";
    if (!src || src.type !== "paint") return "Only painted vines can be applied.";
    if (src.cells.length === 0) return "Nothing to paint.";
    const states = new Set<string>(CELL_STATES);
    for (const c of src.cells) {
      const state = c.state ?? src.state ?? "";
      const fits = Number.isInteger(c.r) && Number.isInteger(c.v)
        && c.r >= 1 && c.v >= 1 && c.r <= doc.rows && c.v <= doc.vinesPerRow
        && states.has(state);
      if (!fits) {
        const msg = `This change doesn't fit ${doc.name} (row ${c.r} vine ${c.v}).`;
        setNotice(msg);
        return msg;
      }
    }
    const cells = src.cells.map((c) => {
      const state = (c.state ?? src.state) as CellState;
      const plantedRaw = c.plantedOn ?? src.plantedOn ?? "";
      const plantedOn = /^\d{4}-\d{2}-\d{2}$/.test(plantedRaw)
        ? plantedRaw
        : state === "baby"
          ? today.slice(0, 10)
          : "";
      return {
        r: c.r,
        v: c.v,
        state,
        before: stateAt(doc, c.r, c.v),
        ...(plantedOn ? { plantedOn } : {}),
        ...(c.keepPlanted ? { keepPlanted: true as const } : {}),
      };
    });
    const clientId = crypto.randomUUID();
    const op: Op = {
      id: clientId,
      clientId,
      fieldId: doc.id,
      type: "paint",
      baseVersion: doc.version,
      season: currentFieldSeason(doc, readStageLog(), today),
      cells,
      proofKind: cells.length > 1 ? "box_mark" : "mark",
    };
    const result = commit(op, false, {
      push: compactMarkUndo({
        id: op.id,
        fieldId: doc.id,
        count: cells.length,
        cells: cells.map((c) => ({ r: c.r, v: c.v, state: c.before })),
      }),
      dropRejectedId: item.id,
    });
    if (!result.ok) return result.reason ?? "That change did not apply.";
    setNotice(`Applied ${cells.length} ${cells.length === 1 ? "vine" : "vines"} to ${doc.name}`);
    return null;
  };

  const paintKeys = (keys: string[], state: CellState) => {
    if (!doc || keys.length === 0) {
      setNotice("Select vines first.");
      return false;
    }
    const cells = keys.flatMap((key) => {
      const cell = parseCellKey(key);
      if (!cell) return [];
      return [{
        r: cell.r,
        v: cell.v,
        state,
        before: stateAt(doc, cell.r, cell.v),
        ...(state === "baby" ? { plantedOn: today.slice(0, 10) } : {}),
      }];
    });
    if (cells.length === 0) {
      setNotice("Select vines first.");
      return false;
    }
    const sig = `${doc.id}|${state}|${keys.slice().sort().join(",")}`;
    if (repeatMark(sig)) return false;
    const clientId = crypto.randomUUID();
    const op: Op = {
      id: clientId,
      clientId,
      fieldId: doc.id,
      type: "paint",
      baseVersion: doc.version,
      season: currentFieldSeason(doc, readStageLog(), today),
      cells,
      proofKind: keys.length > 1 ? "box_mark" : "mark",
    };
    const result = commit(op, false, {
      push: compactMarkUndo({
        id: op.id,
        fieldId: doc.id,
        count: cells.length,
        cells: cells.map((cell) => ({ r: cell.r, v: cell.v, state: cell.before })),
      }),
    });
    if (!result.ok) return false;
    const nextStack = pushMark(markStackRef.current, keys, cells.map((cell) => cell.before));
    markStackRef.current = nextStack;
    setMarkStack(nextStack);
    return true;
  };

  const canMark = book.editor || (!book.user && !book.isPending);
  const onTap = (cell: { r: number; v: number }) => {
    if (!doc) return;
    if (spotPickRef.current) {
      setSpotPick((cur) => cur ? { ...cur, row: cell.r, vine: cell.v } : cur);
      setCursor(cell);
      return;
    }
    if (mapPick) {
      const ids = cellIds(doc, cell.r, cell.v);
      setCursor(cell);
      setMapPin({
        label: `Row ${cell.r} · Vine ${cell.v}`,
        row: cell.r,
        vine: cell.v,
        varietalId: ids.varietalId,
        valveId: ids.valveId,
        cells: [{ r: cell.r, v: cell.v }],
      });
      return;
    }
    if (openReportRef.current && tool !== "walk" && tool !== "mark" && tool !== "group" && tool !== "edges" && !areaEdit && !(tool === "box" && selection.length > 0)) {
      const k = cellKey(cell.r, cell.v);
      const prev = flagKeysRef.current;
      const next = prev.includes(k) ? prev.filter((item) => item !== k) : [...prev, k];
      applyReportFlags(next);
      return;
    }
    setCursor(cell);
    if (tool === "mark" && canMark) {
      if (selection.length > 0) return;
      if (!armed) { setNotice("Pick a mark first."); return; }
      paintKeys([cellKey(cell.r, cell.v)], armed);
      return;
    }
    if (tool === "walk") {
      setCursor(cell);
      setRowPhase("along");
      if (walkMode === "flag" && !flagSaveOpen) {
        const k = cellKey(cell.r, cell.v);
        const prev = flagKeysRef.current;
        const next = prev.includes(k) ? prev.filter((item) => item !== k) : [...prev, k];
        applyReportFlags(next);
      }
      return;
    }
    if (tool === "group" || tool === "edges" || areaEdit) return;
    if (tool === "box" && selection.length > 0) return;
    setVine(cell);
  };

  const advanceWalk = (cell: { r: number; v: number }) => {
    if (!doc) return;
    const next = nextWalkCell(doc, cell, walkDir, snake, walkBox);
    if (!next) {
      setRowPhase("done");
      return;
    }
    setWalkDir(next.dir);
    setCursor({ r: next.r, v: next.v });
    setRowPhase("along");
  };

  const recordWalk = (state: CellState) => {
    if (!doc || !cursor || !canMark || rowPhase === "done") return;
    const cell = cursor;
    const before = stateAt(doc, cell.r, cell.v);
    if (!paintKeys([cellKey(cell.r, cell.v)], state)) return;
    setLastMark({ r: cell.r, v: cell.v, state });
    setWalked((list) => [...list, cellKey(cell.r, cell.v)]);
    setWalkHist((list) => [...list, { kind: "paint", cell, dir: walkDir, phase: rowPhase, state, before }]);
    advanceWalk(cell);
  };

  const mapKeys = useRef({
    tab, sheet, doc, cursor, tool, canMark, armed, boxPick, rowPhase,
  });
  mapKeys.current = { tab, sheet, doc, cursor, tool, canMark, armed, boxPick, rowPhase };
  const focusRef = useRef(cursor);
  focusRef.current = cursor;
  const paintKeysRef = useRef(paintKeys);
  paintKeysRef.current = paintKeys;
  const recordWalkRef = useRef(recordWalk);
  recordWalkRef.current = recordWalk;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const snap = mapKeys.current;
      if (snap.tab !== "field" || snap.sheet) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) return;
      }
      const live = snap.doc;
      if (!live) return;
      const current = focusRef.current ?? snap.cursor ?? { r: 1, v: 1 };
      let r = current.r;
      let v = current.v;
      if (event.key === "ArrowUp") r -= 1;
      else if (event.key === "ArrowDown") r += 1;
      else if (event.key === "ArrowLeft") v -= 1;
      else if (event.key === "ArrowRight") v += 1;
      else if (event.key === "Enter") {
        if (snap.tool === "mark") {
          event.preventDefault();
          event.stopPropagation();
          const cell = focusRef.current ?? current;
          if (!focusRef.current) focusRef.current = cell;
          if (!snap.cursor) setCursor(cell);
          if (!snap.canMark) return;
          const state = snap.armed ?? snap.boxPick;
          if (state) paintKeysRef.current([cellKey(cell.r, cell.v)], state);
          else setNotice("Pick a mark first.");
          return;
        }
        if (snap.tool === "walk") {
          const tag = target?.tagName;
          if (tag === "BUTTON" || target?.getAttribute("role") === "button") return;
          event.preventDefault();
          event.stopPropagation();
          if (snap.canMark && snap.rowPhase !== "done") recordWalkRef.current(snap.armed ?? "live");
        }
        return;
      } else return;
      event.preventDefault();
      event.stopPropagation();
      r = Math.min(live.rows, Math.max(1, r));
      v = Math.min(live.vinesPerRow, Math.max(1, v));
      const next = { r, v };
      focusRef.current = next;
      setCursor(next);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const skipWalk = () => {
    if (!doc || !cursor || rowPhase === "done") return;
    setWalkHist((list) => [...list, { kind: "skip", cell: cursor, dir: walkDir, phase: rowPhase }]);
    setWalked((list) => [...list, cellKey(cursor.r, cursor.v)]);
    setLastMark(null);
    advanceWalk(cursor);
  };

  const prevWalk = () => {
    if (!doc || !cursor) return;
    setLastMark(null);
    setRowPhase("along");
    const prev = prevWalkCell(doc, cursor, walkDir, snake, walkBox);
    if (!prev) return;
    setWalkDir(prev.dir);
    setCursor({ r: prev.r, v: prev.v });
  };

  const undoWalk = () => {
    if (!doc) return;
    const last = walkHist[walkHist.length - 1];
    if (!last) return;
    if (last.kind === "paint") {
      const top = newestFieldMark(book.markUndo, doc.id);
      const same = top && top.cells.length === 1 && top.cells[0].r === last.cell.r && top.cells[0].v === last.cell.v;
      if (same) book.undoMark(doc.id, currentFieldSeason(doc, readStageLog(), today));
      else if (last.before && stateAt(doc, last.cell.r, last.cell.v) !== last.before) {
        commit({
          id: crypto.randomUUID(),
          fieldId: doc.id,
          type: "paint",
          baseVersion: doc.version,
          season: currentFieldSeason(doc, readStageLog(), today),
          cells: [{ r: last.cell.r, v: last.cell.v, state: last.before, before: stateAt(doc, last.cell.r, last.cell.v) }],
        });
      }
    }
    const next = walkHist.slice(0, -1);
    setWalkHist(next);
    setWalked((list) => list.slice(0, -1));
    setCursor(last.cell);
    setWalkDir(last.dir);
    setRowPhase(last.phase);
    let mark: { r: number; v: number; state: CellState } | null = null;
    for (let i = next.length - 1; i >= 0; i -= 1) {
      const step = next[i];
      if (step.kind === "paint" && step.state) {
        mark = { r: step.cell.r, v: step.cell.v, state: step.state };
        break;
      }
    }
    setLastMark(mark);
  };

  const hideReportMarks = () => {
    setMapFlaggedKeys([]);
    setMapFlaggedTitle(null);
    setOpenReportId(null);
    openReportRef.current = null;
    setFlagKeys([]);
    flagKeysRef.current = [];
    setFlagSaveOpen(false);
    setFlagNutrientTags([]);
    setFlagTagsOpen(false);
    setReportPick(false);
    setShowCounts(false);
    setSelection([]);
    setWalkBox(null);
    setBoxMenu(false);
    keepBoxRef.current = false;
  };

  const archiveSavedReport = (id: string) => {
    if (!doc || !book.editor) return;
    const log = doc.scouts.find((item) => item.id === id);
    if (!log || !isFlagWalkLog(log)) return;
    const prior: ScoutLog = { ...log, cells: log.cells.map((cell) => ({ r: cell.r, v: cell.v })), photos: [...log.photos] };
    const result = commit(archiveFlagWalkOp(doc.id, doc.version, log, crypto.randomUUID()));
    if (!result.ok) return;
    setReportMenuId(null);
    setReportUndo({ id: prior.id, label: `${flagWalkTitle(prior.note)} archived`, log: prior });
  };

  const deleteSavedReport = (id: string) => {
    if (!doc || !book.editor) return;
    const log = doc.scouts.find((item) => item.id === id);
    if (!log || !isFlagWalkLog(log)) return;
    const prior: ScoutLog = { ...log, cells: log.cells.map((cell) => ({ r: cell.r, v: cell.v })), photos: [...log.photos] };
    const result = commit(withNamedUndo(deleteFlagWalkOp(doc.id, doc.version, log.id, crypto.randomUUID())));
    if (!result.ok) return;
    setReportMenuId(null);
    setReportUndo({ id: prior.id, label: `${flagWalkTitle(prior.note)} deleted`, log: prior });
  };

  const endWalk = () => {
    setPopover(null);
    setTool("vine");
    setRowPhase("along");
    setWalked([]);
    setLastMark(null);
    setWalkHist([]);
    hideReportMarks();
  };

  const writeOpenReport = (keys: string[]) => {
    const id = openReportRef.current;
    if (!doc || !id) return;
    const existing = doc.scouts.find((item) => item.id === id);
    if (!existing) return;
    const cells = keys
      .map((k) => parseCellKey(k))
      .filter((c): c is { r: number; v: number } => c != null);
    const result = commit({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "scout.upsert",
      baseVersion: doc.version,
      log: { ...existing, cells, note: flagWalkTitle(existing.note), pestOther: "flag_walk" },
    });
    fail(result);
  };

  const applyReportFlags = (next: string[]) => {
    flagKeysRef.current = next;
    setFlagKeys(next);
    setMapFlaggedKeys(next);
    if (openReportRef.current) writeOpenReport(next);
  };

  const flagCurrentPlant = () => {
    if (!doc || !cursor) return;
    const k = cellKey(cursor.r, cursor.v);
    const prev = flagKeysRef.current;
    const next = prev.includes(k) ? prev : [...prev, k];
    applyReportFlags(next);
    setWalked((list) => [...list, k]);
    if (rowPhase !== "done") advanceWalk(cursor);
  };

  const unflagCurrentPlant = () => {
    if (!doc || !cursor) return;
    const k = cellKey(cursor.r, cursor.v);
    applyReportFlags(flagKeysRef.current.filter((item) => item !== k));
  };

  const saveFlagWalkReport = () => {
    if (!doc) return;
    const cells = flagKeys
      .map((k) => parseCellKey(k))
      .filter((c): c is { r: number; v: number } => c != null);
    if (cells.length === 0) {
      setNotice("Flag at least 1 plant before saving a report.");
      return;
    }
    const existing = openReportRef.current ? doc.scouts.find((item) => item.id === openReportRef.current) : undefined;
    const title = flagTitle.trim() || (existing ? flagWalkTitle(existing.note) : "Flag walk");
    const id = existing?.id ?? crypto.randomUUID();
    const tags = normalizeNutrientTags(flagNutrientTags);
    const log: ScoutLog = {
      kind: "event" as const,
      date: existing?.date ?? today,
      scope: "vines" as const,
      varietalId: "",
      valveId: "",
      photos: [] as string[],
      pest: "",
      pestOther: "flag_walk",
      severityMode: "" as const,
      incidencePct: null,
      severityPct: null,
      scale: null,
      replant: "" as const,
      ...existing,
      id,
      cells,
      note: title,
      season: flagWalkSeason(existing, doc, readStageLog(), today),
    };
    if (tags) log.nutrientTags = tags;
    else delete log.nutrientTags;
    const result = commit({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "scout.upsert",
      baseVersion: doc.version,
      log,
    });
    fail(result);
    if (!result.ok) return;
    if (existing) {
      setMapFlaggedTitle(title);
      setMapFlaggedKeys(flagKeys);
      setFlagSaveOpen(false);
      setNotice(`Updated "${title}" (${cells.length} flagged)`);
      return;
    }
    setFlagKeys([]);
    flagKeysRef.current = [];
    setFlagTitle("");
    setFlagNutrientTags([]);
    setFlagTagsOpen(false);
    setFlagSaveOpen(false);
    endWalk();
    setOpenRoute({ name: "field", id: doc.id });
    setHoldRoute(true);
    setTab("data");
    setNotice(`Saved "${title}" (${cells.length} plants) to Data › Field`);
  };

  const toggleVineFlag = (cell: { r: number; v: number }) => {
    const key = cellKey(cell.r, cell.v);
    const source = flagKeysRef.current.length ? flagKeysRef.current : mapFlaggedKeys;
    const next = source.includes(key) ? source.filter((item) => item !== key) : [...source, key];
    applyReportFlags(next);
  };

  const startFlagFromTray = (cell: { r: number; v: number }) => {
    setVine(null);
    setTrayPanel(null);
    setPopover(null);
    setRowPhase("along");
    setWalked([]);
    setLastMark(null);
    setWalkNotes({});
    setWalkHist([]);
    setWalkDir(1);
    setWalkBox(null);
    setWalkMode("flag");
    setFlagSaveOpen(false);
    setFlagTitle("");
    setFlagNutrientTags([]);
    setFlagTagsOpen(false);
    setFlagKeys([]);
    flagKeysRef.current = [];
    setMapFlaggedKeys([]);
    setMapFlaggedTitle(null);
    setOpenReportId(null);
    openReportRef.current = null;
    setCursor(cell);
    trayWalk.current = true;
    setReportPick(false);
    setTool("walk");
  };

  const closeTool = () => {
    setPopover(null);
    setBulkUndo(null);
    setMarkHold(false);
    setTool("vine");
  };

  const tabScrollRef = useRef<HTMLDivElement>(null);
  const pageScrollRef = useRef<HTMLDivElement>(null);
  const navPlace = useMemo<Place>(() => {
    if (tab === "soil") return { tab: "plan", data: "list" };
    if (tab !== "data") return { tab, data: "list" };
    if (dataView === "compare") return { tab: "data", data: "compare", year: compareYear ?? undefined };
    return { tab: "data", data: dataView };
  }, [tab, dataView, compareYear]);
  useLayoutEffect(() => {
    if (tabScrollRef.current) tabScrollRef.current.scrollTop = 0;
    if (pageScrollRef.current) pageScrollRef.current.scrollTop = 0;
    if (tab !== "field") { setVine(null); setTrayPanel(null); setSheet((current) => (current === "vine" ? null : current)); }
  }, [tab]);
  useLayoutEffect(() => {
    return installNav((next) => {
      setTab(next.tab === "plan" ? "soil" : next.tab);
      if (next.tab === "data") {
        setDataView(next.data);
        setCompareYear(next.data === "compare" ? next.year ?? null : null);
      }
    });
  }, []);
  useLayoutEffect(() => {
    followNav(navPlace);
  }, [navPlace]);
  useBackLayer("page", tab === "field" && !!areaEdit, discardArea);
  useBackLayer("page", tab === "field" && !areaEdit && ["group", "view", "mark", "edges"].includes(tool), closeTool);
  useBackLayer("pop", !!labelTap, () => setLabelTap(null));
  useBackLayer("pop", popover !== null, () => { setPopover(null); setReportMenuId(null); });
  useBackLayer("pop", viewInfo, () => setViewInfo(false));
  useBackLayer("pop", boxMenu, () => setBoxMenu(false));
  useBackLayer("page", fieldSetup, () => setFieldSetup(false));
  useBackLayer("page", tab === "soil" && planValveId != null, () => setPlanValveId(null));

  const resetBoxHist = () => {
    boxHist.current = [];
    setBoxUndo(0);
  };

  const armBox = () => {
    setPopover(null);
    setBulkUndo(null);
    if (tool === "box") {
      if (boxMenu) {
        setBoxMenu(false);
        setBoxMode("replace");
        return;
      }
      setTool("vine");
      return;
    }
    setBoxMode("replace");
    setBoxMenu(false);
    setTool("box");
  };

  const toggleBoxChips = () => {
    setPopover(null);
    setBulkUndo(null);
    if (tool !== "box") {
      setBoxMode("replace");
      setTool("box");
      setBoxMenu(true);
      return;
    }
    setBoxMenu((open) => !open);
    setBoxMode("replace");
  };

  const undoBox = () => {
    const prev = boxHist.current.pop();
    setBoxUndo(boxHist.current.length);
    if (prev) setSelection(prev);
  };

  const clearBox = () => {
    setSelection([]);
    setBulkUndo(null);
    setBoxPick(null);
    setBoxMenu(false);
    setBoxMode("replace");
    resetBoxHist();
  };

  const clearMap = () => {
    if (tab !== "field") return;
    clearBox();
    setMarkHold(false);
    setCursor(null);
    setVine(null);
    setTrayPanel(null);
    setPopover(null);
    setSheet(null);
    setExpand(null);
    setPreviewEdges(null);
    setShowValves(false);
    setShowVarietals(false);
    setShowCounts(false);
    setRowPhase("along");
    setWalked([]);
    setWalkBox(null);
    setLastMark(null);
    setWalkHist([]);
    setWalkNotes({});
    setMapFlaggedKeys([]);
    setMapFlaggedTitle(null);
    setTool("vine");
  };

  const saveEdges = () => {
    if (!doc || !previewEdges) return;
    const rows = previewEdges.flatMap((edge, index) => {
      const before = doc.edges[index];
      if (!before || (before.start === edge.start && before.end === edge.end)) return [];
      return [{ row: index + 1, before, after: edge }];
    });
    if (rows.length) fail(commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "edges", baseVersion: doc.version, rows }));
    setPreviewEdges(null);
  };

  const beginWalk = () => {
    if (tool === "walk") {
      endWalk();
      return;
    }
    setVine(null);
    setTrayPanel(null);
    setReportPick(false);
    preWalk.current = { view: mapRef.current?.view() ?? null };
    setTool("walk");
    setPopover(null);
    setRowPhase("along");
    setWalked([]);
    setLastMark(null);
    setWalkNotes({});
    setWalkHist([]);
    setWalkDir(1);
    const box = selection.length > 0 ? [...selection] : null;
    setWalkBox(box);
    if (box && doc) {
      const start = firstWalkCell(doc, box, 1);
      if (start) setCursor(start);
    } else if (!cursor) setCursor((doc && firstWalkCell(doc, null, 1)) ?? { r: 1, v: 1 });
  };

  const pickGroup = (kind: "valve" | "varietal") => {
    if (!doc) return;
    const list = kind === "valve" ? activeValves(doc) : activeVarietals(doc);
    if (groupKind !== kind) {
      setGroupKind(kind);
      setGroupName(list[0]?.name ?? "");
      if (list[0]) setGroupColor(list[0].color);
      return;
    }
    const names = ["", ...list.map((item) => item.name)];
    const idx = names.indexOf(groupName);
    const next = names[(idx + 1) % names.length] ?? "";
    setGroupName(next);
    const found = list.find((item) => item.name === next);
    if (found) setGroupColor(found.color);
    else setGroupColor(CAT_COLORS[list.length % CAT_COLORS.length]);
  };

  const saveGroup = (nameInput?: string, keep = false) => {
    const name = (nameInput ?? groupName).trim();
    if (!doc || !name || selection.length === 0) {
      setNotice("Select vines first.");
      return false;
    }
    const cells = selection.flatMap((key) => {
      const cell = parseCellKey(key);
      if (!cell) return [];
      const index = (cell.r - 1) * doc.vinesPerRow + (cell.v - 1);
      const before = groupKind === "valve" ? doc.valveIds[index] ?? "" : doc.varietalIds[index] ?? "";
      return [{ r: cell.r, v: cell.v, before }];
    });
    const color = groupColor || CAT_COLORS[(groupKind === "valve" ? doc.valves.length : doc.varietals.length) % CAT_COLORS.length];
    const existing = (groupKind === "valve" ? activeValves(doc) : activeVarietals(doc)).find((item) => item.name === name);
    if (groupKind === "varietal") {
      const rows = [...new Set(cells.map((cell) => cell.r))];
      const clash = rowsClash(doc, rows, existing?.id ?? "");
      if (clash) {
        setNotice(clash);
        return false;
      }
    }
    const op: Op = existing
      ? {
          id: crypto.randomUUID(),
          fieldId: doc.id,
          type: "assign",
          kind: groupKind,
          targetId: existing.id,
          baseVersion: doc.version,
          cells,
        }
      : groupKind === "valve"
        ? {
            id: crypto.randomUUID(),
            fieldId: doc.id,
            type: "valve.create",
            baseVersion: doc.version,
            valve: {
              id: crypto.randomUUID(),
              name,
              color,
              notes: "",
              deletedAt: null,
              noRate: true,
              settings: [],
            },
            cells,
          }
        : {
            id: crypto.randomUUID(),
            fieldId: doc.id,
            type: "varietal.create",
            baseVersion: doc.version,
            varietal: freshVarietal({ id: crypto.randomUUID(), name, color }),
            cells,
          };
    const result = commit(op);
    if (!result.ok) return false;
    if (keep) {
      setBulkUndo({ kind: "assign", count: cells.length });
      return true;
    }
    setGroupName("");
    setSelection([]);
    setSheet(null);
    if (!existing && groupKind === "varietal") setTool("vine");
    return true;
  };

  const assignGroup = () => {
    if (!doc || selection.length === 0) {
      setNotice("Select vines first.");
      return;
    }
    if (!book.editor && book.user) {
      setNotice(VIEW_ONLY);
      return;
    }
    const name = groupName.trim() || (groupKind === "valve" ? `Valve ${activeValves(doc).length + 1}` : `Varietal ${activeVarietals(doc).length + 1}`);
    saveGroup(name, true);
  };

  const markBox = () => {
    if (!boxPick || selection.length === 0) return;
    if (paintKeys(selection, boxPick)) setMarkHold(true);
  };

  const popMark = () => {
    const popped = popMarkStack(markStackRef.current);
    markStackRef.current = popped.next;
    setMarkStack(popped.next);
    const left = doc ? book.undoMark(doc.id, currentFieldSeason(doc, readStageLog(), today)) : 0;
    if (popped.entry) {
      setMarkHold(left > 0 || popped.next.length > 0);
      return;
    }
    setMarkHold(left > 0);
  };

  const summary = useMemo(() => (doc ? fieldSummary(doc, book.settings) : "No field yet"), [doc, book.settings]);
  const markSnaps = doc ? book.markUndo.filter((snap) => snap.fieldId === doc.id) : [];
  const markSnap = markSnaps.length > 0 ? markSnaps[markSnaps.length - 1] : null;
  const showMarkUndo = markHold && markSnap != null;
  const zone = fieldZone(doc, book.settings);
  const today = todayInZone(zone, clock);
  const viewSettings = { ...book.settings, timezone: zone };
  const displayUnits = useMemo(() => ({
    mass: "lb" as const,
    volume: (viewSettings.volumeUnit === "L" ? "L" : "gal") as VolumeUnit,
  }), [viewSettings.volumeUnit]);
  const stockItems = useMemo(() => stockItemsFromBottles(book.bottles), [book.bottles]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [stockLook, setStockLook] = useState(0);
  useEffect(() => {
    const pullLedger = () => setMovements(readStoredLedger());
    const pullLots = () => setLots(readStoredLots());
    const pullBottles = () => {
      const stored = readStoredBottles();
      const current = stockSyncRef.current.bottles;
      if (stored.length === 0) return;
      const merged = commitStoredBottles(current);
      if (merged.conflicts.length) {
        for (const row of merged.conflicts) {
          if (sameStockBody(row.kept, row.other)) continue;
          saveConflict({
            recordId: row.id,
            collection: "stock-bottle",
            local: { value: row.kept, updatedAt: row.kept.updatedAt || "", author: "This device" },
            remote: { value: row.other, updatedAt: row.other.updatedAt || "", author: "Another device" },
          }, true);
        }
        setStockLook(countStockLook());
      }
      if (JSON.stringify(merged.rows) !== JSON.stringify(current)) stockSyncRef.current.setStock(merged.rows);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key == null || event.key === LEDGER_STORAGE_KEY) pullLedger();
      if (event.key == null || event.key === LOTS_KEY) pullLots();
      if (event.key === BOTTLES_STORAGE_KEY) pullBottles();
    };
    window.addEventListener("fv-stock-ledger", pullLedger);
    window.addEventListener("storage", onStorage);
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel("fv-stock");
      channel.onmessage = (event) => {
        const key = (event.data as { key?: string } | null)?.key;
        if (!key || key === LEDGER_STORAGE_KEY) pullLedger();
        if (!key || key === LOTS_KEY) pullLots();
        if (key === BOTTLES_STORAGE_KEY) pullBottles();
      };
    } catch { /* the storage event still refreshes other tabs */ }
    pullLedger();
    pullLots();
    return () => {
      window.removeEventListener("fv-stock-ledger", pullLedger);
      window.removeEventListener("storage", onStorage);
      channel?.close();
    };
  }, []);
  const [booksReady, setBooksReady] = useState(false);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [locations, setLocations] = useState<StorageLocation[]>([]);
  const [reiPhi, setReiPhi] = useState<Record<string, ReiPhi>>({});
  const [clearance, setClearance] = useState<Record<string, Clearance>>({});
  const [reorder, setReorder] = useState<Record<string, number | null>>({});
  const [reorderReady, setReorderReady] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [stockLog, setStockLog] = useState(false);
  const [stockProductId, setStockProductId] = useState<string | null>(null);
  const [stockEdit, setStockEdit] = useState<null | "basis" | "mce">(null);
  useLayoutEffect(() => {
    if (tab !== "stock") {
      setStockProductId(null);
      setStockEdit(null);
    }
  }, [tab]);
  const [askMove, setAskMove] = useState<string | null>(null);
  const [receiveProductId, setReceiveProductId] = useState<string | null>(null);
  const [receivePick, setReceivePick] = useState(false);
  const [receiveNew, setReceiveNew] = useState(false);
  const [receiveCabinetId, setReceiveCabinetId] = useState<string | null>(null);
  const [blockNote, setBlockNote] = useState("");
  const [deduction, setDeduction] = useState<{ rows: Deduction[]; context: string } | null>(null);
  const [sendShort, setSendShort] = useState<Shortfall[] | null>(null);
  const [syncOpen, setSyncOpen] = useState(false);
  const [outboxConflict, setOutboxConflict] = useState<OutboxConflict | null>(null);
  useEffect(() => {
    sweepFastForwardDeviceConflicts();
    sweepFastForwardDeviceConflicts(FX7_SWEEP_FLAG);
    sweepIdenticalPayloadConflicts();
    const open = (includeStock: boolean) => {
      const rows = loadConflicts().filter((row) => {
        if (!row.collection.startsWith("stock-")) return true;
        if (!includeStock) return false;
        return !sameStockBody(row.local.value, row.remote.value);
      });
      setOutboxConflict(rows[0] ?? null);
    };
    open(false);
    const onConflict = () => open(true);
    window.addEventListener("fv-outbox-conflict", onConflict);
    return () => window.removeEventListener("fv-outbox-conflict", onConflict);
  }, []);
  const ledgerReady = useRef(false);
  const sampleLotsOnce = useRef(false);
  const stockForApply = useMemo(() => stockItems.map((item) => ({
    ...item,
    reiHours: reiPhi[item.productId]?.reiHours ?? null,
    phiDays: reiPhi[item.productId]?.phiDays ?? null,
    rainFreeHours: reiPhi[item.productId]?.rainFreeHours ?? null,
    reorderLevel: reorder[item.productId] ?? null,
  })), [stockItems, reiPhi, reorder]);
  const homeItems = useMemo((): HomeStockItem[] => stockForApply.map((item) => {
    const bottle = book.bottles.find((row) => row.id === item.productId);
    let locationId: string | null = null;
    let best = 0;
    for (const lot of lots) {
      if (lot.productId !== item.productId || !lot.locationId) continue;
      const qty = onHandByLot(movements, lot.id);
      if (qty > best) {
        best = qty;
        locationId = lot.locationId;
      }
    }
    const analysis = bottle
      ? (Object.entries(bottle.analysis) as [string, number][])
        .filter(([, pct]) => typeof pct === "number" && pct > 0)
        .map(([element, pct]) => ({ element, pct }))
      : [];
    return {
      id: item.id,
      name: item.name,
      kind: item.kind,
      unit: item.unit,
      productId: item.productId,
      reorderLevel: item.reorderLevel,
      locationId,
      analysis,
    };
  }), [stockForApply, book.bottles, lots, movements]);
  const stockExample = doc?.property === "Sample data" || (book.bottles.length > 0 && book.bottles.every((bottle) => bottle.sample));
  useEffect(() => {
    if (!book.hydrated) return;
    if (!ledgerReady.current) {
      ledgerReady.current = true;
      setLots(readJson<Lot[]>(LOTS_KEY, []));
      setBooksReady(true);
      setSuppliers(readJson<Supplier[]>(SUPPLIERS_KEY, []));
      setLocations(readJson<StorageLocation[]>(LOCATIONS_KEY, []));
      setReiPhi(normalizeReiBook(readJson(REI_KEY, {})));
      setClearance(readJson<Record<string, Clearance>>(CLEAR_KEY, {}));
      setReorder(readJson<Record<string, number | null>>(REORDER_KEY, {}));
      setReorderReady(true);
    }
    const existing = readLedger();
    let migrated = false;
    try { migrated = localStorage.getItem(LEDGER_FLAG) === "1"; } catch { migrated = false; }
    const missing = stockItems.filter((item) => item.amount > 0 && !existing.some((row) => row.productId === item.productId));
    // A flag written before bottles loaded must not freeze an empty ledger.
    if (missing.length === 0) {
      if (migrated || stockItems.length > 0) {
        if (!migrated) {
          try { localStorage.setItem(LEDGER_FLAG, "1"); } catch { /* rows still sit in state */ }
        }
        setMovements(readStoredLedger());
      }
      return;
    }
    const opening = migrateOnHand(missing.map((item) => ({ productId: item.productId, amount: item.amount, unit: item.unit })));
    const result = appendStoredLedger(opening);
    try { localStorage.setItem(LEDGER_FLAG, "1"); } catch { /* the rows still sit in state */ }
    setMovements(result.rows);
  }, [book.hydrated, stockItems]);
  useEffect(() => {
    if (!booksReady || !stockExample || sampleLotsOnce.current) return;
    if (movements.length === 0 && lots.length === 0) return;
    const products: SampleProduct[] = stockItems.map((item) => ({
      productId: item.productId,
      name: item.name,
      unit: item.unit,
      kind: item.kind,
      soilAmendment: item.name === "Gypsum" || item.name.startsWith("Calcium nitrate"),
    }));
    if (products.length === 0) return;
    sampleLotsOnce.current = true;
    const repaired = repairSampleLotNumbers(readStoredLots(), products);
    let baseLots = repaired.lots;
    if (repaired.changed) {
      const now = new Date().toISOString();
      baseLots = commitStoredLots(repaired.lots.map((lot) => ({ ...lot, updatedAt: now }))).rows;
      setLots(baseLots);
    }
    const extra = seedSampleLots(products, readStoredLedger(), baseLots);
    if (extra.length) {
      const nextLots = appendStoredLots(extra);
      setLots(nextLots);
      const now = new Date().toISOString();
      const stored = readStoredLedger();
      let changed = false;
      const patched = stored.map((row) => {
        if (row.lotId || row.deletedAt) return row;
        const lot = extra.find((item) => item.productId === row.productId);
        if (!lot) return row;
        changed = true;
        return { ...row, lotId: lot.id, updatedAt: now };
      });
      if (changed) setMovements(commitStoredLedger(patched).rows);
    }
  }, [booksReady, stockExample, stockItems, movements, lots]);
  useEffect(() => {
    if (reorderReady) writeJson(REORDER_KEY, reorder);
  }, [reorder, reorderReady]);
  const noteStockConflicts = (kind: StockKind, conflicts: { id: string; kept: { updatedAt?: string }; other: { updatedAt?: string } }[]) => {
    if (conflicts.length === 0) return;
    for (const row of conflicts) {
      if (sameStockBody(row.kept, row.other)) continue;
      saveConflict({
        recordId: row.id,
        collection: `stock-${kind}`,
        local: { value: row.kept, updatedAt: row.kept.updatedAt || "", author: "This device" },
        remote: { value: row.other, updatedAt: row.other.updatedAt || "", author: "Another device" },
      }, true);
    }
    setStockLook(countStockLook());
  };
  const stockBlocked = book.user && book.role === "viewer";
  const pushMoves = (extra: Movement[]) => {
    if (stockBlocked) { setNotice(VIEW_ONLY); return; }
    if (extra.length === 0) return;
    const result = appendStoredLedger(extra);
    setMovements(result.rows);
    noteStockConflicts("movement", result.conflicts);
  };
  const addLot = (lot: Lot) => {
    if (book.user && book.role === "viewer") { setNotice(VIEW_ONLY); return; }
    setLots(appendStoredLots([lot]));
  };
  const saveBottles = (next: StockBottle[]) => {
    if (book.user && book.role === "viewer") { setNotice(VIEW_ONLY); return; }
    const now = new Date().toISOString();
    const prior = new Map(book.bottles.map((row) => [row.id, JSON.stringify({ ...row, updatedAt: "" })]));
    const stamped = next.map((row) => {
      const compare = JSON.stringify({ ...row, updatedAt: "" });
      if (prior.get(row.id) === compare) return row;
      return { ...row, updatedAt: now };
    });
    const merged = commitStoredBottles(stamped);
    book.setStock(merged.rows);
    noteStockConflicts("bottle", merged.conflicts);
  };
  useEffect(() => {
    if (!book.hydrated || !book.user || !book.editor) return;
    let dead = false;
    const seen = new Set<string>();
    const stop = registerTask({
      name: "stock",
      interval: 20_000,
      cap: 5 * 60 * 1000,
      run: async () => {
        if (dead) return { ok: true };
        if (!isSignedIn()) return { ok: true };
        if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: true, offline: true };
        try {
          const local = {
            movements: readStoredLedger(),
            lots: readStoredLots(),
            bottles: stockSyncRef.current.bottles,
          };
          const records = recordsFromBook(local);
          // QF-9: ids/bodies this run just uploaded. Their server echo must not be logged as remote.
          const uploaded = new Map(records.map((rec) => [rec.id, rec.body]));
          const chunks = records.length === 0 ? [[]] : Array.from({ length: Math.ceil(records.length / 400) }, (_, index) => records.slice(index * 400, index * 400 + 400));
          let remoteRecords: { ok: true; records: Parameters<typeof bookFromRecords>[0] } | null = null;
          for (const chunk of chunks) {
            const result = await syncStock({ data: { records: chunk, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } });
            if (dead) return { ok: true };
            if (!result.ok) return { ok: false, errorKind: "stock", status: 0, retryIn: 90_000 };
            remoteRecords = result;
          }
          if (!remoteRecords) return { ok: false, errorKind: "stock", status: 0, retryIn: 90_000 };
          const remote = bookFromRecords(remoteRecords.records);
          const fresh = {
            movements: readStoredLedger(),
            lots: readStoredLots(),
            bottles: stockSyncRef.current.bottles,
          };
          const merged = mergeBooks(fresh, remote);
          const ledger = commitStoredLedger(merged.book.movements);
          const nextLots = commitStoredLots(merged.book.lots);
          const bottles = commitStoredBottles(merged.book.bottles);
          setMovements(ledger.rows);
          setLots(nextLots.rows);
          if (JSON.stringify(bottles.rows) !== JSON.stringify(stockSyncRef.current.bottles)) {
            stockSyncRef.current.setStock(bottles.rows);
          }
          const freshConflicts = merged.conflicts.filter((row) => {
            const sig = `${row.kind}:${row.id}:${JSON.stringify(row.other)}`;
            if (seen.has(sig)) return false;
            seen.add(sig);
            return true;
          });
          if (freshConflicts.length) {
            for (const row of freshConflicts) {
              if (sameStockBody(row.kept, row.other)) continue;
              // Own echo of what this run uploaded is never remote.
              const sent = uploaded.get(row.id);
              if (sent && sameStockBody(sent, row.other)) continue;
              const kept = row.kept as { updatedAt?: string };
              const other = row.other as { updatedAt?: string };
              saveConflict({
                recordId: row.id,
                collection: `stock-${row.kind}`,
                local: { value: row.kept, updatedAt: kept.updatedAt || "", author: "This device" },
                remote: { value: row.other, updatedAt: other.updatedAt || "", author: "Another device" },
              }, true);
            }
            setStockLook(countStockLook());
          }
          return { ok: true };
        } catch (err) {
          if (isUnreachable(err)) return { ok: false, errorKind: "stock", status: 0, retryIn: 90_000 };
          return { ok: false, errorKind: "stock", status: 0 };
        }
      },
    });
    const onLedger = () => kickTask("stock");
    window.addEventListener("fv-stock-ledger", onLedger);
    return () => {
      dead = true;
      window.removeEventListener("fv-stock-ledger", onLedger);
      stop();
    };
  }, [book.hydrated, book.user?.id ?? null, book.editor]);
  useEffect(() => {
    if (!book.hydrated || !book.user || !book.editor) return;
    return startDeviceSync();
  }, [book.hydrated, book.user?.id ?? null, book.editor]);
  useEffect(() => {
    const pull = () => {
      setSuppliers(readJson<Supplier[]>(SUPPLIERS_KEY, []));
      setLocations(readJson<StorageLocation[]>(LOCATIONS_KEY, []));
      setReiPhi(normalizeReiBook(readJson(REI_KEY, {})));
      setClearance(readJson<Record<string, Clearance>>(CLEAR_KEY, {}));
      setReorder(readJson<Record<string, number | null>>(REORDER_KEY, {}));
      setLots(readStoredLots());
    };
    window.addEventListener("fv-device-stores", pull);
    return () => window.removeEventListener("fv-device-stores", pull);
  }, []);
  useEffect(() => {
    if (!book.hydrated) return;
    const names = new Map(book.bottles.map((bottle) => [bottle.id, bottle.name]));
    const products = new Map(book.bottles.map((bottle) => [bottle.id, {
      form: bottle.form,
      unit: bottle.unit,
      density: bottle.density,
      analysis: bottle.analysis,
      pkBasis: bottle.pkBasis ?? "unknown" as const,
    }]));
    for (const field of book.fields) adoptDocSends(field);
    const lots = readStoredLots();
    const added = recoverSendsFromMovements(readStoredLedger(), book.fields, names, products, lots);
    const stamped = stampRecoveredClocks(readStoredLedger(), names, lots);
    if (added > 0 || stamped > 0) book.reprojectSends();
  }, [book.hydrated, book.bottles, book.fields, movements]);
  useEffect(() => {
    if (!book.hydrated) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === SEND_LOG_KEY) book.reprojectSends();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [book.hydrated]);
  useEffect(() => {
    if (!book.hydrated || !book.user || !book.editor) return;
    let dead = false;
    const stageSync: StageSyncState = { acked: null };
    const stop = registerTask({
      name: "sends",
      interval: 20_000,
      cap: 5 * 60 * 1000,
      run: async () => {
        if (dead) return { ok: true };
        if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: true, offline: true };
        try {
          const batches = sendBatches(readSendLog());
          const groups = batches.length > 0 ? batches : [[] as (typeof batches)[number]];
          let changed = 0;
          for (const records of groups) {
            const result = await syncSends({ data: { records, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } });
            if (!result.ok) return { ok: false, errorKind: "sends", status: 0, retryIn: 90_000 };
            const before = JSON.stringify(readSendLog());
            projectSendsForDisplay(book.fields, result.records);
            if (JSON.stringify(readSendLog()) !== before) changed += 1;
          }
          if (!dead && changed > 0) book.reprojectSends();
          return { ok: true };
        } catch (err) {
          if (isUnreachable(err)) return { ok: false, errorKind: "sends", status: 0, retryIn: 90_000 };
          return { ok: false, errorKind: "sends", status: 0 };
        }
      },
    });
    const stopStages = registerTask({
      name: "stages",
      interval: 20_000,
      cap: 5 * 60 * 1000,
      run: async () => {
        if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: true, offline: true };
        return runStageSync(stageSync, (data) => syncStages({ data: { ...data, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } }));
      },
    });
    return () => {
      dead = true;
      stop();
      stopStages();
    };
  }, [book.hydrated, book.user?.id ?? null, book.editor]);
  const addSupplier = (name: string) => {
    const row: Supplier = { id: crypto.randomUUID(), name };
    setSuppliers((prev) => {
      const next = [...prev, row];
      writeJson(SUPPLIERS_KEY, next);
      return next;
    });
    return row.id;
  };
  const addLocation = (name: string) => {
    const row: StorageLocation = { id: crypto.randomUUID(), name };
    setLocations((prev) => {
      const next = [...prev, row];
      writeJson(LOCATIONS_KEY, next);
      return next;
    });
    return row.id;
  };
  const setProductReiPhi = (productId: string, rei: number | null, phi: number | null, rainFreeHours?: number | null) => {
    setReiPhi((prev) => {
      const cur = prev[productId];
      const epa = cur?.epaRegNo;
      const rain = rainFreeHours === undefined ? (cur?.rainFreeHours ?? null) : rainFreeHours;
      const next = { ...prev, [productId]: { reiHours: rei, phiDays: phi, rainFreeHours: rain, ...(epa ? { epaRegNo: epa } : {}) } };
      writeJson(REI_KEY, next);
      return next;
    });
  };
  const setProductEpa = (productId: string, epa: string) => {
    setReiPhi((prev) => {
      const cur = prev[productId] ?? { reiHours: null, phiDays: null, rainFreeHours: null };
      const text = epa.slice(0, 40);
      const next = {
        ...prev,
        [productId]: {
          reiHours: cur.reiHours ?? null,
          phiDays: cur.phiDays ?? null,
          rainFreeHours: cur.rainFreeHours ?? null,
          ...(text.trim() ? { epaRegNo: text } : {}),
        },
      };
      writeJson(REI_KEY, next);
      return next;
    });
  };
  const setReorderLevel = (productId: string, level: number | null) => {
    setReorder((prev) => ({ ...prev, [productId]: level }));
  };
  const rememberClearance = (reiUntil: string | null, phiUntil: string | null) => {
    const fieldId = doc?.id;
    if (!fieldId || (!reiUntil && !phiUntil)) return;
    setClearance((prev) => {
      const cur = prev[fieldId];
      const next = {
        ...prev,
        [fieldId]: {
          reiUntil: laterStamp(cur?.reiUntil ?? null, reiUntil),
          phiUntil: laterStamp(cur?.phiUntil ?? null, phiUntil),
        },
      };
      writeJson(CLEAR_KEY, next);
      return next;
    });
  };
  const consumeLine = (line: ApplyLine, sendId: string) => {
    const product = stockForApply.find((item) => item.productId === line.productId);
    if (!product || !line.unit || !(line.amount > 0)) {
      return { movements: [] as Movement[], reiUntil: null as string | null, phiUntil: null as string | null, short: 0 };
    }
    const needed = line.kind === "mass"
      ? convertMass(line.amount, line.unit as MassUnit, product.unit as MassUnit)
      : convertVolume(line.amount, line.unit as VolumeUnit, product.unit as VolumeUnit);
    const created = sendOnce(line.productId, needed, product.unit, sendId, lots, movements, "Apply", doc?.name || "Field");
    const taken = created.reduce((sum, row) => sum + Math.abs(row.quantity), 0);
    const clear = sendClearance([product], new Date(), today);
    return { movements: created, reiUntil: clear.reiUntil, phiUntil: clear.phiUntil, short: Math.max(0, needed - taken) };
  };
  const createReceivedProduct = (input: NewReceiveProduct): string | null => {
    if (book.user && book.role === "viewer") { setNotice(VIEW_ONLY); return null; }
    const draft = emptyDraft();
    draft.name = input.name;
    draft.form = input.kind === "mass" ? "dry" : "liquid";
    const unit = (["lb", "kg", "oz", "g", "gal", "L", "fl oz", "qt"] as const).find((item) => item === input.unit);
    if (!unit) return null;
    draft.unit = unit;
    draft.size = String(input.size > 0 ? input.size : 1);
    draft.onHand = "0";
    draft.notes = input.route === "foliar" ? "Route: foliar" : input.route === "soil" ? "Route: soil" : "";
    if (input.pkBasis === "oxide" || input.pkBasis === "elemental") draft.pkBasis = input.pkBasis;
    for (const row of input.analysis) {
      if (row.element in draft.analysis) draft.analysis[row.element as Nutrient] = String(row.pct);
    }
    if (input.kind === "volume" && input.density != null) {
      const lb = enteredDensityToLbPerGal(String(input.density), input.densityMetric === true);
      if (lb != null) draft.density = String(lb);
    }
    const id = crypto.randomUUID();
    const result = readBottle(draft, id, new Date().toISOString(), false);
    if (!result.ok) return null;
    const stamped = applyMce(result.bottle, input.mceCu);
    if (!stamped.ok) return null;
    saveBottles([stamped.bottle, ...book.bottles]);
    return id;
  };
  const acceptReceive = (item: { productId: string; unit: string; kind: "mass" | "volume" }, lot: Lot, movement: Movement) => {
    if (book.user && book.role === "viewer") { setNotice(VIEW_ONLY); return; }
    const entered = lot.unit;
    const target = item.unit;
    const convertible = entered === target || canConvert(entered, target, item.kind);
    const quantity = !convertible || entered === target
      ? lot.receivedQty
      : item.kind === "mass"
        ? convertMass(lot.receivedQty, entered as MassUnit, target as MassUnit)
        : convertVolume(lot.receivedQty, entered as VolumeUnit, target as VolumeUnit);
    const unit = convertible ? target : entered;
    const costPerUnit = lot.costTotal != null && quantity > 0 ? lot.costTotal / quantity : lot.costPerUnit;
    addLot({ ...lot, receivedQty: quantity, unit, costPerUnit });
    pushMoves([{ ...movement, quantity, unit }]);
    if (receiveCabinetId) {
      const place = readPlacement();
      place[lot.productId] = receiveCabinetId;
      writeJson(CABINET_PLACE_KEY, place);
      window.dispatchEvent(new Event("fv-device-stores"));
    }
  };
  const showDeductions = (used: Movement[], prior: Movement[], route: string) => {
    const rows: Deduction[] = [];
    for (const row of used) {
      if (row.type !== "Used") continue;
      const taken = Math.abs(row.quantity);
      const before = row.lotId
        ? onHandByLot(prior, row.lotId)
        : prior.filter((move) => move.productId === row.productId && !move.lotId).reduce((sum, move) => sum + move.quantity, 0);
      const lot = row.lotId ? lots.find((item) => item.id === row.lotId) : undefined;
      const bottle = book.bottles.find((item) => item.id === row.productId);
      let expiryLabel = "No expiry";
      if (lot?.expiry) {
        const day = lot.expiry.slice(0, 10);
        const [y, mo, d] = day.split("-").map(Number);
        const [ty, tm, td] = today.split("-").map(Number);
        if (y && mo && d && ty && tm && td) {
          const days = Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400000);
          expiryLabel = days < 0 ? "Expired" : `Exp ${days} d`;
        } else expiryLabel = `Exp ${lot.expiry}`;
      }
      rows.push({
        productName: bottle?.name || row.productId,
        route,
        lotNumber: lot?.lotNumber || "Unlotted",
        expiryLabel,
        before,
        after: before - taken,
        unit: row.unit,
        qtyTaken: taken,
      });
    }
    if (rows.length > 0) setDeduction({ rows, context: doc?.name || "Block not selected" });
  };
  const sendRoute = (op: Op) => op.type === "spray.upsert" ? "Foliar" : op.type === "fert.upsert" ? "Soil" : "Apply";
  const heldSend = useRef<Op | null>(null);
  const gateSend = (op: Op) => {
    const line = sendLineFromOp(op, book.bottles);
    if (!line) return commit(op);
    const problems = applyGate(stockForApply, [line], displayUnits, movements);
    if (problems.shortfalls.length || problems.rates.length) {
      heldSend.current = op;
      if (problems.shortfalls.length) setSendShort(problems.shortfalls);
      return { ok: false as const, reason: formatApplyBlock(problems) };
    }
    const consumed = consumeLine(line, line.id);
    if (consumed.short > 0.0001) {
      heldSend.current = op;
      const product = stockForApply.find((item) => item.productId === line.productId);
      setSendShort([{
        name: line.name,
        needed: line.amount,
        onHand: Math.max(0, line.amount - consumed.short),
        short: consumed.short,
        unit: line.unit || product?.unit || "",
      }]);
      return { ok: false as const, reason: formatApplyBlock({ shortfalls: [], rates: [{ name: line.name, reason: "Not enough on hand to cover the send" }] }) };
    }
    heldSend.current = null;
    const result = commit(op);
    if (result.ok) {
      const prior = movements;
      pushMoves(consumed.movements);
      rememberClearance(consumed.reiUntil, consumed.phiUntil);
      showDeductions(consumed.movements, prior, sendRoute(op));
    }
    return result;
  };
  const boxCensus = doc && selection.length > 0 ? selectionCensus(doc, selection) : null;
  const boxPlanted = boxCensus ? boxCensus.live + boxCensus.dead + boxCensus.baby + boxCensus.vacant : 0;
  const boxArea = useMemo(() => {
    if (!doc || !showCounts) return null;
    const rawAcres = selection.length > 0 ? selectionAcres(doc, selection) : displayAcres(doc).acres;
    return `${formatFixed(acresToArea(rawAcres, viewSettings.areaUnit), 2)} ${areaSuffix(viewSettings.areaUnit)}`;
  }, [doc, showCounts, selection, viewSettings.areaUnit]);
  const boxGroupBreakdown = useMemo(() => {
    if (!doc || !showCounts || selection.length === 0) return { valves: [] as { id: string; name: string; color: string; count: number }[], varietals: [] as { id: string; name: string; color: string; count: number }[] };
    const valveCounts = new Map<string, number>();
    const varietalCounts = new Map<string, number>();
    for (const key of selection) {
      const cell = parseCellKey(key);
      if (!cell || cell.r < 1 || cell.r > doc.rows || cell.v < 1 || cell.v > doc.vinesPerRow) continue;
      const edge = doc.edges[cell.r - 1];
      if (!edge || !inField(edge, cell.v)) continue;
      const idx = (cell.r - 1) * doc.vinesPerRow + (cell.v - 1);
      const st = doc.states[idx] ?? "vacant";
      if (!isPlanted(st)) continue;
      const vId = doc.valveIds[idx];
      if (vId) valveCounts.set(vId, (valveCounts.get(vId) ?? 0) + 1);
      const varId = doc.varietalIds[idx];
      if (varId) varietalCounts.set(varId, (varietalCounts.get(varId) ?? 0) + 1);
    }
    const valves = activeValves(doc)
      .map((item) => ({ id: item.id, name: displayValveName(item.name), color: item.color, count: valveCounts.get(item.id) ?? 0 }))
      .filter((item) => item.count > 0);
    const varietals = activeVarietals(doc)
      .map((item) => ({ id: item.id, name: item.name, color: item.color, count: varietalCounts.get(item.id) ?? 0 }))
      .filter((item) => item.count > 0);
    return { valves, varietals };
  }, [doc, showCounts, selection]);
  const expandGrown = doc && expand?.kind && expand.count >= 1 ? expandField(doc, expandSpec(expand)) : null;
  const expandSpotsN = doc && expand ? expandSpots(doc, expand) : 0;
  const expandAcre = doc && expand && expandGrown?.ok ? expandAcres(doc, expandGrown.doc, viewSettings) : null;
  const expandHead = expandAcre && expandSpotsN > 0 ? `Expand +${expandSpotsN.toLocaleString("en-US")} spots · ${expandAcre.delta}` : "Expand";
  const expandWarn = expand ? renumberWarning(expandSpec(expand)) : null;
  const vineyardName = doc ? propertyLabel(doc) : "";
  const menuFields = useMemo(() => {
    const pool = [...book.realFields];
    if (doc && !pool.some((field) => field.id === doc.id)) pool.unshift(doc);
    pool.sort((a, b) => {
      const ag = propertyLabel(a) === vineyardName ? 0 : 1;
      const bg = propertyLabel(b) === vineyardName ? 0 : 1;
      if (ag !== bg) return ag - bg;
      return a.name.localeCompare(b.name);
    });
    return pool;
  }, [book.realFields, doc, vineyardName]);
  useEffect(() => {
    if (doc?.property === "Sample data") seedSample(doc.id, today);
  }, [doc?.id, doc?.property, today]);
  // LOG-TRACE-2. Every reading that feeds the Cap gets a soil.upsert "test-<readingId>" field log.
  const [soilTick, setSoilTick] = useState(0);
  useEffect(() => listenSoil(() => setSoilTick((value) => value + 1)), []);
  useEffect(() => {
    if (!book.hydrated || !doc) return;
    for (const entry of testLogEntries(doc, readBook(), today, GRAPE_PACK)) {
      applyLocal({ id: crypto.randomUUID(), fieldId: doc.id, type: "soil.upsert", entry, baseVersion: doc.version });
    }
  }, [doc?.id, doc?.version, today, soilTick, book.hydrated]);
  const hour = hourInZone(zone, clock);
  const resolvedWeather = useMemo(
    () => (doc ? resolveDays(weather.snapshot?.days ?? [], doc.weatherBook.manuals) : []),
    [doc, weather.snapshot],
  );
  const gdd = doc ? gddReport(resolvedWeather, doc.weatherBook, today, hour) : null;
  const waterDays = weather.snapshot ? toWaterDays(resolvedWeather) : null;
  const weatherNote = [weather.snapshot?.label, weather.note].filter(Boolean).join(" ");
  const spokenValve = doc && cursor ? valveName(doc, doc.valveIds[(cursor.r - 1) * doc.vinesPerRow + (cursor.v - 1)] ?? "") : "";
  const spoken = doc && cursor
    ? `Row ${cursor.r}, vine ${cursor.v}, ${stateName(stateAt(doc, cursor.r, cursor.v))}, ${spokenValve ? displayValveName(spokenValve) : "no valve"}`
    : summary;
  const counts = syncQueueCounts(book.ops, book.rejected);
  const face = syncFace({
    onLine: book.status !== "offline",
    reachable: book.status !== "offline",
    signedIn: !!book.user,
    pending: counts.queued,
    acked: book.acked,
  });
  const pill = syncPill({
    onLine: book.status !== "offline",
    reachable: book.status !== "offline",
    signedIn: !!book.user,
    acked: book.acked,
    queued: counts.queued,
    look: counts.look,
  });
  const pendingCount = counts.queued;
  const offline = pill.face === "offline";
  const waiting = pill.waiting;
  const statusText = pill.status;
  const syncShort = pill.short;
  const fieldTally = useMemo(() => (doc ? tallyField(doc) : null), [doc]);
  const activeCountTally = showCounts && fieldTally
    ? countCells(doc as NonNullable<typeof doc>, selection.length > 0 ? selection : undefined)
    : null;
  const postCount = doc ? doc.edges.filter((edge) => edge.end >= edge.start).length * 2 : 0;
  const walkRow = doc && cursor ? rowCensus(doc, cursor.r) : null;
  const walkPost = doc && cursor ? postHint(doc, cursor, walkDir) : null;
  const skipLabel = !doc || !cursor ? "Skip vine" : rowPhase === "done" ? "Finish" : "Skip vine";
  const valvesNow = doc ? activeValves(doc) : [];
  const varietalsNow = doc ? activeVarietals(doc) : [];
  const valveChip = groupKind === "valve" ? (groupName || "Valve") : (valvesNow[0]?.name || "Valve");
  const varietalChip = groupKind === "varietal" ? (groupName || "Varietal") : (varietalsNow[0]?.name || "Varietal");
  const valveColor = groupKind === "valve" ? groupColor : (valvesNow[0]?.color || "#7d9a78");
  const varietalColor = groupKind === "varietal" ? groupColor : (varietalsNow[0]?.color || "#6e7f99");
  const actionOn = tab === "field" && tool !== "vine";
  const tallBar = tool === "box" || tool === "walk" || tool === "mark";
  const barsClass = tab !== "field" ? "" : areaEdit ? " is-bars-area" : actionOn ? (tallBar ? " is-bars-tall" : " is-bars-mid") : "";
  const bookTabRef = useRef<"home" | "data">("home");
  if (tab === "home" || tab === "data") bookTabRef.current = tab;
  const bookOn = tab === "home" || tab === "data";

  const shellClass = tab === "field" ? `app-shell is-field${barsClass}` : "app-shell";
  const accountName = book.user ? personLabel(book.user.displayName ?? "", book.user.primaryEmail ?? "") : "";
  const heldLook = book.ops.filter((op) => op.held).length;
  const saveLine = book.sessionOn ? signedInStatus(accountName || book.user?.primaryEmail || "", book.ops.length, heldLook) : null;
  const viewerLine = book.removed
    ? "You no longer have access to this farm."
    : book.role === "viewer" ? viewerPhoneLine(book.phoneOnlyCount) : null;
  const exportJson = () => {
    if (!doc) return;
    const saveLocal = () => download(`${doc.name}.json`, JSON.stringify(toTransfer(doc), null, 2), "application/json");
    const headers = new Headers();
    const token = getBearerToken();
    if (token) headers.set("authorization", `Bearer ${token}`);
    const device = peekDevice();
    if (device) {
      headers.set("x-fv-device", device.id);
      headers.set("x-fv-device-label", device.label);
      headers.set("x-fv-farm", readActiveFarmId(localStorage.getItem("fv.liveOwner") || ""));
    }
    void fetch(`/api/export?field=${encodeURIComponent(doc.id)}`, { headers, credentials: "include" })
      .then(async (response) => {
        if (response.status === 401) {
          setSignInAsk(true);
          return;
        }
        if (!response.ok) {
          saveLocal();
          return;
        }
        const body = await response.json();
        download(`${doc.name}.json`, JSON.stringify(body, null, 2), "application/json");
      })
      .catch(() => saveLocal());
  };

  return (
    <WarnProvider doc={doc} settings={book.settings} zone={fieldZone(doc, book.settings)}>
    <main className={shellClass}>
      {signInAsk ? (
        <Sheet
          title="Sign in to save"
          short
          onClose={() => setSignInAsk(false)}
          footer={<button type="button" className="btn btn-ghost btn-lg" onClick={() => setSignInAsk(false)}>Back</button>}
        >
          {GROK_PROVIDERS.map((provider) => (
            <button
              key={provider.providerId}
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => void signIn(provider.providerId, { callbackURL: "/", errorCallbackURL: "/?signin=failed" })}
            >
              Continue with {provider.label}
            </button>
          ))}
        </Sheet>
      ) : null}
      {signInFailedLine ? (
        <p className="note">{SIGN_IN_FAIL_LINE.replace(" Try again", " ")}<button type="button" className="text-btn" onClick={() => { void signIn(lastSignInProvider(), { callbackURL: "/", errorCallbackURL: SIGN_IN_ERROR_CALLBACK }); }}>Try again</button></p>
      ) : null}
      {viewerLine && (tab === "home" || tab === "data") ? <p className="note">{viewerLine}</p> : null}
      {storageFull ? <p className="banner" role="status">{storageFullMessage()}</p> : null}
      {notice && notice !== "You are offline" ? (
        <p className="toast" role="status">
          {notice}
          {noticeUndo ? <button type="button" className="text-btn" onClick={() => {
            const armed = resetUndoRef.current;
            resetUndoRef.current = null;
            setNotice("");
            setNoticeUndo(false);
            if (armed && armed.label === notice) {
              for (const id of armed.ids) {
                const field = book.fields.find((item) => item.id === id);
                if (!field) continue;
                const result = commit({ id: crypto.randomUUID(), fieldId: id, type: "field.restore", baseVersion: field.version });
                if (!result.ok) {
                  setNotice(result.reason || "Not saved");
                  return;
                }
                book.selectField(id);
              }
              return;
            }
            const flag = deletedFlagRef.current;
            deletedFlagRef.current = null;
            if (flag && doc && notice === "Removed") {
              const result = commit({
                id: crypto.randomUUID(),
                fieldId: doc.id,
                type: "scout.upsert",
                baseVersion: doc.version,
                log: flag,
              });
              if (!result.ok) setNotice(result.reason || "Not saved");
              return;
            }
            book.undo();
          }}>Undo</button> : null}
        </p>
      ) : null}
      {reportUndo ? (
        <FinishToast
          projectId={reportUndo.id}
          tone="bar"
          label={reportUndo.label}
          onUndo={(id) => {
            const current = reportUndoRef.current;
            if (!doc || !current || current.id !== id) return;
            commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "scout.upsert", baseVersion: doc.version, log: current.log });
            setReportUndo(null);
          }}
          onExpire={clearReportUndo}
        />
      ) : null}
      <div ref={tabScrollRef} className={bookOn ? "tab-scroll" : "tab-scroll is-off"}>
      <TabErrorBoundary tab={tab === "data" ? "data" : "home"}>
      {tab === "home" && doc ? (
        <div className="home-lead">
          <HomeAlerts
            products={stockItems.filter((item) => movements.some((row) => row.productId === item.productId)).map((item) => ({ productId: item.productId, name: item.name }))}
            movements={movements}
            levels={stockItems.map((item) => ({ productId: item.productId, level: reorder[item.productId] ?? null, unit: item.unit }))}
          />
          <button type="button" className="season-report" onClick={() => setReportOpen(true)}>Season report</button>
        </div>
      ) : null}
      <div className={bookOn ? "fx-hold" : "fx-hold is-off"}>
        <FocusHost
          visible={bookOn}
          tab={tab === "field" ? (holdRoute ? "data" : "home") : bookOn ? tab : bookTabRef.current}
          doc={doc}
          fields={activeFields(book.fields)}
          settings={viewSettings}
          today={today}
          zone={zone}
          editor={book.editor}
          admin={book.admin}
          hydrated={book.hydrated}
          role={book.roleReady ? book.role : null}
          userName={book.user ? personLabel(book.user.displayName ?? "", book.user.primaryEmail ?? "") : "Sign in"}
          userEmail={book.user?.primaryEmail ?? ""}
          signedIn={!!book.user}
          owner={book.owner}
          rejectedCount={book.rejected.length}
          onBackup={() => book.backup()}
          onRestoreBackup={(data: unknown) => { book.mergeRestore(data); }}
          onResetDone={(ids: string[]) => {
            const label = resetToast(ids.length);
            resetUndoRef.current = { ids, label };
            setNoticeUndo(true);
            setNotice(label);
          }}
          saveLine={saveLine}
          onOpenPending={() => setSheet("pending")}
          viewerLine={viewerLine}
          members={book.members}
          invites={book.invites}
          requests={book.requests}
          requestStatus={book.requestStatus}
          lastActive={book.lastActive}
          farms={book.farms}
          farmPaid={book.farm ? book.farm.paid : null}
          insightUnlocked={insightUnlocked}
          setInsightUnlocked={setInsightUnlocked}
          inviteFarmId={book.farm ? book.farm.id : ""}
          inviteFarmName={book.farm ? book.farm.name : ""}
          onSwitchFarm={book.switchFarm}
          onNewFarm={book.newFarm}
          userId={book.user?.id ?? ""}
          ownerId={book.ownerId}
          ops={book.ops}
          trash={book.trash}
          days={resolvedWeather}
          weatherAt={weather.snapshot?.fetchedAt ?? null}
          weatherNote={weather.note}
          currentF={weather.snapshot?.currentF ?? null}
          station={weather.snapshot?.label ?? ""}
          syncLabel={syncShort}
          onSync={() => { if (pill.openPending) setSheet("pending"); else setOpenRoute({ name: "changes" }); }}
          queued={counts.queued}
          offline={offline}
          waiting={waiting}
          openFieldId={focusFieldId}
          onOpenFieldConsumed={() => setFocusFieldId(null)}
          onCommit={commit}
          onActive={book.selectField}
          onNewField={() => setSheet("newfield")}
          onSettings={(next: Parameters<typeof book.updateSettings>[0]) => { void book.updateSettings(next); }}
          onRefreshPeople={() => { void book.refreshMembers(); }}
          onRestore={(id: string) => {
            const field = book.trash.find((item) => item.id === id);
            if (!field) return;
            const result = commit({ id: crypto.randomUUID(), fieldId: id, type: "field.restore", baseVersion: field.version });
            if (result.ok) book.selectField(id);
            else fail(result);
          }}
          onExportJson={exportJson}
          onExportCsv={() => { setExportScope("field"); setTab("data"); setDataView("export"); }}
          onOpenExport={(scope?: string) => { setExportScope(scope || "field"); setTab("data"); setDataView("export"); }}
          onImport={() => fileRef.current?.click()}
          onSignOut={() => {
            if (waitingChangeCount(book.ops, book.fields) > 0) setSignOutAsk(true);
            else {
              switchLiveAccount("");
              clearDeviceUser();
              void signOut("/login");
            }
          }}
          onSignIn={() => { window.location.assign("/login"); }}
          onEnsureYear={weather.ensureYear}
          holdRoute={holdRoute}
          openRoute={openRoute}
          onOpenRouteConsumed={() => setOpenRoute(null)}
          seedVarietalId={
            areaEdit?.kind === "varietal"
              ? areaEdit.id
              : doc && showVarietals && cursor
                ? (cellIds(doc, cursor.r, cursor.v).varietalId || undefined)
                : undefined
          }
          boxCells={boxCells}
          onOpenMap={() => setTab("field")}
          onPickOnMap={(apply: (pin: { label: string; row?: number; vine?: number; varietalId?: string; valveId?: string; cells?: { r: number; v: number }[] }) => void) => {
            setMapPin(null);
            setMapPick(() => (pin: { label: string; row?: number; vine?: number; varietalId?: string; valveId?: string; cells?: { r: number; v: number }[] }) => {
              apply(pin);
              setMapPick(null);
              setMapPin(null);
              setTab("home");
            });
            setTab("field");
          }}
          onPickSoilSpot={(pick: SoilSpotHandlers) => setSpotPick(pick)}
          onEditArea={beginArea}
          onShowOnMap={(keys: Parameters<typeof showKeysOnMap>[0], opts: Parameters<typeof showKeysOnMap>[1]) => showKeysOnMap(keys, opts)}
          onExportLaborCsv={() => { setExportScope("field"); setTab("data"); setDataView("export"); }}
          onExportCensusCsv={() => { if (doc) download(`${doc.name}-census.csv`, censusToCsv(doc), "text/csv"); }}
          onAddValve={() => openCreate("valve")}
          onAddVarietal={() => openCreate("varietal")}
          onTestVarietal={(id: string) => { setSoilFocus({ zoneId: id, nonce: Date.now() }); setTab("soil"); }}
          onOpenPlan={(id: string) => { setPlanScope(id); setTab("soil"); }}
          onOpenPlanLab={(kind: "soil" | "tissue", id: string) => { setPlanScope(id); setPlanLab({ kind, scopeId: id, nonce: Date.now() }); /* stay on the current tab */ }}
          onOpenWaterPlan={() => { setWaterAsk((n) => n + 1); setTab("soil"); }}
          dataView={dataView}
          compareYear={compareYear}
          onDataView={(view: Place["data"], year?: number) => {
            setTab("data");
            setDataView(view);
            if (view === "compare") setCompareYear(year ?? null);
          }}
          onOpenWeatherView={(view: "year" | "gauge" | "alerts") => { setWeatherView(view); setSheet("weather"); }}
          onOpenStock={(productId?: string) => {
            setStockLog(false);
            setStockEdit(null);
            setStockProductId(productId ?? null);
            setTab("stock");
          }}
          soilRunId={homeSoilRun}
          onSoilRunConsumed={() => setHomeSoilRun(null)}
          shellTab={tab}
        />
      </div>
      </TabErrorBoundary>
      </div>
      <div
        className={tab === "field" || spotPick ? "field-pane" : "field-pane is-hidden"}
        style={spotOver ? { position: "fixed", top: 0, left: 0, right: 0, bottom: "calc(var(--tabbar-h) + var(--safe-bottom))", zIndex: 45, background: "#0C0E0C" } : undefined}
      >
      <TabErrorBoundary tab="field">
        <div
          className="map-frame vine-map"
          tabIndex={0}
          role="application"
          aria-roledescription="vine map"
          aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Enter"
          aria-describedby="map-keys"
          aria-label={doc ? `${fieldLabel(doc)}. ${summary}` : summary}
          onPointerDown={(event) => {
            const target = event.target as HTMLElement | null;
            if (!target) return;
            const tag = target.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || target.isContentEditable) return;
            event.currentTarget.focus();
          }}
        >
          {mapPick && !spotPick ? (
            <div className="fv-pick" role="status">
              <span><b>Pick location</b> · tap a vine or zone</span>
              <button type="button" onClick={() => { setMapPick(null); setMapPin(null); setTab("home"); }}>Cancel</button>
            </div>
          ) : null}
          {mapPick && mapPin && !spotPick ? (
            <button type="button" className="fv-pick-use" onClick={() => mapPick(mapPin)}>Use {mapPin.label}</button>
          ) : null}
          {spotPick ? (
            <div className="spot-pick-bar">
              <button type="button" className="spot-pick-clear" onClick={() => finishSpot("cancel")}>Cancel</button>
              <button type="button" className="spot-pick-clear" onClick={() => finishSpot("clear")}>Clear</button>
              <button type="button" className="spot-pick-done" disabled={!(spotPick.row && spotPick.vine)} onClick={() => finishSpot("done")}>Done</button>
            </div>
          ) : null}
          {mapOn && doc ? (
            <MapCanvas
              ref={mapRef}
              doc={doc}
              tool={tool}
              showValves={showValves}
              showVarietals={showVarietals}
              showCounts={showCounts}
              showMini={showMini}
              selection={selection}
              cursor={cursor}
              pin={spotPick && spotPick.row && spotPick.vine ? { r: spotPick.row, v: spotPick.vine } : null}
              previewEdges={previewEdges}
              walk={tool === "walk" ? cursor : null}
              walkDir={walkDir}
              snake={snake}
              walkTurn={rowPhase === "done"}
              walked={walked}
              walkBox={tool === "walk" ? walkBox : null}
              flagged={tool === "walk" && walkMode === "flag" ? flagKeys : mapFlaggedKeys}
              boxGesture={
                spotPick
                  ? "pan"
                  : areaEdit
                  ? (boxMode === "cut" || boxMode === "add" ? boxMode : selection.length === 0 ? "draw" : "pan")
                  : tool === "box" && boxMenu && (boxMode === "cut" || boxMode === "add" || boxMode === "scatter")
                    ? boxMode
                    : tool === "box" && selection.length === 0
                      ? "draw"
                      : "pan"
              }
              boxLive={selection.length > 0}
              expandBand={expand ? expandBandOf(doc, expand) : null}
              onTap={onTap}
              onMiss={() => {
                if (spotPick) return;
                if (!vine) return;
                setVine(null);
                setTrayPanel(null);
                setCursor(null);
              }}
              onSelect={(keys) => { if (spotPick) return; onMapSelect(keys); }}
              onResizeStart={resizeBoxStart}
              onResize={resizeBox}
              onClearBox={clearBox}
              onEdgeDrag={book.editor ? setPreviewEdges : undefined}
              onEdgeReject={(reason) => setNotice(reason)}
              onLabelTap={(kind, id, at) => {
                if (spotPick) return;
                if (mapPick && doc) {
                  const name = kind === "varietal"
                    ? (doc.varietals.find((item) => item.id === id)?.name || "Zone")
                    : (doc.valves.find((item) => item.id === id)?.name || "Zone");
                  setMapPin({
                    label: name,
                    varietalId: kind === "varietal" ? id : "",
                    valveId: kind === "valve" ? id : "",
                    cells: [],
                  });
                  return;
                }
                setLabelTap({ kind, id, at });
              }}
              labelOpen={!!labelTap}
              onLabelClose={() => setLabelTap(null)}
              rulerOn={sheet == null && !areaEdit}
              onRulerCommit={() => { setTool("box"); setBoxMenu(false); setPopover(null); }}
            />
          ) : fieldsReady === "no" ? (
            <div className="nf-empty-wrap">
              <NoFieldCard onNew={() => setSheet("newfield")} signedIn={!!book.user} />
            </div>
          ) : (
            <div className="empty">
              <p>Opening saved field</p>
            </div>
          )}
          {doc && book.editor && doc.varietals.every((item) => !!item.deletedAt) && !vine && !trayPanel && !areaEdit && tool !== "walk" && sheet == null && popover == null ? (
            <div className="nf-first">
              <p>Mark the vines, then save them as a varietal.</p>
              <button type="button" className="nf-first-btn" onClick={openFirstVarietal}>+ New varietal</button>
            </div>
          ) : null}
          <header
            className="fv-float"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              minWidth: 0,
              width: "100%",
              boxSizing: "border-box",
              flexWrap: "nowrap",
              padding: "0 4px",
            }}
          >
            {areaEdit && !spotPick ? (
              <div className="area-banner" role="status" style={{ flex: "1 1 auto", minWidth: 0 }}>
                <i className={`area-mark ${areaEdit.kind === "varietal" ? "is-zig" : "is-line"}`} />
                <span>Editing {areaEdit.kind === "valve" ? "Valve" : "Varietal"}: <b>{areaEdit.name}</b></span>
                <button type="button" aria-label="Discard" onClick={discardArea}><X size={18} /></button>
              </div>
            ) : (
              <div style={{ flex: "1 1 auto", minWidth: 0 }}>
                <FieldHeader
                  name={doc ? fieldLabel(doc) : "No field"}
                  live={fieldTally?.live ?? 0}
                  dead={fieldTally?.dead ?? 0}
                  onOpenField={() => setPopover(popover === "field" ? null : "field")}
                  onNewSite={() => setSheet("newfield")}
                  showCounts={!!doc}
                />
              </div>
            )}
            {doc ? <button type="button" className="fv-fit" aria-label="Fit field" onClick={() => mapRef.current?.fit()} style={{ flex: "0 0 auto" }}><Scan size={18} /></button> : null}
          </header>
          <div style={{ position: "absolute", top: 52, left: 8, right: 8, zIndex: 6, pointerEvents: "none" }}>
            <BlockReiPhi
              reiUntil={doc ? (clearance[doc.id]?.reiUntil ?? null) : null}
              phiUntil={doc ? (clearance[doc.id]?.phiUntil ?? null) : null}
              today={today}
            />
          </div>
          <MapFrostNote hidden={!!areaEdit || popover != null} />
          {popover === "field" ? (
            <div className="fv-pop is-fields" role="dialog" aria-label="Fields">
              <div className="fv-fieldlist">
                {menuFields.map((field) => {
                  const current = field.id === doc?.id;
                  return (
                    <button
                      key={field.id}
                      type="button"
                      className="fv-fieldrow"
                      data-field-id={field.id}
                      aria-current={current ? "true" : undefined}
                      onClick={() => {
                        book.selectField(field.id);
                        setPopover(null);
                      }}
                    >
                      <span>
                        <strong>{field.name}</strong>
                        <span className="t-caption">{fieldMenuMeta(field, viewSettings)}</span>
                      </span>
                      {current ? <Check size={18} aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
              <button type="button" className="fv-newfield" onClick={() => { setPopover(null); setSheet("newfield"); }}>+ New field</button>
              {book.editor ? (
                <button type="button" className="menu-row" disabled={!doc} onClick={() => {
                  setPopover(null);
                  setBoxMenu(false);
                  if (tool === "walk") endWalk();
                  setExpand({ kind: "rows", where: "bottom", count: 1, review: false });
                  setExpandText("1");
                }}>
                  <Expand size={18} aria-hidden="true" /> Expand field
                </button>
              ) : null}
              <button type="button" className="menu-row" aria-pressed={tool === "edges"} disabled={!doc} onClick={() => { setPopover(null); setTool("edges"); }}>
                <ArrowLeftRight size={18} aria-hidden="true" /> Move row ends (Edges)
              </button>
              <button type="button" className="menu-row" disabled={!doc} onClick={() => { setPopover(null); setFieldSetup(true); }}>
                <Settings size={18} aria-hidden="true" /> Field setup
              </button>
              <button type="button" className="menu-row wh-sched" disabled={!doc} onClick={() => {
                setPopover(null);
                setWaterAsk((n) => n + 1);
                setTab("soil");
              }}>
                <Droplets size={18} aria-hidden="true" /> Water schedule
                <span className="wh-go">Plan ›</span>
              </button>
            </div>
          ) : null}
          {popover === "key" && fieldTally ? (
            <div className="fv-pop is-key" role="dialog" aria-label="Key">
              {PAINTS.map((state) => (
                <p key={state}><i className={`swatch swatch-${state}`} />{STATE_LABEL[state]}<b>{comma(fieldTally[state])}</b></p>
              ))}
              <p><i className="post-ico" />Post<b>{comma(postCount)}</b></p>
            </div>
          ) : null}
          {(mapFlaggedTitle || (tool === "walk" && walkMode === "flag")) ? (
            <div className="view-report" role="status">
              <i className="view-report-flag" aria-hidden="true"><Flag size={16} /></i>
              <span>
                <b>Viewing report: {mapFlaggedTitle || flagWalkTitle(flagTitle)}</b>
                <small>{(tool === "walk" && walkMode === "flag" ? flagKeys.length : mapFlaggedKeys.length)} flagged</small>
              </span>
              <button type="button" aria-label="Close report" onClick={() => {
                if (mapFlaggedTitle) hideReportMarks();
                else {
                  setFlagKeys([]);
                  flagKeysRef.current = [];
                  setMapFlaggedKeys([]);
                  setWalkMode("walk");
                  setFlagSaveOpen(false);
                }
              }}><X size={16} /></button>
            </div>
          ) : null}
          {activeCountTally && tool !== "walk" && !expand && !mapFlaggedTitle ? (
            <aside className="map-count" aria-label={selection.length > 0 ? "Box count" : "Field count"}>
              <div className="map-count-head">
                <div>
                  <strong>{selection.length > 0 ? "Box count" : "Field count"}</strong>
                  {boxArea ? <small>{boxArea}</small> : null}
                </div>
                <button type="button" className="map-count-close" aria-label="Close count" onClick={() => setShowCounts(false)}>
                  <X size={16} />
                </button>
              </div>
              <div className="map-count-totals">
                <div className="map-count-hero">
                  <span>Spaces</span>
                  <b>{comma(activeCountTally.spaces)}</b>
                </div>
                <div className="map-count-sub">
                  <span>Vines (Live+Weak+Dead+Young)</span>
                  <b>{comma(activeCountTally.vines)}</b>
                </div>
              </div>
              {doc && selection.length > 0 ? (() => {
                const vIds = new Set<string>();
                const varIds = new Set<string>();
                for (const key of selection) {
                  const c = parseCellKey(key);
                  if (!c) continue;
                  if (!isFieldSpace(doc, c.r, c.v)) continue;
                  const ids = cellIds(doc, c.r, c.v);
                  if (ids.valveId) vIds.add(ids.valveId);
                  if (ids.varietalId) varIds.add(ids.varietalId);
                }
                const boxValves = activeValves(doc).filter((v) => vIds.has(v.id));
                const boxVars = activeVarietals(doc).filter((v) => varIds.has(v.id));
                if (boxValves.length === 0 && boxVars.length === 0) return null;
                return (
                  <div className="map-count-groups" style={{ marginTop: 6, paddingTop: 6, borderTop: "1px solid rgba(255,255,255,0.12)", display: "flex", flexWrap: "wrap", gap: 4 }}>
                    {boxValves.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        className="dock-toggle"
                        style={{ fontSize: 11, padding: "2px 6px" }}
                        onClick={() => showKeysOnMap(entityKeys(doc, "valve", v.id), { showValves: true })}
                      >
                        {v.name}
                      </button>
                    ))}
                    {boxVars.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        className="dock-toggle"
                        style={{ fontSize: 11, padding: "2px 6px" }}
                        onClick={() => showKeysOnMap(entityKeys(doc, "varietal", v.id), { showVarietals: true })}
                      >
                        {v.name}
                      </button>
                    ))}
                  </div>
                );
              })() : null}
              <div className="map-count-list" role="list" aria-label="Count by category">
                {(() => {
                  const shares = statusShares(activeCountTally);
                  const rows = [
                    { key: "live", label: "Live", count: activeCountTally.live, share: `${shares.live.text}%` },
                    { key: "stunted", label: "Weak", count: activeCountTally.stunted, share: `${shares.stunted.text}%` },
                    { key: "dead", label: "Dead", count: activeCountTally.dead, share: `${shares.dead.text}%` },
                    { key: "baby", label: "Young", count: activeCountTally.young, share: `${shares.young.text}%` },
                    { key: "vacant", label: "Empty", count: activeCountTally.empty, share: `${shares.empty.text}%` },
                  ] as const;
                  return rows.map((row) => (
                    <p key={row.key} role="listitem">
                      <i className={`swatch swatch-${row.key}`} />
                      <span>{row.label}</span>
                      <em>{row.share}</em>
                      <b>{comma(row.count)}</b>
                    </p>
                  ));
                })()}
                <p className="is-planted" role="listitem">
                  <span>Planted</span>
                  <small>Live+Weak+Young</small>
                  <em>{statusShares(activeCountTally).planted.text}%</em>
                  <span>{comma(activeCountTally.live + activeCountTally.stunted + activeCountTally.young)}</span>
                </p>
                {activeCountTally.outside > 0 ? (
                  <p role="listitem" className="is-muted">
                    <i className="swatch swatch-black" />
                    <span>Outside row edges</span>
                    <em>—</em>
                    <b>{comma(activeCountTally.outside)}</b>
                  </p>
                ) : null}
              </div>
              {boxGroupBreakdown.varietals.length > 0 ? (
                <div className="map-count-groups">
                  <span className="map-count-sect">Varietals in this box</span>
                  {boxGroupBreakdown.varietals.map((item) => (
                    <p key={item.id}>
                      <i className="swatch" style={{ background: item.color }} />
                      <span>{item.name}</span>
                      <b>{comma(item.count)}</b>
                    </p>
                  ))}
                </div>
              ) : null}
              {boxGroupBreakdown.valves.length > 0 ? (
                <div className="map-count-groups">
                  <span className="map-count-sect">Valves in this box</span>
                  {boxGroupBreakdown.valves.map((item) => (
                    <p key={item.id}>
                      <i className="swatch" style={{ background: item.color }} />
                      <span>{item.name}</span>
                      <b>{comma(item.count)}</b>
                    </p>
                  ))}
                </div>
              ) : null}
            </aside>
          ) : null}
          {doc && expand && tool !== "walk" && !areaEdit && !spotPick ? (
            <section className="xp" aria-label="Expand field">
              <header className="xp-head">
                <span>{expandHead}</span>
                {expand.review ? (
                  <button type="button" className="xp-back" onClick={() => setExpand({ ...expand, review: false })}>Back</button>
                ) : (
                  <button type="button" className="xp-review" disabled={!expandGrown?.ok} onClick={() => setExpand({ ...expand, review: true })}>Review</button>
                )}
                <button type="button" className="xp-x" aria-label="Close expand" onClick={() => setExpand(null)}><X size={18} /></button>
              </header>
              {expand.review && expand.kind && expandGrown?.ok && expandAcre ? (
                <>
                  <p className="xp-q">Add {expand.count} {expandNoun(expand)} {expandWhere(expand)}?</p>
                  <p className="xp-body">Adds {expandSpotsN.toLocaleString("en-US")} vine spots · {expandAcre.line}</p>
                  <p className="xp-body">New cells start Empty. Existing data untouched.</p>
                  {expandWarn ? <p className="xp-body">{expandWarn}</p> : null}
                  <p className="xp-note">To shorten rows, place Edges.</p>
                  <button type="button" className="xp-go" disabled={!book.editor} onClick={() => {
                    const spec = expandSpec(expand);
                    const result = commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "field.expand", baseVersion: doc.version, ...spec });
                    if (result.ok) setExpand(null);
                  }}>Add {expand.count} {expandNoun(expand)}</button>
                  <p className="xp-size">{expand.kind === "vines" ? `${doc.vinesPerRow} → ${doc.vinesPerRow + expand.count} vines` : `${doc.rows} → ${doc.rows + expand.count} rows`}</p>
                </>
              ) : (
                <>
                  <div className="xp-seg" role="group" aria-label="What to add">
                    <button type="button" aria-pressed={expand.kind === "rows"} onClick={() => setExpand({ ...expand, kind: "rows", where: expand.where === "top" || expand.where === "bottom" ? expand.where : "bottom" })}>Add rows</button>
                    <button type="button" aria-pressed={expand.kind === "vines"} onClick={() => setExpand({ ...expand, kind: "vines", where: expand.where === "start" || expand.where === "end" ? expand.where : "end" })}>Add vines</button>
                  </div>
                  <div className="xp-seg" role="group" aria-label="Where">
                    {expand.kind === "vines" ? (
                      <>
                        <button type="button" aria-pressed={expand.where === "start"} onClick={() => setExpand({ ...expand, where: "start" })}>At the start</button>
                        <button type="button" aria-pressed={expand.where === "end"} onClick={() => setExpand({ ...expand, where: "end" })}>At the end</button>
                      </>
                    ) : (
                      <>
                        <button type="button" aria-pressed={expand.where === "top"} onClick={() => setExpand({ ...expand, where: "top" })}>At the top</button>
                        <button type="button" aria-pressed={expand.where === "bottom"} onClick={() => setExpand({ ...expand, where: "bottom" })}>At the bottom</button>
                      </>
                    )}
                  </div>
                  <div className="xp-count">
                    <span>Count</span>
                    <button type="button" aria-label="Fewer" onClick={() => {
                      const cap = expand.kind === "vines" ? Math.max(0, Math.max(doc.vinesPerRow, FIELD_SIZE_CAP) - doc.vinesPerRow) : Math.max(0, Math.max(doc.rows, FIELD_SIZE_CAP) - doc.rows);
                      const next = Math.min(cap, Math.max(cap > 0 ? 1 : 0, (Number(expandText) || expand.count || 1) - 1));
                      setExpandNote("");
                      setExpandText(String(next));
                      setExpand({ ...expand, count: next });
                    }}>−</button>
                    <input
                      aria-label="Count"
                      inputMode="decimal"
                      value={expandText}
                      onChange={(event) => {
                        const digits = event.target.value.replace(/\D/g, "").slice(0, 3);
                        const n = digits === "" ? 0 : Number(digits);
                        const cap = expand.kind === "vines" ? Math.max(0, Math.max(doc.vinesPerRow, FIELD_SIZE_CAP) - doc.vinesPerRow) : Math.max(0, Math.max(doc.rows, FIELD_SIZE_CAP) - doc.rows);
                        if (n > cap) setExpandNote(expand.kind === "vines" ? "Max 120 vines per row." : "Max 120 rows.");
                        else setExpandNote("");
                        const shown = n > cap ? cap : n;
                        setExpandText(shown ? String(shown) : digits);
                        setExpand({ ...expand, count: shown >= 1 && shown <= cap ? shown : 0 });
                      }}
                    />
                    <button type="button" aria-label="More" onClick={() => {
                      const cap = expand.kind === "vines" ? Math.max(0, Math.max(doc.vinesPerRow, FIELD_SIZE_CAP) - doc.vinesPerRow) : Math.max(0, Math.max(doc.rows, FIELD_SIZE_CAP) - doc.rows);
                      const current = Number(expandText) || 0;
                      if (current >= cap) {
                        setExpandNote(expand.kind === "vines" ? "Max 120 vines per row." : "Max 120 rows.");
                        return;
                      }
                      setExpandNote("");
                      const next = Math.min(cap, Math.max(1, current + 1));
                      setExpandText(String(next));
                      setExpand({ ...expand, count: next });
                    }}>+</button>
                  </div>
                  {expandNote ? <p className="xp-note">{expandNote}</p> : null}
                  <p className="xp-status">Preview · cyan = new {expandBandLabel(doc, expand) || "—"}<br /><em>not saved yet</em></p>
                </>
              )}
            </section>
          ) : null}
          {doc && tool === "walk" && cursor && !spotPick ? (
            <section className="walk-panel" aria-label="Walk">
              {walkMode === "flag" && flagSaveOpen ? (
                <div className="flag-save-sheet">
                  <div className="flag-save-top">
                    <b>Save flag walk report</b>
                    <span><i className="swatch swatch-flag-dot" />{flagKeys.length} {flagKeys.length === 1 ? "plant" : "plants"} flagged · {formatDay(today)}</span>
                  </div>
                  <div className="flag-save-title-row">
                    <input
                      type="text"
                      className="flag-save-input"
                      aria-label="Report title"
                      placeholder="Flag walk"
                      maxLength={60}
                      value={flagTitle}
                      onChange={(event) => setFlagTitle(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          saveFlagWalkReport();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="flag-tag-link"
                      aria-expanded={flagTagsOpen}
                      onClick={() => setFlagTagsOpen((open) => !open)}
                    >
                      {flagTagsOpen ? "− Nutrient tag" : "+ Nutrient tag"}
                    </button>
                  </div>
                  {flagTagsOpen ? (
                    <div className="flag-tag-row">
                      <FlagTagPicker
                        selected={flagNutrientTags}
                        onToggle={(tag) =>
                          setFlagNutrientTags((prev) =>
                            prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag],
                          )
                        }
                      />
                    </div>
                  ) : null}
                  <div className="flag-save-actions">
                    <button type="button" className="flag-back-btn" onClick={() => setFlagSaveOpen(false)}>Keep walking</button>
                    <button type="button" className="flag-confirm-btn" onClick={saveFlagWalkReport}>Save to Data › Field</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="walk-row1">
                    <button type="button" className="walk-x" aria-label="End walk" onClick={endWalk}><X size={20} /></button>
                    <div className="walk-where">
                      {rowPhase === "done" ? (
                        <p>Row {cursor.r} done <Check size={14} aria-hidden="true" /></p>
                      ) : (
                        <p>Row {cursor.r}/{doc.rows} · Vine {cursor.v}/{doc.vinesPerRow}</p>
                      )}
                      {walkMode === "flag" ? (
                        <p className="walk-dots">
                          <i className="swatch swatch-flag-dot" />{flagKeys.length} {flagKeys.length === 1 ? "plant" : "plants"} flagged
                        </p>
                      ) : walkRow ? (
                        <p className="walk-dots">
                          <i className="swatch swatch-live" />{walkRow.live}
                          {walkRow.stunted ? <><i className="swatch swatch-stunted" />{walkRow.stunted}</> : null}
                          <i className="swatch swatch-dead" />{walkRow.dead}
                          {walkRow.baby ? <><i className="swatch swatch-baby" />{walkRow.baby}</> : null}
                          {walkRow.vacant ? <><i className="swatch swatch-vacant" />{walkRow.vacant}</> : null}
                        </p>
                      ) : null}
                      {walkPost ? (
                        <p className="walk-post">
                          <i className="tp-glyph" aria-hidden="true" />
                          <b>{postHintLabel(walkPost)}</b>·<span>vine {walkPost.vine} after post</span>
                        </p>
                      ) : null}
                    </div>
                    <div className="walk-mode-seg" role="group" aria-label="Walk mode">
                      <button type="button" aria-pressed={walkMode === "walk" && !reportPick} onClick={() => { setWalkMode("walk"); setFlagSaveOpen(false); setReportPick(false); }}>Walk</button>
                      <button type="button" aria-pressed={walkMode === "flag" || reportPick} onClick={() => {
                        if (openReportId || mapFlaggedTitle) {
                          setReportPick(false);
                          setWalkMode("flag");
                          return;
                        }
                        if (walkMode !== "flag") setReportPick(true);
                      }}>Flag</button>
                    </div>
                    {walkMode === "walk" ? (
                      <button type="button" className="walk-x" aria-label="Walk options" aria-expanded={popover === "walkmenu"} onClick={() => setPopover(popover === "walkmenu" ? null : "walkmenu")}><MoreHorizontal size={20} /></button>
                    ) : null}
                  </div>
                  {reportPick && walkMode !== "flag" ? (
                    <div className="flag-pick" aria-label="Saved reports">
                      <div className="flag-pick-list">
                        {savedFlagReports(doc.scouts).length === 0 ? <p>No saved reports</p> : savedFlagReports(doc.scouts).map((item) => (
                          <button key={item.id} type="button" onClick={() => openSavedReport(item.id, true)}>
                            <b>{item.name}{item.tags && item.tags.length > 0 ? <FlagTagChips tags={item.tags} /> : null}</b>
                            <span>{item.count} flagged · {formatDay(item.date)}</span>
                          </button>
                        ))}
                      </div>
                      <button type="button" className="flag-confirm-btn" onClick={() => {
                        setReportPick(false);
                        setWalkMode("flag");
                        setFlagSaveOpen(false);
                        setFlagTitle("");
                        setFlagNutrientTags([]);
                        setFlagTagsOpen(false);
                        setFlagKeys([]);
                        flagKeysRef.current = [];
                        setMapFlaggedKeys([]);
                        setMapFlaggedTitle(null);
                        setOpenReportId(null);
                        openReportRef.current = null;
                      }}>New report</button>
                    </div>
                  ) : walkMode === "flag" ? (
                    <div className="flag-action-row">
                      <button type="button" className="flag-main-btn" onClick={flagCurrentPlant}>
                        <i className="swatch swatch-flag-dot" />Flag plant →
                      </button>
                      <button
                        type="button"
                        className="flag-unflag-btn"
                        disabled={!flagKeys.includes(cellKey(cursor.r, cursor.v))}
                        onClick={unflagCurrentPlant}
                      >
                        Unflag
                      </button>
                    </div>
                  ) : (
                    <div className="walk-tiles">
                      {(["live", "stunted", "dead", "baby", "vacant"] as const).map((state) => (
                        <button key={state} type="button" className={`walk-tile tile-${state}`} disabled={!canMark || rowPhase === "done"} onClick={() => recordWalk(state)}>
                          <i className={`swatch swatch-${state}`} />
                          {STATE_LABEL[state]}
                        </button>
                      ))}
                    </div>
                  )}
                  {reportPick && walkMode !== "flag" ? null : (
                  <div className="walk-row3">
                    <button type="button" className="walk-prev" aria-label="Previous" onClick={prevWalk}><ArrowLeft size={20} /></button>
                    <div className="walk-dir" role="group" aria-label="Walk direction">
                      <button type="button" aria-pressed={walkDir < 0} aria-label="Walk left" onClick={() => { setWalkDir(-1); setRowPhase("along"); }}><ArrowLeft size={20} /></button>
                      <button type="button" aria-pressed={walkDir > 0} aria-label="Walk right" onClick={() => { setWalkDir(1); setRowPhase("along"); }}><ArrowRight size={20} /></button>
                    </div>
                    {walkMode === "flag" ? (
                      <button
                        type="button"
                        className="walk-save-report"
                        disabled={flagKeys.length === 0}
                        onClick={() => {
                          if (!flagTitle.trim()) setFlagTitle("");
                          setFlagSaveOpen(true);
                        }}
                      >
                        Save report
                      </button>
                    ) : walkHist.length > 0 ? (
                      <p className="walk-pill">
                        {lastMark ? (
                          <>
                            <i className={`swatch swatch-${lastMark.state}`} />
                            <span>Vine {lastMark.v}: {stateName(lastMark.state)}</span>
                          </>
                        ) : null}
                        <button type="button" onClick={undoWalk}>Undo</button>
                      </p>
                    ) : null}
                    <button type="button" className={`walk-skip${walkMode === "flag" || lastMark ? "" : " is-wide"}`} onClick={skipWalk}>
                      {skipLabel}{rowPhase === "done" ? "" : " →"}
                    </button>
                  </div>
                  )}
                </>
              )}
            </section>
          ) : null}
          {doc && areaEdit && !spotPick ? (
            <nav className="map-dock is-area" aria-label="Edit area">
              <button type="button" className="tool-main" aria-pressed={boxMode === "replace"} onClick={() => setBoxMode("replace")}>
                <span className="tool-ico"><SquareDashed size={18} />{selection.length ? <i className="tool-badge">{compactCount(selection.length)}</i> : null}</span>
                Box
              </button>
              <button type="button" className="tool-main" aria-pressed={boxMode === "add"} onClick={() => setBoxMode("add")}><SquarePlus size={18} />Add</button>
              <button type="button" className="tool-main" aria-pressed={boxMode === "cut"} onClick={() => setBoxMode("cut")}><Scissors size={18} />Cut</button>
              <button type="button" className="tool-main" disabled={areaHist.length === 0} onClick={() => {
                const prev = areaHist[areaHist.length - 1];
                if (!prev) return;
                setAreaHist((list) => list.slice(0, -1));
                setSelection(prev);
              }}><Undo2 size={18} />Undo</button>
              <button type="button" className="area-save" onClick={saveArea}>Save area</button>
            </nav>
          ) : null}
          {doc && vine && tool !== "walk" && !areaEdit && !spotPick ? (
            <VineTray
              doc={doc}
              cell={vine}
              editor={canMark}
              today={today}
              settings={viewSettings}
              planSeason={viewSeason(doc, today)}
              panel={trayPanel}
              report={mapFlaggedTitle ? {
                name: mapFlaggedTitle,
                date: (openReportId ? doc.scouts.find((item) => item.id === openReportId)?.date : today) || today,
                member: (flagKeysRef.current.length ? flagKeysRef.current : mapFlaggedKeys).includes(cellKey(vine.r, vine.v)),
              } : null}
              onClose={() => { setVine(null); setTrayPanel(null); setCursor(null); }}
              onPick={(name) => {
                if (name === "flag" && (mapFlaggedTitle || openReportId)) toggleVineFlag(vine);
                setTrayPanel(name);
              }}
              onStartFlag={() => startFlagFromTray(vine)}
              onOpenReport={(id) => openSavedReport(id)}
              onState={(state) => { paintKeys([cellKey(vine.r, vine.v)], state); }}
              onPlantedDate={(iso) => {
                const state = stateAt(doc, vine.r, vine.v);
                const clientId = crypto.randomUUID();
                fail(commit({
                  id: clientId,
                  clientId,
                  fieldId: doc.id,
                  type: "paint",
                  baseVersion: doc.version,
                  season: currentFieldSeason(doc, readStageLog(), today),
                  cells: [{ r: vine.r, v: vine.v, state, before: state, plantedOn: iso, keepPlanted: true }],
                  proofKind: "mark",
                }));
              }}
              onSaveNote={(noteText) => {
                const ids = cellIds(doc, vine.r, vine.v);
                fail(commit({
                  id: crypto.randomUUID(),
                  fieldId: doc.id,
                  type: "scout.upsert",
                  baseVersion: doc.version,
                  log: {
                    id: crypto.randomUUID(),
                    kind: "event",
                    date: today,
                    scope: "vines",
                    varietalId: ids.varietalId,
                    valveId: ids.valveId,
                    cells: [{ r: vine.r, v: vine.v }],
                    note: noteText,
                    photos: [],
                    pest: "",
                    pestOther: "",
                    severityMode: "",
                    incidencePct: null,
                    severityPct: null,
                    scale: null,
                    replant: "",
                  },
                }));
              }}
              onOpenVarietal={(id) => {
                setOpenRoute({ name: "varietal", id, seg: "details" });
                setHoldRoute(true);
                setTab("data");
                setNavFromField(true);
              }}
              onOpenValve={(id) => {
                setOpenRoute({ name: "valve", id });
                setHoldRoute(true);
                setTab("data");
                setNavFromField(true);
              }}
              onLogRun={() => {
                const valveId = doc.valveIds[(vine.r - 1) * doc.vinesPerRow + (vine.v - 1)] ?? "";
                setWaterValve(valveId || null);
                setWaterFromVine(true);
                setWaterRecord(true);
                setSheet("water");
              }}
              onPostIssue={(title, note) => {
                const ids = cellIds(doc, vine.r, vine.v);
                const log = vineIssueLog({
                  id: crypto.randomUUID(),
                  title,
                  note,
                  date: today,
                  row: vine.r,
                  vine: vine.v,
                  varietalId: ids.varietalId,
                  valveId: ids.valveId,
                });
                fail(commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "scout.upsert", baseVersion: doc.version, log }));
              }}
              onResolve={(log) => { fail(resolveIssue(doc, log, commit)); }}
            />
          ) : null}
          {doc && viewInfo ? <ViewInfoCard doc={doc} keys={selection} onClose={() => setViewInfo(false)} /> : null}
          {doc && tool !== "walk" && !areaEdit && !spotPick ? (
            <nav className={`map-dock${tool === "vine" || tool === "box" ? "" : " is-tool"}${tool === "mark" ? " is-mark" : ""}${tool === "mark" && selection.length > 0 ? " is-tight" : ""}`} aria-label="Map tools">
              {tool === "box" && boxMenu ? (
                <>
                  <BoxKeyButton pressed chips={true} marked={selection.length > 0} count={boxPlanted || selection.length} onArm={armBox} onChips={toggleBoxChips} />
                  <button type="button" className="tool-main" aria-pressed={boxMode === "cut"} onClick={() => setBoxMode("cut")}><Scissors size={18} />Cut</button>
                  <button type="button" className="tool-main" aria-pressed={boxMode === "add"} onClick={() => setBoxMode("add")}><SquarePlus size={18} />Add</button>
                  <button type="button" className="tool-main" aria-pressed={boxMode === "scatter"} onClick={() => setBoxMode("scatter")}>
                    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="5" cy="5" r="1.7" fill="currentColor" /><circle cx="13" cy="5" r="1.7" fill="currentColor" /><circle cx="5" cy="13" r="1.7" fill="currentColor" /><circle cx="13" cy="13" r="1.7" fill="currentColor" /></svg>
                    Scatter
                  </button>
                  <button type="button" className="tool-main" disabled={boxUndo === 0} onClick={undoBox}><Undo2 size={18} />Undo</button>
                  <button type="button" className="tool-main" onClick={clearMap}><Eraser size={18} />Clear</button>
                </>
              ) : null}
              {tool === "vine" || (tool === "box" && !boxMenu) ? (
                <>
                  <BoxKeyButton pressed={tool === "box"} marked={selection.length > 0} count={boxPlanted || selection.length} chips={false} onArm={armBox} onChips={toggleBoxChips} />
                  <button type="button" className="tool-main" aria-pressed={false} onClick={() => { setPopover(null); setBoxPick(null); setBulkUndo(null); setArmed(null); setTool("mark"); }}><Pencil size={18} />{MAP_MENU[1]}</button>
                  <button type="button" className="tool-main" aria-pressed={false} onClick={beginWalk}><Footprints size={18} />{MAP_MENU[2]}</button>
                  <button type="button" className="tool-main" aria-pressed={showValves || showVarietals || showCounts} onClick={() => {
                    setPopover(null);
                    setTool("view");
                  }}><Eye size={18} />{MAP_MENU[3]}</button>
                  <button type="button" className="tool-main" aria-pressed={false} onClick={() => {
                    setPopover(null);
                    setBulkUndo(null);
                    if (!groupName.trim()) {
                      const first = groupKind === "varietal" ? varietalsNow[0] : valvesNow[0];
                      if (first) {
                        setGroupName(first.name);
                        setGroupColor(first.color);
                      }
                    }
                    setTool("group");
                  }}><Users size={18} />{MAP_MENU[4]}</button>
                  <button type="button" className="tool-main" onClick={clearMap}><Eraser size={18} />{MAP_MENU[5]}</button>
                </>
              ) : null}
              {tool === "mark" && selection.length > 0 ? (
                <>
                  <DockClose label="Close mark" onClick={closeTool}><Pencil size={18} /></DockClose>
                  {PAINTS.map((state) => (
                    <button key={state} type="button" className={`dock-dot dot-${state}`} aria-label={STATE_LABEL[state]} aria-pressed={boxPick === state} disabled={!canMark} onClick={(event) => { event.stopPropagation(); setBoxPick(state); setMarkHold(false); }} />
                  ))}
                  <button type="button" className="dock-apply" disabled={!canMark || (!showMarkUndo && boxPick == null)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); } }} onClick={() => { if (showMarkUndo) popMark(); else markBox(); }}>
                    {showMarkUndo && markSnap ? `Undo ${compactCount(markSnap.count)}` : `Mark ${compactCount(boxCensus?.total ?? selection.length)}`}
                  </button>
                  <MarkUndo stack={markStack} onUndo={popMark} />
                </>
              ) : null}
              {tool === "mark" && selection.length === 0 ? (
                <>
                  <DockClose label="Close mark" onClick={closeTool}><Pencil size={18} /></DockClose>
                  {PAINTS.map((state) => (
                    <button key={state} type="button" className={`dock-dot dot-${state}`} aria-label={STATE_LABEL[state]} aria-pressed={armed === state} disabled={!canMark} onClick={(event) => { event.stopPropagation(); setArmed(state); }} />
                  ))}
                  <MarkUndo stack={markStack} onUndo={popMark} />
                </>
              ) : null}
              {tool === "group" && selection.length === 0 ? (
                <>
                  <DockClose label="Close group" onClick={closeTool}><Users size={18} /></DockClose>
                  <span className="dock-hint">Select vines first</span>
                  <button type="button" className="dock-apply dock-pulse" onClick={armBox}>Box</button>
                  <button type="button" className="dock-toggle" onClick={clearMap}>Clear</button>
                </>
              ) : null}
              {tool === "group" && selection.length > 0 ? (
                <>
                  <DockClose label="Close group" onClick={closeTool}><Users size={18} /></DockClose>
                  <button type="button" className="dock-toggle" onClick={() => openNewFromBox("valve")}>Valve</button>
                  <button type="button" className="dock-toggle" onClick={() => openNewFromBox("varietal")}>Varietal</button>
                  <button type="button" className="dock-toggle" onClick={openIssueFromBox}>Post issue</button>
                  <button type="button" className="dock-toggle" onClick={clearMap}>Clear</button>
                </>
              ) : null}
              {tool === "view" ? (
                <>
                  <DockClose label="Close view" onClick={() => { setShowValves(false); setShowVarietals(false); setShowCounts(false); closeTool(); }}><Eye size={18} /></DockClose>
                  <button type="button" className="dock-toggle" aria-pressed={showValves} onClick={() => setShowValves((on) => !on)}>Valves</button>
                  <button type="button" className="dock-toggle" aria-pressed={showVarietals} onClick={() => setShowVarietals((on) => !on)}>Varietals</button>
                  <button type="button" className="dock-toggle" aria-pressed={viewInfo} onClick={() => setViewInfo((open) => !open)}>Info</button>
                  <button type="button" className="dock-toggle" aria-pressed={popover === "viewreports"} aria-expanded={popover === "viewreports"} onClick={() => {
                    setReportMenuId(null);
                    setPopover(popover === "viewreports" ? null : "viewreports");
                  }}>Report</button>
                  <button type="button" className="dock-toggle" onClick={clearMap}>Clear</button>
                </>
              ) : null}
              {tool === "edges" ? (
                <>
                  <DockClose label="Close edges" onClick={closeTool}><ArrowLeftRight size={18} /></DockClose>
                  <button type="button" className="dock-icon" aria-label="Undo" onClick={() => { if (previewEdges) setPreviewEdges(null); else book.undo(); }} disabled={!book.editor}><Undo2 size={18} /></button>
                  <button type="button" className="dock-go dock-end" aria-label="Save" disabled={!book.editor || !previewEdges} onClick={saveEdges}><Check size={18} /></button>
                </>
              ) : null}
            </nav>
          ) : null}
          {popover === "viewreports" && doc ? (
            <div className={reportMenuId ? "fv-pop is-viewreports is-menu" : "fv-pop is-viewreports"} role="dialog" aria-label="Saved reports">
              <div className="flag-pick">
                <div className="flag-pick-list">
                  {savedFlagReports(doc.scouts).length === 0 ? <p>No saved reports</p> : savedFlagReports(doc.scouts).map((item) => (
                    <ViewReportRow
                      key={item.id}
                      name={item.name}
                      line={`${item.count} flagged · ${formatDay(item.date)}`}
                      tags={item.tags}
                      current={item.id === openReportId}
                      editor={book.editor}
                      menuOpen={reportMenuId === item.id}
                      onOpen={() => { setReportMenuId(null); openSavedReport(item.id, false); }}
                      onMenu={() => setReportMenuId(reportMenuId === item.id ? null : item.id)}
                      onArchive={() => archiveSavedReport(item.id)}
                      onDelete={() => deleteSavedReport(item.id)}
                    />
                  ))}
                </div>
              </div>
            </div>
          ) : null}
          {popover === "walkmenu" && cursor ? (
            <div className="fv-pop is-walkmenu" role="dialog" aria-label="Walk options">
              <button type="button" className="menu-row" onClick={() => { setNoteDraft(walkNotes[cellKey(cursor.r, cursor.v)] ?? ""); setPopover("note"); }}>Note</button>
              <div className="fv-seg" role="group" aria-label="Walk pattern">
                <button type="button" aria-pressed={snake} onClick={() => setSnake(true)}>Snake</button>
                <button type="button" aria-pressed={!snake} onClick={() => setSnake(false)}>Step</button>
              </div>
            </div>
          ) : null}
          {popover === "note" && cursor ? (
            <div className="fv-pop is-note" role="dialog" aria-label="Note">
              <label className="stack">
                <span className="field-label">Note for vine {cursor.v}</span>
                <input className="field-input" maxLength={80} value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} />
              </label>
              <button type="button" className="btn btn-primary" onClick={() => { setWalkNotes((notes) => ({ ...notes, [cellKey(cursor.r, cursor.v)]: noteDraft.trim() })); setPopover(null); }}>Keep</button>
            </div>
          ) : null}
          {popover ? <button type="button" className="fv-scrim" aria-label="Close" onClick={() => { setPopover(null); setReportMenuId(null); }} /> : null}
        </div>
        {fieldSetup && doc ? (
          <div className="fs-cover">
            <EditFieldScreen
              doc={doc}
              editor={book.editor}
              settings={viewSettings}
              today={today}
              names={book.fields}
              onCommit={commit}
              onBack={() => setFieldSetup(false)}
              back="‹ Field"
              onOpenVarietal={(id) => {
                setFieldSetup(false);
                setOpenRoute({ name: "varietal", id, seg: "details" });
                setHoldRoute(true);
                setTab("data");
                setNavFromField(true);
              }}
              onOpenValve={(id) => {
                setFieldSetup(false);
                setOpenRoute({ name: "valve", id });
                setHoldRoute(true);
                setTab("data");
                setNavFromField(true);
              }}
              onOpenThresholds={() => {
                setFieldSetup(false);
                setOpenRoute({ name: "thresholds", back: "field" });
                setHoldRoute(true);
                setTab("data");
                setNavFromField(true);
              }}
            />
          </div>
        ) : null}
        <p id="map-keys" className="sr-only">Arrow keys move between vines. Enter marks the vine when Mark or Walk is on.</p>
        <p className="sr-only" aria-live="polite">{spoken}</p>
      </TabErrorBoundary>
      </div>
      <div ref={pageScrollRef} className={tab === "apply" || tab === "soil" || tab === "stock" ? "tab-scroll" : "tab-scroll is-off"}>
      <TabErrorBoundary tab="apply">
      {tab === "apply" ? (
        <ApplyComposer
          doc={doc}
          fields={activeFields(book.fields)}
          bottles={activeBottles(book.bottles)}
          today={today}
          movements={movements}
          lots={lots}
          reiPhi={reiPhi}
          onCommit={commit}
          onActive={book.selectField}
          onStock={(next) => saveBottles(next)}
          onMoves={pushMoves}
          settings={viewSettings}
          onFixBasis={(id) => { setStockLog(false); setStockProductId(id); setStockEdit("basis"); setTab("stock"); }}
          onFixCopper={(id) => { setStockLog(false); setStockProductId(id); setStockEdit("mce"); setTab("stock"); }}
          onOpenProduct={(id) => { setStockLog(false); setStockProductId(id); setStockEdit(null); setTab("stock"); }}
          zone={zone}
          applicatorName={book.user ? personLabel(book.user.displayName ?? "", book.user.primaryEmail ?? "") : ""}
          onNewField={() => setSheet("newfield")}
          signedIn={!!book.user}
          writeBlocked={book.user && book.role === "viewer" ? VIEW_ONLY : null}
          sneak={!insightUnlocked}
          insightUnlocked={insightUnlocked}
          onUnlock={onUnlock}
          onOpenVarietal={(id, seg) => { setOpenRoute({ name: "varietal", id, seg: seg ?? "details" }); setHoldRoute(true); setTab("data"); setNavFromField(false); }}
          station={weather.snapshot ? {
            windMph: weather.snapshot.days.find((day) => day.date.slice(0, 10) === today)?.windMph ?? null,
            tempF: weather.snapshot.currentF,
            windDir: null,
          } : null}
        />
      ) : null}
      </TabErrorBoundary>
      <TabErrorBoundary tab="soil">
      {tab === "soil" && doc ? (
        <PlanScreen doc={doc} fields={activeFields(book.fields)} settings={viewSettings} today={today} bottles={book.bottles} scopeRequest={planScope} onScopeApplied={() => setPlanScope(null)} labRequest={planLab} onLabApplied={() => setPlanLab(null)} onActive={book.selectField} onGap={(nutrient) => { setApplyFocus({ nutrient, nonce: Date.now() }); setTab("apply"); }} onPostLabor={(varietalId) => openLabel({ kind: "labor", varietalId: varietalId ?? "", valveId: "" })} onOpenPlace={(place) => setTab(place)} onCommit={commit} days={resolvedWeather} editor={book.editor} signedIn={!!book.user} waterRequest={waterAsk} onOpenValve={(id) => setPlanValveId(id)} onOpenVarietal={(id, seg) => { setOpenRoute({ name: "varietal", id, seg: seg ?? "details" }); setHoldRoute(true); setTab("data"); setNavFromField(false); }} sneak={!insightUnlocked} insightUnlocked={insightUnlocked} onUnlock={onUnlock} onPickSoilSpot={(pick) => setSpotPick(pick)} />
      ) : null}
      {tab === "soil" && !doc ? <PlanScreen doc={null} fields={[]} settings={viewSettings} today={today} onActive={book.selectField} onNewField={() => setSheet("newfield")} signedIn={!!book.user} /> : null}
      {planLab && tab !== "soil" && doc ? (
        <PlanScreen doc={doc} fields={activeFields(book.fields)} settings={viewSettings} today={today} bottles={book.bottles} scopeRequest={planScope} onScopeApplied={() => setPlanScope(null)} labRequest={planLab} onImportDismiss={() => setPlanLab(null)} onActive={book.selectField} onCommit={commit} days={resolvedWeather} editor={book.editor} signedIn={!!book.user} insightUnlocked={insightUnlocked} onUnlock={onUnlock} onPickSoilSpot={(pick) => setSpotPick(pick)} />
      ) : null}
      </TabErrorBoundary>
      <TabErrorBoundary tab="stock">
      {tab === "stock" ? (
        stockLog ? (
          <MovementLog
            movements={movements}
            productNames={Object.fromEntries(book.bottles.map((bottle) => [bottle.id, bottle.name]))}
            lotNumbers={Object.fromEntries(lots.map((lot) => [lot.id, lot.lotNumber]))}
            example={stockExample}
            onClose={() => setStockLog(false)}
          />
        ) : (
        <>
          <StockCabinets
            items={homeItems}
            movements={movements}
            lots={lots}
            today={today}
            example={stockExample}
            askMove={askMove}
            onAskMoveDone={() => setAskMove(null)}
            onOpenProduct={(item) => { setStockEdit(null); setStockProductId(item.productId); }}
            onReceive={(cabinetId) => { setReceiveCabinetId(cabinetId); setReceivePick(true); }}
            onOpenLog={() => { setStockProductId(null); setStockLog(true); }}
          />
          {stockProductId ? (() => {
            const item = homeItems.find((row) => row.productId === stockProductId);
            const bottle = book.bottles.find((row) => row.id === stockProductId);
            if (!item) return null;
            const locationName = locations.find((row) => row.id === item.locationId)?.name ?? "—";
            return (
              <ProductLotsSheet
                item={item}
                formLabel={bottle?.form === "dry" ? "Dry" : bottle ? "Liquid" : "—"}
                locationName={locationName}
                movements={movements}
                lots={lots}
                today={today}
                example={stockExample}
                bottle={bottle ?? null}
                doc={doc}
                season={doc ? viewSeason(doc, today) : null}
                fields={activeFields(book.fields)}
                startOnBasis={stockEdit === "basis"}
                startOnMce={stockEdit === "mce"}
                reiHours={reiPhi[item.productId]?.reiHours ?? null}
                phiDays={reiPhi[item.productId]?.phiDays ?? null}
                rainFreeHours={reiPhi[item.productId]?.rainFreeHours ?? null}
                epaRegNo={reiPhi[item.productId]?.epaRegNo ?? ""}
                densityLbPerGal={bottle?.form === "liquid" ? bottle.density : null}
                metric={viewSettings.volumeUnit === "L" || viewSettings.lengthUnit === "m"}
                onSetReorder={setReorderLevel}
                onSetReiPhi={setProductReiPhi}
                onSetEpa={setProductEpa}
                onSaveBottle={(next) => {
                  saveBottles(book.bottles.map((row) => row.id === next.id ? { ...next, onHand: row.onHand } : row));
                }}
                onOpenLog={() => { setStockProductId(null); setStockLog(true); }}
                onMove={() => setAskMove(item.productId)}
                onApply={() => {
                  queueApplyProduct({ id: item.productId, route: usualRoute(bottle?.notes), form: bottle?.form === "dry" || bottle?.form === "liquid" ? bottle.form : null });
                  setStockProductId(null);
                  setStockEdit(null);
                  setTab("apply");
                }}
                onAdjust={(amount, reason) => {
                  const delta = amount - onHand(movements, item.productId);
                  if (delta === 0) return;
                  const nextLot = lotsForProduct(lots, item.productId, movements, today)[0];
                  pushMoves([recordAdjusted(item.productId, delta, item.unit, reason || "Adjust", nextLot?.id)]);
                }}
                onDelete={() => {
                  const now = new Date().toISOString();
                  const nextBottles = book.bottles.map((row) => row.id === item.productId ? { ...row, deletedAt: now, updatedAt: now } : row);
                  saveBottles(nextBottles);
                  try {
                    const placeKey = "fieldview.stock.cabinet-place.v1";
                    const raw = localStorage.getItem(placeKey);
                    if (raw) {
                      const place = JSON.parse(raw);
                      if (place && typeof place === "object" && item.productId in place) {
                        delete place[item.productId];
                        localStorage.setItem(placeKey, JSON.stringify(place));
                        window.dispatchEvent(new Event("fv-device-stores"));
                      }
                    }
                  } catch {}
                  setStockProductId(null);
                  setStockEdit(null);
                }}
                onClose={() => { setStockProductId(null); setStockEdit(null); }}
              />
            );
          })() : null}
          {receiveProductId ? (() => {
            const item = stockForApply.find((row) => row.productId === receiveProductId);
            const home = homeItems.find((row) => row.productId === receiveProductId);
            if (!item) return null;
            return (
              <ReceiveSheet
                productId={item.productId}
                productName={item.name}
                kind={item.kind}
                defaultUnit={item.unit}
                analysis={home?.analysis}
                example={stockExample}
                suppliers={suppliers}
                locations={locations}
                onAddSupplier={addSupplier}
                onAddLocation={addLocation}
                onCreate={createReceivedProduct}
                metric={viewSettings.volumeUnit === "L" || viewSettings.lengthUnit === "m"}
                onReceive={(lot, movement) => {
                  const target = lot.productId === item.productId
                    ? item
                    : { productId: lot.productId, unit: lot.unit, kind: (MASS_UNITS as readonly string[]).includes(lot.unit) ? "mass" as const : "volume" as const };
                  acceptReceive(target, lot, movement);
                }}
                writeBlocked={book.user && book.role === "viewer" ? VIEW_ONLY : null}
                onClose={() => setReceiveProductId(null)}
              />
            );
          })() : null}
          {receiveNew ? (
            <ReceiveSheet
              productId=""
              productName=""
              kind="mass"
              defaultUnit="lb"
              example={stockExample}
              suppliers={suppliers}
              locations={locations}
              onAddSupplier={addSupplier}
              onAddLocation={addLocation}
              onCreate={createReceivedProduct}
              metric={viewSettings.volumeUnit === "L" || viewSettings.lengthUnit === "m"}
              writeBlocked={book.user && book.role === "viewer" ? VIEW_ONLY : null}
              onReceive={(lot, movement) => {
                const kind = (MASS_UNITS as readonly string[]).includes(lot.unit) ? "mass" as const : "volume" as const;
                acceptReceive({ productId: lot.productId, unit: lot.unit, kind }, lot, movement);
              }}
              onClose={() => setReceiveNew(false)}
            />
          ) : null}
          {receivePick ? (
            <div role="dialog" aria-modal="true" aria-label="Choose a product" style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(8,10,8,0.72)" }} onClick={() => setReceivePick(false)}>
              <div className="cab-sheet" onClick={(event) => event.stopPropagation()} style={{ padding: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <h2 style={{ margin: 0, fontSize: 20 }}>Receive into</h2>
                  <button type="button" aria-label="Close" onClick={() => setReceivePick(false)} style={{ background: "none", border: "none", color: "#eeece4", fontSize: 20 }}>×</button>
                </div>
                <button type="button" onClick={() => { setReceivePick(false); setReceiveNew(true); }} style={{ width: "100%", textAlign: "left", background: "#e0b84c", color: "#0b100c", border: "none", borderRadius: 10, padding: 12, marginTop: 12, fontWeight: 700 }}>New product</button>
                {homeItems.length === 0 ? <p style={{ color: "#9caf88", margin: "12px 0 0" }}>No product yet. New product asks for name, unit, route, and analysis.</p> : (
                  <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
                    {homeItems.map((item) => (
                      <li key={item.id}>
                        <button type="button" onClick={() => { setReceivePick(false); setReceiveProductId(item.productId); }} style={{ width: "100%", textAlign: "left", background: "transparent", color: "#C4A035", border: "1px solid #2a2a28", borderRadius: 10, padding: 12, marginTop: 8 }}>{item.name}</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : null}
        </>
        )
      ) : null}
      </TabErrorBoundary>
      </div>
      {tab === "soil" && planValveId && doc ? (
        <div className="vp-cover">
          <ValveScreen
            doc={doc}
            valveId={planValveId}
            editor={book.editor}
            today={today}
            zone={zone}
            settings={viewSettings}
            days={resolvedWeather}
            userName={book.user ? personLabel(book.user.displayName ?? "", book.user.primaryEmail ?? "") : ""}
            onCommit={commit}
            onShowOnMap={showKeysOnMap}
            onOpenVarietal={(id) => {
              setPlanValveId(null);
              setOpenRoute({ name: "varietal", id, seg: "details" });
              setHoldRoute(true);
              setTab("data");
              setNavFromField(false);
            }}
            onBack={() => setPlanValveId(null)}
            back="‹ Water"
          />
        </div>
      ) : null}
      {stockLook > 0 ? (
        <button
          type="button"
          className="stock-look"
          onClick={() => { setStockLook(0); setSyncOpen(true); }}
        >
          {stockLook} {stockLook === 1 ? "change" : "changes"} from another device {stockLook === 1 ? "needs" : "need"} a look
        </button>
      ) : null}
      <nav className="tabs" aria-label="Sections">
        {TABS.map((item) => (
          <button key={item.id} type="button" className="tab" aria-current={(spotPick ? item.id === "field" : activeNavTab({ tab, openSheet: openRoute?.name, fromField: navFromField }) === item.id) ? "page" : undefined} onClick={() => {
            setNavFromField(false);
            if (spotPickRef.current) return;
            if (areaEdit) {
              if (!areaEdit.id) setBoxCells(areaEdit.baseline);
              setSelection(priorSelection.current);
              setAreaEdit(null);
              setAreaHist([]);
              setTool("vine");
              setShowValves(overlayWas.current.valves);
              setShowVarietals(overlayWas.current.varietals);
              setHoldRoute(item.id === "data");
            }
            setFieldSetup(false);
            setTab(item.id);
            if (item.id === "data") setDataView("list");
            else if (tab === "data") setDataView("list");
            if (item.id === "data") {
              setHoldRoute(false);
              setOpenRoute({ name: "hub" });
            }
          }}>
            <TabIcon name={item.id} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      {book.removedFrom && book.farm && book.farm.id !== book.removedFrom.id ? (
        <div className="pp-scrim" onClick={() => { if (book.farm) book.switchFarm(book.farm.id); }} role="presentation">
          <div className="pp-sheet removed" role="dialog" aria-label="Removed" onClick={(event) => event.stopPropagation()}>
            <span className="am-grab" aria-hidden="true" />
            <header className="pp-sheet-head">
              <h2>{"You were removed from " + book.removedFrom.name}</h2>
            </header>
            <p className="pp-hint">Your own farm is ready.</p>
            <button type="button" className="pp-add" onClick={() => { if (book.farm) book.switchFarm(book.farm.id); }}>OK</button>
          </div>
        </div>
      ) : null}
      {syncOpen ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(8,10,8,0.72)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div style={{ width: "100%", maxWidth: 520, maxHeight: "92dvh", overflow: "auto" }}>
            <SyncStatusSheet
              state={face}
              pending={pendingCount}
              conflictCount={loadConflicts().filter((item) => !item.collection.startsWith("stock-") || !sameStockBody(item.local.value, item.remote.value)).length}
              onOpenConflicts={() => {
                setSyncOpen(false);
                window.dispatchEvent(new Event("fv-outbox-conflict"));
              }}
              onClose={() => setSyncOpen(false)}
            />
          </div>
        </div>
      ) : null}
      {sendShort && sendShort.length > 0 ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(8,10,8,0.72)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div style={{ width: "100%", maxWidth: 520, background: "#0c100d", borderRadius: "16px 16px 0 0", padding: 16 }}>
            <ShortfallBlock items={sendShort} />
            <button type="button" onClick={() => setSendShort(null)} style={{ marginTop: 8 }}>Close</button>
          </div>
        </div>
      ) : null}
      {outboxConflict ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 80, overflow: "auto", background: "rgba(8,10,8,0.72)" }}>
          <ConflictMerge
            recordId={outboxConflict.recordId}
            collection={outboxConflict.collection}
            local={outboxConflict.local}
            remote={outboxConflict.remote}
            onClose={() => setOutboxConflict(null)}
            onPick={(choice, recordId) => {
              const chosen = choice === "local" ? outboxConflict.local : outboxConflict.remote;
              const entry = makeAudit(outboxConflict.collection, recordId, "update", "This device", outboxConflict.local.value, chosen.value);
              try {
                const log = JSON.parse(localStorage.getItem("farm.audit.log") || "[]");
                log.push(entry);
                localStorage.setItem("farm.audit.log", JSON.stringify(log.slice(-100)));
              } catch { /* the pick still writes */ }
              if (outboxConflict.collection === "fields") {
                if (choice === "local") book.retrySync();
                else void book.discardPending();
              } else if (outboxConflict.collection === "stock-movement" || outboxConflict.collection === "stock-lot" || outboxConflict.collection === "stock-bottle") {
                const picked = { ...(chosen.value && typeof chosen.value === "object" ? chosen.value as object : {}), id: outboxConflict.recordId, updatedAt: new Date().toISOString() };
                if (outboxConflict.collection === "stock-movement") setMovements(commitStoredLedger([picked as Movement]).rows);
                else if (outboxConflict.collection === "stock-lot") setLots(commitStoredLots([picked as Lot]).rows);
                else saveBottles([picked as StockBottle, ...book.bottles.filter((row) => row.id !== outboxConflict.recordId)]);
              } else if (outboxConflict.collection.startsWith("device-")) {
                applyDevicePick(outboxConflict.collection, recordId, chosen.value);
              } else {
                acceptConflict(outboxConflict.collection, chosen.value);
              }
              dropConflict(recordId);
              setOutboxConflict(null);
            }}
          />
        </div>
      ) : null}
      {deduction ? (
        <SendDeductionSheet
          deductions={deduction.rows}
          context={deduction.context}
          onClose={() => setDeduction(null)}
          onOpenMovement={() => {
            setDeduction(null);
            setStockLog(true);
            setTab("stock");
          }}
        />
      ) : null}
      {reportOpen && doc ? (
        <SeasonReport
          title={`${doc.name} report`}
          range={{ from: `${today.slice(0, 4)}-01-01`, to: today }}
          build={(from, to) => buildReportData({ doc, bottles: book.bottles, lots, movements, from, to })}
          onClose={() => setReportOpen(false)}
        />
      ) : null}
      {sheet === "wizard" && book.editor ? (
        <Wizard
          settings={viewSettings}
          onCancel={() => setSheet(null)}
          onCreate={(input) => {
            const created = withClimate(blankField({ ...input, id: crypto.randomUUID(), now: new Date().toISOString() }));
            const op: Op = { id: crypto.randomUUID(), fieldId: created.id, type: "field.create", doc: created, baseVersion: 0 };
            const result = commit(op);
            fail(result);
            if (result.ok) book.selectField(created.id);
            setSheet(null);
            setTab("field");
          }}
        />
      ) : null}
      {sheet === "newfield" ? (
        <NewFieldSheet
          doc={doc}
          settings={viewSettings}
          today={today}
          names={book.fields.filter((field) => !field.deletedAt && !field.purgedAt).map((field) => field.name)}
          onCancel={() => setSheet(null)}
          onCreate={(input) => {
            const created = withClimate(blankField({ ...input, id: crypto.randomUUID(), now: new Date().toISOString() }));
            const result = commit({ id: crypto.randomUUID(), fieldId: created.id, type: "field.create", doc: created, baseVersion: 0 });
            if (!result.ok) {
              fail(result);
              return;
            }
            setSheet(null);
            book.selectField(created.id);
            setTab("field");
          }}
        />
      ) : null}
      {sheet === "edges" && doc ? (
        <EdgesSheet
          doc={doc}
          editor={book.editor}
          preview={previewEdges}
          onPreview={setPreviewEdges}
          onClose={() => { setPreviewEdges(null); setSheet(null); }}
          onSavePreview={() => {
            if (!previewEdges) return;
            const rows = previewEdges.flatMap((edge, index) => {
              const before = doc.edges[index];
              if (before.start === edge.start && before.end === edge.end) return [];
              return [{ row: index + 1, before, after: edge }];
            });
            if (rows.length) {
              const op: Op = { id: crypto.randomUUID(), fieldId: doc.id, type: "edges", baseVersion: doc.version, rows };
              fail(commit(op));
            }
            setPreviewEdges(null);
          }}
          onEdge={(row, patch) => {
            const before = doc.edges[row - 1];
            const after = { ...before, ...patch };
            const op: Op = { id: crypto.randomUUID(), fieldId: doc.id, type: "edges", baseVersion: doc.version, rows: [{ row, before, after }] };
            const result = commit(op);
            return result.ok ? null : result.reason ?? "Not saved";
          }}
        />
      ) : null}
      {sheet === "weather" && doc ? (
        <WeatherSheet
          start={weatherView}
          doc={doc}
          editor={book.editor}
          settings={viewSettings}
          today={today}
          hour={hour}
          days={resolvedWeather}
          currentF={weather.snapshot?.currentF ?? null}
          stations={weather.snapshot?.stations ?? []}
          label={weather.snapshot?.label ?? ""}
          note={weather.note}
          loading={weather.loading}
          onClose={() => setSheet(null)}
          onRefresh={weather.refresh}
          onOp={(op) => commit(op)}
        />
      ) : null}
      {sheet === "water" && doc ? (
        <WaterSheet
          doc={doc}
          editor={book.editor}
          signedIn={!!book.user}
          settings={viewSettings}
          focusValveId={waterValve}
          days={waterDays}
          weatherNote={weatherNote}
          startRecord={waterRecord}
          closeOnBack={waterFromVine}
          onClose={() => {
            setWaterRecord(false);
            setWaterFromVine(false);
            setSheet(null);
            if (waterFromVine) setTrayPanel("water");
          }}
          onOp={(op) => commit(op)}
        />
      ) : null}
      {sheet === "count" && doc ? <CountSheet doc={doc} keys={selection} settings={book.settings} onClose={() => setSheet(null)} /> : null}
      {sheet === "build" && doc && selection.length > 0 ? (
        <BuildSheet
          doc={doc}
          keys={selection}
          today={today}
          settings={book.settings}
          onClose={() => setSheet(null)}
          onDownload={(name, body) => download(name, body, "text/csv;charset=utf-8")}
        />
      ) : null}
      {sheet === "boxinfo" && doc ? (
        <InfoSheet doc={doc} keys={selection} today={today} settings={book.settings} only={infoScope ?? undefined} onClose={() => { setInfoScope(null); setSheet(null); }} />
      ) : null}
      {labelTap && doc ? (
        <LabelTapCard
          doc={doc}
          tap={labelTap}
          today={today}
          onClose={() => setLabelTap(null)}
          onInfo={(kind, id, name) => { setInfoScope({ kind, id, name }); setSheet("boxinfo"); }}
          onLogRun={(id) => { setWaterValve(id); setWaterRecord(true); setWaterFromVine(false); setSheet("water"); }}
          onLabor={(varietalId) => openLabel({ kind: "labor", varietalId, valveId: "" })}
          onIssue={(varietalId, valveId) => openLabel({ kind: "issue", varietalId, valveId })}
          onTest={(varietalId) => {
            setSoilFocus({ zoneId: varietalId, nonce: Date.now() });
            setLabelTap(null);
            setTab("soil");
          }}
          onDelete={(id, name) => setDropVarietal({ id, name })}
        />
      ) : null}
      {reopen ? (
        <Confirm
          title="Reopen these windows?"
          body={`This reopens: ${reopen.names.join(", ")}.`}
          confirm="Reopen"
          onCancel={() => setReopen(null)}
          onConfirm={() => { const op = reopen.op; setReopen(null); fail(commit(op, true)); }}
        />
      ) : null}
      {dropVarietal && doc ? (
        <Confirm
          title={`Delete ${dropVarietal.name}?`}
          body="Its vines become unassigned. It leaves Data, Apply and Soil."
          confirm="Delete"
          onCancel={() => setDropVarietal(null)}
          onConfirm={() => {
            const result = commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "entity.delete", kind: "varietal", entityId: dropVarietal.id, baseVersion: doc.version });
            fail(result);
            setDropVarietal(null);
          }}
        />
      ) : null}
      {labelPost?.kind === "labor" && doc ? (
        <div hidden={!labelShown} style={labelShown ? undefined : { display: "none" }}>
        <PostLaborSheet doc={doc} today={today} editor={book.editor} signedIn={!!book.user} personName={book.user ? personLabel(book.user.displayName ?? "", book.user.primaryEmail ?? "") : "Me"} varietalId={labelPost.varietalId} initialNote={labelPost.note}
          sheetOpen={labelShown} onBack={() => setLabelShown(false)} onSaved={() => { setLabelPost(null); setLabelShown(false); }} onCommit={commit} />
        </div>
      ) : null}
      {labelPost?.kind === "issue" && doc ? (
        <div hidden={!labelShown} style={labelShown ? undefined : { display: "none" }}>
        <NewIssueSheet doc={doc} today={today} editor={book.editor} signedIn={!!book.user}
          initialVarietalId={labelPost.varietalId} initialValveId={labelPost.valveId}
          place={labelPost.label} row={labelPost.row} vine={labelPost.vine} initialNote={labelPost.note}
          sheetOpen={labelShown} onClose={() => setLabelShown(false)} onSaved={() => { setLabelPost(null); setLabelShown(false); }} onCommit={commit} />
        </div>
      ) : null}
      {nameSheetOpen && book.user && book.farm && (
        <NameFarmSheet
          farmId={book.farm.id}
          uid={book.user.id}
          onClose={() => setNameSheetOpen(false)}
          onNamed={(settings) => {
            book.updateSettings({ ...book.settings, farmName: (settings as { farmName?: string }).farmName ?? book.settings.farmName });
          }}
        />
      )}
      {signOutAsk ? (
        <Confirm
          title={waitingTitle(waitingChangeCount(book.ops, book.fields))}
          body="They stay on this phone. Sign in again to send them. Nothing is thrown away."
          confirm="Sign out"
          cancel="Stay"
          tone="signout"
          onCancel={() => setSignOutAsk(false)}
          onConfirm={() => {
            setSignOutAsk(false);
            switchLiveAccount("");
            clearDeviceUser();
            void signOut("/login");
          }}
        />
      ) : null}
      {sheet === "pending" ? (
        <PendingSheet
          ops={book.ops.map((op) => ({ id: op.id, summary: summarizeOp(op), reason: op.held ? (op.heldReason || "Needs a look") : undefined }))}
          rejected={book.rejected}
          paused={book.paused}
          reason="A change was refused. It is still listed here."
          labels={(id) => book.ops.find((op) => op.id === id) ? summarizeOp(book.ops.find((op) => op.id === id)!) : id}
          onRetry={book.retrySync}
          onDiscard={() => void book.discardPending()}
          onDismiss={book.dismissRejected}
          sourceLabel={rejectedSource}
          applyTarget={doc && !doc.deletedAt && book.editor ? { name: doc.name } : null}
          onApplyHere={applyRejectedHere}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === "tools" ? (
        <Sheet title="Tools" onClose={() => setSheet(null)} backOnly>
          <button type="button" className="card is-nav" onClick={() => { setTool("edges"); setSheet(null); }}>
            <Scan size={24} /><span><strong>Edges</strong><span className="t-caption">Move the first and last vine of each row</span></span>
          </button>
          <button type="button" className="card is-nav" onClick={() => { setTool("group"); setSheet(null); }}>
            <Wrench size={24} /><span><strong>Group</strong><span className="t-caption">Put a valve or a varietal on the vines you select</span></span>
          </button>
        </Sheet>
      ) : null}
      {sheet === "key" ? (
        <Sheet title="Key" short onClose={() => setSheet(null)} backOnly>
          {PAINTS.map((state) => (
            <p key={state} className="spread"><span><i className={`swatch swatch-${state}`} /> {STATE_LABEL[state]}</span></p>
          ))}
          <p className="t-caption">Empty is one hollow ring, including spots past the posts. Not counted is a vine spot left out of vine counts and acreage.</p>
        </Sheet>
      ) : null}
      {sheet === "states" && book.editor ? (
        <Sheet
          title={tool === "mark" ? "State" : "Set state"}
          short
          onClose={() => setSheet(null)}
          footer={
            <>
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => setSheet(null)}>Back</button>
              <button type="button" className="btn btn-primary btn-lg" disabled={tool !== "mark" && selection.length === 0} onClick={() => { if (tool !== "mark" && armed) paintKeys(selection, armed); setSheet(null); }}>Save</button>
            </>
          }
        >
          <div className="seg-grid">
            {PAINTS.map((state) => (
              <button key={state} type="button" aria-pressed={armed === state} className={armed === state ? "on" : ""} onClick={() => setArmed(state)}>
                <i className={`swatch swatch-${state}`} />{STATE_LABEL[state]}
              </button>
            ))}
          </div>
        </Sheet>
      ) : null}
      {sheet === "groupform" && doc ? (
        <Sheet
          title="Group"
          onClose={() => setSheet(null)}
          footer={
            <>
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => setSheet(null)}>Back</button>
              <button type="button" className="btn btn-primary btn-lg" onClick={() => saveGroup()}>Save</button>
            </>
          }
        >
          <div className="seg">
            <button type="button" aria-pressed={groupKind === "valve"} className={groupKind === "valve" ? "on" : ""} onClick={() => setGroupKind("valve")}>Valve</button>
            <button type="button" aria-pressed={groupKind === "varietal"} className={groupKind === "varietal" ? "on" : ""} onClick={() => setGroupKind("varietal")}>Varietal</button>
          </div>
          <label className="stack">
            <span className="field-label">Name</span>
            <input className="field-input" maxLength={40} value={groupName} onChange={(event) => setGroupName(event.target.value)} />
          </label>
          <ul className="plain">
            {(groupKind === "valve" ? activeValves(doc) : activeVarietals(doc)).map((item) => (
              <li key={item.id}><button type="button" className="card is-nav" onClick={() => setGroupName(item.name)}>{item.name}</button></li>
            ))}
          </ul>
          <div className="color-row" role="group" aria-label="Outline color">
            {CAT_COLORS.map((swatch, index) => (
              <button key={swatch} type="button" className={groupColor === swatch ? "on" : ""} style={{ background: swatch }} aria-pressed={groupColor === swatch} aria-label={`Color ${index + 1}`} onClick={() => setGroupColor(swatch)} />
            ))}
          </div>
        </Sheet>
      ) : null}
      {sheet === "export" && doc ? (
        <Sheet title="Import" onClose={() => setSheet(null)} backOnly>
          <button type="button" className="card is-nav" onClick={() => fileRef.current?.click()}>Import</button>
        </Sheet>
      ) : null}
      {tab === "data" && dataView === "export" && doc ? (
        <ExportSheet doc={doc} today={today} scopeId={exportScope} onClose={() => setDataView("list")} />
      ) : null}
      {doc && sheet === "report" ? (
        <ReportSheet doc={doc} settings={viewSettings} today={today} gdd={gdd?.total ?? null} onClose={() => setSheet(null)} />
      ) : null}
      {doc && sheet === "season" ? <SeasonMenu onClose={() => setSheet(null)} onOpen={setSheet} /> : null}
      {doc && sheet === "varietals" ? <VarietalSheet doc={doc} editor={book.editor} canWrite={book.editor || !book.user} onClose={() => setSheet(null)} onOp={(op) => { const result = commit(op); fail(result); return result; }} /> : null}
      {doc && sheet === "phenology" ? <PhenologySheet doc={doc} editor={book.editor} today={today} onClose={() => setSheet(null)} onOp={(op) => { const result = commit(op); fail(result); return result; }} /> : null}
      {doc && sheet === "ripeness" ? <RipenessSheet doc={doc} editor={book.editor} today={today} seedDate={seedDate ?? undefined} onClose={() => { setSheet(null); setSeedDate(null); }} onOp={(op) => { const result = commit(op); fail(result); return result; }} /> : null}
      {doc && sheet === "harvest" ? <HarvestSheet doc={doc} editor={book.editor} today={today} onClose={() => setSheet(null)} onOp={(op) => { const result = commit(op); fail(result); return result; }} /> : null}
      {doc && sheet === "logs" ? (
        <LogSheet
          doc={doc}
          editor={book.editor}
          today={today}
          seedDate={seedDate ?? undefined}
          cells={logCells.length ? logCells : selection.flatMap((key) => { const cell = parseCellKey(key); return cell ? [cell] : []; })}
          onClose={() => { setSheet(null); setSeedDate(null); }}
          onOp={(op) => { const result = commit(op); fail(result); return result; }}
        />
      ) : null}
      {doc && sheet === "logbook" ? (
        <LogSheet
          records
          doc={doc}
          editor={book.editor}
          today={today}
          cells={[]}
          onClose={() => setSheet(null)}
          onOp={(op) => { const result = commit(op); fail(result); return result; }}
        />
      ) : null}
      {doc && sheet === "soil" ? <SoilSheet doc={doc} editor={book.editor} today={today} onClose={() => setSheet(null)} onOp={(op) => { const result = commit(op); fail(result); return result; }} /> : null}
      {doc && sheet === "laborbook" ? (
        <LaborBook
          doc={doc}
          settings={viewSettings}
          today={today}
          editor={book.editor}
          onClose={() => setSheet(null)}
          onDelete={(entryId) => {
            const result = commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "labor.delete", baseVersion: doc.version, entryId });
            fail(result);
            if (result.ok) { setNoticeUndo(true); setNotice("Hours removed"); }
          }}
        />
      ) : null}
      {doc && sheet === "sprays" ? (
        <SprayDiary doc={doc} editor={book.editor} days={resolvedWeather} onClose={() => setSheet(null)} onOp={(op) => { const result = commit(op); fail(result); return result; }} />
      ) : null}
      {doc && compose ? (
        <AddSheet
          doc={doc}
          date={compose.date}
          kind={compose.kind}
          editor={book.editor}
          onClose={() => setCompose(null)}
          cells={selection.flatMap((key) => { const cell = parseCellKey(key); return cell ? [cell] : []; })}
          onOp={(op) => { const result = commit(op); fail(result); return result; }}
          onLog={() => { const date = compose.date; setCompose(null); openQuick("log", date); }}
          onRipeness={() => { const date = compose.date; setCompose(null); openQuick("ripeness", date); }}
        />
      ) : null}
      {sheet === "info" && doc ? (
        <FieldInfo
          doc={doc}
          editor={book.editor}
          settings={viewSettings}
          names={book.fields}
          onClose={() => setSheet(null)}
          onMeta={(patch) => {
            const op: Op = { id: crypto.randomUUID(), fieldId: doc.id, type: "field.meta", baseVersion: doc.version, patch };
            const result = commit(op);
            fail(result);
            return result;
          }}
          onPoint={(point) => {
            const op: Op = { id: crypto.randomUUID(), fieldId: doc.id, type: "weather.point", baseVersion: doc.version, point };
            const result = commit(op);
            fail(result);
            return result;
          }}
          onClimate={() => {
            const next = withClimate({ ...doc });
            fail(commit({
              id: crypto.randomUUID(),
              fieldId: doc.id,
              type: "weather.prefs",
              baseVersion: doc.version,
              gddMode: doc.weatherBook.gddMode,
              gddModified: doc.weatherBook.gddModified,
              budBreak: doc.weatherBook.budBreak,
              stageMode: doc.weatherBook.stageMode,
              thresholds: next.weatherBook.thresholds,
              winklerContext: next.weatherBook.winklerContext,
            }));
            fail(commit({
              id: crypto.randomUUID(),
              fieldId: doc.id,
              type: "water.prefs",
              baseVersion: doc.version,
              prefs: next.water,
            }));
          }}
          onContext={(winklerContext) => {
            fail(commit({
              id: crypto.randomUUID(),
              fieldId: doc.id,
              type: "weather.prefs",
              baseVersion: doc.version,
              gddMode: doc.weatherBook.gddMode,
              gddModified: doc.weatherBook.gddModified,
              budBreak: doc.weatherBook.budBreak,
              stageMode: doc.weatherBook.stageMode,
              thresholds: doc.weatherBook.thresholds,
              winklerContext,
            }));
          }}
          onDelete={() => {
            const op: Op = { id: crypto.randomUUID(), fieldId: doc.id, type: "field.delete", baseVersion: doc.version };
            fail(commit(op));
            setSheet(null);
          }}
          boxDrawn={selection.length > 0}
          onCount={() => (selection.length > 0 ? (setInfoScope(null), setSheet("boxinfo")) : setSheet("count"))}
        />
      ) : null}
      {sheet === "switcher" ? (
        <Sheet title="Vineyards" onClose={() => setSheet(null)} backOnly>
          {book.realFields.length === 0 ? <p className="note">No field of your own yet.</p> : (
            <VineyardList
              fields={book.realFields}
              settings={viewSettings}
              activeId={doc?.id ?? ""}
              onPick={(id) => { book.selectField(id); setSheet(null); }}
            />
          )}
          {book.editor ? <button type="button" className="btn btn-primary btn-lg" onClick={() => setSheet("newfield")}>New field</button> : null}
        </Sheet>
      ) : null}
      {sheet === "history" && doc ? (
        <HistorySheet
          fieldId={doc.id}
          timezone={zone}
          pending={book.ops.filter((op) => op.fieldId === doc.id).map((op) => summarizeOp(op))}
          rows={history}
          onOpen={() => {
            void fieldHistory({ data: { fieldId: doc.id, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } }).then(setHistory).catch(() => setHistory([]));
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === "trash" ? (
        <Sheet title="Trash" onClose={() => setSheet(null)} backOnly>
          {book.trash.length === 0 ? (
            <div className="empty">
              <Trash2 size={48} strokeWidth={1.75} aria-hidden="true" />
              <h3>Trash is empty</h3>
              <p>Deleted fields stay here until you restore them or delete them forever.</p>
            </div>
          ) : book.trash.map((field) => (
            <article key={field.id} className="rowcard">
              <strong>{field.name}</strong>
              <span className="t-caption">Field · {field.deletedAt ? formatDay(localDayOf(field.deletedAt)) : "Deleted"}</span>
              {book.editor ? (
                <div className="spread">
                  <button type="button" className="btn secondary" onClick={() => {
                    const result = commit({ id: crypto.randomUUID(), fieldId: field.id, type: "field.restore", baseVersion: field.version });
                    if (result.ok) book.selectField(field.id);
                    else fail(result);
                  }}>
                    Restore
                  </button>
                  <button type="button" className="btn btn-destructive" onClick={() => setPurgeId(field.id)}>Delete forever</button>
                </div>
              ) : null}
            </article>
          ))}
          {purgeId ? (
            <Confirm
              title="Delete forever?"
              body="This removes the field and its records. It cannot be undone."
              confirm="Delete forever"
              onCancel={() => setPurgeId(null)}
              onConfirm={() => {
                const field = book.trash.find((item) => item.id === purgeId);
                setPurgeId(null);
                if (!field) return;
                fail(commit({ id: crypto.randomUUID(), fieldId: field.id, type: "field.purge", baseVersion: field.version }));
              }}
            />
          ) : null}
        </Sheet>
      ) : null}
            <input
        ref={fileRef}
        type="file"
        accept="application/json,text/csv,.json,.csv"
        hidden
        suppressHydrationWarning
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file || !book.editor) return;
          void file.text().then((text) => {
            const now = new Date().toISOString();
            const csv = file.name.endsWith(".csv") || text.startsWith("fieldview,");
            if (!csv) {
              try {
                const raw = JSON.parse(text) as unknown;
                if (raw && typeof raw === "object" && "plotSize" in raw && Array.isArray((raw as { marks?: unknown }).marks)) {
                  const imported = fromTransfer(raw, { id: crypto.randomUUID(), now });
                  imported.version = 0;
                  const op: Op = { id: crypto.randomUUID(), fieldId: imported.id, type: "field.create", doc: imported, baseVersion: 0, proofKind: "import" };
                  fail(commit(op));
                  book.selectField(imported.id);
                  setSheet(null);
                  setNotice("Import succeeded");
                  return;
                }
              } catch (err) {
                setNotice(err instanceof Error ? err.message : "That field could not be read.");
                return;
              }
            }
            const parsed = csv
              ? fieldFromCsv(text, crypto.randomUUID(), now)
              : fieldFromJson(text, now);
            if (!parsed.ok) {
              setNotice(parsed.reason);
              return;
            }
            const imported = { ...parsed.doc, id: crypto.randomUUID(), version: 0 };
            const op: Op = { id: crypto.randomUUID(), fieldId: imported.id, type: "field.create", doc: imported, baseVersion: 0, proofKind: "import" };
            fail(commit(op));
            book.selectField(imported.id);
            setSheet(null);
            setNotice("Import succeeded");
          });
        }}
      />
    </main>
    <WarnSheet />
    </WarnProvider>
  );
}

function FieldNameHit({ doc, editor, statusText, open, onToggle, offline, waiting, syncShort, onPending }: {
  doc: FieldDoc | null;
  editor: boolean;
  statusText: string;
  open: boolean;
  onToggle: () => void;
  offline: boolean;
  waiting: boolean;
  syncShort: string;
  onPending: () => void;
}) {
  const warning = topWarning(useWarn().active);
  const base = doc ? `${doc.name}. ${editor ? statusText : `View only. ${statusText}`}` : "No field";
  return (
    <button
      type="button"
      className="fv-hit fv-fieldhit"
      aria-expanded={open}
      aria-label={warning ? `${base}. ${warning.title} ${warning.when}` : base}
      onClick={onToggle}
    >
      <span className={`fv-cap fv-fieldcap${open ? " is-on" : ""}`}>
        {warning ? <i className="fx-wdot" aria-hidden="true" /> : null}
        <span className="fv-fname">{doc ? doc.name : "No field"}</span>
        <ChevronDown size={16} aria-hidden="true" />
        <i className="fv-div" aria-hidden="true" />
        <span
          className={`fv-sync${offline ? " is-offline" : waiting ? " is-waiting" : ""}`}
          role="button"
          tabIndex={0}
          onClick={(event) => { event.stopPropagation(); event.preventDefault(); onPending(); }}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.stopPropagation(); event.preventDefault(); onPending(); } }}
        >
          {editor ? null : <Lock size={14} aria-hidden="true" />}
          <i className="led" />
          {syncShort}
        </span>
      </span>
    </button>
  );
}

function MapFrostNote({ hidden }: { hidden: boolean }) {
  const warn = useWarn();
  const finding = topFrost(warn.active);
  const show = !!finding && !hidden;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const frame = ref.current?.closest(".map-frame");
    if (!frame || !show) return;
    frame.classList.add("has-wnote");
    return () => frame.classList.remove("has-wnote");
  }, [show]);
  if (!show || !finding) return <div ref={ref} hidden />;
  return (
    <div ref={ref} className="fx-wmapnote">
      <WarnLine finding={finding} compact onOpen={() => warn.open(finding.key)} />
    </div>
  );
}

function LabelTapCard({ doc, tap, today, onClose, onInfo, onLogRun, onLabor, onIssue, onTest, onDelete }: {
  doc: FieldDoc;
  tap: { kind: "valve" | "varietal"; id: string; at: LabelAnchor };
  today: string;
  onClose: () => void;
  onInfo: (kind: "valve" | "varietal", id: string, name: string) => void;
  onLogRun: (id: string) => void;
  onLabor: (varietalId: string) => void;
  onIssue: (varietalId: string, valveId: string) => void;
  onTest: (varietalId: string) => void;
  onDelete: (varietalId: string, name: string) => void;
}) {
  const warn = useWarn();
  const valve = tap.kind === "valve";
  const item = (valve ? activeValves(doc) : activeVarietals(doc)).find((row) => row.id === tap.id);
  if (!item) return null;
  const name = item.name || (valve ? "Valve" : "Varietal");
  const soon = valve ? topSoon(warn.active, today) : null;
  const info = { label: "Info", onClick: () => onInfo(tap.kind, item.id, name) };
  const menu = valve
    ? [info, { label: "Log run", onClick: () => onLogRun(item.id) }, { label: "Post issue", onClick: () => onIssue("", item.id) }]
    : [info, { label: "Post labor", onClick: () => onLabor(item.id) }, { label: "Post issue", onClick: () => onIssue(item.id, "") }, { label: "Test", onClick: () => onTest(item.id) }, { label: "Delete varietal", onClick: () => onDelete(item.id, name) }];
  return (
    <LabelPopover
      key={`${tap.kind}:${item.id}`}
      name={name}
      color={item.color || "var(--gold)"}
      at={tap.at}
      onClose={onClose}
      note={soon ? { finding: soon, onOpen: () => { onClose(); warn.open(soon.key); } } : undefined}
      actions={menu}
    />
  );
}

function VineyardList({
  fields,
  settings,
  activeId,
  onPick,
}: {
  fields: FieldDoc[];
  settings: BookSettings;
  activeId: string;
  onPick: (id: string) => void;
}) {
  const groups = new Map<string, FieldDoc[]>();
  for (const field of fields) {
    const name = propertyLabel(field);
    const list = groups.get(name) ?? [];
    list.push(field);
    groups.set(name, list);
  }
  const active = fields.find((field) => field.id === activeId);
  const [open, setOpen] = useState(active ? propertyLabel(active) : ([...groups.keys()][0] ?? ""));
  const many = groups.size > 1;
  return (
    <div className="stack">
      {[...groups.entries()].map(([name, rows]) => {
        const shown = !many || open === name;
        return (
          <div key={name}>
            <button
              type="button"
              className="card is-nav"
              aria-expanded={shown}
              onClick={() => setOpen(shown && many ? "" : name)}
            >
              <span>
                <strong>{name}</strong>
                <span className="t-caption">{rows.length === 1 ? "1 field" : `${rows.length} fields`}</span>
              </span>
            </button>
            {shown ? (
              <ul className="plain nest">
                {rows.map((field) => (
                  <li key={field.id}>
                    <button
                      type="button"
                      className={field.id === activeId ? "card is-nav on" : "card is-nav"}
                      aria-current={field.id === activeId ? "true" : undefined}
                      onClick={() => onPick(field.id)}
                    >
                      <span>
                        <strong>{field.name}</strong>
                        <span className="t-caption">{fieldSummary(field, settings)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function FieldInfo({
  doc,
  editor,
  settings,
  onClose,
  onMeta,
  onPoint,
  onClimate,
  onContext,
  onDelete,
  onCount,
  boxDrawn,
  names = [],
}: {
  doc: FieldDoc;
  editor: boolean;
  settings: BookSettings;
  onClose: () => void;
  onMeta: (patch: MetaPatch) => { ok: boolean; reason?: string };
  onPoint: (point: WeatherPoint) => { ok: boolean; reason?: string };
  onClimate: () => void;
  onContext: (note: string) => void;
  onDelete: () => void;
  onCount: () => void;
  boxDrawn?: boolean;
  names?: readonly { id: string; name: string; deletedAt?: string | null; purgedAt?: string | null }[];
}) {
  const [name, setName] = useState(doc.name);
  const [property, setProperty] = useState(doc.property ?? "");
  const [place, setPlace] = useState<PlaceDraft>({
    lat: doc.lat == null ? "" : String(doc.lat),
    lon: doc.lon == null ? "" : String(doc.lon),
    zip: doc.weatherZip ?? "",
    elevation: doc.elevationFt == null ? "" : String(doc.elevationFt),
    timezone: doc.timezone,
    stationId: doc.weatherPoint.kind === "azmet" ? doc.weatherPoint.id : "",
  });
  const [override, setOverride] = useState(doc.acresOverride == null ? "" : String(doc.acresOverride));
  const [context, setContext] = useState(doc.weatherBook.winklerContext);
  const [askTrash, setAskTrash] = useState(false);
  const [infoError, setInfoError] = useState("");
  const shown = fieldSummary(doc, settings);
  const savePlace = () => {
    const elevation = place.elevation.trim() === "" ? null : Number(place.elevation);
    const result = onMeta({
      weatherZip: place.zip.trim() ? place.zip.trim() : null,
      lat: place.lat.trim() ? Number(place.lat) : null,
      lon: place.lon.trim() ? Number(place.lon) : null,
      elevationFt: elevation,
      timezone: place.timezone.trim(),
    });
    if (!result.ok) return;
    const point: WeatherPoint = place.stationId ? { kind: "azmet", id: place.stationId } : { kind: "grid" };
    onPoint(point);
  };
  return (
    <Sheet
      title="Field details"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button>
          {editor ? <button type="button" className="btn btn-primary btn-lg" onClick={() => {
            const label = name.trim();
            if (!label || label.length > FIELD_NAME_MAX) { setInfoError("Name must be 1 to 60 characters."); return; }
            if (fieldNameTaken(names, label, doc.id)) { setInfoError("A field already uses that name."); return; }
            setInfoError("");
            const named = onMeta({ name: label, property });
            if (!named.ok) { setInfoError(named.reason ?? "A field already uses that name."); return; }
            savePlace();
            onContext(context);
            onMeta({ acresOverride: override.trim() === "" ? null : Number(override) });
          }}>Save</button> : null}
        </>
      }
    >
      <p className="t-caption">Kept apart from the fields you add.</p>
      <article className="rowcard">
        <strong>{shown}</strong>
        <button type="button" className="btn secondary" onClick={onCount}>{boxDrawn ? "Box info" : "Count field"}</button>
      </article>
      <article className="card">
        <h3 className="section">Location</h3>
        <label className="stack">
          <span className="field-label">Name</span>
          <input className="field-input" maxLength={FIELD_NAME_MAX} disabled={!editor} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        {infoError ? <p className="note warn">{infoError}</p> : null}
        <label className="stack">
          <span className="field-label">Vineyard</span>
          <input className="field-input" maxLength={40} disabled={!editor} value={property} onChange={(event) => setProperty(event.target.value)} />
        </label>
        <PlaceFields draft={place} onChange={setPlace} disabled={!editor} />
      </article>
      {editor ? <button type="button" className="btn secondary" onClick={onClimate}>Reset frost, Kc, and Winkler from this site</button> : null}
      <label className="stack">
        <span className="field-label">Winkler context</span>
        <input
          className="field-input"
          maxLength={180}
          disabled={!editor}
          value={context}
          onChange={(event) => setContext(event.target.value)}
        />
      </label>
      <label className="stack">
        <span className="field-label">Acre override (blank uses the map)</span>
        <input className="field-input" inputMode="decimal" disabled={!editor} value={override} onChange={(event) => setOverride(event.target.value)} />
      </label>
      {doc.acresOverride != null ? <p className="note">Override. Every acre figure uses this number.</p> : <p className="note">Acres are the field grid plus the headland lane.</p>}
      <p className="spread"><span className="t-caption">Rows</span><span>{doc.rows}</span></p>
      <p className="spread"><span className="t-caption">Vines per row</span><span>{doc.vinesPerRow}</span></p>
      {editor ? <button type="button" className="btn btn-destructive" onClick={() => setAskTrash(true)}><Trash2 size={18} aria-hidden="true" />Move to trash</button> : null}
      {askTrash ? (
        <Confirm
          title="Move this field to trash?"
          body="You can restore it from Trash. Delete forever is a separate step."
          confirm="Move to trash"
          onCancel={() => setAskTrash(false)}
          onConfirm={() => { setAskTrash(false); onDelete(); }}
        />
      ) : null}
    </Sheet>
  );
}

function MorePage({ admin, editor, pending, onOpen }: { admin: boolean; editor: boolean; pending: number; onOpen: (id: string) => void }) {
  const row = (id: string, title: string, caption: string) => (
    <button key={id} type="button" className="card is-nav" onClick={() => onOpen(id)}>
      <MoreGlyph id={id} />
      <span><strong>{title}</strong><span className="t-caption">{caption}</span></span>
    </button>
  );
  return (
    <section className="page" aria-label="More">
      <h2 className="page-title">More</h2>
      <p className="t-eyebrow group-label">Records</p>
      {row("ripeness", "Ripeness", "Samples and the Brix chart")}
      {row("phenology", "Phenology", "Bud break through harvest")}
      {row("harvest", "Harvest", "Picks and tons")}
      {row("logbook", "Logs", "Watch, disease, frost, replant, events")}
      {row("sprays", "Spray diary", "Products, wait times, scouting")}
      <p className="t-eyebrow group-label">Field</p>
      {row("info", "Field details", "Name, location, elevation")}
      {row("varietals", "Varietals", "One varietal per vine")}
      {row("expand", "Expand", "Add rows or vines")}
      {row("report", "Report", "Print this field or this season")}
      <p className="t-eyebrow group-label">Sync</p>
      {row("pending", "Pending changes", pending ? `${pending} ${pending === 1 ? "change" : "changes"} waiting` : "Nothing waiting")}
      {row("history", "History", "What changed")}
      {row("trash", "Trash", "Restore a field")}
      {editor || admin ? (
        <>
          <p className="t-eyebrow group-label">Admin</p>
          {editor ? row("settings", "Settings", "Units, season, reminders") : null}
          {editor ? row("export", "Export and import", "JSON and CSV") : null}
          {admin ? row("account", "Account and people", "Roles and access") : null}
        </>
      ) : null}
      <a className="card is-nav" href="/privacy"><Shield size={22} strokeWidth={1.75} aria-hidden="true" /><span><strong>Privacy</strong><span className="t-caption">This phone, sign-out, and caches</span></span></a>
    </section>
  );
}

function MoreGlyph({ id }: { id: string }) {
  const props = { size: 22, strokeWidth: 1.75, "aria-hidden": true as const };
  if (id === "ripeness") return <Grape {...props} />;
  if (id === "phenology") return <Sprout {...props} />;
  if (id === "harvest") return <Wheat {...props} />;
  if (id === "logbook") return <ClipboardList {...props} />;
  if (id === "sprays") return <SprayCan {...props} />;
  if (id === "soil") return <Shovel {...props} />;
  if (id === "info") return <Info {...props} />;
  if (id === "varietals") return <Cherry {...props} />;
  if (id === "expand") return <Expand {...props} />;
  if (id === "report") return <FileText {...props} />;
  if (id === "pending") return <CloudUpload {...props} />;
  if (id === "history") return <History {...props} />;
  if (id === "trash") return <Trash2 {...props} />;
  if (id === "settings") return <Settings {...props} />;
  if (id === "export") return <FolderDown {...props} />;
  if (id === "account") return <Users {...props} />;
  return <Layers {...props} />;
}

function TabIcon({ name }: { name: Tab }) {
  const props = { size: 24, strokeWidth: 1.75, "aria-hidden": true as const };
  if (name === "home") return <House {...props} />;
  if (name === "field") return <LayoutGrid {...props} />;
  if (name === "stock") return <Package {...props} />;
  if (name === "apply") return <Droplets {...props} />;
  if (name === "soil") return <Triangle {...props} />;
  return <BarChart3 {...props} />;
}

function HistorySheet({
  fieldId,
  timezone,
  pending,
  rows,
  onOpen,
  onClose,
}: {
  fieldId: string;
  timezone: string;
  pending: string[];
  rows: { op_id: string; actor_name: string; summary: string; created_at: string }[];
  onOpen: () => void;
  onClose: () => void;
}) {
  useEffect(() => { onOpen(); }, [fieldId]);
  const merged: { key: string; summary: string; when: string; who: string; count: number; stamp: number | null }[] = [];
  for (const row of collapsePaintChunks(rows)) {
    const when = formatWhen(row.created_at, timezone);
    const who = personLabel(row.actor_name, "");
    const summary = row.summary.trim();
    const stamp = historyStamp(row.created_at);
    const last = merged[merged.length - 1];
    if (
      last &&
      last.summary === summary &&
      last.who === who &&
      last.stamp != null &&
      stamp != null &&
      Math.abs(stamp - last.stamp) <= 60_000
    ) {
      last.count += 1;
      continue;
    }
    merged.push({ key: row.op_id, summary, when, who, count: 1, stamp });
  }
  return (
    <Sheet title="History" onClose={onClose} backOnly>
      {pending.length ? <p className="note">On this phone: {pending.join(", ")}</p> : null}
      {merged.length === 0 ? (
        <div className="empty">
          <h3>No history yet</h3>
          <p>Changes show here after they sync.</p>
        </div>
      ) : (
        <ul className="plain">
          {merged.map((row) => (
            <li key={row.key} className="rowcard">
              <strong>{row.count > 1 ? `${row.summary} x${row.count}` : row.summary}</strong>
              <span className="t-caption">{row.when} · {row.who}</span>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

function historyStamp(iso: string): number | null {
  const trimmed = iso.trim();
  if (!/\d{4}-\d{2}-\d{2}/.test(trimmed)) return null;
  let normalized = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
  normalized = normalized.replace(/([+-]\d{2})(\d{2})$/, "$1:$2").replace(/([+-]\d{2})$/, "$1:00");
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date.getTime();
}

function personLabel(name: string, email: string): string {
  const clean = (name ?? "").trim();
  const badName = !clean || /^grok user$/i.test(clean) || /^[0-9a-f-]{16,}$/i.test(clean) || isHiddenMail(clean);
  if (!badName) return clean;
  const mail = (email ?? "").trim();
  if (mail && !isHiddenMail(mail) && mail.includes("@")) return mail;
  return "Invited person";
}

function isHiddenMail(mail: string): boolean {
  return /@viewer\.grok\.invalid$/i.test(mail) || /^[0-9a-f-]{8,}@/i.test(mail);
}

function download(name: string, body: string, type: string) {
  const blob = new Blob([body], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

const TILE_TEST: Record<string, SoilTestId> = {
  jar: "jar",
  ecph: "ecph",
  infil: "infiltration",
  slake: "slake",
  fizz: "fizz",
};

const TREND_ELEMENTS = ["N", "P", "K", "Ca", "Mg", "S", "Fe", "Mn", "Zn", "Cu", "B", "Mo"];

function SoilTrendHost(props: { blockId: string }) {
  const [rev, setRev] = useState(0);
  useEffect(() => listenSoil(() => setRev((n) => n + 1)), []);
  useEffect(() => {
    const on = () => setRev((n) => n + 1);
    window.addEventListener("fv-lab-tests", on);
    return () => window.removeEventListener("fv-lab-tests", on);
  }, []);
  const tests = useMemo(() => testsForChart(props.blockId), [props.blockId, rev]);
  return <SoilTrends tests={tests} blockId={props.blockId} elements={TREND_ELEMENTS} />;
}

function SoilTestStart(props: { doc: FieldDoc; onBegin: (zoneId: string, test: SoilTestId | null, tile: TestTile, zoneLabel: string) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const tick = () => setOpen(!!document.querySelector(".sl-page .fx-body > .sl-grid"));
    tick();
    const obs = new MutationObserver(tick);
    obs.observe(document.body, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, [props.doc.id]);
  if (!open || typeof document === "undefined") return null;
  const host = document.querySelector(".sl-page .fx-body");
  if (!host) return null;
  const pressed = document.querySelector(".sl-page .scope-row button[aria-pressed='true']");
  const zoneName = pressed?.textContent?.replace(/\s+/g, " ").trim() || "Whole field";
  const zone = activeVarietals(props.doc).find((item) => zoneName.includes(item.name));
  const zoneId = zone?.id ?? "";
  const label = zone?.name || "Whole field";
  return createPortal(
    <>
      <style>{`
        .sl-page .fx-body > .sl-grid,
        .sl-page .fx-body > .sl-sec,
        .sl-page .fx-body > .sl-tap { display: none !important; }
        .fv-soil-tests .sheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 80; max-height: 92dvh; overflow: auto; }
        .fv-soil-tests > section > header,
        .fv-soil-tests > section > h1,
        .fv-soil-tests > section > p { display: none; }
      `}</style>
      <div className="fv-soil-tests">
        <SoilTests
          selectedZone={label}
          onStart={(tile) => props.onBegin(zoneId, TILE_TEST[tile.id] ?? null, tile, label)}
        />
      </div>
    </>,
    host,
  );
}

