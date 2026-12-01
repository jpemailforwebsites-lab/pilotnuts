import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudRain,
  CloudSun,
  Droplets,
  Leaf,
  Pencil,
  SlidersHorizontal,
  Sun,
  Trash2,
} from "lucide-react";
import { stationFace } from "@/lib/field/azmet";
import { fieldSetupDoneOps } from "@/lib/field/field-point";
import { activeProjects, activeValves, activeVarietals, completedProjects, draftProjects, FIELD_NAME_MAX, fieldNameTaken, parseSpacingFt } from "@/lib/field/doc";
import { LABOR_CATEGORY_COLOR, LABOR_CATEGORY_LABEL, LABOR_CATEGORY_META, categoryHours, hoursTotal, laborCategory, laborInSpan, laborProjectName, laborWhereText } from "@/lib/field/labor";
import { cellAcres, cellIndex, countCells, displayAcres, fieldAcres, formatFixed, inField, percentLive, tallyField, vineCount } from "@/lib/field/math";
import { POST_EVERY_MAX, POST_EVERY_MIN, postSettings } from "@/lib/field/posts";
import { BUILD_LIMITS, buildSettings, buildSummary, cleanBuild, gaugeLabel } from "@/lib/field/build";
import { hasOldCropTag } from "@/lib/field/crop-class";
import { cellsForRows, firstOpenRun, rowRangeClash, rowsClash } from "@/lib/field/varietal-rows";
import { freshVarietal, hasBrix } from "@/lib/field/season";
import { ageText, archiveReport, deleteReport, isPlanPetiole, labAge, listenEvidence, reportsFor, type LabReport } from "@/lib/field/plan-evidence";
import { ageFromPlantedYear, ageLabel, blockStageOf, effectiveAge, isBaby, stageRail, withAge, yearPlantedInRange, type AgeCls } from "@/lib/field/baby-block";
import { AgeSegments } from "./baby-plan";
import { DataChipRow, useDataChips } from "./data-chip-scope";
import { CAT_COLORS, type BookSettings, type FieldDoc, type KcKey, type LaborCategory, type LaborEntry, type MetaPatch, type Op, type PhenoKind, type PostSettings, type BuildLabels, type BuildSettings, type ProjectEntry, type TrellisKind, type WeatherPoint, type WireGauge, type Schedule, type ScoutLog, type Spray, type Varietal } from "@/lib/field/types";
import {
  acresToArea,
  areaSuffix,
  areaToAcres,
  displayValveName,
  fToTemp,
  formatClock,
  formatDay,
  formatMonthDay,
  isDateOnly,
  timeInZone,
} from "@/lib/field/units";
import {
  addDays,
  comingRuns,
  convertValveLength,
  effectiveRunsInRange,
  hoursToMeet,
  lengthFromParts,
  lengthParts,
  needHoursText,
  nextRun,
  plannedMinutesAt,
  ranShortText,
  runGalPerVine,
  runHasPassed,
  runLengthText,
  scheduleCadence,
  scheduleOn,
  skipFace,
  sumGalPerVine,
  timeKey,
  valveBasis,
  valveFlow,
  valveGalHr,
  varietalRateFace,
  vinesOnValve,
  vinesOnValveAndVarietal,
  vinesOnVarietal,
  waterWeek,
  weekdaySchedule,
  weekdayUTC,
  weekGalText,
  weekSpanLabel,
  WEEK_STATE_TEXT,
  parseEfficiencyPct,
  dripRateText,
  latestShade,
  parseShadePct,
  parseWaterSharePct,
  readDripPair,
} from "@/lib/field/water";
import { cropShare, cropShareFace, fieldWeek, fieldWeekEnding } from "@/lib/field/water-kc";
import { ageLine, isYoungSeason, seasonAge, waterSharePctFor, YOUNG_SHARE_SOURCE } from "@/lib/field/vine-age";
import type { ResolvedDay } from "@/lib/field/weather";
import type { FocusHostProps } from "./focus";
import { canWriteBook, commitProjectStatus, CompletedProjectList, DraftProjectList, HoursForm, ProjectDetailSheet, ProjectFormSheet, ProjectList, UploadLaborSheet } from "./labor-sheet";
import { FinishToast } from "@/components/home/FinishToast";
import { bestFinding, useWarn } from "./use-warnings";
import { warnIcon } from "./warn-sheet";
import { MiniMap } from "./mini-map";
import { ValveMarker } from "./valve-marker";
import { Sheet, Confirm } from "./panels";
import { StationEditor } from "./station-editor";
import { useBackLayer } from "./use-back";
import { WaterTests } from "./water-tests";
import { mapBudgetGroups, seasonOf } from "@/lib/field/budget";
import { fieldStage, stageIconSrc } from "@/lib/field/phenology";
import { readStageLog } from "@/lib/field/stage-log";
import { liveStageRecords } from "@/lib/field/stage-keys";
import { vigorRecord } from "@/lib/field/vigor";
import { VigorCaptureSheet } from "./vigor-sheet";
import { markYieldFieldMigrated, scopeSummary, typedYieldTons, withSeasonYield } from "@/lib/field/season-plan";
import { deleteFlagWalkOp, flagReportLine, flagWalkTitle, normalizeNutrientTags, savedFlagReports } from "@/lib/field/flag-walk";
import { FlagTagChips } from "./flag-nutrient-tags";

export type AreaHooks = {
  boxCells: string[];
  onOpenMap: () => void;
  onEditArea: (kind: "valve" | "varietal", id: string) => void;
  onShowOnMap?: (keys: string[], opts?: { showValves?: boolean; showVarietals?: boolean; flagTitle?: string; flagId?: string }) => void;
  onExportLaborCsv?: () => void;
  onExportCensusCsv?: () => void;
};

type BookProps = FocusHostProps & AreaHooks;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEK_IDX = [1, 2, 3, 4, 5, 6, 0];
const CATS: { id: LaborCategory | "misc"; label: string }[] = [
  { id: "field", label: "Field" },
  { id: "canopy", label: "Canopy" },
  { id: "irrigation", label: "Irrigation" },
  { id: "pest", label: "Pest" },
  { id: "plant", label: "Plant" },
  { id: "harvest", label: "Harvest" },
  { id: "misc", label: "Misc" },
];
const CAT_COLOR: Record<string, string> = {
  canopy: "#5fa85a",
  irrigation: "#3bb2cd",
  harvest: "#9a7be0",
  field: "#8a948b",
  pest: "#e0873a",
  plant: "#e0b15a",
  misc: "#6a8f8a",
  fertilizer: "#6a8f8a",
};

function uid() {
  return crypto.randomUUID();
}

function areaText(acres: number, settings: FocusHostProps["settings"]) {
  const shown = acresToArea(acres, settings.areaUnit);
  return `${formatFixed(shown, shown >= 10 ? 1 : 2)} ${areaSuffix(settings.areaUnit)}`;
}

function num1(n: number) {
  const text = (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2);
  return text.replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
}

function brixText(tenths: number) {
  return (tenths / 10).toFixed(1);
}

function keysOf(doc: FieldDoc, kind: "valve" | "varietal", id: string) {
  const ids = kind === "valve" ? doc.valveIds : doc.varietalIds;
  const keys: string[] = [];
  for (let i = 0; i < ids.length; i += 1) {
    if (ids[i] !== id) continue;
    const r = Math.floor(i / doc.vinesPerRow) + 1;
    const v = (i % doc.vinesPerRow) + 1;
    keys.push(`${r}:${v}`);
  }
  return keys;
}

function stationLabel(doc: FieldDoc) {
  if (doc.weatherPoint.kind === "grid") return "None";
  return stationFace(doc.weatherPoint);
}

function listedFields(props: BookProps) {
  return props.fields.filter((field) => !field.deletedAt && (!field.archivedAt || field.id === props.doc?.id));
}

function Page({
  title,
  side,
  action,
  name,
  back,
  className,
  onBack,
  children,
  footer,
  chips,
}: {
  title: ReactNode;
  side?: string;
  action?: ReactNode;
  name?: string;
  back?: ReactNode;
  className?: string;
  onBack?: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Data sub-pages. Hidden off the Data tab. */
  chips?: boolean;
}) {
  const label = name ?? (typeof title === "string" ? title : "Page");
  return (
    <section className={className ? `fx-page ${className}` : "fx-page"} aria-label={label}>
      <header className="fx-bar">
        {onBack ? (
          <button type="button" className={back ? "fx-back fs-back" : "fx-back"} aria-label="Back" onClick={onBack}>
            {back ?? <ChevronLeft size={22} />}
          </button>
        ) : null}
        <div className="fx-titles">
          <h1>{title}</h1>
          {side ? <small>{side}</small> : null}
        </div>
        {action}
      </header>
      <div className="fx-body">{chips ? <DataChipRow /> : null}{children}</div>
      {footer}
    </section>
  );
}

function Segs({ value, options, onChange }: { value: string; options: string[]; onChange: (value: string) => void }) {
  return (
    <div className="fx-segs" role="tablist">
      {options.map((option) => (
        <button key={option} type="button" role="tab" aria-selected={value === option} onClick={() => onChange(option)}>{option}</button>
      ))}
    </div>
  );
}

function Step({ label, value, text, onLess, onMore, disabled }: { label: string; value: string; text?: string; onLess: () => void; onMore: () => void; disabled?: boolean }) {
  return (
    <div className="fx-step">
      <span>{label}</span>
      <button type="button" aria-label={`Less ${label}`} disabled={disabled} onClick={onLess}>–</button>
      <b>{text ?? value}</b>
      <button type="button" aria-label={`More ${label}`} disabled={disabled} onClick={onMore}>+</button>
    </div>
  );
}

function PostStrip({ every, primary }: { every: number; primary: boolean }) {
  const W = 356;
  const cy = 13;
  const step = 11;
  const parts: ReactNode[] = [];
  let x = 8;
  parts.push(
    <g key="end">
      <rect x={x - 1.6} y={5} width={3.2} height={17} rx={1} fill="#A97142" />
      <rect x={x - 4.5} y={4} width={9} height={3} rx={1} fill="#8B5A2B" />
    </g>,
  );
  x += step * 0.75;
  if (primary) parts.push(<line key="primary" x1={x} y1={cy - 5} x2={x} y2={cy + 5} stroke="#E0B84C" strokeWidth={1.6} strokeLinecap="round" />);
  x += 1;
  let group = 0;
  while (x < W - 30 && group < 40) {
    for (let i = 0; i < every; i += 1) {
      x += i === 0 ? 9 : step;
      parts.push(<circle key={`v${group}-${i}`} cx={x} cy={cy} r={3.4} fill="#8A948B" />);
    }
    x += 9;
    if (x >= W - 12) break;
    parts.push(<line key={`t${group}`} x1={x} y1={cy - 5} x2={x} y2={cy + 5} stroke="#A97142" strokeWidth={1.6} strokeLinecap="round" />);
    group += 1;
  }
  return (
    <div className="tp-prev">
      <svg className="tp-strip" viewBox={`0 0 ${W} 26`} preserveAspectRatio="xMinYMid meet" aria-hidden="true">
        <defs>
          <linearGradient id="tp-fade-g" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0.78" stopColor="#fff" stopOpacity="1" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <mask id="tp-fade">
            <rect x="0" y="0" width={W} height="26" fill="url(#tp-fade-g)" />
          </mask>
        </defs>
        <g mask="url(#tp-fade)">{parts}</g>
      </svg>
      <small>
        <span className="tp-lg">
          <svg width="9" height="13" viewBox="0 0 9 13" aria-hidden="true">
            <rect x="2.9" y="1.5" width="3.2" height="11.5" rx="1" fill="#A97142" />
            <rect x="0" y="0.5" width="9" height="3" rx="1" fill="#8B5A2B" />
          </svg>
          End post
        </span>
        {primary ? <span className="tp-lg"><i className="tp-t is-primary" />Primary</span> : null}
        <span className="tp-lg"><i className="tp-t" />T post · every {every}</span>
      </small>
    </div>
  );
}

function PostsCard({ doc, editor, onCommit }: { doc: FieldDoc; editor: boolean; onCommit: BookProps["onCommit"] }) {
  const s = postSettings(doc);
  const save = (next: PostSettings) => {
    if (!editor) return;
    onCommit({ id: uid(), fieldId: doc.id, type: "field.posts", baseVersion: doc.version, posts: next });
  };
  return (
    <div className="fx-card tp-card">
      <p className="fx-card-title"><b>Trellis posts</b></p>
      <label className="fx-line">
        <span>Show T posts on map</span>
        <input type="checkbox" role="switch" aria-label="Show T posts on map" checked={s.show} disabled={!editor} onChange={(e) => save({ ...s, show: e.target.checked })} />
      </label>
      <Step
        label="Plants between posts"
        value={String(s.every)}
        disabled={!editor}
        onLess={() => { if (s.every > POST_EVERY_MIN) save({ ...s, every: s.every - 1 }); }}
        onMore={() => { if (s.every < POST_EVERY_MAX) save({ ...s, every: s.every + 1 }); }}
      />
      <label className="fx-line">
        <span>Primary post next to each end post</span>
        <input type="checkbox" role="switch" aria-label="Primary post next to each end post" checked={s.primary} disabled={!editor} onChange={(e) => save({ ...s, primary: e.target.checked })} />
      </label>
      <PostStrip every={s.every} primary={s.primary} />
    </div>
  );
}

function BuildSettingsRow({ doc, onOpen }: { doc: FieldDoc; onOpen: () => void }) {
  return (
    <div className="fx-card">
      <button type="button" className="fx-line bld-row" onClick={onOpen}>
        <span><b>Build settings</b><small>{buildSummary(buildSettings(doc))}</small></span>
        <ChevronRight size={18} />
      </button>
    </div>
  );
}

type BuildStepKey = "endGap" | "tail" | "arms" | "wrap" | "anchorH" | "anchorD" | "polyTail";

/** Number box that saves on blur / Enter. Bad input snaps back. `blank` lets an empty box save null. */
function BuildInput({ label, value, min, max, blank, disabled, onSave }: { label: string; value: number | null; min: number; max: number; blank?: boolean; disabled?: boolean; onSave: (n: number | null) => void }) {
  const shown = value == null ? "" : String(value);
  const [draft, setDraft] = useState(shown);
  useEffect(() => { setDraft(shown); }, [shown]);
  const commit = () => {
    const text = draft.trim();
    if (text === "") {
      if (blank && value != null) onSave(null);
      else setDraft(shown);
      return;
    }
    const n = Number(text);
    if (!Number.isFinite(n) || n < min || n > max) { setDraft(shown); return; }
    if (n !== value) onSave(n);
  };
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      value={draft}
      disabled={disabled}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
    />
  );
}

function BuildTextRow({ label, value, disabled, onSave }: { label: string; value: string; disabled?: boolean; onSave: (text: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);
  return (
    <label className="fx-line bld-text">
      <span>{label}</span>
      <input
        aria-label={label}
        maxLength={60}
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => { if (draft.trim() !== value) onSave(draft.trim()); }}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
      />
    </label>
  );
}

/** "‹ Build settings" and "‹ Labels" sub-pages. Every change saves at once as one field.build op. */
function BuildSettingsScreen({
  doc,
  editor,
  metric,
  page,
  onPage,
  onBack,
  onCommit,
}: {
  doc: FieldDoc;
  editor: boolean;
  metric: boolean;
  page: "main" | "labels";
  onPage: (page: "main" | "labels") => void;
  onBack: () => void;
  onCommit: BookProps["onCommit"];
}) {
  const s = buildSettings(doc);
  const p = postSettings(doc);
  const save = (patch: Partial<BuildSettings>) => {
    if (!editor) return;
    const next = cleanBuild({ ...s, ...patch });
    if (!next) return;
    onCommit({ id: uid(), fieldId: doc.id, type: "field.build", baseVersion: doc.version, build: next });
  };
  const step = (key: BuildStepKey, by: number) => {
    const [lo, hi] = BUILD_LIMITS[key];
    const next = Math.min(hi, Math.max(lo, s[key] + by));
    if (next !== s[key]) save({ [key]: next } as Partial<BuildSettings>);
  };
  const stepper = (key: BuildStepKey, label: string, unit: string) => (
    <Step label={label} value={`${num1(s[key])}${unit}`} disabled={!editor} onLess={() => step(key, -1)} onMore={() => step(key, 1)} />
  );
  const gaugeSegs = (label: string, value: WireGauge, onPick: (g: WireGauge) => void) => (
    <div className="fx-line bld-seg">
      <span>{label}</span>
      <Segs value={gaugeLabel(value)} options={[gaugeLabel("14"), gaugeLabel("12.5")]} onChange={(text) => onPick(text === gaugeLabel("14") ? "14" : "12.5")} />
    </div>
  );
  if (page === "labels") {
    const label = (key: keyof BuildLabels, text: string) => (
      <BuildTextRow label={text} value={s.labels[key]} disabled={!editor} onSave={(value) => save({ labels: { ...s.labels, [key]: value } })} />
    );
    return (
      <Page title="Labels" onBack={() => onPage("main")}>
        <p className="bld-info">Text only. Shown in Copy and CSV. Counts do not change.</p>
        <div className="fx-card bld-set">
          {label("endPost", "End post")}
          {label("linePost", "Line post")}
          {label("arm", "Cross arm")}
          {label("bolt", "Bolt")}
          {label("stake", "Stake")}
          {label("tube", "Grow tube")}
        </div>
      </Page>
    );
  }
  return (
    <Page title="Build settings" onBack={onBack}>
      <div className="fx-card bld-set">
        <p className="bld-info"><b>Line posts:</b> from Trellis posts · every {p.every} vines = {num1(p.every * doc.vineFt)} ft · primary {p.primary ? "on" : "off"}</p>
        <p className="bld-info"><b>Spacing:</b> vine {num1(doc.vineFt)} ft · row {num1(doc.rowFt)} ft</p>
        {metric ? <p className="bld-info">Build settings and the build list are in feet.</p> : null}
        {stepper("endGap", "End gap", " ft")}
        {stepper("tail", "Tie-off tail", " ft")}
        {stepper("arms", "Arm levels", "")}
        {gaugeSegs("Top wire gauge", s.topGauge, (g) => save({ topGauge: g }))}
        {stepper("wrap", "Top wire wrap per end post", " ft")}
        <div className="fx-line bld-seg">
          <span>End bracing</span>
          <Segs value={s.bracing === "anchor" ? "Earth anchor" : "H-brace"} options={["Earth anchor", "H-brace"]} onChange={(text) => save({ bracing: text === "H-brace" ? "hbrace" : "anchor" })} />
        </div>
        {s.bracing === "anchor" ? stepper("anchorH", "Anchor height", " ft") : null}
        {s.bracing === "anchor" ? stepper("anchorD", "Anchor distance", " ft") : null}
        {gaugeSegs(s.bracing === "anchor" ? "Anchor wire gauge" : "Brace wire gauge", s.anchorGauge, (g) => save({ anchorGauge: g }))}
        <label className="fx-line bld-num">
          <span>Roll length 12.5-ga HT</span>
          <BuildInput label="Roll length 12.5-ga HT, ft" value={s.roll125} min={BUILD_LIMITS.roll[0]} max={BUILD_LIMITS.roll[1]} blank disabled={!editor} onSave={(n) => save({ roll125: n == null ? null : Math.round(n) })} />
          <b>ft</b>
        </label>
        <label className="fx-line bld-num">
          <span>Roll length 14-ga</span>
          <BuildInput label="Roll length 14-ga, ft" value={s.roll14} min={BUILD_LIMITS.roll[0]} max={BUILD_LIMITS.roll[1]} blank disabled={!editor} onSave={(n) => save({ roll14: n == null ? null : Math.round(n) })} />
          <b>ft</b>
        </label>
        <div className="fx-line bld-waste">
          <span>Waste</span>
          <label>wire <BuildInput label="Wire waste, percent" value={s.wireWaste} min={0} max={50} disabled={!editor} onSave={(n) => save({ wireWaste: n ?? 0 })} /> %</label>
          <label>poly <BuildInput label="Poly waste, percent" value={s.polyWaste} min={0} max={50} disabled={!editor} onSave={(n) => save({ polyWaste: n ?? 0 })} /> %</label>
          <label>staples <BuildInput label="Staple waste, percent" value={s.stapleWaste} min={0} max={50} disabled={!editor} onSave={(n) => save({ stapleWaste: n ?? 0 })} /> %</label>
        </div>
        {stepper("polyTail", "Poly tail", " ft")}
        <div className="fx-line bld-seg">
          <span>Header end</span>
          <Segs value={s.headerEnd === "start" ? "Row start" : "Row end"} options={["Row start", "Row end"]} onChange={(text) => save({ headerEnd: text === "Row end" ? "end" : "start" })} />
        </div>
        <label className="fx-line">
          <span>Training stakes</span>
          <input type="checkbox" role="switch" aria-label="Training stakes" checked={s.stakes} disabled={!editor} onChange={(event) => save({ stakes: event.target.checked })} />
        </label>
        <label className="fx-line">
          <span>Grow tubes</span>
          <input type="checkbox" role="switch" aria-label="Grow tubes" checked={s.tubes} disabled={!editor} onChange={(event) => save({ tubes: event.target.checked })} />
        </label>
        <button type="button" className="fx-line bld-row" onClick={() => onPage("labels")}>
          <span><b>Labels</b><small>end post, line post, cross arm, bolt, stake, grow tube</small></span>
          <ChevronRight size={18} />
        </button>
      </div>
    </Page>
  );
}

function Save({ label, disabled, onClick }: { label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <div className="fx-foot">
      <button type="button" className="btn btn-primary btn-lg fx-save" disabled={disabled} onClick={onClick}>{label}</button>
    </div>
  );
}

function DateRow({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="fx-line">
      <span>{label}</span>
      <input type="date" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
      <b>{formatDay(value)}</b>
    </label>
  );
}

function mondayWeek(anchor: string) {
  const dow = weekdayUTC(anchor);
  const start = addDays(anchor, dow === 0 ? -6 : 1 - dow);
  return { start, end: addDays(start, 6) };
}

function monthSpan(anchor: string) {
  const year = Number(anchor.slice(0, 4));
  const month = Number(anchor.slice(5, 7));
  const dim = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { start: `${anchor.slice(0, 7)}-01`, end: `${anchor.slice(0, 7)}-${String(dim).padStart(2, "0")}`, label: MONTHS[month - 1], year, month, dim };
}

function shownCat(entry: LaborEntry, projects?: FieldDoc["projects"]): LaborCategory {
  const category = laborCategory(entry, projects);
  return category === "fertilizer" ? "misc" : category;
}

function catLabel(category: string) {
  return CATS.find((item) => item.id === category)?.label ?? "Misc";
}

function latestSamples(doc: FieldDoc, varietalId: string) {
  return doc.ripeness.filter((sample) => sample.varietalId === varietalId).filter(hasBrix).sort((a, b) => (a.date < b.date ? 1 : -1));
}

function gainText(doc: FieldDoc, varietalId: string) {
  const rows = latestSamples(doc, varietalId);
  const latest = rows[0];
  if (!latest) return "";
  const older = rows.find((sample) => {
    const [y1, m1, d1] = sample.date.split("-").map(Number);
    const [y2, m2, d2] = latest.date.split("-").map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000) >= 14;
  });
  if (!older) return "";
  const delta = (latest.brixTenths - older.brixTenths) / 10;
  const days = Math.round((Date.parse(`${latest.date}T00:00:00Z`) - Date.parse(`${older.date}T00:00:00Z`)) / 86_400_000);
  return `${delta > 0 ? "+" : ""}${delta.toFixed(1)} in ${days} days`;
}

export function isFlagWalkLog(log: { pest?: string; pestOther?: string; note?: string; cells?: { r: number; v: number }[] }): boolean {
  return (
    log.pestOther === "flag_walk" ||
    log.pest === "flag_walk" ||
    (log.note === "Sway test check" && Array.isArray(log.cells) && log.cells.length > 0)
  );
}


/** The element that scrolls Data pages: the page body if it scrolls, else the document. */
function pageScroller(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const body = document.querySelector<HTMLElement>(".fx-page .fx-body");
  if (body && body.scrollHeight > body.clientHeight) return body;
  return document.scrollingElement as HTMLElement | null;
}

export function FieldScreen(props: BookProps & { onBack: () => void; onEdit: () => void; onIssue: () => void }) {
  const { doc } = props;
  const [open, setOpen] = useState(false);
  const [activeReportId, setActiveReportId] = useState<string | null>(null);
  const [buildPage, setBuildPage] = useState<null | "main" | "labels">(null);
  const fieldScroll = useRef(0);
  useEffect(() => {
    const el = pageScroller();
    if (!el) return;
    if (buildPage) el.scrollTop = 0;
    else if (fieldScroll.current) {
      const top = fieldScroll.current;
      requestAnimationFrame(() => { el.scrollTop = top; });
    }
  }, [buildPage]);
  if (!doc) return null;
  if (buildPage) {
    return (
      <BuildSettingsScreen
        doc={doc}
        editor={props.editor}
        metric={props.settings.lengthUnit === "m"}
        page={buildPage}
        onPage={setBuildPage}
        onBack={() => setBuildPage(null)}
        onCommit={props.onCommit}
      />
    );
  }
  const flagReports = doc.scouts.filter((s) => isFlagWalkLog(s)).slice().reverse();
  const activeReport = flagReports.find((r) => r.id === activeReportId) ?? flagReports[0] ?? null;
  const tally = tallyField(doc);
  const vinesN = vineCount(tally);
  const live = percentLive(tally.live, vinesN);
  const vines = vinesN || 1;
  const acres = displayAcres(doc);
  return (
    <Page
      title="Field"
      action={props.editor ? <button type="button" className="fx-action" onClick={props.onEdit}>Edit</button> : undefined}
      onBack={props.onBack}
    >
      <button type="button" className="fx-line fx-picker" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <b>{doc.name}</b>
        <ChevronDown size={18} />
      </button>
      {open ? (
        <div className="fx-card">
          {listedFields(props).map((field) => {
            const count = tallyField(field);
            const n = vineCount(count);
            return (
              <button key={field.id} type="button" className="fx-line" onClick={() => { props.onActive(field.id); setOpen(false); }}>
                <span><b>{field.name}</b><small>{areaText(displayAcres(field).acres, props.settings)} · {n.toLocaleString("en-US")} {n === 1 ? "vine" : "vines"}</small></span>
                {field.id === doc.id ? <b className="is-gold">✓</b> : null}
              </button>
            );
          })}
        </div>
      ) : null}
      <article className="fx-card">
        <p className="fx-live"><b>{live == null ? "–" : `${Math.round(live * 100)}%`}</b> live <span>{vinesN.toLocaleString("en-US")} {vinesN === 1 ? "vine" : "vines"}</span></p>
        <div className="fx-barline">
          {tally.live > 0 ? <i className="is-live" style={{ width: `${(tally.live / vines) * 100}%` }} /> : null}
          {tally.stunted > 0 ? <i className="is-stunted" style={{ width: `${(tally.stunted / vines) * 100}%` }} /> : null}
          {tally.dead > 0 ? <i className="is-dead" style={{ width: `${(tally.dead / vines) * 100}%` }} /> : null}
          {tally.baby > 0 ? <i className="is-young" style={{ width: `${(tally.baby / vines) * 100}%` }} /> : null}
        </div>
        <div className="fx-quad">
          <p><i className="swatch swatch-live" /> Live <b>{tally.live.toLocaleString("en-US")}</b></p>
          <p><i className="swatch swatch-stunted" /> Weak <b>{tally.stunted.toLocaleString("en-US")}</b></p>
          <p><i className="swatch swatch-dead" /> Dead <b>{tally.dead.toLocaleString("en-US")}</b></p>
          <p><i className="swatch swatch-baby" /> Young <b>{tally.baby.toLocaleString("en-US")}</b></p>
          <p><i className="swatch swatch-vacant" /> Empty <b>{tally.vacant.toLocaleString("en-US")}</b></p>
        </div>
      </article>
      {flagReports.length > 0 && activeReport ? (
        <article className="fx-card fx-scatter-card" aria-label="Flag walk reports">
          <div className="fx-scatter-top">
            <b>Flag walk reports</b>
            <span>{flagReports.length} saved</span>
          </div>
          <div className="fx-scatter-canvas-wrap">
            <div className="fx-scatter-meta">
              <div className="fx-scatter-title">
                <i className="swatch swatch-flag-dot" />
                {flagWalkTitle(activeReport.note)}
              </div>
              <span className="fx-scatter-sub">
                {flagReportLine(activeReport, doc.lat)}
              </span>
            </div>
            <svg className="fx-scatter-svg" viewBox="0 0 340 148" role="img" aria-label={`Scatter plot for ${activeReport.note || "Flag walk"}`}>
              <text x="6" y="18" fill="#6f7c70" fontSize="9" fontFamily="Outfit, sans-serif">R1</text>
              <text x="6" y="78" fill="#6f7c70" fontSize="9" fontFamily="Outfit, sans-serif">R{Math.max(1, Math.round(doc.rows / 2))}</text>
              <text x="6" y="136" fill="#6f7c70" fontSize="9" fontFamily="Outfit, sans-serif">R{doc.rows}</text>
              <text x="28" y="145" fill="#6f7c70" fontSize="8.5" fontFamily="Outfit, sans-serif">V1</text>
              <text x="170" y="145" fill="#6f7c70" fontSize="8.5" fontFamily="Outfit, sans-serif">V{Math.max(1, Math.round(doc.vinesPerRow / 2))}</text>
              <text x="312" y="145" fill="#6f7c70" fontSize="8.5" fontFamily="Outfit, sans-serif">V{doc.vinesPerRow}</text>
              {(() => {
                const rStep = Math.max(1, Math.ceil(doc.rows / 24));
                const vStep = Math.max(1, Math.ceil(doc.vinesPerRow / 36));
                const bg: ReactNode[] = [];
                for (let r = 1; r <= doc.rows; r += rStep) {
                  const edge = doc.edges[r - 1];
                  for (let v = 1; v <= doc.vinesPerRow; v += vStep) {
                    if (edge && !inField(edge, v)) continue;
                    const cx = 28 + ((v - 1) / Math.max(1, doc.vinesPerRow - 1)) * 300;
                    const cy = 12 + ((r - 1) / Math.max(1, doc.rows - 1)) * 124;
                    bg.push(<circle key={`b-${r}-${v}`} cx={cx} cy={cy} r={1.15} fill="#253528" />);
                  }
                }
                return bg;
              })()}
              {activeReport.cells.map((c, idx) => {
                const cx = 28 + ((c.v - 1) / Math.max(1, doc.vinesPerRow - 1)) * 300;
                const cy = 12 + ((c.r - 1) / Math.max(1, doc.rows - 1)) * 124;
                return (
                  <g key={`f-${idx}-${c.r}-${c.v}`}>
                    <circle cx={cx} cy={cy} r={5} fill="rgba(255,138,61,0.26)" />
                    <circle cx={cx} cy={cy} r={2.9} fill="#ff8a3d" />
                  </g>
                );
              })}
            </svg>
            {flagReports.map((rep) => {
              const isCurrent = rep.id === activeReport.id;
              const repKeys = rep.cells.map((c) => `${c.r}:${c.v}`);
              const tags = normalizeNutrientTags(rep.nutrientTags);
              return (
                <div key={rep.id} className="fx-scatter-hist">
                  <button
                    type="button"
                    className="fx-scatter-pick"
                    onClick={() => setActiveReportId(rep.id)}
                    style={{ border: 0, background: "transparent", color: "inherit", textAlign: "left", padding: 0, font: "inherit", flex: 1 }}
                  >
                    <b>{flagReportLine(rep, doc.lat)}</b>
                    {tags ? <FlagTagChips tags={tags} /> : null}
                  </button>
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    {!isCurrent ? (
                      <button type="button" className="fx-scatter-btn" onClick={() => setActiveReportId(rep.id)}>
                        View plot ›
                      </button>
                    ) : null}
                    {props.onShowOnMap ? (
                      <button
                        type="button"
                        className="fx-scatter-btn"
                        onClick={() => props.onShowOnMap?.(repKeys, { flagTitle: flagWalkTitle(rep.note), flagId: rep.id })}
                      >
                        Show on map ›
                      </button>
                    ) : null}
                    {props.editor ? (
                      <button
                        type="button"
                        className="fx-scatter-btn"
                        aria-label={`Delete ${rep.note || "Flag walk"}`}
                        onClick={() => props.onCommit(deleteFlagWalkOp(doc.id, doc.version, rep.id, uid()))}
                      >
                        ×
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </article>
      ) : null}
      {savedFlagReports(doc.scouts).length > 0 ? (
        <div className="fx-card">
          <p className="fx-card-title"><b>Reports</b></p>
          {savedFlagReports(doc.scouts).map((rep) => {
            const log = doc.scouts.find((item) => item.id === rep.id);
            const keys = (log?.cells ?? []).map((cell) => `${cell.r}:${cell.v}`);
            return (
              <button key={rep.id} type="button" className="fx-line" onClick={() => props.onShowOnMap?.(keys, { flagTitle: rep.name, flagId: rep.id })}>
                <span><b>{rep.name}</b><small>{rep.count} flagged · {formatDay(rep.date)}{rep.tags ? <FlagTagChips tags={rep.tags} /> : null}</small></span>
                <ChevronRight size={18} />
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="fx-card">
        <p className="fx-line"><span>Rows × vines</span><b>{doc.rows} × {doc.vinesPerRow}</b></p>
        <p className="fx-line"><span>Acres</span><b>{areaText(acres.acres, props.settings)}{acres.override ? "" : " est."}</b></p>
        <button type="button" className="fx-line" onClick={props.onOpenMap}><span>Edit on map</span><ChevronRight size={18} /></button>
        {props.onExportCensusCsv ? (
          <button type="button" className="fx-line" onClick={props.onExportCensusCsv}>
            <span>Export census CSV</span>
            <b className="is-gold">CSV</b>
          </button>
        ) : null}
      </div>
      <PostsCard doc={doc} editor={props.editor} onCommit={props.onCommit} />
      <BuildSettingsRow doc={doc} onOpen={() => { fieldScroll.current = pageScroller()?.scrollTop ?? 0; setBuildPage("main"); }} />
      {issueTable(doc).length > 0 ? (
        <div className="fx-card">
          <p className="fx-card-title"><b>Issues</b></p>
          {issueTable(doc).slice(0, 8).map((row) => (
            <div key={row.id} className="fx-line">
              <span><b>{row.notes}</b><small>{row.place} · {formatDay(row.date)}</small></span>
              {row.keys.length > 0 && props.onShowOnMap ? (
                <button type="button" className="fx-link" onClick={() => props.onShowOnMap?.(row.keys)}>View on map</button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      <div className="fx-card">
        <p className="fx-line"><span>ZIP</span><b>{doc.weatherZip || "–"}</b></p>
        <p className="fx-line"><span>Elevation</span><b>{doc.elevationFt == null ? "–" : `${Math.round(doc.elevationFt).toLocaleString("en-US")} ft`}</b></p>
        <p className="fx-line"><span>Weather station</span><b>{stationLabel(doc)}</b></p>
      </div>
    </Page>
  );
}

function issueTable(doc: FieldDoc) {
  const keysFor = (log: ScoutLog) => {
    if (log.cells.length > 0) return log.cells.map((c) => `${c.r}:${c.v}`);
    if (log.valveId) return keysOf(doc, "valve", log.valveId);
    if (log.varietalId) return keysOf(doc, "varietal", log.varietalId);
    return [] as string[];
  };
  const placeOf = (log: ScoutLog) => {
    if (log.cells.length === 1) return `Row ${log.cells[0].r} · Vine ${log.cells[0].v}`;
    if (log.cells.length > 1) {
      const rows = log.cells.map((c) => c.r);
      const vines = log.cells.map((c) => c.v);
      return `R${Math.min(...rows)}–${Math.max(...rows)} · V${Math.min(...vines)}–${Math.max(...vines)} (${log.cells.length})`;
    }
    if (log.valveId) return doc.valves.find((item) => item.id === log.valveId)?.name || "Valve";
    if (log.scope === "varietal" && log.varietalId) return doc.varietals.find((item) => item.id === log.varietalId)?.name || doc.name;
    return doc.name;
  };
  const rows = doc.scouts.filter((log) => !isFlagWalkLog(log)).map((log) => {
    let type = "Other";
    if (log.kind === "disease") type = "Disease";
    else if (log.pestOther === "water") type = "Water";
    else if (log.pest) type = "Pest";
    const named = log.kind === "replant" ? (log.replant === "done" ? "Replanted" : "Replant needed") : log.note || type;
    return { id: log.id, date: log.date, type, place: placeOf(log), notes: log.kind === "replant" ? `${named}${log.note ? `, ${log.note}` : ""}` : log.note || named, keys: keysFor(log) };
  });
  for (const spray of doc.sprays) {
    rows.push({
      id: spray.id,
      date: spray.date,
      type: "Spray",
      place: spray.varietalId ? doc.varietals.find((item) => item.id === spray.varietalId)?.name || doc.name : doc.name,
      notes: spray.note ? `${spray.product}, ${spray.note}` : spray.product,
      keys: spray.varietalId ? keysOf(doc, "varietal", spray.varietalId) : [],
    });
  }
  return rows.sort((a, b) => (a.date < b.date ? 1 : -1));
}

const TRELLIS_ROWS: { id: TrellisKind; pick: string; face: string; note: string }[] = [
  { id: "vsp", pick: "VSP · cordon + catch wires", face: "VSP", note: "cordon + 2 catch wires" },
  { id: "sprawl", pick: "Sprawl / high wire · no catch wires", face: "Sprawl", note: "no catch wires" },
  { id: "quad", pick: "Quad cordon / GDC / Wye", face: "Quad", note: "" },
  { id: "lyre", pick: "Lyre or V", face: "Lyre", note: "" },
  { id: "other", pick: "Other", face: "Other", note: "" },
];

function pctText(efficiency: number): string {
  const pct = Math.round(efficiency * 1000) / 10;
  return Number.isInteger(pct) ? String(pct) : pct.toFixed(1);
}

function waterSourceLine(doc: FieldDoc): { name: string; when: string } | null {
  const tests = (doc.waterTests ?? []).filter((test) => test.sourceName.trim() && test.date);
  if (tests.length === 0) return null;
  const latest = [...tests].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const month = MONTHS[Number(latest.date.slice(5, 7)) - 1] ?? "";
  return { name: latest.sourceName.trim(), when: `${month} ${latest.date.slice(0, 4)}`.trim() };
}

export function EditFieldScreen(props: {
  doc: FieldDoc | null;
  editor?: boolean;
  settings: BookSettings;
  today: string;
  names?: readonly { id: string; name: string; deletedAt?: string | null; purgedAt?: string | null }[];
  onCommit: (op: Op) => { ok: boolean; reason?: string };
  onBack: () => void;
  back?: string;
  onOpenVarietal?: (id: string) => void;
  onOpenValve?: (id: string) => void;
  onOpenThresholds?: () => void;
}) {
  const field = props.doc;
  const chipScope = useDataChips()?.selected ?? "field";
  const [name, setName] = useState(field?.name ?? "");
  const [zip, setZip] = useState(field?.weatherZip ?? "");
  const [elevation, setElevation] = useState(field?.elevationFt == null ? "" : String(Math.round(field.elevationFt)));
  const [point, setPoint] = useState<WeatherPoint>(field?.weatherPoint ?? { kind: "grid" });
  const [rowText, setRowText] = useState(field ? String(field.rowFt) : "");
  const [vineText, setVineText] = useState(field ? String(field.vineFt) : "");
  const [own, setOwn] = useState(field?.acresOverride != null);
  const [acres, setAcres] = useState(field?.acresOverride == null ? "" : String(Math.round(acresToArea(field.acresOverride, props.settings.areaUnit) * 100) / 100));
  const [effText, setEffText] = useState(field ? pctText(field.water.efficiency) : "90");
  const [ask, setAsk] = useState(false);
  const [pick, setPick] = useState(false);
  const [effOpen, setEffOpen] = useState(false);
  const [waterOpen, setWaterOpen] = useState(false);
  const [error, setError] = useState("");
  if (!field) return null;
  const editor = !!props.editor;
  const rowParsed = parseSpacingFt(rowText);
  const vineParsed = parseSpacingFt(vineText);
  const mapAcres = fieldAcres({
    ...field,
    rowFt: rowParsed.ok ? rowParsed.ft : field.rowFt,
    vineFt: vineParsed.ok ? vineParsed.ft : field.vineFt,
  });
  const spaces = countCells(field).spaces;
  const stationed = point.kind !== "grid";
  const stationName = point.kind === "grid" ? "Area" : stationFace(point);
  const source = waterSourceLine(field);
  const mapAcresText = own ? "" : areaText(displayAcres({ ...field, acresOverride: null, vineFt: vineParsed.ok ? vineParsed.ft : field.vineFt, rowFt: rowParsed.ok ? rowParsed.ft : field.rowFt }).acres, props.settings).replace(` ${areaSuffix(props.settings.areaUnit)}`, "");
  const save = () => {
    const label = name.trim();
    if (!label || label.length > FIELD_NAME_MAX) {
      setError("Name must be 1 to 60 characters.");
      return;
    }
    if (fieldNameTaken(props.names ?? [], label, field.id)) {
      setError("A field already uses that name.");
      return;
    }
    if (!rowParsed.ok || !vineParsed.ok) {
      setError("Use 1 to 30 ft.");
      return;
    }
    const effChanged = effText.trim() !== pctText(field.water.efficiency);
    const eff = effChanged ? parseEfficiencyPct(effText) : null;
    if (eff && !eff.ok) {
      setError(eff.reason);
      return;
    }
    setError("");
    const elev = elevation.trim() ? Number(elevation.replace(/,/g, "")) : null;
    const override = own && acres.trim() ? areaToAcres(Number(acres), props.settings.areaUnit) : null;
    const patch: MetaPatch = {
      name: label,
      weatherZip: zip.trim() || null,
      elevationFt: elev,
      acresOverride: override,
    };
    if (vineParsed.ft !== field.vineFt) patch.vineFt = vineParsed.ft;
    if (rowParsed.ft !== field.rowFt) patch.rowFt = rowParsed.ft;
    const meta = props.onCommit({
      id: uid(),
      fieldId: field.id,
      type: "field.meta",
      baseVersion: field.version,
      patch,
    });
    if (!meta.ok) {
      setError(meta.reason ?? "Not saved");
      return;
    }
    const samePoint = JSON.stringify(point) === JSON.stringify(field.weatherPoint);
    if (!samePoint) {
      for (const op of fieldSetupDoneOps(field, { name: label, zip: zip.trim() || null, weatherPoint: point })) {
        if (op.type !== "weather.point") continue;
        props.onCommit(op);
      }
    }
    if (eff && eff.ok) {
      const water = props.onCommit({
        id: uid(),
        fieldId: field.id,
        type: "water.prefs",
        baseVersion: field.version,
        prefs: { ...field.water, efficiency: eff.efficiency },
      });
      if (!water.ok) {
        setError(water.reason ?? "Not saved");
        return;
      }
    }
    props.onBack();
  };
  return (
    <Page
      className="fs-setup"
      title={field.name}
      name={field.name}
      side="Field setup"
      back={props.back ?? "‹ Field"}
      onBack={props.onBack}
      action={<button type="button" className="fs-done" disabled={!name.trim()} onClick={save}>Done</button>}
      chips
    >
      <p className="fs-k">Place</p>
      {hasOldCropTag(field) ? <p className="fx-line">Some vines carry an old crop tag from before grapes-only. It is kept but not used.</p> : null}
      <div className="fs-card">
        <label className="fx-line"><span>Name</span><input aria-label="Name" value={name} maxLength={60} disabled={!editor} onChange={(event) => setName(event.target.value)} /></label>
        <button type="button" className="fx-line" onClick={() => editor && setPick(true)}>
          <span>Weather</span>
          <span className="fs-tail">
            {stationed ? <em className="fs-chip">Station</em> : null}
            <b>{stationed ? stationName : "Area"}</b>
            <ChevronRight size={16} />
          </span>
        </button>
        <label className="fx-line">
          <span>ZIP</span>
          <span className="fs-tail">
            <input className="fs-zip" aria-label="ZIP" inputMode="numeric" maxLength={5} value={zip} disabled={!editor} onChange={(event) => setZip(event.target.value)} />
            <small className="fs-dim">heads-up only</small>
          </span>
        </label>
        <label className="fx-line">
          <span>Elevation</span>
          <span className="fs-tail">
            <input className="fs-zip" aria-label="Elevation" inputMode="decimal" value={elevation} disabled={!editor} onChange={(event) => setElevation(event.target.value)} />
            <small className="fs-dim">ft</small>
          </span>
        </label>
      </div>
      {error ? <p className="nf-cap">{error}</p> : null}
      <p className="fs-k">Layout</p>
      <div className="fs-card">
        <label className="fx-line">
          <span>Row spacing</span>
          <span className="fs-num"><input aria-label="Row spacing" inputMode="decimal" value={rowText} onChange={(event) => setRowText(event.target.value)} /> ft</span>
        </label>
        <label className="fx-line">
          <span>Vine spacing</span>
          <span className="fs-num"><input aria-label="Vine spacing" inputMode="decimal" value={vineText} onChange={(event) => setVineText(event.target.value)} /> ft</span>
        </label>
        <p className="fx-line">
          <span>Rows · spaces</span>
          <span className="fs-tail">
            <b>{field.rows.toLocaleString("en-US")} · {spaces.toLocaleString("en-US")}</b>
            <small className="fs-dim">from map</small>
          </span>
        </p>
        <label className="fx-line">
          <span>Acres</span>
          <span className="fs-tail">
            <input className="fs-zip" aria-label="Acres" inputMode="decimal" value={own ? acres : mapAcresText} disabled={!own} onChange={(event) => setAcres(event.target.value)} />
            {own ? null : <small className="fs-dim">est.</small>}
            <input type="checkbox" role="switch" aria-label="Own acreage" checked={own} onChange={(event) => {
              const next = event.target.checked;
              if (next && !acres.trim()) setAcres(mapAcresText);
              setOwn(next);
            }} />
          </span>
        </label>
        {own ? <p className="fs-note">Own acreage on. Map × spacing gives {formatFixed(mapAcres, 2)} ac.</p> : null}
      </div>
      <p className="fs-k">Water</p>
      <div className="fs-card">
        <button type="button" className="fx-line" onClick={() => editor && setEffOpen(true)}>
          <span>Drip efficiency</span>
          <span className="fs-tail"><b>{effText}%</b><ChevronRight size={16} /></span>
        </button>
        <button type="button" className="fx-line" onClick={() => setWaterOpen(true)}>
          <span>Water source</span>
          <span className="fs-tail">
            {source ? <b>{source.name}</b> : null}
            {source ? <small className="fs-dim">tested {source.when}</small> : null}
            <ChevronRight size={16} />
          </span>
        </button>
      </div>
      <div className="fs-head">
        <p className="fs-k">Varietals</p>
        <small className="fs-dim">spacing same as field unless set</small>
      </div>
      <div className="fs-pills">
        {activeVarietals(field).filter((varietal) => chipScope === "field" || varietal.id === chipScope).map((varietal) => (
          <button key={varietal.id} type="button" className="fs-pill" onClick={() => props.onOpenVarietal?.(varietal.id)}>
            <i style={{ background: varietal.color }} />
            {varietal.name}
          </button>
        ))}
      </div>
      <p className="fs-k">Valves</p>
      <div className="fs-pills fs-valves">
        {activeValves(field).flatMap((valve, index) => (
          chipScope === "field" || vinesOnValveAndVarietal(field, valve.id, chipScope) > 0 ? [(
          <button key={valve.id} type="button" className="fs-pill" onClick={() => props.onOpenValve?.(valve.id)}>
            <ValveMarker n={index + 1} />
            {valve.name}
          </button>
          )] : []
        ))}
      </div>
      <button type="button" className="fx-line fs-alerts" onClick={() => props.onOpenThresholds?.()}>
        <span>Alerts and thresholds</span>
        <ChevronRight size={16} />
      </button>
      {editor ? <button type="button" className="fx-quiet" onClick={() => {
        const result = props.onCommit({ id: uid(), fieldId: field.id, type: "field.meta", baseVersion: field.version, patch: { archivedAt: new Date().toISOString() } });
        if (result.ok) props.onBack();
      }}><Archive size={18} /> Archive field</button> : null}
      {editor ? <button type="button" className="fx-danger" onClick={() => setAsk(true)}><Trash2 size={18} /> Delete field</button> : null}
      {ask ? <Confirm title="Delete this field?" body="It moves to Trash. Restore it from Changes." confirm="Delete field" onCancel={() => setAsk(false)} onConfirm={() => {
        setAsk(false);
        const result = props.onCommit({ id: uid(), fieldId: field.id, type: "field.delete", baseVersion: field.version });
        if (result.ok) props.onBack();
      }} /> : null}
      {pick ? (
        <Sheet title="Station" gold short readOnly onClose={() => setPick(false)}>
          <StationEditor point={point} zip={zip} lat={field.lat} lon={field.lon} noneLabel="Area" onChange={setPoint} />
        </Sheet>
      ) : null}
      {effOpen ? (
        <Sheet title="Drip efficiency" onClose={() => setEffOpen(false)} hug>
          <p className="fs-src">WSU EM061E: drip systems run 85–95% efficient.</p>
          <label className="fx-line">
            <span>Drip efficiency</span>
            <input aria-label="Drip efficiency" inputMode="decimal" value={effText} onChange={(event) => setEffText(event.target.value)} />
          </label>
          {(() => {
            const typed = effText.trim().replace(/%$/, "");
            const parsed = parseEfficiencyPct(typed);
            const partial = /^\d{0,2}\.?$/.test(typed) || typed === "100.";
            if (parsed.ok || typed === pctText(field.water.efficiency) || partial) return null;
            return <p className="fs-err">{parsed.reason}</p>;
          })()}
        </Sheet>
      ) : null}
      {waterOpen ? (
        <WaterTests
          doc={field}
          season={seasonOf(props.today, field.lat)}
          today={props.today}
          writable={editor}
          onCommit={props.onCommit}
          onClose={() => setWaterOpen(false)}
        />
      ) : null}
    </Page>
  );
}

export function IssueForm(props: BookProps & { onBack: () => void; onSaved: () => void }) {
  const doc = props.doc;
  const boxed = props.boxCells ?? [];
  const [type, setType] = useState("Disease");
  const [date, setDate] = useState(props.today);
  const [where, setWhere] = useState(boxed.length > 0 ? "box" : "field");
  const [row, setRow] = useState("");
  const [vine, setVine] = useState("");
  const [note, setNote] = useState("");
  if (!doc) return null;
  const valves = activeValves(doc);
  const varietals = activeVarietals(doc);
  const cellsFrom = (): { r: number; v: number }[] => {
    if (where === "box") {
      return boxed.flatMap((key) => {
        const [r, v] = key.split(":").map(Number);
        return Number.isInteger(r) && Number.isInteger(v) && r >= 1 && v >= 1 ? [{ r, v }] : [];
      });
    }
    if (where === "vine") {
      const r = Number(row);
      const v = Number(vine);
      if (!Number.isInteger(r) || !Number.isInteger(v) || r < 1 || r > doc.rows || v < 1 || v > doc.vinesPerRow) return [];
      return [{ r, v }];
    }
    return [];
  };
  const save = () => {
    const cells = cellsFrom();
    const valveId = valves.some((item) => item.id === where) ? where : "";
    const varietalId = where.startsWith("var:") ? where.slice(4) : "";
    if (type === "Spray") {
      const spray: Spray = { id: uid(), date, time: timeInZone(props.zone), product: note.split(",")[0]?.trim() || "Spray", target: "", phiDays: 0, reiHours: 0, varietalId, note: note.trim() };
      const result = props.onCommit({ id: uid(), fieldId: doc.id, type: "spray.upsert", baseVersion: doc.version, spray });
      if (result.ok) props.onSaved();
      return;
    }
    const log: ScoutLog = {
      id: uid(),
      date,
      note: note.trim(),
      scope: cells.length > 0 ? "vines" : varietalId ? "varietal" : valveId ? "valve" : "field",
      valveId,
      varietalId,
      cells,
      photos: [],
      pest: "",
      pestOther: "",
      severityMode: "",
      incidencePct: null,
      severityPct: null,
      scale: null,
      replant: "",
      kind: "watch",
    };
    if (type === "Disease") {
      log.kind = "disease";
      log.pest = "other";
      log.pestOther = (note.split(",")[0] || "Disease").slice(0, 80);
      log.severityMode = "scale";
      log.scale = 1;
    } else if (type === "Pest") {
      log.kind = "watch";
      log.pest = "other";
      log.pestOther = (note.split(",")[0] || "Pest").slice(0, 80);
    } else if (type === "Water") {
      log.pestOther = "water";
    } else if (type === "Other") {
      log.kind = "replant";
      log.replant = "needed";
    } else {
      log.kind = "event";
    }
    const result = props.onCommit({ id: uid(), fieldId: doc.id, type: "scout.upsert", baseVersion: doc.version, log });
    if (result.ok) props.onSaved();
  };
  return (
    <Page title="New issue" side={doc.name} onBack={props.onBack} footer={<Save label="Save" disabled={!props.editor} onClick={save} />}>
      <div className="fx-chips" role="group" aria-label="Type">
        <span className="fx-k">Type</span>
        <div>
          {["Pest", "Disease", "Spray", "Water", "Other"].map((item) => (
            <button key={item} type="button" aria-pressed={type === item} onClick={() => setType(item)}>{item}</button>
          ))}
        </div>
      </div>
      <DateRow label="Date" value={date} onChange={setDate} />
      <div className="fx-chips" role="group" aria-label="Where">
        <span className="fx-k">Where</span>
        <div>
          {boxed.length > 0 ? <button type="button" aria-pressed={where === "box"} onClick={() => setWhere("box")}>Boxed vines ({boxed.length})</button> : null}
          <button type="button" aria-pressed={where === "field"} onClick={() => setWhere("field")}>{doc.name}</button>
          <button type="button" aria-pressed={where === "vine"} onClick={() => setWhere("vine")}>Single vine</button>
          {valves.map((valve) => <button key={valve.id} type="button" aria-pressed={where === valve.id} onClick={() => setWhere(valve.id)}>{valve.name}</button>)}
          {varietals.map((varietal) => <button key={varietal.id} type="button" aria-pressed={where === `var:${varietal.id}`} onClick={() => setWhere(`var:${varietal.id}`)}>{varietal.name}</button>)}
        </div>
      </div>
      {where === "vine" ? (
        <div className="fx-pair">
          <label className="fx-line"><span>Row</span><input aria-label="Row" inputMode="numeric" value={row} onChange={(event) => setRow(event.target.value)} /></label>
          <label className="fx-line"><span>Vine</span><input aria-label="Vine" inputMode="numeric" value={vine} onChange={(event) => setVine(event.target.value)} /></label>
        </div>
      ) : null}
      <label className="fx-note"><span>Note</span><textarea aria-label="Note" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} /></label>
    </Page>
  );
}

export function WaterScreen(props: BookProps & { initial: "Valves" | "Varietals"; onBack: () => void; onValve: (id: string) => void; onVarietal: (id: string) => void; onNewValve: () => void; onNewVarietal: () => void }) {
  const doc = props.doc;
  const chipScope = useDataChips()?.selected ?? "field";
  const [seg, setSeg] = useState(props.initial);
  if (!doc) return null;
  const nowTime = timeInZone(props.zone);
  const valves = activeValves(doc).flatMap((valve, index) => (
    chipScope === "field" || vinesOnValveAndVarietal(doc, valve.id, chipScope) > 0 ? [{ valve, n: index + 1 }] : []
  ));
  const varietals = activeVarietals(doc).filter((item) => chipScope === "field" || item.id === chipScope);
  return (
    <Page title="Valves and varietals" side={doc.name} onBack={props.onBack} chips>
      <Segs value={seg} options={["Valves", "Varietals"]} onChange={(value) => setSeg(value as typeof seg)} />
      {seg === "Valves" ? valves.map(({ valve, n }) => {
        const vines = chipScope === "field" ? vinesOnValve(doc, valve.id).planted : vinesOnValveAndVarietal(doc, valve.id, chipScope);
        const next = nextRun(doc.schedules, valve.id, props.today, nowTime);
        return (
          <button key={valve.id} type="button" className="fx-valve" onClick={() => props.onValve(valve.id)}>
            <ValveMarker n={n} />
            <span><b>{valve.name}</b><small>{vines.toLocaleString("en-US")} {vines === 1 ? "vine" : "vines"} · {Math.round(valveGalHr(doc, valve.id, props.today)).toLocaleString("en-US")} gal/hr</small></span>
            <em>{next ? <><small>Next run</small>{formatDay(next.date)} · {formatClock(next.time)}</> : <small>No run</small>}</em>
            <ChevronRight size={18} />
          </button>
        );
      }) : varietals.map((varietal) => {
        const vines = vinesOnVarietal(doc, varietal.id).planted;
        const sample = latestSamples(doc, varietal.id)[0];
        const gain = gainText(doc, varietal.id);
        return (
          <button key={varietal.id} type="button" className="fx-valve" onClick={() => props.onVarietal(varietal.id)}>
            <i style={{ background: varietal.color }} />
            <span><b>{varietal.name}</b><small>{vines.toLocaleString("en-US")} {vines === 1 ? "vine" : "vines"}</small></span>
            <em>{sample ? <><b>{brixText(sample.brixTenths)}</b> Bx{gain ? <small className="is-up">{gain}</small> : null}</> : <small>No sample</small>}</em>
            <ChevronRight size={18} />
          </button>
        );
      })}
      {props.editor && seg === "Valves" ? <button type="button" className="fx-dashed" onClick={props.onNewValve}>+ New valve</button> : null}
      {canWriteBook(props.editor, props.signedIn) && seg === "Varietals" ? <button type="button" className="fx-dashed" onClick={props.onNewVarietal}>+ New varietal</button> : null}
    </Page>
  );
}

type ValvePageProps = {
  doc: FieldDoc | null;
  valveId: string;
  onBack: () => void;
  start?: "Overview" | "Schedule" | "Runs";
  editor?: boolean;
  today: string;
  zone: string;
  settings: BookSettings;
  days?: ResolvedDay[];
  userName?: string;
  onCommit: (op: Op) => { ok?: boolean; reason?: string };
  onShowOnMap?: AreaHooks["onShowOnMap"];
  onOpenVarietal?: (id: string) => void;
  back?: ReactNode;
};

type RunDraft = {
  id?: string;
  date: string;
  time: string;
  minutes: number;
  skipped: boolean;
  note: string;
  lockWhen: boolean;
};

const RUN_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function runWeekday(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return RUN_DAYS[new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay()] ?? "";
}

function runClock(time: string): string {
  return formatClock(time).replace("AM", "am").replace("PM", "pm");
}

function actorName(name: string | undefined): string | null {
  const text = (name ?? "").trim();
  if (!text || text === "Sign in") return null;
  return text;
}

export function ValveScreen(props: ValvePageProps) {
  const doc = props.doc;
  const valve = doc?.valves.find((item) => item.id === props.valveId && !item.deletedAt);
  const [seg, setSeg] = useState<"Overview" | "Schedule" | "Runs">(props.start ?? "Overview");
  const [editId, setEditId] = useState<string | null>(null);
  const [run, setRun] = useState<RunDraft | null>(null);
  const [why, setWhy] = useState(false);
  const [setOpen, setSetOpen] = useState(false);
  useBackLayer("pop", why, () => setWhy(false));
  if (!doc || !valve) return <Page title="Valve" onBack={props.onBack} chips><p>That valve is gone.</p></Page>;
  if (editId !== null) {
    return <ScheduleEditor doc={doc} valveId={valve.id} scheduleId={editId || undefined} editor={props.editor} today={props.today} onCommit={props.onCommit} onBack={() => setEditId(null)} />;
  }
  const valveIndex = activeValves(doc).findIndex((item) => item.id === valve.id);
  const n = valveIndex + 1;
  if (setOpen) {
    return <SetRunPage {...props} doc={doc} valveId={valve.id} valveNumber={n} onBack={() => setSetOpen(false)} />;
  }
  const keys = keysOf(doc, "valve", valve.id);
  const census = vinesOnValve(doc, valve.id);
  const galHr = Math.round(valveGalHr(doc, valve.id, props.today));
  const openRun = (draft: RunDraft) => setRun(draft);
  const saveRun = (draft: RunDraft) => {
    const result = props.onCommit({
      id: uid(),
      fieldId: doc.id,
      type: "run.upsert",
      baseVersion: doc.version,
      run: {
        id: draft.id ?? uid(),
        valveId: valve.id,
        date: draft.date,
        time: draft.time,
        minutes: draft.minutes,
        status: draft.skipped ? "skipped" : "ran",
        note: draft.note.trim(),
      },
    });
    if (result.ok !== false) setRun(null);
  };
  const title = displayValveName(valve.name, valveIndex);
  return (
    <Page className="vp-page" title={title} name={title} back={props.back} onBack={props.onBack} chips>
      <p className="vp-sub">
        <ValveMarker n={n} />
        <span>{census.planted.toLocaleString("en-US")} {census.planted === 1 ? "vine" : "vines"} · {galHr.toLocaleString("en-US")} gal/hr</span>
      </p>
      <div className="vp-map">
        <MiniMap doc={doc} keys={keys} color="#E0B84C" select height={84} />
        {props.onShowOnMap ? (
          <button type="button" className="vp-mapgo" onClick={() => props.onShowOnMap?.(keys, { showValves: true })}>Show on map</button>
        ) : null}
      </div>
      <Segs value={seg} options={["Overview", "Schedule", "Runs"]} onChange={(value) => setSeg(value as typeof seg)} />
      {seg === "Overview" ? <ValveOverview {...props} doc={doc} valveId={valve.id} /> : null}
      {seg === "Schedule" ? <ValveSchedule {...props} doc={doc} valveId={valve.id} valveNumber={n} onSchedule={(id) => setEditId(id)} onSet={() => setSetOpen(true)} onWhy={() => setWhy(true)} /> : null}
      {seg === "Runs" ? <ValveRuns {...props} doc={doc} valveId={valve.id} onRun={openRun} /> : null}
      {run ? <RunForm draft={run} onClose={() => setRun(null)} onSave={saveRun} /> : null}
      {why ? <BasisDialog doc={doc} days={props.days} today={props.today} zone={props.zone} valveId={valve.id} valveNumber={n} weekdays={[]} onClose={() => setWhy(false)} /> : null}
    </Page>
  );
}

function ValveOverview(props: ValvePageProps & { doc: FieldDoc; valveId: string }) {
  const valve = props.doc.valves.find((item) => item.id === props.valveId)!;
  const chipScope = useDataChips()?.selected ?? "field";
  const [capped, setCapped] = useState(valve.cappedEmitters ?? 0);
  const [name, setName] = useState(valve.name);
  const [notes, setNotes] = useState(valve.notes);
  const [ask, setAsk] = useState(false);
  const year = props.today.slice(0, 4);
  const nowTime = timeInZone(props.zone);
  const seasonRuns = effectiveRunsInRange(props.doc, `${year}-01-01`, props.today, valve.id)
    .filter((run) => runHasPassed(run.date, run.time, props.today, nowTime));
  const season = sumGalPerVine(props.doc, valve.id, seasonRuns);
  const pills = activeVarietals(props.doc).flatMap((varietal) => {
    if (chipScope !== "field" && varietal.id !== chipScope) return [];
    const vines = vinesOnValveAndVarietal(props.doc, valve.id, varietal.id);
    return vines > 0 ? [{ varietal, vines }] : [];
  });
  const save = () => {
    props.onCommit({
      id: uid(),
      fieldId: props.doc.id,
      type: "valve.patch",
      valveId: valve.id,
      name: name.trim(),
      notes,
      cappedEmitters: Math.max(0, Math.min(100, Math.round(capped))),
      baseVersion: props.doc.version,
    });
  };
  return (
    <>
      <div className="fx-card">
        <Step label="Drippers capped" value={String(capped)} disabled={!props.editor} onLess={() => setCapped((value) => Math.max(0, value - 1))} onMore={() => setCapped((value) => Math.min(100, value + 1))} />
      </div>
      {pills.length > 0 ? (
        <div className="fx-card">
          {pills.map((item) => {
            const face = varietalRateFace(item.varietal, valve, props.today);
            return (
              <button key={item.varietal.id} type="button" className="fx-line" onClick={() => props.onOpenVarietal?.(item.varietal.id)}>
                <span className="vs-valve"><i style={{ background: item.varietal.color }} /><b>{item.varietal.name}</b><small>{item.vines.toLocaleString("en-US")} {item.vines === 1 ? "vine" : "vines"}</small></span>
                <span className="fs-tail"><b className={face === "Set emitters" ? "vs-measure" : undefined}>{face}</b><ChevronRight size={16} /></span>
              </button>
            );
          })}
        </div>
      ) : null}
      {valve.settings.length > 0 ? (
        <ul className="vp-dated">
          {[...valve.settings].sort((a, b) => (a.from < b.from ? 1 : -1)).map((row) => (
            <li key={row.from}>From {row.from === "1970-01-01" ? "the start" : formatDay(row.from)}: {dripRateText(row.emitters, row.gph)}</li>
          ))}
        </ul>
      ) : null}
      <p className="fx-line"><span>This season</span><b>{season.toFixed(1)} gal/vine</b></p>
      <label className="fx-line"><span>Name</span><input aria-label="Name" value={name} maxLength={40} disabled={!props.editor} onChange={(event) => setName(event.target.value)} /></label>
      <label className="fx-note"><span>Notes</span><textarea aria-label="Notes" value={notes} maxLength={500} disabled={!props.editor} onChange={(event) => setNotes(event.target.value)} /></label>
      {props.editor ? (
        <div className="fx-pair">
          <button type="button" className="btn btn-ghost" onClick={() => { setName(valve.name); setCapped(valve.cappedEmitters ?? 0); setNotes(valve.notes); }}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={save}>Save</button>
        </div>
      ) : null}
      {props.editor ? <button type="button" className="fx-danger" onClick={() => setAsk(true)}><Trash2 size={18} /> Delete valve</button> : null}
      {ask ? <Confirm title="Delete this valve?" body="Past runs stay. The area comes off the map." confirm="Delete valve" onCancel={() => setAsk(false)} onConfirm={() => {
        props.onCommit({ id: uid(), fieldId: props.doc.id, type: "entity.delete", kind: "valve", entityId: valve.id, baseVersion: props.doc.version });
        setAsk(false);
      }} /> : null}
    </>
  );
}

function ValveSchedule(props: ValvePageProps & { doc: FieldDoc; valveId: string; valveNumber: number; onSchedule: (id: string) => void; onSet: () => void; onWhy: () => void }) {
  const valve = props.doc.valves.find((item) => item.id === props.valveId)!;
  const nowTime = timeInZone(props.zone);
  const next = nextRun(props.doc.schedules, props.valveId, props.today, nowTime);
  const upcoming = comingRuns(props.doc.schedules, props.valveId, props.today, nowTime, 3);
  const week = fieldWeek(props.doc, props.days ?? [], props.today, nowTime);
  const stageName = fieldStage(props.doc, seasonOf(props.today, props.doc.lat)) ?? "Dormant";
  const row = week.valves.find((item) => item.id === props.valveId) ?? null;
  const rate = valveFlow(props.doc, valve, props.today).lines.find((line) => !line.missing && line.galHr > 0);
  const hours = row && row.state == null && row.gal != null && rate ? hoursToMeet(row.gal, rate.emitters, rate.gph) : null;
  const owner = next
    ? props.doc.schedules.find((item) => item.valveId === props.valveId && scheduleOn(item, next.date) && timeKey(item.startTime) === timeKey(next.time))
    : null;
  const each = next ? runGalPerVine(valve, { id: "next", valveId: valve.id, date: next.date, time: next.time, minutes: next.minutes, status: "ran", note: "" }) : null;
  return (
    <>
      <article className="vp-card">
        <p className="vp-k">Next run</p>
        {next ? (
          <>
            <div className="vp-next">
              <b>{runWeekday(next.date)} {runClock(next.time)}</b>
              <span className="len">{runLengthText(next.minutes)}</span>
            </div>
            <button type="button" className="vp-muted vp-cadence" onClick={() => owner && props.onSchedule(owner.id)}>
              {owner ? scheduleCadence(owner) : "Scheduled"} · until changed{each != null ? ` · ${weekGalText(each)} gal/vine each` : ""}
            </button>
          </>
        ) : <b className="vp-none">No run set</b>}
      </article>
      <article className={row?.state ? "vp-card" : "vp-card vp-suggest"}>
        <p className="vp-k">Suggested this week</p>
        {row?.state ? (
          <b className="vp-state">{row.state === "noVines" ? (stageName === "Dormant" ? "Dormant · no water need" : "Add vines") : WEEK_STATE_TEXT[row.state]}</b>
        ) : (
          <div className="vp-suggest-row">
            <p>
              <b>{hours == null ? "—" : needHoursText(hours)}</b>
              {row?.gal != null ? <span className="gal">{weekGalText(row.gal)} gal/vine</span> : null}
            </p>
            <button type="button" className="vp-use" disabled={!props.editor || hours == null} onClick={props.onSet}>Use</button>
          </div>
        )}
        <button type="button" className="vp-why" onClick={props.onWhy}>Why ›</button>
      </article>
      <p className="vp-k">Coming up</p>
      <article className="vp-card vp-up">
        {upcoming.length === 0 ? <p className="vp-muted">No run set</p> : upcoming.map((item) => (
          <p key={`${item.date}-${item.time}`}>
            <span>{runWeekday(item.date)} {Number(item.date.slice(8, 10))}</span>
            <span>{runClock(item.time)} <b>{runLengthText(item.minutes)}</b></span>
          </p>
        ))}
      </article>
      {props.editor ? (
        <button type="button" className="vp-set" onClick={props.onSet}>+ Set a run</button>
      ) : null}
      {props.editor && props.doc.schedules.every((item) => item.valveId !== props.valveId) ? (
        <button type="button" className="vp-why" onClick={() => props.onSchedule("")}>Add a schedule</button>
      ) : null}
    </>
  );
}

function ScheduleEditor(props: {
  doc: FieldDoc;
  valveId: string;
  scheduleId?: string;
  onBack: () => void;
  editor?: boolean;
  today: string;
  onCommit: (op: Op) => { ok?: boolean; reason?: string };
}) {
  const existing = props.doc.schedules.find((item) => item.id === props.scheduleId);
  const valve = props.doc.valves.find((item) => item.id === props.valveId);
  const [months, setMonths] = useState<number[]>(() => {
    if (!existing) return [3, 4, 5, 6, 7, 8, 9, 10];
    const list: number[] = [];
    if (existing.monthFrom <= existing.monthTo) {
      for (let month = existing.monthFrom; month <= existing.monthTo; month += 1) list.push(month);
    } else {
      for (let month = existing.monthFrom; month <= 12; month += 1) list.push(month);
      for (let month = 1; month <= existing.monthTo; month += 1) list.push(month);
    }
    return list;
  });
  const [days, setDays] = useState<number[]>(existing?.weekdays ?? [2, 4, 6]);
  const [time, setTime] = useState(existing?.startTime ?? "06:00");
  const [minutes, setMinutes] = useState(existing?.minutes ?? 45);
  const [active, setActive] = useState(existing?.active ?? true);
  const [ask, setAsk] = useState(false);
  const toggle = (list: number[], value: number, set: (next: number[]) => void) => {
    set(list.includes(value) ? list.filter((item) => item !== value) : [...list, value].sort((a, b) => a - b));
  };
  const save = () => {
    if (months.length === 0 || days.length === 0) return;
    const ordered = [...months].sort((a, b) => a - b);
    const wraps = ordered.some((month, index) => index > 0 && month - ordered[index - 1] > 1) && ordered.includes(1) && ordered.includes(12);
    const schedule: Schedule = {
      id: existing?.id ?? uid(),
      valveId: props.valveId,
      monthFrom: wraps ? ordered.find((month, index) => index > 0 && month - ordered[index - 1] > 1)! : ordered[0],
      monthTo: wraps ? ordered[ordered.findIndex((month, index) => index > 0 && month - ordered[index - 1] > 1) - 1] : ordered[ordered.length - 1],
      mode: "weekdays",
      weekdays: days,
      everyN: 1,
      anchor: existing?.anchor || props.today,
      startTime: time,
      minutes,
      active,
      reason: existing?.reason ?? "",
    };
    const result = props.onCommit({ id: uid(), fieldId: props.doc.id, type: "schedule.upsert", baseVersion: props.doc.version, schedule });
    if (result.ok) props.onBack();
  };
  return (
    <Page title="Schedule row" side={`${valve?.name ?? "Valve"} · ${props.doc.name}`} onBack={props.onBack} chips footer={<Save label="Save" disabled={!props.editor || months.length === 0 || days.length === 0} onClick={save} />}>
      <div className="fx-chips" role="group" aria-label="Months">
        <span className="fx-k">Months</span>
        <div>{MONTHS.map((label, index) => <button key={label} type="button" aria-pressed={months.includes(index + 1)} onClick={() => toggle(months, index + 1, setMonths)}>{label}</button>)}</div>
      </div>
      <div className="fx-days">
        {WEEK.map((label, index) => {
          const day = WEEK_IDX[index];
          return <button key={label} type="button" aria-pressed={days.includes(day)} onClick={() => toggle(days, day, setDays)}>{label}</button>;
        })}
      </div>
      <label className="fx-line"><span>Start</span><input type="time" aria-label="Start" value={time} onChange={(event) => setTime(event.target.value)} /><b>{formatClock(time)}</b></label>
      <Step label="Minutes" value={String(minutes)} onLess={() => setMinutes((value) => Math.max(5, value - 5))} onMore={() => setMinutes((value) => Math.min(240, value + 5))} />
      <label className="fx-line"><span>Active</span><input type="checkbox" role="switch" aria-label="Active" checked={active} onChange={(event) => setActive(event.target.checked)} /></label>
      {existing && props.editor ? <button type="button" className="fx-danger" onClick={() => setAsk(true)}><Trash2 size={18} /> Delete row</button> : null}
      {ask && existing ? <Confirm title="Delete this row?" body="The valve keeps its other rows." confirm="Delete row" onCancel={() => setAsk(false)} onConfirm={() => {
        const result = props.onCommit({ id: uid(), fieldId: props.doc.id, type: "schedule.delete", scheduleId: existing.id, baseVersion: props.doc.version });
        if (result.ok) props.onBack();
      }} /> : null}
    </Page>
  );
}

function ValveRuns(props: ValvePageProps & { doc: FieldDoc; valveId: string; onRun: (draft: RunDraft) => void }) {
  const valve = props.doc.valves.find((item) => item.id === props.valveId)!;
  const year = props.today.slice(0, 4);
  const seasonStart = `${year}-01-01`;
  const nowTime = timeInZone(props.zone);
  const seasonRuns = effectiveRunsInRange(props.doc, seasonStart, props.today, props.valveId)
    .filter((run) => runHasPassed(run.date, run.time, props.today, nowTime));
  const season = sumGalPerVine(props.doc, props.valveId, seasonRuns);
  const current = waterWeek(props.today);
  const weeks = useMemo(() => {
    const out: { start: string; end: string }[] = [current];
    let end = addDays(current.start, -1);
    const first = waterWeek(seasonStart).start;
    while (end >= first && out.length < 60) {
      const week = waterWeek(end);
      out.push(week);
      end = addDays(week.start, -1);
    }
    return out;
  }, [current.start, current.end, seasonStart]);
  const actor = actorName(props.userName);
  const open = (run: (typeof seasonRuns)[number]) => {
    props.onRun({
      id: run.auto ? undefined : run.id,
      date: run.date,
      time: run.time,
      minutes: run.minutes,
      skipped: run.status === "skipped",
      note: run.auto ? "" : run.note,
      lockWhen: true,
    });
  };
  return (
    <>
      <article className="vp-card vp-season">
        <div>
          <p><b>{weekGalText(season)}</b> <span>gal/vine</span></p>
          <small>this season · {seasonRuns.length} {seasonRuns.length === 1 ? "run" : "runs"}</small>
        </div>
        {props.editor ? (
          <button type="button" className="vp-log" onClick={() => props.onRun({ date: props.today, time: nowTime, minutes: 45, skipped: false, note: "", lockWhen: false })}>+ Log a run</button>
        ) : null}
      </article>
      {weeks.map((week) => {
        const runs = effectiveRunsInRange(props.doc, week.start, week.end < props.today ? week.end : props.today, props.valveId)
          .filter((run) => runHasPassed(run.date, run.time, props.today, nowTime))
          .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.time.localeCompare(a.time)));
        const currentWeek = week.start === current.start;
        if (!currentWeek && runs.length === 0) return null;
        const ending = fieldWeekEnding(props.doc, props.days ?? [], week.end, props.today, nowTime);
        const row = ending.valves.find((item) => item.id === props.valveId) ?? null;
        const need = !currentWeek && row && row.state == null ? row.gal : null;
        const live = currentWeek ? fieldWeek(props.doc, props.days ?? [], props.today, nowTime).valves.find((item) => item.id === props.valveId) ?? null : row;
        const shownNeed = currentWeek ? (live && live.state == null ? live.gal : null) : need;
        const given = sumGalPerVine(props.doc, props.valveId, runs);
        const width = shownNeed != null && shownNeed > 0 ? Math.max(0, Math.min(100, (given / shownNeed) * 100)) : given > 0 && shownNeed == null ? 0 : 0;
        return (
          <section key={week.start} className="vp-week">
            <header className="vp-weekhead">
              <span>{weekSpanLabel(week.start, week.end, currentWeek)}</span>
              <span>{weekGalText(given)} of {shownNeed == null ? "—" : weekGalText(shownNeed)} gal/vine</span>
            </header>
            <i className="vp-bar" aria-hidden="true"><em style={{ width: `${width}%` }} /></i>
            {runs.map((run) => {
              const planned = plannedMinutesAt(props.doc.schedules, props.valveId, run.date, run.time);
              const short = run.status === "ran" && planned != null && run.minutes < planned;
              const status = run.status === "skipped" ? skipFace(actor) : short && planned != null ? ranShortText(run.minutes, planned) : "Ran";
              const tone = run.status === "skipped" ? "is-skip" : short ? "is-short" : "is-ran";
              return (
                <button key={run.id} type="button" className="vp-run" onClick={() => open(run)}>
                  <span>
                    <b>{runWeekday(run.date)} {Number(run.date.slice(8, 10))} {runClock(run.time)}</b>
                    <small className={tone}>{status}</small>
                  </span>
                  <span className="side">
                    <b>{run.status === "skipped" ? "—" : runLengthText(run.minutes)}</b>
                    <small>{run.status === "skipped" ? "—" : `${weekGalText(runGalPerVine(valve, run))} gal/vine`}</small>
                  </span>
                </button>
              );
            })}
          </section>
        );
      })}
    </>
  );
}

const SET_DAYS = [
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
  { day: 0, label: "Sun" },
];

function BasisLines(props: {
  lines: ReturnType<typeof valveBasis>["lines"];
  footer: string;
  openKey: string | null;
  onToggle: (key: string) => void;
}) {
  return (
    <div className="sr-basis">
      {props.lines.map((line) => (
        <button key={line.key} type="button" className="sr-line" onClick={() => props.onToggle(line.key)}>
          <span>{line.label}</span>
          <b>{line.value}</b>
          <small>{line.aside}</small>
          {props.openKey === line.key && line.source ? <em>{line.source}</em> : null}
          {props.openKey === line.key && line.groups ? (
            <ul>
              {line.groups.map((group) => (
                <li key={group.name}>{group.name} · {group.share} · {group.need}</li>
              ))}
            </ul>
          ) : null}
        </button>
      ))}
      <p>{props.footer}</p>
    </div>
  );
}

function BasisDialog(props: {
  doc: FieldDoc;
  days?: ResolvedDay[];
  today: string;
  zone: string;
  valveId: string;
  valveNumber: number;
  weekdays: number[];
  onClose: () => void;
}) {
  useBackLayer("pop", true, props.onClose);
  const nowTime = timeInZone(props.zone);
  const week = fieldWeek(props.doc, props.days ?? [], props.today, nowTime);
  const basis = valveBasis(props.doc, week, props.valveId, props.valveNumber, props.weekdays, props.today);
  const [openKey, setOpenKey] = useState<string | null>(null);
  return (
    <div className="scrim is-open" onClick={props.onClose} role="presentation">
      <div className="dialog vp-basis" role="dialog" aria-label="Water basis" onClick={(event) => event.stopPropagation()}>
        <article className="vp-card vp-suggest is-open">
          <BasisLines lines={basis.lines} footer={basis.footer} openKey={openKey} onToggle={(key) => setOpenKey((current) => current === key ? null : key)} />
        </article>
        <div className="dialog-foot">
          <button type="button" className="btn btn-ghost btn-lg" onClick={props.onClose}>Back</button>
        </div>
      </div>
    </div>
  );
}

function SetRunPage(props: ValvePageProps & { doc: FieldDoc; valveId: string; valveNumber: number }) {
  useBackLayer("sheet", true, props.onBack);
  const valve = props.doc.valves.find((item) => item.id === props.valveId)!;
  const nowTime = timeInZone(props.zone);
  const [date, setDate] = useState(() => addDays(props.today, 1));
  const [time, setTime] = useState("06:00");
  const [mode, setMode] = useState<"time" | "gal">("time");
  const [minutes, setMinutes] = useState(0);
  const [galDraft, setGalDraft] = useState("");
  const [days, setDays] = useState<number[]>([]);
  const [open, setOpen] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const week = fieldWeek(props.doc, props.days ?? [], props.today, nowTime);
  const stageName = fieldStage(props.doc, seasonOf(props.today, props.doc.lat)) ?? "Dormant";
  const basis = valveBasis(props.doc, week, props.valveId, props.valveNumber, days, props.today);
  const vine = valveFlow(props.doc, valve, date).lines.find((line) => !line.missing && line.galHr > 0);
  const rateFace = vine ? `${dripRateText(vine.emitters, vine.gph)} per vine` : "Set emitters";
  const converted = convertValveLength(valve, date, minutes, "minutes", props.doc);
  const parts = lengthParts(minutes);
  const galShown = converted ? weekGalText(converted.gal) : "—";
  const save = () => {
    const stored = lengthFromParts(parts.hours, parts.minutes);
    if (!props.editor || stored < 1) return;
    if (days.length === 0) {
      const result = props.onCommit({
        id: uid(),
        fieldId: props.doc.id,
        type: "run.upsert",
        baseVersion: props.doc.version,
        run: { id: uid(), valveId: valve.id, date, time, minutes: stored, status: "ran", note: "" },
      });
      if (result.ok !== false) props.onBack();
      return;
    }
    const result = props.onCommit({
      id: uid(),
      fieldId: props.doc.id,
      type: "schedule.upsert",
      baseVersion: props.doc.version,
      schedule: weekdaySchedule({ id: uid(), valveId: valve.id, anchor: date, startTime: time, minutes: stored, weekdays: days }),
    });
    if (result.ok !== false) props.onBack();
  };
  return (
    <Page
      className="vp-page sr-page"
      title="Set a run"
      name="Set a run"
      back={`‹ Valve ${props.valveNumber}`}
      onBack={props.onBack}
      action={<button type="button" className="vp-save" disabled={!props.editor} onClick={save}>Save</button>}
    >
      <p className="vp-sub">
        <ValveMarker n={props.valveNumber} />
        <span>Valve {props.valveNumber} · {rateFace}</span>
      </p>
      <div className="sr-card">
        <div className="sr-row">
          <span>Starts</span>
          <span className="sr-pills">
            <label className="sr-pill">
              {runWeekday(date)} {Number(date.slice(8, 10))}
              <input type="date" aria-label="Starts" value={date} onChange={(event) => event.target.value && setDate(event.target.value)} />
            </label>
            <label className="sr-pill">
              {runClock(time)}
              <input type="time" aria-label="Start time" value={time.slice(0, 5)} onChange={(event) => event.target.value && setTime(event.target.value)} />
            </label>
          </span>
        </div>
        <div className="sr-row">
          <span>How much</span>
          <span className="sr-switch" role="group" aria-label="How much">
            <button type="button" aria-pressed={mode === "time"} onClick={() => setMode("time")}>Time</button>
            <button type="button" aria-pressed={mode === "gal"} onClick={() => { setMode("gal"); setGalDraft(galShown === "—" ? "" : galShown); }}>Gal per vine</button>
          </span>
        </div>
        <div className="sr-row">
          <span>Length</span>
          {mode === "time" ? (
            <span className="sr-len">
              <label className="sr-pill">
                <input aria-label="Hours" inputMode="numeric" value={String(parts.hours)} onChange={(event) => setMinutes(lengthFromParts(Number(event.target.value), parts.minutes))} />
                <span>h</span>
                <input aria-label="Minutes" inputMode="numeric" value={String(parts.minutes).padStart(2, "0")} onChange={(event) => setMinutes(lengthFromParts(parts.hours, Number(event.target.value)))} />
                <span>m</span>
              </label>
              <small>= {galShown} gal/vine</small>
            </span>
          ) : (
            <span className="sr-len">
              <label className="sr-pill">
                <input aria-label="Gal per vine" inputMode="decimal" value={galDraft} onChange={(event) => {
                  setGalDraft(event.target.value);
                  const amount = Number(event.target.value);
                  const next = convertValveLength(valve, date, amount, "gal", props.doc);
                  if (next) setMinutes(next.minutes);
                }} />
              </label>
              <small>= {runLengthText(minutes)}</small>
            </span>
          )}
        </div>
        <div className="sr-row sr-repeat">
          <span>Repeat</span>
          <span className="sr-days" role="group" aria-label="Repeat">
            {SET_DAYS.map((item) => (
              <button
                key={item.label}
                type="button"
                aria-pressed={days.includes(item.day)}
                onClick={() => setDays((list) => list.includes(item.day) ? list.filter((day) => day !== item.day) : [...list, item.day])}
              >{item.label}</button>
            ))}
          </span>
        </div>
      </div>
      <article className={open ? "vp-card vp-suggest is-open" : "vp-card vp-suggest"}>
        <div className="vp-suggest-row">
          <button type="button" className="sr-suggest" onClick={() => setOpen((value) => !value)}>
            <span className="vp-k">Suggested this week</span>
            {basis.state ? <b className="vp-state">{basis.state === "noVines" ? (stageName === "Dormant" ? "Dormant · no water need" : "Add vines") : WEEK_STATE_TEXT[basis.state]}</b> : (
              <p><b>{basis.split?.total ?? "—"}</b>{basis.split ? <span className="gal">{basis.split.line}</span> : null}</p>
            )}
          </button>
          {basis.split && props.editor ? (
            <button type="button" className="vp-use" onClick={() => { setMode("time"); setMinutes(basis.split?.eachMinutes ?? 0); }}>Use</button>
          ) : null}
        </div>
        {open ? (
          <BasisLines lines={basis.lines} footer={basis.footer} openKey={openKey} onToggle={(key) => setOpenKey((current) => current === key ? null : key)} />
        ) : null}
      </article>
      <p className="vp-note">Planned runs are logged when they finish. Edit any run if it ran short.</p>
    </Page>
  );
}

function RunForm(props: { draft: RunDraft; onClose: () => void; onSave: (draft: RunDraft) => void }) {
  useBackLayer("sheet", true, props.onClose);
  const [date, setDate] = useState(props.draft.date);
  const [time, setTime] = useState(props.draft.time.slice(0, 5));
  const [minutes, setMinutes] = useState(String(props.draft.minutes));
  const [skipped, setSkipped] = useState(props.draft.skipped);
  const [note, setNote] = useState(props.draft.note);
  return (
    <div className="scrim is-open" onClick={props.onClose} role="presentation">
      <div className="dialog vp-form" role="dialog" aria-label="Set a run" onClick={(event) => event.stopPropagation()}>
        <h2>{props.draft.id || props.draft.lockWhen ? "Edit run" : "Set a run"}</h2>
        {props.draft.lockWhen ? <p>{formatDay(props.draft.date)} · {runClock(props.draft.time)}</p> : (
          <>
            <DateRow label="Date" value={date} onChange={setDate} />
            <label className="fx-line"><span>Time</span><input type="time" aria-label="Time" value={time} onChange={(event) => setTime(event.target.value)} /></label>
          </>
        )}
        <label className="fx-line"><span>Length</span><input aria-label="Minutes" inputMode="numeric" value={minutes} onChange={(event) => setMinutes(event.target.value)} /></label>
        <label className="fx-line"><span>Skipped</span><input type="checkbox" role="switch" aria-label="Skipped" checked={skipped} onChange={(event) => setSkipped(event.target.checked)} /></label>
        <div className="fx-note vp-note">
          <span>Note</span>
          <textarea aria-label="Run note" value={note} maxLength={200} rows={3} onChange={(event) => setNote(event.target.value)} />
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn btn-ghost btn-lg" onClick={props.onClose}>Cancel</button>
          <button type="button" className="btn btn-primary btn-lg" onClick={() => {
            const next = Math.round(Number(minutes));
            if (!Number.isInteger(next) || next < 0 || next > 24 * 60) return;
            props.onSave({ ...props.draft, date, time: time || props.draft.time, minutes: next, skipped, note });
          }}>Save</button>
        </div>
      </div>
    </div>
  );
}

function ftLabel(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function spacingFace(doc: FieldDoc): string {
  return `${ftLabel(doc.rowFt)} ft rows · ${ftLabel(doc.vineFt)} ft`;
}

export function VarietalScreen(props: BookProps & { varietalId: string; seg: "details" | "stages" | "crop" | "tests"; onBack: () => void; onSeg: (seg: "details" | "stages" | "crop" | "tests") => void; onSample: (id?: string) => void; onHarvest: (id?: string) => void; onStage: (kind: PhenoKind) => void; onTest?: (id: string) => void; onOpenValve?: (id: string) => void; onAddSoil?: (report?: LabReport) => void; onAddPetiole?: (report?: LabReport) => void }) {
  const doc = props.doc;
  const varietal = doc?.varietals.find((item) => item.id === props.varietalId && !item.deletedAt);
  const [nameAsk, setNameAsk] = useState(false);
  if (!doc || !varietal) return <Page title="Varietal" onBack={props.onBack} chips><p>That varietal is gone.</p></Page>;
  const label = props.seg[0].toUpperCase() + props.seg.slice(1);
  const vines = vinesOnVarietal(doc, varietal.id).planted;
  const summary = scopeSummary(doc, varietal.id);
  const acres = summary.acres > 0 ? areaText(summary.acres, props.settings) : "—";
  const editor = canWriteBook(!!props.editor, props.signedIn);
  return (
    <Page
      className="fs-setup vs-setup"
      title={<span className="fx-valve-name"><i className="vs-dot" style={{ background: varietal.color }} />{varietal.name}{editor && props.seg === "details" ? <button type="button" aria-label="Rename" onClick={() => setNameAsk(true)} style={{ marginLeft: 8, background: "none", border: 0, color: "#C9A227", padding: 0, verticalAlign: "middle" }}><Pencil size={16} /></button> : null}</span>}
      name={varietal.name}
      side={`${vines.toLocaleString("en-US")} ${vines === 1 ? "vine" : "vines"} · ${acres}`}
      onBack={props.onBack}
      chips
    >
      <MiniMap doc={doc} keys={keysOf(doc, "varietal", varietal.id)} color={varietal.color} zig />
      <div style={{ display: "grid", gridTemplateColumns: props.onShowOnMap ? "1fr 1fr" : "1fr", marginBottom: 8, border: "1px solid rgba(224,184,76,0.7)", borderRadius: 18, overflow: "hidden" }}>
        <button type="button" onClick={() => props.onEditArea("varietal", varietal.id)} style={{ minHeight: 52, background: "transparent", border: 0, color: "#E0B84C", fontWeight: 650, fontSize: 16 }}>Edit area on map</button>
        {props.onShowOnMap ? (
          <button type="button" onClick={() => props.onShowOnMap?.(keysOf(doc, "varietal", varietal.id), { showVarietals: true })} style={{ minHeight: 52, background: "transparent", border: 0, borderLeft: "1px solid rgba(224,184,76,0.28)", color: "#E0B84C", fontWeight: 650, fontSize: 16 }}>Show on map</button>
        ) : null}
      </div>
      <Segs value={label} options={["Details", "Stages", "Crop", "Tests"]} onChange={(value) => props.onSeg(value.toLowerCase() as typeof props.seg)} />
      {props.seg === "details" ? <VarietalDetails {...props} doc={doc} varietal={varietal} onOpenValve={props.onOpenValve} nameAsk={nameAsk} onNameAskDone={() => setNameAsk(false)} /> : null}
      {props.seg === "stages" ? <StagesBlock {...props} doc={doc} varietal={varietal} /> : null}
      {props.seg === "crop" ? (
        <CropBlock
          doc={doc}
          varietal={varietal}
          settings={props.settings}
          onOpen={props.onSample}
          editor={props.editor}
          today={props.today}
          onCommit={props.onCommit}
        />
      ) : null}
      {props.seg === "tests" ? (
        <TestsBlock
          doc={doc}
          varietal={varietal}
          today={props.today}
          onAddSoil={(report) => props.onAddSoil?.(report)}
          onAddPetiole={(report) => props.onAddPetiole?.(report)}
          editor={props.editor}
        />
      ) : null}
    </Page>
  );
}

function plantedYear(text: string, season: number): number | null {
  if (!text.trim()) return null;
  const year = Number(text.trim());
  if (!yearPlantedInRange(year, season)) return null;
  return year;
}

function VarietalDetails(props: BookProps & { doc: FieldDoc; varietal: Varietal; onBack: () => void; onOpenValve?: (id: string) => void; nameAsk?: boolean; onNameAskDone?: () => void }) {
  const { varietal, doc } = props;
  const editor = canWriteBook(!!props.editor, props.signedIn);
  const [name, setName] = useState(varietal.name);
  const [root, setRoot] = useState(varietal.rootstock);
  const [clone, setClone] = useState(varietal.clone);
  const [year, setYear] = useState(varietal.yearPlanted == null ? "" : String(varietal.yearPlanted));
  const [ageOverride, setAgeOverride] = useState<AgeCls | null>(null);
  const [notes, setNotes] = useState(varietal.notes);
  const [berry, setBerry] = useState(varietal.berry);
  const [color, setColor] = useState(varietal.color);
  const [lo, setLo] = useState(String(varietal.targets.brixLo));
  const [hi, setHi] = useState(String(varietal.targets.brixHi));
  const seasonYear = seasonOf(props.today, doc.lat);
  const [from, setFrom] = useState(varietal.harvestFrom ? `${seasonYear}-${varietal.harvestFrom}` : "");
  const [to, setTo] = useState(varietal.harvestTo ? `${seasonYear}-${varietal.harvestTo}` : "");
  const [trellisKind, setTrellisKind] = useState<TrellisKind | "">(varietal.trellisKind ?? "");
  const [shades, setShades] = useState(varietal.shadeReadings ?? []);
  const [sharePct, setSharePct] = useState<number | null>(varietal.waterSharePct ?? null);
  const [shareText, setShareText] = useState(varietal.waterSharePct == null ? "100" : String(varietal.waterSharePct));
  const [shareErr, setShareErr] = useState("");
  const [ask, setAsk] = useState(false);
  const [emittersText, setEmittersText] = useState(varietal.emitters != null && varietal.emitters > 0 ? String(varietal.emitters) : "");
  const [gphText, setGphText] = useState(varietal.gph != null && varietal.gph > 0 ? (Math.round(varietal.gph * 10) / 10).toFixed(1) : "");
  const [dripErr, setDripErr] = useState("");
  const [trellisOpen, setTrellisOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const [berryOpen, setBerryOpen] = useState(false);
  const [rootOpen, setRootOpen] = useState(false);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [windowOpen, setWindowOpen] = useState(false);
  const [shadeOpen, setShadeOpen] = useState(false);
  const [shadeText, setShadeText] = useState("");
  const [shadeDate, setShadeDate] = useState(props.today);
  const [shadeErr, setShadeErr] = useState("");
  const [shareInfo, setShareInfo] = useState(false);
  const [kcInfo, setKcInfo] = useState(false);
  const [clearKc, setClearKc] = useState(false);
  const seasonNow = seasonOf(props.today, doc.lat);
  const planted = plantedYear(year, seasonNow);
  const storedYear = varietal.yearPlanted == null ? "" : String(varietal.yearPlanted);
  const yearChanged = year.trim() !== storedYear;
  const ageShown = ageOverride ?? (yearChanged ? ageFromPlantedYear(planted, seasonNow) : effectiveAge(varietal, seasonNow));
  const age = planted == null ? null : seasonAge(planted, seasonOf(props.today, doc.lat));
  const young = age != null && isYoungSeason(age);
  const lockedShare = waterSharePctFor(varietal.waterSharePct, young);
  const latest = latestShade(shades);
  const trellisFace = trellisKind ? (TRELLIS_ROWS.find((item) => item.id === trellisKind)?.face ?? "Same as field") : "Same as field";
  const held = (over: { waterSharePct?: number | null; shadeReadings?: { date: string; pct: number }[] } = {}): Varietal => {
    const next: Varietal = { ...varietal };
    const drip = readDripPair(emittersText, gphText);
    if (drip.ok && "clear" in drip) {
      delete next.emitters;
      delete next.gph;
    } else if (drip.ok) {
      next.emitters = drip.emitters;
      next.gph = drip.gph;
    }
    const readings = over.shadeReadings ?? shades;
    if (readings.length) next.shadeReadings = readings;
    else delete next.shadeReadings;
    const pct = over.waterSharePct === undefined ? sharePct : over.waterSharePct;
    if (pct == null) delete next.waterSharePct;
    else next.waterSharePct = pct;
    return next;
  };
  const commitVarietal = (next: Varietal) => props.onCommit({
    id: uid(),
    fieldId: doc.id,
    type: "varietal.patch",
    baseVersion: doc.version,
    varietal: next,
  });
  const save = () => {
    const drip = readDripPair(emittersText, gphText);
    if (!drip.ok) {
      setDripErr(drip.reason || "Enter both drippers and gal/hr.");
      return;
    }
    setDripErr("");
    let next: Varietal;
    if (young) {
      next = held();
    } else {
      const parsed = parseWaterSharePct(shareText);
      if (!parsed.ok) {
        setShareErr(parsed.reason);
        return;
      }
      setShareErr("");
      setSharePct(parsed.pct);
      next = held({ waterSharePct: parsed.pct });
    }
    next.name = name.trim();
    next.rootstock = root.trim();
    next.clone = clone.trim();
    next.yearPlanted = year.trim() ? plantedYear(year, seasonNow) : null;
    if (year.trim() && next.yearPlanted == null) {
      setDripErr(`Year planted is a year from 1900 to ${seasonNow}, or blank.`);
      return;
    }
    const season = seasonOf(props.today, doc.lat);
    if (ageOverride || yearChanged) next = withAge(next, ageShown, season);
    next.notes = notes.trim();
    next.berry = berry;
    next.color = color;
    next.targets = { ...varietal.targets, brixLo: Number(lo) || 0, brixHi: Number(hi) || 0 };
    next.harvestFrom = from.length >= 10 ? from.slice(5, 10) : "";
    next.harvestTo = to.length >= 10 ? to.slice(5, 10) : "";
    next.trellis = varietal.trellis;
    if (trellisKind) next.trellisKind = trellisKind;
    else delete next.trellisKind;
    const result = commitVarietal(next);
    if (result.ok) props.onBack();
  };
  const saveShade = () => {
    const parsed = parseShadePct(shadeText);
    if (!parsed.ok) {
      setShadeErr(parsed.reason);
      return;
    }
    if (!isDateOnly(shadeDate)) return;
    const readings = shades.filter((row) => row.date !== shadeDate);
    readings.push({ date: shadeDate, pct: parsed.pct });
    readings.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const result = commitVarietal(held({ shadeReadings: readings }));
    if (!result.ok) return;
    setShades(readings);
    setShadeErr("");
    setShadeOpen(false);
  };
  const saveShare = () => {
    const parsed = parseWaterSharePct(shareText);
    if (!parsed.ok) {
      setShareErr(parsed.reason);
      return;
    }
    setShareErr("");
    setSharePct(parsed.pct);
    setShareText(parsed.pct == null ? "100" : String(parsed.pct));
    commitVarietal(held({ waterSharePct: parsed.pct }));
  };
  const windowFace = from.length >= 10 && to.length >= 10 ? `${formatMonthDay(from.slice(5, 10))} – ${formatMonthDay(to.slice(5, 10))}` : "—";
  const share = cropShare(doc, varietal.id, props.today, props.days ?? []);
  const shareFace = cropShareFace(share);
  const dripNow = readDripPair(emittersText, gphText);
  const bumpCount = (dir: 1 | -1) => {
    setDripErr("");
    setEmittersText((value) => {
      const raw = value.trim();
      const n = Number(raw);
      if (!raw || !Number.isFinite(n)) return dir > 0 ? "1" : "";
      const next = Math.round(n) + dir;
      if (next < 1) return "";
      return String(Math.min(20, next));
    });
  };
  const bumpGph = (dir: 1 | -1) => {
    setDripErr("");
    setGphText((value) => {
      const raw = value.trim();
      const n = Number(raw);
      if (!raw || !Number.isFinite(n)) return dir > 0 ? "0.1" : "";
      const next = Math.round((n + dir * 0.1) * 10) / 10;
      if (next < 0.1) return "";
      return Math.min(20, next).toFixed(1);
    });
  };
  const openShade = () => {
    if (!editor) return;
    setShadeDate(props.today);
    setShadeText("");
    setShadeErr("");
    setShadeOpen(true);
  };
  const clearCurve = () => {
    const key: KcKey | null = share.stageKey;
    if (!key) return;
    const next = held();
    const kc = { ...next.kc };
    delete kc[key];
    next.kc = kc;
    commitVarietal(next);
    setClearKc(false);
    setKcInfo(false);
  };
  return (
    <>
      <div className="fs-card">
        <header style={{ fontSize: 11, letterSpacing: "0.08em", color: "#8A8173", padding: "12px 14px 0" }}>PLANT</header>
        <button type="button" className="fx-line" onClick={() => editor && setBerryOpen(true)}>
          <span>Berry colour</span>
          <b>{berry === "white" ? "White" : "Red"}</b>
        </button>
        <button type="button" className="fx-line" onClick={() => editor && setRootOpen(true)}>
          <span>Rootstock</span>
          <b>{root.trim() || "—"}</b>
        </button>
        <button type="button" className="fx-line" onClick={() => editor && setCloneOpen(true)}>
          <span>Clone</span>
          <b>{clone.trim() || "—"}</b>
        </button>
        <label className="fx-line bb-year">
          <span>Year planted</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, marginLeft: "auto" }}>
            <input aria-label="Year planted" inputMode="numeric" value={year} disabled={!editor} onChange={(event) => { setYear(event.target.value); setAgeOverride(null); }} style={{ width: "4.5ch", minWidth: 0, maxWidth: "none", flex: "0 0 auto", minHeight: 0, margin: 0, padding: 0, textAlign: "right", background: "transparent", border: 0, borderRadius: 0, color: "#F4EFE4", opacity: 1 }} />
            {ageShown && year.trim() ? <em className="bb-pill">{ageLabel(ageShown)}</em> : null}
          </span>
        </label>
        {!year.trim() && editor ? <AgeSegments value={ageShown} disabled={!editor} onChange={setAgeOverride} /> : null}
        {editor && year.trim() && ageOverride ? <button type="button" className="fx-line" onClick={() => setAgeOverride(ageFromPlantedYear(planted, seasonNow))}><span>Use year planted</span></button> : null}
      </div>
      <button type="button" className="fx-line fx-card" style={{ width: "100%", marginTop: 12 }} onClick={() => editor && setTrellisOpen(true)}>
        <span>Trellis & spacing</span>
        <b>{trellisKind ? (TRELLIS_ROWS.find((item) => item.id === trellisKind)?.face ?? "Same as field") : `Same as field · ${ftLabel(doc.rowFt)} ft × ${ftLabel(doc.vineFt)} ft`} ›</b>
      </button>
      {editor ? (
      <>
      <div className="fs-card" style={{ marginTop: 12 }}>
        <header style={{ fontSize: 11, letterSpacing: "0.08em", color: "#8A8173", padding: "12px 14px 0" }}>WATER</header>
        <label className="fx-line">
          <span>Drippers per vine</span>
          <input aria-label="Drippers per vine" inputMode="numeric" value={emittersText} placeholder="–" disabled={!editor} onChange={(event) => { setEmittersText(event.target.value); setDripErr(""); }} style={{ width: 56, textAlign: "center", border: "1px solid #C9A227", borderRadius: 10, background: "transparent", color: "#E8DFD0", padding: "6px 8px" }} />
        </label>
        <label className="fx-line">
          <span>gal/hr per dripper</span>
          <input aria-label="gal/hr per dripper" inputMode="decimal" value={gphText} placeholder="–" disabled={!editor} onChange={(event) => { setGphText(event.target.value); setDripErr(""); }} style={{ width: 56, textAlign: "center", border: "1px solid #C9A227", borderRadius: 10, background: "transparent", color: "#E8DFD0", padding: "6px 8px" }} />
        </label>
        {dripErr ? <p className="fs-err">{dripErr}</p> : null}
        <div className="fx-line">
          <button type="button" className="vs-label" onClick={() => setShareInfo(true)}>Water share</button>
          {young ? (
            <b>{lockedShare == null ? "100%" : `${lockedShare}%`}</b>
          ) : (
            <span className="vs-pct" style={{ border: 0, padding: 0, background: "transparent" }}>
              <input aria-label="Water share" inputMode="numeric" value={shareText} disabled={!editor} onChange={(event) => { setShareText(event.target.value); setShareErr(""); }} onBlur={saveShare} />
              <span>%</span>
            </span>
          )}
        </div>
        {shareErr ? <p className="fs-err">{shareErr}</p> : null}
        <button type="button" className="fx-line" onClick={() => { if (!editor) return; setShadeDate(props.today); setShadeText(""); setShadeErr(""); setShadeOpen(true); }}>
          <span>Shade at noon</span>
          <span className="fs-tail">
            {latest ? <b>{latest.pct}% · {formatDay(latest.date)}</b> : <b className="vs-measure">Measure</b>}
            <ChevronRight size={16} />
          </span>
        </button>
      </div>
      <div className="fs-card" style={{ marginTop: 12 }}>
        <header style={{ fontSize: 11, letterSpacing: "0.08em", color: "#8A8173", padding: "12px 14px 0" }}>PICK</header>
        <label className="fx-line">
          <span>Target Brix</span>
          <span className="vs-brix">
            <input aria-label="Brix low" inputMode="decimal" value={lo} disabled={!editor} onChange={(event) => setLo(event.target.value)} />
            <b>–</b>
            <input aria-label="Brix high" inputMode="decimal" value={hi} disabled={!editor} onChange={(event) => setHi(event.target.value)} />
          </span>
        </label>
        <button type="button" className="fx-line" onClick={() => editor && setWindowOpen(true)}>
          <span>Harvest window</span>
          <b>{windowFace}</b>
        </button>
        <label className="fx-line">
          <span>Notes</span>
          <input aria-label="Notes" value={notes} placeholder="—" disabled={!editor} onChange={(event) => setNotes(event.target.value)} style={{ background: "transparent", border: 0, textAlign: "right", color: "inherit", width: "50%" }} />
        </label>
      </div>
      <button type="button" className="fx-line fx-card" style={{ width: "100%", marginTop: 12 }} onClick={() => setColorOpen(true)}>
        <span>Map colour</span>
        <span className="fs-tail"><i className="vs-dot" style={{ background: color }} /><ChevronRight size={16} /></span>
      </button>
      <button type="button" style={{ color: "#C45C5C", display: "block", textAlign: "center", margin: "16px auto 8px", background: "none", border: 0, font: "600 16px/1.2 var(--font-ui, inherit)" }} onClick={() => setAsk(true)}>Delete varietal</button>
      <div style={{ height: 88 }} />
      <div style={{ position: "fixed", left: 0, right: 0, bottom: "calc(var(--tabbar-h, 64px) + env(safe-area-inset-bottom, 0px))", zIndex: 30, display: "flex", gap: 12, alignItems: "center", padding: "10px 16px", background: "#0D0C0A" }}>
        <button type="button" onClick={props.onBack} style={{ background: "none", border: 0, color: "#E8DFD0" }}>Cancel</button>
        <button type="button" className="btn btn-primary" style={{ flex: 1, borderRadius: 999 }} onClick={save}>Save</button>
      </div>
      </>
      ) : null}
      {ask ? <Confirm title="Delete this varietal?" body="Samples stay in the book. The area comes off the map." confirm="Delete" onCancel={() => setAsk(false)} onConfirm={() => {
        props.onCommit({ id: uid(), fieldId: doc.id, type: "entity.delete", kind: "varietal", entityId: varietal.id, baseVersion: doc.version });
        setAsk(false);
        props.onBack();
      }} /> : null}
      {props.nameAsk ? (
        <Sheet title="Name" hug onClose={() => props.onNameAskDone?.()} footer={<button type="button" className="btn btn-primary btn-lg" onClick={() => props.onNameAskDone?.()}>Done</button>}>
          <label className="fx-line"><span>Name</span><input aria-label="Name" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} /></label>
        </Sheet>
      ) : null}
      {colorOpen ? (
        <Sheet title="Map colour" gold short readOnly onClose={() => setColorOpen(false)}>
          <div className="fx-swatches">
            {CAT_COLORS.slice(0, 6).map((swatch) => <button key={swatch} type="button" aria-label={swatch} aria-pressed={color === swatch} style={{ background: swatch }} onClick={() => { setColor(swatch); setColorOpen(false); }} />)}
          </div>
        </Sheet>
      ) : null}
      {trellisOpen ? (
        <Sheet title="Trellis" gold short readOnly onClose={() => setTrellisOpen(false)}>
          <button type="button" className="fx-line" onClick={() => { setTrellisKind(""); setTrellisOpen(false); }}>
            <span>Same as field</span>
            {trellisKind === "" ? <b>✓</b> : null}
          </button>
          {TRELLIS_ROWS.map((item) => (
            <button key={item.id} type="button" className="fx-line" onClick={() => { setTrellisKind(item.id); setTrellisOpen(false); }}>
              <span>{item.pick}</span>
              {trellisKind === item.id ? <b>✓</b> : null}
            </button>
          ))}
        </Sheet>
      ) : null}
      {berryOpen ? (
        <Sheet title="Berry" gold short readOnly onClose={() => setBerryOpen(false)}>
          <button type="button" className="fx-line" onClick={() => setBerry("red")}><span>Red</span>{berry === "red" ? <b>✓</b> : null}</button>
          <button type="button" className="fx-line" onClick={() => setBerry("white")}><span>White</span>{berry === "white" ? <b>✓</b> : null}</button>
        </Sheet>
      ) : null}
      {rootOpen ? (
        <Sheet title="Rootstock" hug onClose={() => setRootOpen(false)} footer={<button type="button" className="btn btn-primary btn-lg" onClick={() => setRootOpen(false)}>Save</button>}>
          <label className="fx-line"><span>Rootstock</span><input aria-label="Rootstock" value={root} maxLength={40} onChange={(event) => setRoot(event.target.value)} /></label>
        </Sheet>
      ) : null}
      {cloneOpen ? (
        <Sheet title="Clone" hug onClose={() => setCloneOpen(false)} footer={<button type="button" className="btn btn-primary btn-lg" onClick={() => setCloneOpen(false)}>Save</button>}>
          <label className="fx-line"><span>Clone</span><input aria-label="Clone" value={clone} maxLength={40} onChange={(event) => setClone(event.target.value)} /></label>
        </Sheet>
      ) : null}
      {windowOpen ? (
        <Sheet title="Harvest window" hug onClose={() => setWindowOpen(false)} footer={<button type="button" className="btn btn-primary btn-lg" onClick={() => setWindowOpen(false)}>Save</button>}>
          <DateRow label="Window start" value={from || props.today} onChange={setFrom} />
          <DateRow label="Window end" value={to || props.today} onChange={setTo} />
        </Sheet>
      ) : null}
      {shadeOpen ? (
        <Sheet title="Shade at noon" hug onClose={() => setShadeOpen(false)} footer={<button type="button" className="btn btn-primary btn-lg" onClick={saveShade}>Save</button>}>
          <label className="vs-shade">
            <span>Percent of ground shaded at solar noon</span>
            <input aria-label="Percent of ground shaded at solar noon" inputMode="numeric" value={shadeText} onChange={(event) => { setShadeText(event.target.value); setShadeErr(""); }} />
          </label>
          <DateRow label="Date" value={shadeDate} onChange={setShadeDate} />
          {shadeErr ? <p className="fs-err">{shadeErr}</p> : null}
        </Sheet>
      ) : null}
      {shareInfo ? (
        <Sheet title="Water share" gold short readOnly onClose={() => setShareInfo(false)}>
          {young ? <p className="vs-src">{YOUNG_SHARE_SOURCE}</p> : (
            <>
              <p className="vs-src">How much of the full water need to give. 100% is full need.</p>
              <p className="vs-src">UC: producing winegrapes are commonly given 35–65% (UCCE Sonoma). Young vines always get 100%.</p>
            </>
          )}
        </Sheet>
      ) : null}
      {kcInfo ? (
        <Sheet title="Crop share" gold short readOnly onClose={() => setKcInfo(false)}>
          <p className="vs-src">{share.label}</p>
          {share.basis === "yours" && editor && share.stageKey ? (
            <button type="button" className="fx-line" onClick={() => setClearKc(true)}><span>Use heat curve</span></button>
          ) : null}
        </Sheet>
      ) : null}
      {clearKc ? <Confirm title="Use the heat curve?" body="This clears your crop share for this stage." confirm="Use heat curve" onCancel={() => setClearKc(false)} onConfirm={clearCurve} /> : null}
    </>
  );
}

function CropBlock(props: {
  doc: FieldDoc;
  varietal: Varietal;
  settings: BookSettings;
  onOpen: (id?: string) => void;
  editor: boolean;
  today: string;
  onCommit?: (op: Op) => unknown;
}) {
  const { doc, varietal } = props;
  const [yieldOpen, setYieldOpen] = useState(false);
  const [vigorOpen, setVigorOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const rows = latestSamples(doc, varietal.id);
  const [adding, setAdding] = useState(false);
  const [date, setDate] = useState(props.today);
  const [brix, setBrix] = useState("");
  const [ph, setPh] = useState("");
  const [ta, setTa] = useState("");
  function saveBerry() {
    const tenths = Math.round(Number(brix) * 10);
    if (!Number.isFinite(tenths) || tenths < 0) return;
    props.onCommit?.({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "ripeness.upsert",
      baseVersion: doc.version,
      sample: {
        id: crypto.randomUUID(),
        date,
        varietalId: varietal.id,
        brixTenths: tenths,
        ph: ph.trim() ? Number(ph) : null,
        ta: ta.trim() ? Number(ta) : null,
        berries: null,
        method: "",
      },
    });
    setAdding(false);
    setBrix(""); setPh(""); setTa("");
  }
  const season = seasonOf(props.today, doc.lat);
  const vines = vinesOnVarietal(doc, varietal.id).planted;
  const group = mapBudgetGroups(doc).find((item) => item.id === `varietal:${varietal.id}`);
  const acres = group && group.acres > 0 ? group.acres : vines * cellAcres(doc.vineFt, doc.rowFt);
  const yieldFace = yieldTonsFace(doc, varietal, props.today, vines, acres);
  const vigor = vigorRecord(doc, varietal.id, season, "veraison") ?? vigorRecord(doc, varietal.id, season, "bloom");
  const vigorWord = vigor?.vigor === "weak" ? "Weak" : vigor?.vigor === "medium" ? "Medium" : vigor?.vigor === "vigorous" ? "Vigorous" : "—";
  const bud = budbreakEntry(doc, varietal.id);
  const budFace = bud?.note?.trim() || (bud ? formatDay(bud.date) : "—");
  return (
    <>
      <article className="fx-card" style={{ marginBottom: 12, padding: "4px 16px", border: "1px solid #3A3428", borderRadius: 14 }}>
        <button type="button" className="fx-line" onClick={() => setVigorOpen(true)} style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", color: "inherit", padding: "8px 0" }}>
          <span>Vigor</span>
          <b>{vigorWord} ›</b>
        </button>
        <button type="button" className="fx-line" onClick={() => setYieldOpen(true)} style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", color: "inherit", padding: "8px 0" }}>
          <span>Last season yield</span>
          <b>{yieldFace} ›</b>
        </button>
        <button type="button" className="fx-line" onClick={() => setNoteOpen(true)} style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", color: "inherit", padding: "8px 0" }}>
          <span>Budbreak notes</span>
          <b>{budFace} ›</b>
        </button>
      </article>
      <article className="fx-card" style={{ marginBottom: 12, padding: "12px 16px", border: "1px solid #3A3428", borderRadius: 14 }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11, letterSpacing: "0.08em", color: "#8A8173", marginBottom: 6 }}>
          <span>BERRY</span>
          {props.editor ? <button type="button" onClick={() => setAdding(true)} style={{ background: "transparent", border: "none", color: "#C9A227", fontSize: 13, padding: 0 }}>+ Add</button> : null}
        </header>
        <div className="fx-itable is-chem">
          <p className="fx-ihead"><span>Date</span><span>Brix</span><span>pH</span><span>TA</span></p>
          {adding ? (
            <div className="fx-irow" style={{ display: "grid", gridTemplateColumns: "minmax(0,1.2fr) 1fr 1fr 1fr auto", gap: 8, alignItems: "center", padding: "8px 0" }}>
              <input className="sp-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" style={{ border: "1px solid #C9A227", borderRadius: 8, background: "transparent", color: "#E8DFD0", padding: "4px 8px" }} />
              <input className="sp-input" inputMode="decimal" placeholder="Brix" value={brix} onChange={(e) => setBrix(e.target.value)} aria-label="Brix" style={{ border: "1px solid #3A3428", borderRadius: 8, background: "transparent", color: "#E8DFD0", padding: "4px 8px", textAlign: "center" }} />
              <input className="sp-input" inputMode="decimal" placeholder="pH" value={ph} onChange={(e) => setPh(e.target.value)} aria-label="pH" style={{ border: "1px solid #3A3428", borderRadius: 8, background: "transparent", color: "#E8DFD0", padding: "4px 8px", textAlign: "center" }} />
              <input className="sp-input" inputMode="decimal" placeholder="TA" value={ta} onChange={(e) => setTa(e.target.value)} aria-label="TA" style={{ border: "1px solid #3A3428", borderRadius: 8, background: "transparent", color: "#E8DFD0", padding: "4px 8px", textAlign: "center" }} />
              <button type="button" onClick={saveBerry} aria-label="Save berry" style={{ background: "transparent", border: "none", color: "#C9A227", fontSize: 18 }}>✓</button>
            </div>
          ) : null}
          {rows.map((sample) => (
            <button key={sample.id} type="button" className="fx-irow" onClick={() => props.onOpen(sample.id)}>
              <span>{formatDay(sample.date)}</span>
              <b>{brixText(sample.brixTenths)}</b>
              <b>{sample.ph == null ? "–" : sample.ph.toFixed(2)}</b>
              <b>{sample.ta == null ? "–" : sample.ta.toFixed(1)}</b>
            </button>
          ))}
        </div>
      </article>
      {vigorOpen ? (
        <VigorCaptureSheet
          doc={doc}
          varietalId={varietal.id}
          season={season}
          today={props.today}
          settings={props.settings}
          onClose={() => setVigorOpen(false)}
          onCommit={props.onCommit}
        />
      ) : null}
      {yieldOpen ? (
        <LastYieldSheet
          doc={doc}
          varietal={varietal}
          today={props.today}
          editor={props.editor}
          vines={vines}
          acres={acres}
          onClose={() => setYieldOpen(false)}
          onCommit={props.onCommit}
        />
      ) : null}
      {noteOpen ? (
        <BudbreakNoteSheet
          doc={doc}
          varietal={varietal}
          today={props.today}
          editor={props.editor}
          onClose={() => setNoteOpen(false)}
          onCommit={props.onCommit}
        />
      ) : null}
    </>
  );
}

function TestsBlock(props: { doc: FieldDoc; varietal: Varietal; today: string; onAddSoil: (report?: LabReport) => void; onAddPetiole: (report?: LabReport) => void; editor: boolean }) {
  const [tick, setTick] = useState(0);
  useEffect(() => listenEvidence(() => setTick((n) => n + 1)), []);
  void tick;
  const reports = reportsFor(props.doc.id, props.varietal.id);
  const live = (kind: "soil" | "tissue") => reports.filter((r) => r.kind === kind && !r.archived).sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
  const archived = reports.filter((r) => r.archived);
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState<LabReport | null>(null);
  const soils = live("soil");
  const tissues = live("tissue").filter(isPlanPetiole);
  const row = (report: LabReport, label: string) => {
    const age = report.kind === "soil" ? labAge(report.date, props.today) : null;
    return (
      <div key={report.id} className="fx-line" style={{ border: "1px solid #3A3428", borderRadius: 14, padding: "10px 12px", marginBottom: 8 }}>
        <button type="button" onClick={() => report.kind === "soil" ? props.onAddSoil(report) : props.onAddPetiole(report)} style={{ flex: 1, textAlign: "left", background: "none", border: 0, color: "inherit" }}>
          <b>{label}</b>
          <small style={{ color: "#8A8173" }}> · {formatDay(report.date)}</small>
          {age ? <span style={{ marginLeft: 6, fontSize: 11, padding: "2px 8px", borderRadius: 999, background: "#1a3a2a", color: "#3D9A55" }}>{ageText(age)}</span> : null}
          {age?.due ? <span style={{ marginLeft: 6, fontSize: 11, padding: "2px 8px", borderRadius: 999, background: "#3a1a1a", color: "#c45c4a" }}>Retest due</span> : null}
          {report.archived ? <span style={{ marginLeft: 6, fontSize: 11, padding: "2px 8px", borderRadius: 999, background: "#2a2a28", color: "#8A8173" }}>Archived at dormancy</span> : null}
        </button>
        {!report.archived && report.kind === "soil" ? <button type="button" aria-label="Archive" onClick={() => archiveReport(report.id)} style={{ background: "none", border: 0, color: "#8A8173", fontSize: 12 }}>Archive</button> : null}
        {!report.archived ? <button type="button" aria-label="Remove" onClick={() => setAsk(report)} style={{ background: "none", border: "1px solid #3A3428", borderRadius: 8, color: "#8A8173", width: 28, height: 28 }}>×</button> : null}
        <ChevronRight size={16} />
      </div>
    );
  };
  return (
    <>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11, letterSpacing: "0.08em", color: "#8A8173", marginBottom: 6 }}>
        <span>SOIL</span>
        <button type="button" onClick={() => props.onAddSoil()} style={{ background: "transparent", border: "none", color: "#C9A227", fontSize: 13, padding: 0 }}>+ Add</button>
      </header>
      {soils.map((soil) => row(soil, "Soil lab"))}
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11, letterSpacing: "0.08em", color: "#8A8173", marginBottom: 6 }}>
        <span>PETIOLE</span>
        <button type="button" onClick={() => props.onAddPetiole()} style={{ background: "transparent", border: "none", color: "#C9A227", fontSize: 13, padding: 0 }}>+ Add</button>
      </header>
      {tissues.map((petiole) => row(petiole, `${petiole.timing === "veraison" ? "Veraison" : "Bloom"} petiole`))}
      <p style={{ fontSize: 12, color: "#8A8173" }}>Petioles archive automatically at dormancy.</p>
      <button type="button" className="fx-line" onClick={() => setOpen(!open)} style={{ width: "100%", border: "1px solid #3A3428", borderRadius: 14, padding: "10px 12px", background: "none", color: "inherit" }}>
        <b>Archived labs</b><span>{archived.length} ›</span>
      </button>
      {open ? archived.map((report) => row(report, report.kind === "soil" ? "Soil lab" : `${report.timing === "veraison" ? "Veraison" : "Bloom"} petiole`)) : null}
      {ask ? (
        <div role="dialog" aria-label={`Remove this ${ask.kind === "soil" ? "soil" : "petiole"} test?`} className="scrim is-open" onClick={() => setAsk(null)}>
          <div className="dialog" onClick={(event) => event.stopPropagation()}>
            <h2>Remove this {ask.kind === "soil" ? "soil" : "petiole"} test?</h2>
            <div className="dialog-foot">
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => setAsk(null)}>Cancel</button>
              <button type="button" className="btn btn-destructive btn-lg" onClick={() => { deleteReport(ask.id); setAsk(null); }}>Delete</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function yieldTonsFace(doc: FieldDoc, varietal: Varietal, today: string, _vines: number, acres: number): string {
  const season = seasonOf(today, doc.lat);
  const saved = sheetYield(doc, varietal.id);
  const typed = saved ? null : typedYieldFace(varietal);
  const lastYear = String(season - 1);
  const picks = doc.harvests.filter((record) => record.varietalId === varietal.id && record.date.startsWith(lastYear) && !record.id.startsWith("ys:"));
  let tons: number | null = null;
  let perAc: number | null = null;
  if (saved) {
    const n = Number(saved.amount);
    if (Number.isFinite(n) && n > 0) tons = n;
    perAc = tons != null && acres > 0 ? tons / acres : null;
  } else if (typed) {
    const n = Number(typed.amount);
    if (Number.isFinite(n) && n > 0) {
      perAc = n;
      tons = acres > 0 ? n * acres : null;
    }
  } else if (picks.length) {
    tons = picks.reduce((sum, record) => sum + record.tons, 0);
    perAc = acres > 0 && tons != null ? tons / acres : null;
  }
  if (tons == null && perAc == null) return "—";
  const tonsText = tons == null ? "—" : `${tons.toFixed(2)} t`;
  const acText = perAc == null ? "—" : `${perAc.toFixed(2)} t/ac`;
  return `${tonsText} · ${acText}`;
}

function budbreakEntry(doc: FieldDoc, varietalId: string) {
  const rows = doc.phenology.filter((entry) => entry.varietalId === varietalId && entry.kind === "budbreak" && isDateOnly(entry.date));
  return rows.sort((a, b) => (a.date < b.date ? 1 : -1))[0] ?? null;
}

function BudbreakNoteSheet(props: {
  doc: FieldDoc;
  varietal: Varietal;
  today: string;
  editor: boolean;
  onClose: () => void;
  onCommit?: (op: Op) => unknown;
}) {
  const existing = budbreakEntry(props.doc, props.varietal.id);
  const [date, setDate] = useState(existing?.date ?? props.today);
  const [note, setNote] = useState(existing?.note ?? "");
  const [error, setError] = useState("");
  function save() {
    if (!props.editor) return;
    if (!isDateOnly(date)) {
      setError("Pick a real date.");
      return;
    }
    const trimmed = note.trim();
    if (trimmed.length > 200) {
      setError("Keep the note under 200 characters.");
      return;
    }
    const result = props.onCommit?.({
      id: uid(),
      fieldId: props.doc.id,
      type: "pheno.upsert",
      baseVersion: props.doc.version,
      entry: {
        id: existing?.id ?? uid(),
        varietalId: props.varietal.id,
        kind: "budbreak",
        date,
        note: trimmed,
      },
    }) as { ok?: boolean; reason?: string } | undefined;
    if (result && result.ok === false) {
      setError(result.reason || "Not saved");
      return;
    }
    props.onClose();
  }
  return (
    <Sheet
      title="Budbreak notes"
      gold
      hug
      onClose={props.onClose}
      footer={<button type="button" className="btn btn-primary btn-lg" disabled={!props.editor} onClick={save}>Save</button>}
    >
      <DateRow label="Date" value={date} onChange={setDate} />
      <label className="fx-note vp-note">
        <span>Note</span>
        <textarea aria-label="Note" value={note} maxLength={200} rows={3} onChange={(event) => { setNote(event.target.value); setError(""); }} />
      </label>
      {error ? <p className="fs-err">{error}</p> : null}
    </Sheet>
  );
}

const YIELD_NOTE = /^(\d+(?:\.\d+)?)\s+(t\/ac|lb\/vine|t)$/;

function yieldAmountText(n: number): string {
  const rounded = Math.round(n * 1000) / 1000;
  return String(rounded);
}

function sheetYield(doc: FieldDoc, varietalId: string): { year: number; amount: string; unit: "t" } | null {
  let best: { year: number; amount: string; unit: "t" } | null = null;
  for (const row of doc.harvests) {
    if (row.varietalId !== varietalId || !row.id.startsWith(`ys:${varietalId}:`)) continue;
    if (!(row.tons > 0)) continue;
    const year = seasonOf(row.date, doc.lat);
    if (!best || year > best.year) best = { year, amount: yieldAmountText(row.tons), unit: "t" };
  }
  return best;
}

function typedYieldFace(varietal: Varietal): { year: number; amount: string; unit: "t/ac" } | null {
  const map = varietal.lastYield;
  if (!map) return null;
  let best: { year: number; amount: string; unit: "t/ac" } | null = null;
  for (const [key, row] of Object.entries(map)) {
    const plan = Number(key);
    if (!Number.isInteger(plan) || !row || !(row.tons >= 0)) continue;
    const year = plan - 1;
    if (!best || year > best.year) best = { year, amount: yieldAmountText(row.tons), unit: "t/ac" };
  }
  return best;
}

function LastYieldSheet(props: {
  doc: FieldDoc;
  varietal: Varietal;
  today: string;
  editor: boolean;
  vines: number;
  acres: number;
  onClose: () => void;
  onCommit?: (op: Op) => unknown;
}) {
  const season = seasonOf(props.today, props.doc.lat);
  const saved = sheetYield(props.doc, props.varietal.id);
  const typed = typedYieldTons(props.doc, props.varietal.id, season);
  const typedTotal = typed != null && props.acres > 0 ? typed * props.acres : null;
  const [amount, setAmount] = useState(saved?.amount ?? (typedTotal == null ? "" : yieldAmountText(typedTotal)));
  const [year, setYear] = useState(String(saved?.year ?? season - 1));
  const [error, setError] = useState("");
  function save() {
    const n = Number(amount.trim());
    if (!Number.isFinite(n) || n <= 0) {
      setError("Enter a yield above 0.");
      return;
    }
    const y = Number(year.trim());
    if (!Number.isInteger(y) || y < 1900 || y > season) {
      setError(`Year is 1900 through ${season}.`);
      return;
    }
    const totalTons = n;
    const tonsPerAc = props.acres > 0 ? totalTons / props.acres : null;
    const face = `${yieldAmountText(totalTons)} t`;
    if (!YIELD_NOTE.test(face)) {
      setError("Enter a yield above 0.");
      return;
    }
    if (totalTons > 0) {
      const harvested = props.onCommit?.({
        id: uid(),
        fieldId: props.doc.id,
        type: "harvest.upsert",
        baseVersion: props.doc.version,
        record: {
          id: `ys:${props.varietal.id}:${y}`,
          date: `${y}-10-15`,
          varietalId: props.varietal.id,
          tons: totalTons,
          plantedAcres: props.acres,
          plantedVines: props.vines,
          note: face,
        },
      }) as { ok?: boolean; reason?: string } | undefined;
      if (harvested && harvested.ok === false) {
        setError(harvested.reason || "Not saved");
        return;
      }
    }
    if (tonsPerAc != null) {
      const next = withSeasonYield(props.doc, props.varietal.id, y + 1, tonsPerAc, new Date().toISOString());
      markYieldFieldMigrated(props.doc.id);
      const updated = next.varietals.find((item) => item.id === props.varietal.id);
      if (updated) {
        const patched = props.onCommit?.({
          id: uid(),
          fieldId: props.doc.id,
          type: "varietal.patch",
          baseVersion: props.doc.version,
          varietal: updated,
        }) as { ok?: boolean; reason?: string } | undefined;
        if (patched && patched.ok === false) {
          setError(patched.reason || "Not saved");
          return;
        }
      }
      props.onCommit?.({
        id: uid(),
        fieldId: props.doc.id,
        type: "field.meta",
        baseVersion: props.doc.version,
        patch: { yieldMigrated: true },
      });
    }
    props.onClose();
  }
  return (
    <Sheet
      title="Last season yield"
      gold
      hug
      onClose={props.onClose}
      footer={(
        <button type="button" className="btn btn-primary btn-lg" onClick={save}>Save</button>
      )}
    >
      <label className="fx-line">
        <span>Total harvest</span>
        <input aria-label="Total harvest tons" inputMode="decimal" value={amount} onChange={(event) => { setAmount(event.target.value); setError(""); }} />
      </label>
      {props.acres > 0 && Number(amount) > 0 ? (
        <p className="fx-line" style={{ color: "#9caf88" }}>{(Number(amount) / props.acres).toFixed(2)} t/ac on {props.acres.toFixed(2)} ac</p>
      ) : null}
      <label className="fx-line">
        <span>Year</span>
        <input aria-label="Year" inputMode="numeric" value={year} onChange={(event) => { setYear(event.target.value); setError(""); }} />
      </label>
      {error ? <p className="fs-err">{error}</p> : null}
    </Sheet>
  );
}

function StagesBlock(props: BookProps & { doc: FieldDoc; varietal: Varietal; onStage: (kind: PhenoKind) => void }) {
  const season = seasonOf(props.today, props.doc.lat);
  const names = stageRail(props.varietal, season);
  const pheno: Partial<Record<string, PhenoKind>> = {
    Budbreak: "budbreak",
    Bloom: "bloom",
    Set: "set",
    Veraison: "veraison",
    Harvest: "harvest",
  };
  const logged = new Map<string, string>();
  for (const row of liveStageRecords(readStageLog())) {
    if (row.fieldId !== props.doc.id || row.season !== season) continue;
    if (row.varietalId && row.varietalId !== props.varietal.id) continue;
    const day = row.advancedAt.slice(0, 10);
    if (!isDateOnly(day)) continue;
    const prev = logged.get(row.toStage);
    if (!prev || day > prev) logged.set(row.toStage, day);
  }
  const marked = (props.doc.seasonStages ?? []).find((item) => item.season === season);
  if (marked?.setAt) {
    const day = marked.setAt.slice(0, 10);
    if (isDateOnly(day) && !logged.has(marked.stage)) logged.set(marked.stage, day);
  }
  const block = props.varietal.blockStage;
  if (block && block.season === season && block.setAt) {
    const day = block.setAt.slice(0, 10);
    if (isDateOnly(day)) logged.set(block.stage, day);
  }
  const rows: { name: string; date: string | null; kind: PhenoKind | null }[] = [];
  for (const name of names) {
    const kind = pheno[name] ?? null;
    const hits = kind
      ? props.doc.phenology.filter((entry) => entry.varietalId === props.varietal.id && entry.kind === kind && isDateOnly(entry.date))
      : [];
    const seasonal = hits.filter((entry) => seasonOf(entry.date, props.doc.lat) === season);
    const hit = (seasonal.length ? seasonal : hits).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    const date = hit?.date ?? logged.get(name) ?? (name === "Grow" ? logged.get("Shoot") : undefined) ?? null;
    rows.push({ name, date, kind });
  }
  return (
    <div className="fx-card" aria-label="Stages">
      {rows.map((row) => (
        <button key={row.name} type="button" className="fx-line" onClick={() => { if (row.kind) props.onStage(row.kind); }}>
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <img src={stageIconSrc(row.name)} alt="" width={18} height={18} />
            {row.name}
          </span>
          <b>{row.date ? `${formatDay(row.date)} ›` : "›"}</b>
        </button>
      ))}
    </div>
  );
}

function HarvestBlock(props: BookProps & { doc: FieldDoc; varietal: Varietal; onHarvest: (id?: string) => void }) {
  const rows = props.doc.harvests.filter((record) => record.varietalId === props.varietal.id).sort((a, b) => (a.date < b.date ? 1 : -1));
  const year = props.today.slice(0, 4);
  const season = rows.filter((record) => record.date.startsWith(year));
  const tons = season.reduce((sum, record) => sum + record.tons, 0);
  const vines = vinesOnVarietal(props.doc, props.varietal.id).planted;
  const share = vines * cellAcres(props.doc.vineFt, props.doc.rowFt);
  const perAc = share > 0 ? tons / share : null;
  const perVine = vines > 0 ? (tons * 2000) / vines : null;
  return (
    <>
      <article className="fx-card">
        <p className="fx-live"><b>{tons.toFixed(2)}</b> t <span>{perAc == null ? "–" : `${perAc.toFixed(2)} t/ac`}<br />{perVine == null ? "–" : `${perVine.toFixed(1)} lb/vine`}</span></p>
      </article>
      {rows.map((record) => {
        const tAc = share > 0 ? record.tons / share : null;
        const lb = record.plantedVines > 0 ? (record.tons * 2000) / record.plantedVines : null;
        return (
          <button key={record.id} type="button" className="fx-row" onClick={() => props.onHarvest(record.id)}>
            <em className="fx-datechip">{formatDay(record.date)}</em>
            <span><b>{record.tons} t</b><small>{tAc == null ? "–" : `${tAc.toFixed(2)} t/ac`} · {lb == null ? "–" : `${lb.toFixed(1)} lb/vine`}</small></span>
            <ChevronRight size={16} />
          </button>
        );
      })}
    </>
  );
}

export function SampleKeypad(props: BookProps & { varietalId: string; sampleId?: string; onBack: () => void }) {
  const doc = props.doc;
  const varietal = doc?.varietals.find((item) => item.id === props.varietalId);
  const existing = doc?.ripeness.find((sample) => sample.id === props.sampleId);
  const [tab, setTab] = useState<"Brix" | "pH" | "TA">("Brix");
  const [date, setDate] = useState(existing?.date ?? props.today);
  const [brix, setBrix] = useState(existing && hasBrix(existing) ? (existing.brixTenths / 10).toFixed(1) : "");
  const [ph, setPh] = useState(existing?.ph == null ? "" : String(existing.ph));
  const [ta, setTa] = useState(existing?.ta == null ? "" : String(existing.ta));
  if (!doc || !varietal) return null;
  const value = tab === "Brix" ? brix : tab === "pH" ? ph : ta;
  const setValue = tab === "Brix" ? setBrix : tab === "pH" ? setPh : setTa;
  const max = tab === "Brix" ? 40 : tab === "pH" ? 14 : 30;
  const unit = tab === "Brix" ? "°Bx" : tab === "pH" ? "pH" : "g/L";
  const press = (key: string) => {
    if (key === "back") { setValue((current) => current.slice(0, -1)); return; }
    setValue((current) => {
      if (key === ".") return current.includes(".") ? current : `${current || "0"}.`;
      const next = current === "0" ? key : `${current}${key}`;
      const frac = next.split(".")[1] ?? "";
      if (frac.length > 1) return current;
      if (Number(next) > max) return current;
      return next;
    });
  };
  const save = () => {
    const tenths = Math.round(Number(brix) * 10);
    if (!Number.isFinite(tenths) || tenths < 0 || tenths > 400) return;
    const result = props.onCommit({
      id: uid(),
      fieldId: doc.id,
      type: "ripeness.upsert",
      baseVersion: doc.version,
      sample: {
        id: existing?.id ?? uid(),
        date,
        varietalId: props.varietalId,
        brixTenths: tenths,
        ph: ph.trim() ? Number(ph) : null,
        ta: ta.trim() ? Number(ta) : null,
        berries: existing?.berries ?? null,
        method: existing?.method ?? "",
      },
    });
    if (result.ok) props.onBack();
  };
  return (
    <Page title="Brix" side={`${varietal.name} · ${doc.name}`} onBack={props.onBack} chips footer={<Save label="Save" disabled={!props.editor || !brix.trim()} onClick={save} />}>
      <Segs value={tab} options={["Brix", "pH", "TA"]} onChange={(item) => setTab(item as typeof tab)} />
      <DateRow label="Date" value={date} onChange={setDate} />
      <p className="fx-readout"><b>{value || "0"}</b> <small>{unit}</small></p>
      <div className="fx-keys">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"].map((key) => (
          <button key={key} type="button" onClick={() => press(key)}>{key === "back" ? "⌫" : key}</button>
        ))}
      </div>
    </Page>
  );
}

export function LaborScreen(props: BookProps & { onBack: () => void; onOpen: (id: string, varietalId?: string) => void; readOnly?: boolean; viewSeason?: number }) {
  const doc = props.doc;
  const chipScope = useDataChips()?.selected ?? "field";
  const [mode, setMode] = useState<"Week" | "Month" | "Season">(props.viewSeason ? "Season" : "Week");
  const [anchor, setAnchor] = useState(props.viewSeason ? `${props.viewSeason}-06-15` : props.today);
  const [cat, setCat] = useState<LaborCategory | "all">("all");
  const [sheet, setSheet] = useState<"log" | "upload" | "project" | "edit" | null>(null);
  const [projectId, setProjectId] = useState("");
  const [entryId, setEntryId] = useState("");
  const [parkOpen, setParkOpen] = useState(false);
  const [detailId, setDetailId] = useState("");
  const [finish, setFinish] = useState<NonNullable<FieldDoc["projects"]>[number] | null>(null);
  const expireFinish = useCallback(() => setFinish(null), []);
  const undoFinish = useCallback((id: string) => {
    const project = finish && finish.id === id ? finish : (doc?.projects ?? []).find((item) => item.id === id);
    if (doc && project) commitProjectStatus(doc, project, "active", props.onCommit);
    setFinish(null);
  }, [doc, finish, props.onCommit]);
  if (!doc) return null;
  const span = mode === "Week" ? mondayWeek(anchor) : mode === "Month" ? monthSpan(anchor) : { start: `${anchor.slice(0, 4)}-01-01`, end: `${anchor.slice(0, 4)}-12-31` };
  const season = { start: `${props.today.slice(0, 4)}-01-01`, end: props.today };
  const weekCap = mode === "Week"
    ? (props.today < span.start ? span.start : props.today < span.end ? props.today : span.end)
    : mode === "Season" ? props.today : span.end;
  const target = chipScope === "field" ? "all" : chipScope;
  const spanRows = laborInSpan(doc.labor, span.start, weekCap, "all", target, doc.projects);
  const totals = categoryHours(spanRows, doc.projects).filter((item) => item.hours > 0);
  const spanHours = hoursTotal(spanRows);
  const activeCat = totals.some((item) => item.category === cat) ? cat : "all";
  let rows = activeCat === "all" ? spanRows : spanRows.filter((entry) => laborCategory(entry, doc.projects) === activeCat);
  rows = [...rows].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (a.updatedAt ?? "") < (b.updatedAt ?? "") ? 1 : -1));
  const hours = hoursTotal(rows);
  const seasonHours = hoursTotal(laborInSpan(doc.labor, season.start, season.end, "all", target));
  const acres = displayAcres(doc).acres;
  const vines = vineCount(tallyField(doc));
  const inScope = (item: { varietalId?: string | null }) => chipScope === "field" || item.varietalId === chipScope;
  const projects = activeProjects(doc).filter(inScope);
  const drafts = draftProjects(doc).filter(inScope);
  const doneProjs = completedProjects(doc).filter(inScope);
  const parked = drafts.length + doneProjs.length;
  const people = new Set(rows.map((entry) => entry.savedBy?.trim() || "Me"));
  const byPerson = new Map<string, number>();
  for (const entry of rows) {
    const who = entry.savedBy?.trim() || "Me";
    byPerson.set(who, (byPerson.get(who) ?? 0) + entry.hours);
  }
  const shift = (dir: number) => {
    if (mode === "Week") setAnchor(addDays(anchor, dir * 7));
    else if (mode === "Month") setAnchor(addDays(monthSpan(anchor).start, dir > 0 ? 32 : -2));
    else setAnchor(`${Number(anchor.slice(0, 4)) + dir}-06-15`);
  };
  const week = mondayWeek(anchor);
  const label = mode === "Week" ? `This week · ${formatDay(week.start)} – ${formatDay(week.end)}` : mode === "Month" ? `${MONTHS[Number(anchor.slice(5, 7)) - 1]} ${anchor.slice(0, 4)}` : `Season ${anchor.slice(0, 4)}`;
  const close = () => { setSheet(null); setEntryId(""); setProjectId(""); };
  return (
    <section className="fx-page fx-labor" aria-label="Labor">
      <header className="fx-bar fx-labor-bar">
        <button type="button" className="fx-back" onClick={props.onBack}>‹ Data</button>
        <h1>Labor · {doc.name}</h1>
        <span className={props.offline ? "is-off" : props.waiting ? "is-wait" : "is-ok"}>● {props.syncLabel}</span>
      </header>
      <div className="fx-body">
        <DataChipRow />
        <p className="fx-labor-sub">
          <span>{acres.toFixed(2)} ac · {doc.rows} × {doc.vinesPerRow} · {doc.vineFt} × {doc.rowFt} ft · {vines.toLocaleString("en-US")} vines</span>
          <b>Season: {num1(seasonHours)} h</b>
        </p>
        <div className="fx-labor-actions">
          {props.readOnly ? null : <button type="button" className="fx-btn-gold" onClick={() => { setProjectId(""); setEntryId(""); setSheet("log"); }}>+ Post hours</button>}
          {props.readOnly ? null : <button type="button" className="fx-btn-gold-line" onClick={() => { setProjectId(""); setSheet("project"); }}>+ Project</button>}
          {props.readOnly ? null : <button type="button" className="fx-btn-gold-line" onClick={() => setSheet("upload")}>↑ Upload</button>}
        </div>
        {projects.length > 0 ? (
          <ProjectList doc={doc} allowPost={!props.readOnly} onOpen={setDetailId} onPost={(id: string) => { setProjectId(id); setEntryId(""); setSheet("log"); }} onFinish={(project: ProjectEntry) => {
            const result = commitProjectStatus(doc, project, "done", props.onCommit);
            if (result.ok) setFinish(project);
          }} onEdit={(id: string) => { setProjectId(id); setSheet("project"); }} />
        ) : null}
        <button type="button" className="fx-park" aria-expanded={parkOpen} onClick={() => setParkOpen((value) => !value)}>
          Drafts & finished · {parked}
        </button>
        {parkOpen && parked > 0 ? (
          <div className="fx-park-body">
            {drafts.length > 0 ? (
              <DraftProjectList doc={doc} onActivate={(project: ProjectEntry) => commitProjectStatus(doc, project, "active", props.onCommit)} onEdit={(id: string) => { setProjectId(id); setSheet("project"); }} />
            ) : null}
            {doneProjs.length > 0 ? (
              <CompletedProjectList doc={doc} allowPost={!props.readOnly} onPost={(id: string) => { setProjectId(id); setEntryId(""); setSheet("log"); }} onReopen={(project: ProjectEntry) => commitProjectStatus(doc, project, "active", props.onCommit)} onEdit={(id: string) => { setProjectId(id); setSheet("project"); }} />
            ) : null}
          </div>
        ) : null}
        <article className="fx-card fx-labor-sum">
          <div className="fx-segs" role="tablist" aria-label="Span">
            {(["Week", "Month", "Season"] as const).map((item) => <button key={item} type="button" role="tab" aria-selected={mode === item} onClick={() => setMode(item)}>{item}</button>)}
          </div>
          <div className="fx-sum-step">
            <button type="button" aria-label="Previous" onClick={() => shift(-1)}>‹</button>
            <b>{label}</b>
            <button type="button" aria-label="Next" onClick={() => shift(1)}>›</button>
          </div>
          <p className="fx-live"><b>{num1(hours)}</b> h <span>{rows.length} {rows.length === 1 ? "entry" : "entries"} · {people.size} {people.size === 1 ? "person" : "people"}</span></p>
          <div className="fx-sum-meter">
            {spanHours > 0 ? (
              <div className="fx-barline fx-catbar">{totals.filter((item) => item.hours > 0).map((item) => <i key={item.category} style={{ width: `${spanHours ? (item.hours / spanHours) * 100 : 0}%`, background: LABOR_CATEGORY_COLOR[item.category] }} />)}</div>
            ) : <div className="fx-catbar-slot" />}
            <div className="fx-cat-legend">
              {spanHours > 0 ? totals.map((item) => {
                const meta = LABOR_CATEGORY_META.find((row) => row.id === item.category);
                const on = activeCat === item.category;
                return (
                  <button key={item.category} type="button" className={on ? "is-on" : ""} onClick={() => setCat(on ? "all" : item.category)}>
                    <i style={{ background: meta?.color ?? LABOR_CATEGORY_COLOR[item.category] }} /> {meta?.label ?? item.category} {num1(item.hours)}h
                  </button>
                );
              }) : null}
            </div>
          </div>
        </article>
        {spanHours > 0 ? (
          <div className="fx-proj-wrap">
            <div className="fx-proj-head"><span>By person</span></div>
            {[...byPerson.entries()].map(([name, total]) => (
              <p key={name} className="fx-line"><span>{name}</span><b>{num1(total)} h</b></p>
            ))}
          </div>
        ) : null}
        {spanHours > 0 ? (
          <>
            <div className="fx-log-head"><b>Recent</b><span>{rows.length} entries</span></div>
            {rows.map((entry) => {
              const category = laborCategory(entry, doc.projects);
              const place = laborWhereText(doc, entry);
              const where = entry.varietalId || entry.valveId || place === "Whole field"
                ? (entry.varietalId ? doc.varietals.find((item) => item.id === entry.varietalId)?.name ?? doc.name : doc.name)
                : place;
              const valve = category === "irrigation" && entry.valveId ? doc.valves.find((item) => item.id === entry.valveId)?.name : "";
              const proj = (doc.projects ?? []).find((item) => item.id === entry.projectId) ?? (entry.projectName ? (doc.projects ?? []).find((item) => item.name === entry.projectName && !item.deletedAt) : undefined);
              const projName = entry.projectName || proj?.name || "";
              const done = proj?.status === "done";
              return (
                <button key={entry.id} type="button" className="fx-log-row" onClick={() => { setEntryId(entry.id); setProjectId(entry.projectId ?? ""); setSheet("edit"); }}>
                  <i style={{ background: LABOR_CATEGORY_COLOR[category] }} />
                  <span className="fx-log-date"><b>{formatDay(entry.date)}</b><small>{dayName(entry.date)}</small></span>
                  <span className="fx-log-mid">
                    <b>{entry.task}{projName ? <em className={done ? "is-done" : ""}>{done ? `✓ ${projName} · Done` : `● ${projName}`}</em> : null}</b>
                    <small><i style={{ background: LABOR_CATEGORY_COLOR[category] }} /> {LABOR_CATEGORY_LABEL[category]} · {where}{valve ? <em className="fx-valve-chip">Valve {valve}</em> : null} · {entry.savedBy?.trim() || "Me"}</small>
                  </span>
                  <strong>{num1(entry.hours)} h</strong>
                </button>
              );
            })}
          </>
        ) : null}
      </div>
      {sheet === "log" || sheet === "edit" ? (
        <HoursForm doc={doc} today={props.today} editor={props.editor} signedIn={props.signedIn} personName={props.userName} entryId={sheet === "edit" ? entryId : undefined} varietalId={sheet === "log" && chipScope !== "field" ? chipScope : undefined} projectId={projectId || undefined} boxCells={props.boxCells} onBack={close} onSaved={close} onCommit={props.onCommit} />
      ) : null}
      {sheet === "project" ? <ProjectFormSheet doc={doc} projectId={projectId || undefined} editor={props.editor} signedIn={props.signedIn} onClose={close} onCommit={props.onCommit} /> : null}
      {sheet === "upload" ? <UploadLaborSheet doc={doc} editor={props.editor} signedIn={props.signedIn} onClose={close} onCommit={props.onCommit} /> : null}
      {detailId ? (
        <ProjectDetailSheet
          doc={doc}
          projectId={detailId}
          onClose={() => setDetailId("")}
          onPost={() => { setProjectId(detailId); setEntryId(""); setSheet("log"); setDetailId(""); }}
          onFinish={() => {
            const project = (doc.projects ?? []).find((item) => item.id === detailId);
            if (project) {
              const result = commitProjectStatus(doc, project, "done", props.onCommit);
              if (result.ok) setFinish(project);
            }
            setDetailId("");
          }}
          onReactivate={() => {
            const project = (doc.projects ?? []).find((item) => item.id === detailId);
            if (project) commitProjectStatus(doc, project, "active", props.onCommit);
            setDetailId("");
          }}
          onActivate={() => {
            const project = (doc.projects ?? []).find((item) => item.id === detailId);
            if (project) commitProjectStatus(doc, project, "active", props.onCommit);
            setDetailId("");
          }}
        />
      ) : null}
      {finish ? <FinishToast projectId={finish.id} onUndo={undoFinish} onExpire={expireFinish} /> : null}
    </section>
  );
}

function DayGroups({ doc, rows, onOpen }: { doc: FieldDoc; rows: LaborEntry[]; onOpen: (id: string) => void }) {
  const groups = new Map<string, LaborEntry[]>();
  for (const entry of rows) {
    const list = groups.get(entry.date) ?? [];
    list.push(entry);
    groups.set(entry.date, list);
  }
  return (
    <>
      {[...groups.entries()].map(([date, list]) => (
        <div key={date}>
          <p className="fx-dayhead"><span>{dayName(date)} {formatDay(date)}</span><b>{num1(hoursTotal(list))} h</b></p>
          {list.map((entry) => {
            const place = laborWhereText(doc, entry);
            const where = place === "Whole field" ? "Field-wide" : place;
            const project = laborProjectName(entry, doc.projects);
            const mark = project && place !== project ? ` · ● ${project}` : "";
            const valveName = entry.valveId ? doc.valves.find((item) => item.id === entry.valveId)?.name : "";
            const valve = valveName && place !== valveName ? ` · ${valveName}` : "";
            return (
              <button key={entry.id} type="button" className="fx-row" onClick={() => onOpen(entry.id)}>
                <i style={{ color: CAT_COLOR[shownCat(entry, doc.projects)] }}>{shownCat(entry, doc.projects) === "irrigation" ? <Droplets size={18} /> : <Leaf size={18} />}</i>
                <span><b>{entry.task}</b><small>{catLabel(shownCat(entry, doc.projects))} · {where}{mark}{valve}</small></span>
                <em>{num1(entry.hours)} h</em>
              </button>
            );
          })}
        </div>
      ))}
    </>
  );
}

function dayName(iso: string) {
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][weekdayUTC(iso)] ?? "";
}

function MonthGrid({ anchor, rows, selected, onPick }: { anchor: string; rows: LaborEntry[]; selected: string; onPick: (day: string) => void }) {
  const span = monthSpan(anchor);
  const first = weekdayUTC(span.start);
  const lead = first === 0 ? 6 : first - 1;
  const cells: string[] = [];
  for (let i = 0; i < lead; i += 1) cells.push("");
  for (let day = 1; day <= span.dim; day += 1) cells.push(`${anchor.slice(0, 7)}-${String(day).padStart(2, "0")}`);
  const byDay = new Map<string, string[]>();
  for (const entry of rows) {
    const list = byDay.get(entry.date) ?? [];
    if (!list.includes(shownCat(entry))) list.push(shownCat(entry));
    byDay.set(entry.date, list);
  }
  return (
    <div className="fx-cal">
      {WEEK.map((label) => <span key={label}>{label}</span>)}
      {cells.map((iso, index) => iso ? (
        <button key={iso} type="button" className={iso === selected ? "is-on" : ""} onClick={() => onPick(iso)}>
          {Number(iso.slice(8))}
          <i>{(byDay.get(iso) ?? []).slice(0, 3).map((category) => <b key={category} style={{ background: CAT_COLOR[category] }} />)}</i>
        </button>
      ) : <span key={`e-${index}`} />)}
    </div>
  );
}

function SeasonBreak({ doc, rows }: { doc: FieldDoc; rows: LaborEntry[] }) {
  const field = hoursTotal(rows.filter((entry) => !entry.varietalId));
  const varietals = activeVarietals(doc).map((varietal) => ({ varietal, hours: hoursTotal(rows.filter((entry) => entry.varietalId === varietal.id)) }));
  return (
    <>
      <div className="fx-split"><h2>Season breakdown</h2><b>{num1(hoursTotal(rows))} h</b></div>
      <div className="fx-card">
        <p className="fx-line"><span>Field-wide</span><b>{num1(field)} h</b></p>
        {varietals.map((item) => <p key={item.varietal.id} className="fx-line"><span><i className="fx-tick" style={{ background: item.varietal.color }} /> {item.varietal.name}</span><b>{num1(item.hours)} h</b></p>)}
      </div>
    </>
  );
}

export { HoursForm } from "./labor-sheet";

function hourInZone(zone: string) {
  const text = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", hourCycle: "h23" }).format(new Date());
  return Number(text);
}

export function WeatherBook(props: BookProps & { onBack: () => void }) {
  const doc = props.doc;
  const [year, setYear] = useState(Number(props.today.slice(0, 4)));
  const [month, setMonth] = useState(Number(props.today.slice(5, 7)));
  const monthsRef = useRef<HTMLDivElement>(null);
  const thisYear = Number(props.today.slice(0, 4));
  useEffect(() => {
    void props.onEnsureYear(year);
  }, [year, props.doc?.id]);
  useEffect(() => {
    const root = monthsRef.current;
    if (!root) return;
    const align = () => {
      const chip = root.querySelector<HTMLButtonElement>("button[aria-pressed=true]");
      if (!chip) return;
      const rootBox = root.getBoundingClientRect();
      const chipBox = chip.getBoundingClientRect();
      if (chipBox.left < rootBox.left) root.scrollLeft -= rootBox.left - chipBox.left;
      else if (chipBox.right > rootBox.right) root.scrollLeft += chipBox.right - rootBox.right;
    };
    align();
    const frame = requestAnimationFrame(align);
    return () => cancelAnimationFrame(frame);
  }, [month, year]);
  const warn = useWarn();
  if (!doc) return null;
  const dim = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const hour = hourInZone(props.zone);
  const rows: {
    date: string;
    tmaxF: number | null;
    tminF: number | null;
    precipIn: number | null;
    sample: boolean;
    rainChancePct: number | null;
  }[] = [];
  for (let day = 1; day <= dim; day += 1) {
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (iso === props.today && hour < 18) continue;
    const stored = iso > props.today ? undefined : props.days.find((item) => item.date.slice(0, 10) === iso);
    rows.push({
      date: iso,
      tmaxF: stored?.tmaxF ?? null,
      tminF: stored?.tminF ?? null,
      precipIn: stored?.precipIn ?? null,
      sample: false,
      rainChancePct: stored?.rainChancePct ?? null,
    });
  }
  const rain = rows.reduce((sum, day) => sum + (day.precipIn ?? 0), 0);
  const wet = rows.filter((day) => (day.precipIn ?? 0) >= 0.01).length;
  const hot = rows.reduce((best, day) => (day.tmaxF != null && (best == null || day.tmaxF > best) ? day.tmaxF : best), null as number | null);
  const cold = rows.reduce((best, day) => (day.tminF != null && (best == null || day.tminF < best) ? day.tminF : best), null as number | null);
  const temp = (value: number | null) => value == null ? "–" : `${Math.round(fToTemp(value, props.settings.tempUnit))}°`;
  const marks = new Map<string, { top: { title: string; hazard: string; rule: string; severity?: number; sev?: number; key?: string; v?: number }; extra: number; past: boolean }>();
  for (const day of rows) {
    if (day.date >= props.today) {
      const list = warn.shown.filter((row) => row.eventDate === day.date);
      const top = bestFinding(list);
      if (!top) continue;
      const hazards = new Set(list.map((row) => row.hazard));
      marks.set(day.date, { top, extra: Math.max(0, hazards.size - 1), past: false });
    } else {
      const saved = warn.history[day.date];
      if (saved) marks.set(day.date, { top: saved, extra: 0, past: true });
    }
  }
  const marked = marks.size > 0;
  return (
    <Page title="Weather book" side={`${doc.name}${doc.weatherZip ? ` · ZIP ${doc.weatherZip}` : ""}`} onBack={props.onBack}>
      <div className="fx-year">
        <button type="button" aria-label="Previous year" disabled={year <= thisYear - 10} onClick={() => setYear((value) => value - 1)}><ChevronLeft size={18} /></button>
        <b>{year}</b>
        <button type="button" aria-label="Next year" disabled={year >= thisYear} onClick={() => setYear((value) => value + 1)}><ChevronRight size={18} /></button>
      </div>
      <div className="fx-months" ref={monthsRef}>
        {MONTHS.map((label, index) => <button key={label} type="button" aria-pressed={month === index + 1} onClick={() => setMonth(index + 1)}>{label}</button>)}
      </div>
      <div className="fx-stats is-four">
        <p><span>Hottest</span><b>{temp(hot)}</b></p>
        <p><span>Coldest</span><b>{temp(cold)}</b></p>
        <p><span>Rain</span><b>{rain.toFixed(2)}"</b></p>
        <p><span>Wet days</span><b>{wet}</b></p>
      </div>
      <div className="fx-split"><h2>{MONTHS[month - 1]} {year}</h2><span>{rows.some((day) => day.sample) ? "Sample · " : ""}50° – 100°</span></div>
      {marked ? <p className="fx-wlegend" aria-hidden="true"><i className="is-sev3" />Warning <i className="is-sev2" />Watch <i className="is-sev1" />Info</p> : null}
      <div className={marked ? "fx-card fx-wxbook-w" : "fx-card"}>
        {rows.map((day) => {
          const icon = (day.precipIn ?? 0) >= 0.05 ? <CloudRain size={16} /> : (day.rainChancePct ?? 0) >= 30 ? <Cloud size={16} /> : (day.rainChancePct ?? 0) >= 20 ? <CloudSun size={16} /> : <Sun size={16} />;
          const known = day.tminF != null && day.tmaxF != null;
          const lo = known ? day.tminF! : 0;
          const hi = known ? day.tmaxF! : 0;
          const left = known ? Math.max(0, Math.min(92, ((lo - 50) / 50) * 100)) : 0;
          const width = known ? Math.max(8, Math.min(100 - left, ((hi - lo) / 50) * 100)) : 0;
          const mark = marks.get(day.date);
          const sev = mark ? ("severity" in mark.top && mark.top.severity != null ? mark.top.severity : mark.top.sev ?? 1) : 0;
          const Icon = mark ? warnIcon(mark.top) : null;
          const isPast = day.date < props.today;
          const hasRecord = day.tminF != null || day.tmaxF != null || (day.precipIn != null && day.precipIn > 0);
          const future = day.date > props.today && !rows.some((other) => other.date > props.today && other.date < day.date);
          const recordedStart = isPast && !rows.some((other) => other.date < props.today && other.date < day.date);
          let was: string | null = null;
          if (mark?.past && day.sample === false) {
            const rule = mark.top.rule;
            const warned = typeof mark.top.v === "number" ? mark.top.v : undefined;
            if ((rule === "frost" || rule === "freeze") && warned != null) was = `Warned ${temp(warned)} · Recorded ${temp(day.tminF)}`;
            else if (rule === "heat" && warned != null) was = `Warned ${temp(warned)} · Recorded ${temp(day.tmaxF)}`;
            else if (rule === "wind" || rule === "rain" || rule === "nws") was = `Warned: ${mark.top.title}`;
          }
          if (isPast && !hasRecord) {
            return [
              recordedStart ? <p key={`${day.date}-rec`} className="fx-wxdiv" role="separator">Recorded</p> : null,
              <p key={day.date} className="fx-wxrow">No weather recorded</p>,
            ];
          }
          return [
            recordedStart ? <p key={`${day.date}-rec`} className="fx-wxdiv" role="separator">Recorded</p> : null,
            future ? <p key={`${day.date}-div`} className="fx-wxdiv" role="separator">Forecast</p> : null,
            <p key={day.date} className={mark ? `fx-wxrow is-w is-sev${sev}` : "fx-wxrow"}>
              <span>{formatDay(day.date, year)}</span>
              {icon}
              <b>{temp(day.tminF)}</b>
              <i><em style={{ left: `${left}%`, width: `${width}%` }} /></i>
              <b>{temp(day.tmaxF)}</b>
              <em className={(day.precipIn ?? 0) >= 0.01 ? "is-rain" : ""}>{(day.precipIn ?? 0) >= 0.01 ? `${day.precipIn!.toFixed(2)}"` : "–"}</em>
              {marked ? (mark && !mark.past && Icon ? (
                <button type="button" className="fx-wmark" aria-label={`${mark.top.title}${mark.extra ? `, plus ${mark.extra} more` : ""}. Open weather warnings`} onClick={() => warn.open(mark.top.key)}>
                  <Icon size={16} aria-hidden="true" />{mark.extra ? <small>+{mark.extra}</small> : null}
                </button>
              ) : mark && Icon ? (
                <span className="fx-wmark" title={mark.top.title}><Icon size={16} aria-hidden="true" /><span className="sr-only">{mark.top.title}</span></span>
              ) : <span />) : null}
              {was ? <small className="fx-wwas">{was}</small> : null}
            </p>,
          ];
        })}
        {rows.length === 0 ? <p className="fx-line"><span>No data</span></p> : null}
      </div>
    </Page>
  );
}

function cellsFrom(doc: FieldDoc, keys: string[]) {
  return keys.flatMap((key) => {
    const [rs, vs] = key.split(":");
    const r = Number(rs);
    const v = Number(vs);
    if (!r || !v) return [];
    const index = cellIndex(doc.vinesPerRow, r, v);
    return [{ r, v, before: "" , index }];
  });
}

export function NewValveScreen(props: BookProps & { onBack: () => void; onMade: (id: string) => void }) {
  const doc = props.doc;
  const [name, setName] = useState("");
  const [capped, setCapped] = useState(0);
  if (!doc) return null;
  const canWrite = canWriteBook(props.editor, props.signedIn);
  const save = () => {
    const id = uid();
    const cells = cellsFrom(doc, props.boxCells).map((cell) => ({ r: cell.r, v: cell.v, before: doc.valveIds[cell.index] ?? "" }));
    const result = props.onCommit({
      id: uid(),
      fieldId: doc.id,
      type: "valve.create",
      baseVersion: doc.version,
      valve: {
        id,
        name: name.trim(),
        color: CAT_COLORS[activeValves(doc).length % CAT_COLORS.length],
        notes: "",
        deletedAt: null,
        noRate: true,
        settings: [],
        ...(capped > 0 ? { cappedEmitters: capped } : {}),
      },
      cells,
    });
    if (result.ok) props.onMade(id);
  };
  return (
    <Page title="New valve" side={doc.name} onBack={props.onBack} footer={<Save label="Save" disabled={!canWrite || !name.trim()} onClick={save} />}>
      <MiniMap doc={doc} keys={props.boxCells} color={CAT_COLORS[2]} />
      <button type="button" className="fx-mapbtn" onClick={() => props.onEditArea("valve", "")}><Pencil size={16} /> Draw area on map</button>
      <label className="fx-line"><span>Name</span><input aria-label="Name" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} /></label>
      <Step label="Drippers capped" value={String(capped)} onLess={() => setCapped((value) => Math.max(0, value - 1))} onMore={() => setCapped((value) => Math.min(20, value + 1))} />
      <p className="fx-line"><span>Drippers</span><b className="vs-measure">Set emitters on each varietal</b></p>
    </Page>
  );
}

export function NewVarietalScreen(props: BookProps & { onBack: () => void; onMade: (id: string) => void }) {
  const doc = props.doc;
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(CAT_COLORS[4]);
  const [berry, setBerry] = useState<"red" | "white">("red");
  const [root, setRoot] = useState("");
  const [year, setYear] = useState("");
  const [ageOverride, setAgeOverride] = useState<AgeCls | null>(null);
  const [lo, setLo] = useState("23.0");
  const [hi, setHi] = useState("25.0");
  const seasonYear = seasonOf(props.today, doc?.lat);
  const ageShown = ageOverride ?? ageFromPlantedYear(plantedYear(year, seasonYear), seasonYear);
  const [from, setFrom] = useState(`${seasonYear}-09-15`);
  const [to, setTo] = useState(`${seasonYear}-10-15`);
  const [rowFrom, setRowFrom] = useState(() => {
    const open = doc ? firstOpenRun(doc) : null;
    return open ? String(open.from) : "1";
  });
  const [rowTo, setRowTo] = useState(() => {
    const open = doc ? firstOpenRun(doc) : null;
    return open ? String(open.to) : (doc ? String(doc.rows) : "1");
  });
  const [error, setError] = useState("");
  if (!doc) return null;
  const canWrite = canWriteBook(props.editor, props.signedIn);
  const openRows = firstOpenRun(doc);
  const save = () => {
    const label = name.trim();
    if (!label) return;
    const id = uid();
    const varietal = freshVarietal({ id, name: label, color, berry });
    varietal.rootstock = root.trim();
    const plantedNow = plantedYear(year, seasonYear);
    if (year.trim() && plantedNow == null) {
      setError(`Year planted is a year from 1900 to ${seasonYear}, or blank.`);
      return;
    }
    varietal.yearPlanted = plantedNow;
    varietal.targets = { ...varietal.targets, brixLo: Number(lo) || 23, brixHi: Number(hi) || 25 };
    varietal.harvestFrom = from.slice(5, 10);
    varietal.harvestTo = to.slice(5, 10);
    const planted = withAge(varietal, ageShown, seasonOf(props.today, doc.lat));
    const boxed = props.boxCells;
    let ranged: { r: number; v: number; before: string }[] | null = null;
    if (boxed.length === 0) {
      const start = Number(rowFrom);
      const end = Number(rowTo);
      const clash = rowRangeClash(doc, start, end);
      if (clash) {
        setError(clash);
        return;
      }
      ranged = cellsForRows(doc, start, end);
    } else {
      const rows = [...new Set(cellsFrom(doc, boxed).map((cell) => cell.r))];
      const clash = rowsClash(doc, rows);
      if (clash) {
        setError(clash);
        return;
      }
    }
    setError("");
    const cells = ranged ?? cellsFrom(doc, boxed).map((cell) => ({ r: cell.r, v: cell.v, before: doc.varietalIds[cell.index] ?? "" }));
    const result = props.onCommit({ id: uid(), fieldId: doc.id, type: "varietal.create", baseVersion: doc.version, varietal: planted, cells });
    if (result.ok) props.onMade(id);
    else setError(result.reason ?? "Not saved");
  };
  return (
    <Page title="New varietal" side={doc.name} onBack={props.onBack} footer={<Save label="Save" disabled={!canWrite || !name.trim() || (props.boxCells.length === 0 && !openRows)} onClick={save} />}>
      <MiniMap doc={doc} keys={props.boxCells} color={color} zig />
      <button type="button" className="fx-mapbtn" onClick={() => props.onEditArea("varietal", "")}><Pencil size={16} /> Draw area on map</button>
      {props.boxCells.length === 0 ? (
        <div className="fx-pair">
          {!openRows ? <p className="nf-cap">Every row already belongs to a varietal. Free a row before adding another.</p> : null}
          <label className="fx-line"><span>First row</span><input aria-label="First row" inputMode="numeric" value={rowFrom} onChange={(event) => setRowFrom(event.target.value)} /></label>
          <label className="fx-line"><span>Last row</span><input aria-label="Last row" inputMode="numeric" value={rowTo} onChange={(event) => setRowTo(event.target.value)} /></label>
        </div>
      ) : <p className="fx-line"><span>Rows</span><b>Using the vines you drew</b></p>}
      {error ? <p className="nf-cap">{error}</p> : null}
      <label className="fx-line"><span>Name</span><input aria-label="Name" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} /></label>
      <div className="fx-chips" role="group" aria-label="Colour"><span className="fx-k">Colour</span><div className="fx-swatches">{CAT_COLORS.slice(0, 6).map((swatch) => <button key={swatch} type="button" aria-label={swatch} aria-pressed={color === swatch} style={{ background: swatch }} onClick={() => setColor(swatch)} />)}</div></div>
      <div className="fx-chips" role="group" aria-label="Berry"><span className="fx-k">Berry</span><div>
        <button type="button" aria-pressed={berry === "red"} onClick={() => setBerry("red")}>Red</button>
        <button type="button" aria-pressed={berry === "white"} onClick={() => setBerry("white")}>White</button>
      </div></div>
      <label className="fx-line"><span>Rootstock</span><input aria-label="Rootstock" value={root} onChange={(event) => setRoot(event.target.value)} /></label>
      <p className="nf-label">Block age</p>
      <div className="fx-card nf-age">
        <label className="fx-line bb-year"><span>Year planted</span><input aria-label="Year planted" placeholder="Optional" inputMode="numeric" value={year} onChange={(event) => { setYear(event.target.value); setAgeOverride(null); }} /></label>
        <AgeSegments value={ageShown} onChange={setAgeOverride} />
      </div>
      <label className="fx-line"><span>Target Brix</span><input aria-label="Brix low" value={lo} onChange={(event) => setLo(event.target.value)} /><input aria-label="Brix high" value={hi} onChange={(event) => setHi(event.target.value)} /></label>
      <label className="fx-line"><span>Harvest window</span><input type="date" aria-label="Harvest start" value={from} onChange={(event) => setFrom(event.target.value)} /><input type="date" aria-label="Harvest end" value={to} onChange={(event) => setTo(event.target.value)} /></label>
    </Page>
  );
}
