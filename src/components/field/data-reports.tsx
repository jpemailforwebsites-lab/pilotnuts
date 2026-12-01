import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Box,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock,
  Droplets,
  FileBarChart,
  Flag,
  FlaskConical,
  Gauge,
  Info,
  Sprout,
  Target,
  Upload,
  Waves,
} from "lucide-react";
import { seasonBounds } from "@/lib/field/export-sheet";
import { activeVarietals, fieldLabel } from "@/lib/field/doc";
import type { Nutrient } from "@/lib/field/budget";
import { jarDraft, listenEvidence, reportsFor } from "@/lib/field/plan-evidence";
import { nReport, nReportPrint } from "@/lib/field/n-report";
import { printReport } from "@/lib/field/report";
import { planShownUnit } from "@/lib/field/season-plan";
import { ELEMENT_NAME } from "@/lib/field/soil-status";
import { readStoredLedger } from "@/lib/stock/ledger";
import { readStoredBottles } from "@/lib/stock/merge";
import type { FieldDoc, LaborEntry, Op, ScoutLog } from "@/lib/field/types";
import { deleteFlagWalkOp, normalizeNutrientTags, restoreFlagWalkOp } from "@/lib/field/flag-walk";
import { formatDay } from "@/lib/field/units";
import {
  budgetBlocks,
  capReport,
  flagCards,
  filterFlagCards,
  flagCountLine,
  issueCards,
  laborReport,
  reportList,
  reportQuery,
  reportShare,
  reportCountLine,
  REPORT_TITLES,
  setupLines,
  sprayCards,
  stockRows,
  testItems,
  waterReport,
  type ReportId,
  type ReportQuery,
  type SprayMode,
} from "@/lib/field/data-reports";
import { NReportView } from "./n-report";
import { FlagTagChips, FlagTagPicker } from "./flag-nutrient-tags";
import { PageTitle } from "./page-title";
import { Sheet } from "./panels";
import { useBackLayer } from "./use-back";
import { VarietalChips } from "./varietal-chips";

const ICONS = {
  flags: Flag,
  nitrogen: Sprout,
  issues: CircleAlert,
  labor: Clock,
  spray: Droplets,
  budget: Target,
  caps: Gauge,
  water: Waves,
  stock: Box,
  tests: FlaskConical,
} as const;

const DATED = new Set<ReportId>(["flags", "issues", "labor", "spray"]);

function last30(today: string): { start: string; end: string } {
  const end = today.slice(0, 10);
  const date = new Date(`${end}T12:00:00`);
  if (Number.isNaN(date.getTime())) return { start: end, end };
  date.setDate(date.getDate() - 29);
  const start = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return { start, end };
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

async function shareCsv(name: string, body: string) {
  const file = new File([body], name, { type: "text/csv" });
  const nav = typeof navigator === "undefined" ? null : navigator;
  if (nav?.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: name });
      return;
    } catch {
      /* The grower dismissed the sheet, or this browser cannot share a file. */
    }
  }
  download(name, body, "text/csv");
}

function useBooks(doc: FieldDoc) {
  const [tick, setTick] = useState(0);
  useEffect(() => listenEvidence(() => setTick((n) => n + 1)), []);
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    window.addEventListener("fv-stock-ledger", bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener("fv-stock-ledger", bump);
      window.removeEventListener("storage", bump);
    };
  }, []);
  return useMemo(() => {
    const reports = reportsFor(doc.id, "field");
    const jars = [jarDraft(doc.id, "field"), ...activeVarietals(doc).map((item) => jarDraft(doc.id, item.id))].filter((item) => !!item);
    return { reports, jars, movements: readStoredLedger(), bottles: readStoredBottles(), tick };
  }, [doc, tick]);
}

export function SetupTiles(props: {
  doc: FieldDoc;
  onField: () => void;
  onValves: () => void;
  onReports: () => void;
  scopeId?: string;
  onSetup?: (id: string) => void;
}) {
  const lines = setupLines(props.doc);
  const scope = props.scopeId ?? "field";
  const varietal = scope === "field" ? null : activeVarietals(props.doc).find((item) => item.id === scope) ?? null;
  return (
    <>
      <div className="dt-setup is-three">
        <button type="button" className="dt-tile" onClick={props.onField}>
          <i className="dt-edge is-field" />
          <span className="dt-tile-name"><BookOpen size={15} /> Field</span>
          <small>{lines.field}</small>
        </button>
        {varietal ? (
          <button type="button" className="dt-tile" onClick={() => props.onSetup?.(varietal.id)}>
            <i className="dt-edge is-var" style={{ background: varietal.color || "#7d9a62" }} />
            <span className="dt-tile-name"><Info size={15} /><span>{varietal.name || "Varietal"}<br />setup</span></span>
          </button>
        ) : (
          <button type="button" className="dt-tile is-none" disabled>
            <i className="dt-edge is-var" />
            <span className="dt-tile-name"><Info size={15} /><span>Varietal<br />setup</span></span>
            <small>Select a varietal</small>
          </button>
        )}
        <button type="button" className={lines.valvesNone ? "dt-tile is-none" : "dt-tile"} onClick={props.onValves}>
          <i className="dt-edge is-valve" />
          <span className="dt-tile-name"><Droplets size={15} /> Valves</span>
          <small>{lines.valves}</small>
        </button>
      </div>
      <button type="button" className="dt-reports" onClick={props.onReports}>
        <i className="dt-edge is-gold" />
        <span className="dt-rep-ico" aria-hidden="true"><FileBarChart size={16} /></span>
        <span className="dt-rep-copy"><b>Reports</b><small>{lines.reports}</small></span>
        <ChevronRight size={18} />
      </button>
    </>
  );
}

export function ReportsDesk(props: {
  doc: FieldDoc;
  fields: FieldDoc[];
  labor: LaborEntry[];
  scopeId: string;
  season: number;
  seasons: number[];
  today: string;
  editor?: boolean;
  onCommit?: (op: Op) => unknown;
  onBack: () => void;
  onActive: (id: string) => void;
  onScope: (id: string) => void;
  onSeason: (year: number) => void;
  onSetupWater?: () => void;
  onOpenWater?: () => void;
  onShowOnMap?: (keys: string[], opts?: { flagTitle?: string; flagId?: string }) => void;
}) {
  const books = useBooks(props.doc);
  const [id, setId] = useState<ReportId | null>(null);
  const [share, setShare] = useState(false);
  const [file, setFile] = useState<"pdf" | "csv">("pdf");
  const [preset, setPreset] = useState<"season" | "30" | "custom">("season");
  const [custom, setCustom] = useState(() => seasonBounds(props.season, props.doc.lat));
  const [menu, setMenu] = useState<"field" | "varietal" | "date" | "tags" | null>(null);
  const [mode, setMode] = useState<SprayMode>("all");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  useBackLayer("page", id != null, () => { setId(null); setShare(false); setMenu(null); setTagFilter([]); });

  const datedView = id == null || DATED.has(id);
  const bounds = seasonBounds(props.season, props.doc.lat);
  const range = preset === "30" ? last30(props.today) : preset === "custom" ? custom : bounds;
  const query = useMemo(() => reportQuery({
    doc: props.doc,
    labor: props.labor,
    scopeId: props.scopeId,
    season: props.season,
    today: props.today,
    rangeMode: datedView && preset !== "season" ? "window" : "season",
    range,
    reports: books.reports,
    jars: books.jars,
    movements: books.movements,
    bottles: books.bottles,
  }), [props.doc, props.labor, props.scopeId, props.season, props.today, preset, datedView, range.start, range.end, books]);
  const rows = reportList(query);
  const current = id ? rows.find((row) => row.id === id) ?? null : null;
  const scopeName = props.scopeId === "field" ? "All varietals" : (activeVarietals(props.doc).find((item) => item.id === props.scopeId)?.name || "Varietal");
  const dateLabel = !datedView || preset === "season" ? `Season ${props.season}` : preset === "30" ? "Last 30 days" : "Custom";
  const countLine = id === "flags" && tagFilter.length > 0
    ? reportCountLine("flags", flagCountLine(filterFlagCards(flagCards(query), tagFilter)))
    : id && current ? reportCountLine(id, current.line) : "";

  function open(next: ReportId) {
    const row = rows.find((item) => item.id === next);
    if (row?.muted) return;
    setOpenKey(null);
    setMode("all");
    setMenu(null);
    setId(next);
  }

  function pickPreset(next: "season" | "30" | "custom") {
    setPreset(next);
    if (next === "custom") setCustom(range);
    setMenu(null);
  }

  function runShare() {
    if (!id) return;
    if (file === "pdf") {
      if (id === "nitrogen") printReport(nReportPrint(nReport({ doc: props.doc, scopeId: props.scopeId, season: props.season }), props.doc.name));
      else printReport(reportShare(id, query, mode).report);
      return;
    }
    const csv = reportShare(id, query, mode).csv;
    const name = `${REPORT_TITLES[id]}-${fieldLabel(props.doc)}-${props.season}.csv`.replace(/[^\w.-]+/g, "-");
    void shareCsv(name, csv);
  }

  return (
    <div className="fx-body rp-body">
      <button type="button" className="fx-back fs-back" onClick={() => { setMenu(null); if (id) { setId(null); setShare(false); setTagFilter([]); } else props.onBack(); }}>
        {id ? "‹ Reports" : "‹ Data"}
      </button>
      <div className="rp-head">
        <PageTitle>{id ? (current?.title ?? "Reports") : "Reports"}</PageTitle>
        {id ? (
          <button type="button" className="dt-export" aria-label="Share" onClick={() => { setFile("pdf"); setShare(true); }}>
            <Upload size={18} />
          </button>
        ) : null}
      </div>
      <VarietalChips doc={props.doc} mode="single" selected={props.scopeId} onSelect={props.onScope} whole="start" />
      <ScopeBar
        field={fieldLabel(props.doc)}
        scope={scopeName}
        date={dateLabel}
        menu={menu}
        fields={props.fields.filter((field) => !field.deletedAt)}
        docId={props.doc.id}
        varietals={activeVarietals(props.doc)}
        seasons={props.seasons}
        season={props.season}
        preset={preset}
        onMenu={setMenu}
        onField={(next) => { setMenu(null); props.onActive(next); }}
        onScope={(next) => { setMenu(null); props.onScope(next); }}
        onSeason={(next) => { setMenu(null); setPreset("season"); props.onSeason(next); }}
        onPreset={pickPreset}
        tags={id === "flags" ? tagFilter : undefined}
        onTags={id === "flags" ? setTagFilter : undefined}
      />
      {preset === "custom" && datedView ? (
        <div className="rp-dates">
          <label>From<input type="date" value={custom.start} onChange={(event) => setCustom((row) => ({ ...row, start: event.target.value || row.start }))} /></label>
          <label>To<input type="date" value={custom.end} onChange={(event) => setCustom((row) => ({ ...row, end: event.target.value || row.end }))} /></label>
        </div>
      ) : null}
      {countLine ? <p className="rp-count">{countLine}</p> : null}
      {!id ? (
        <div className="rp-list">
          {rows.map((row) => {
            const Icon = ICONS[row.id];
            if (row.muted) {
              return (
                <div key={row.id} className="rp-row is-muted">
                  <span className={`rp-ico is-${row.id}`}><Icon size={15} /></span>
                  <span><b>{row.title}</b><small>{row.line}</small></span>
                  <button type="button" className="rp-aside" onClick={props.onSetupWater}>{row.aside}</button>
                </div>
              );
            }
            return (
              <button key={row.id} type="button" className="rp-row" onClick={() => open(row.id)}>
                <span className={`rp-ico is-${row.id}`}><Icon size={15} /></span>
                <span><b>{row.title}</b><small>{row.line}</small></span>
                <ChevronRight size={16} />
              </button>
            );
          })}
        </div>
      ) : (
        <ReportBody
          id={id}
          query={query}
          mode={mode}
          onMode={setMode}
          openKey={openKey}
          onOpen={setOpenKey}
          editor={props.editor}
          onCommit={props.onCommit}
          onOpenWater={props.onOpenWater}
          onShowOnMap={props.onShowOnMap}
          tagFilter={tagFilter}
        />
      )}
      {share && id ? (
        <Sheet
          title={`Share ${ (current?.title ?? "report").toLowerCase() }`}
          gold
          onClose={() => setShare(false)}
          footer={<button type="button" className="rp-go" onClick={runShare}>{file === "pdf" ? "Share PDF" : "Share CSV"}</button>}
        >
          <div className="rp-files">
            <button type="button" className={file === "pdf" ? "is-on" : ""} onClick={() => setFile("pdf")}><FileBarChart size={16} /> PDF</button>
            <button type="button" className={file === "csv" ? "is-on" : ""} onClick={() => setFile("csv")}>CSV</button>
          </div>
          {DATED.has(id) ? (
            <>
              <p className="rp-kicker">Dates</p>
              <div className="rp-picks">
                <button type="button" aria-pressed={preset === "season"} onClick={() => pickPreset("season")}>Season</button>
                <button type="button" aria-pressed={preset === "30"} onClick={() => pickPreset("30")}>Last 30 days</button>
                <button type="button" aria-pressed={preset === "custom"} onClick={() => pickPreset("custom")}>Custom</button>
              </div>
              <div className="rp-dates">
                <label>From<b>{formatDay(range.start)}</b></label>
                <label>To<b>{formatDay(range.end)}</b></label>
              </div>
              {preset === "custom" ? (
                <div className="rp-dates">
                  <label>From<input type="date" value={custom.start} onChange={(event) => setCustom((row) => ({ ...row, start: event.target.value || row.start }))} /></label>
                  <label>To<input type="date" value={custom.end} onChange={(event) => setCustom((row) => ({ ...row, end: event.target.value || row.end }))} /></label>
                </div>
              ) : null}
            </>
          ) : null}
          <p className="rp-share-note">{fieldLabel(props.doc)} · {scopeName} · {current?.line}</p>
        </Sheet>
      ) : null}
    </div>
  );
}

function ScopeBar(props: {
  field: string;
  scope: string;
  date: string;
  menu: "field" | "varietal" | "date" | "tags" | null;
  fields: FieldDoc[];
  docId: string;
  varietals: { id: string; name: string; color: string }[];
  seasons: number[];
  season: number;
  preset: "season" | "30" | "custom";
  tags?: readonly string[];
  onTags?: (next: string[]) => void;
  onMenu: (menu: "field" | "varietal" | "date" | "tags" | null) => void;
  onField: (id: string) => void;
  onScope: (id: string) => void;
  onSeason: (year: number) => void;
  onPreset: (preset: "season" | "30" | "custom") => void;
}) {
  return (
    <div className="rp-scope">
      <button type="button" aria-expanded={props.menu === "field"} onClick={() => props.onMenu(props.menu === "field" ? null : "field")}>{props.field} <ChevronDown size={14} /></button>
      <button type="button" aria-expanded={props.menu === "varietal"} onClick={() => props.onMenu(props.menu === "varietal" ? null : "varietal")}>{props.scope} <ChevronDown size={14} /></button>
      <button type="button" className="is-date" aria-expanded={props.menu === "date"} onClick={() => props.onMenu(props.menu === "date" ? null : "date")}>{props.date} <ChevronDown size={14} /></button>
      {props.tags && props.onTags ? (
        <button type="button" className={props.tags.length > 0 ? "is-tagged" : undefined} aria-expanded={props.menu === "tags"} onClick={() => props.onMenu(props.menu === "tags" ? null : "tags")}>
          {props.tags.length > 0 ? <FlagTagChips tags={props.tags} /> : "All tags"} <ChevronDown size={14} />
        </button>
      ) : null}
      {props.menu === "field" ? (
        <div className="rp-menu" role="listbox">
          {props.fields.map((field) => (
            <button key={field.id} type="button" aria-selected={field.id === props.docId} onClick={() => props.onField(field.id)}>{fieldLabel(field)}</button>
          ))}
        </div>
      ) : null}
      {props.menu === "varietal" ? (
        <div className="rp-menu" role="listbox">
          <button type="button" onClick={() => props.onScope("field")}>All varietals</button>
          {props.varietals.map((item) => (
            <button key={item.id} type="button" onClick={() => props.onScope(item.id)}>{item.name || "Varietal"}</button>
          ))}
        </div>
      ) : null}
      {props.menu === "date" ? (
        <div className="rp-menu" role="listbox">
          {props.seasons.map((year) => (
            <button key={year} type="button" aria-selected={props.preset === "season" && year === props.season} onClick={() => props.onSeason(year)}>Season {year}</button>
          ))}
          <button type="button" aria-pressed={props.preset === "30"} onClick={() => props.onPreset("30")}>Last 30 days</button>
          <button type="button" aria-pressed={props.preset === "custom"} onClick={() => props.onPreset("custom")}>Custom</button>
        </div>
      ) : null}
      {props.menu === "tags" && props.tags && props.onTags ? (
        <div className="rp-menu rp-tag-menu" role="group" aria-label="Nutrient tags">
          <button type="button" aria-pressed={props.tags.length === 0} onClick={() => { props.onTags?.([]); props.onMenu(null); }}>All tags</button>
          <FlagTagPicker
            selected={props.tags}
            onToggle={(tag) => {
              const cur = props.tags ?? [];
              props.onTags?.(normalizeNutrientTags(cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag]) ?? []);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

function ReportBody(props: {
  id: ReportId;
  query: ReportQuery;
  mode: SprayMode;
  onMode: (mode: SprayMode) => void;
  openKey: string | null;
  onOpen: (key: string | null) => void;
  editor?: boolean;
  onCommit?: (op: Op) => unknown;
  onOpenWater?: () => void;
  onShowOnMap?: (keys: string[], opts?: { flagTitle?: string; flagId?: string }) => void;
  tagFilter?: readonly string[];
}) {
  const { id, query } = props;
  if (id === "nitrogen") {
    return (
      <NReportView
        bare
        doc={query.doc}
        scopeId={query.scopeId}
        season={query.season}
        editor={props.editor}
        onCommit={props.onCommit}
        onOpenWater={props.onOpenWater}
      />
    );
  }
  if (id === "flags") return <Flags query={query} openKey={props.openKey} onOpen={props.onOpen} onShowOnMap={props.onShowOnMap} editor={props.editor} onCommit={props.onCommit} tagFilter={props.tagFilter} />;
  if (id === "issues") return <Issues query={query} />;
  if (id === "labor") return <Labor query={query} openKey={props.openKey} onOpen={props.onOpen} />;
  if (id === "spray") return <SprayLog query={query} mode={props.mode} onMode={props.onMode} openKey={props.openKey} onOpen={props.onOpen} />;
  if (id === "budget") return <Budget query={query} />;
  if (id === "caps") return <Caps query={query} />;
  if (id === "water") return <Water query={query} />;
  if (id === "stock") return <Stock query={query} />;
  return <Tests query={query} />;
}

function empty(text: string) {
  return <p className="rp-empty">{text}</p>;
}

function isOpen(openKey: string | null, key: string, index: number, auto: boolean) {
  if (openKey == null) return auto && index === 0;
  return openKey === key;
}

function Flags(props: {
  query: ReportQuery;
  openKey: string | null;
  onOpen: (key: string | null) => void;
  onShowOnMap?: (keys: string[], opts?: { flagTitle?: string; flagId?: string }) => void;
  editor?: boolean;
  onCommit?: (op: Op) => unknown;
  tagFilter?: readonly string[];
}) {
  const all = flagCards(props.query);
  const cards = filterFlagCards(all, props.tagFilter ?? []);
  const live = cards.filter((card) => !card.archived);
  const archived = cards.filter((card) => card.archived);
  if (all.length === 0) return empty("No flag walks");
  if (live.length === 0 && archived.length === 0) return empty("No walks with these tags");
  const logOf = (id: string): ScoutLog | null => props.query.doc.scouts.find((item) => item.id === id) ?? null;
  const canWrite = Boolean(props.editor && props.onCommit);
  return (
    <div className="rp-stack">
      {live.map((card, index) => {
        const open = isOpen(props.openKey, card.id, index, true);
        return (
          <article key={card.id} className={open ? "rp-card is-open" : "rp-card"}>
            <button type="button" className="rp-card-top" aria-expanded={open} onClick={() => props.onOpen(open ? "" : card.id)}>
              <span className="rp-ico is-flags"><Flag size={14} /></span>
              <span><b>{card.name}</b><small>{card.when} · {card.scope}{card.tags ? <FlagTagChips tags={card.tags} /> : null}</small></span>
              <b className="rp-end">{card.count} vines</b>
              <ChevronDown size={16} className={open ? "is-up" : ""} />
            </button>
            {open ? (
              <div className="rp-card-body">
                {card.rows.map((row) => (
                  <p key={row.row} className="rp-line"><span>Row {row.row}</span><b>{row.vines}</b></p>
                ))}
                {card.note ? <p className="rp-note">{card.note}</p> : null}
                <p className="rp-card-foot">
                  <span />
                  {props.onShowOnMap && card.keys.length > 0 ? (
                    <button type="button" className="rp-map" onClick={() => props.onShowOnMap?.(card.keys, { flagTitle: card.name, flagId: card.id })}>Show on map</button>
                  ) : null}
                </p>
              </div>
            ) : null}
          </article>
        );
      })}
      {archived.length > 0 ? (
        <details className="rp-arch">
          <summary>Archived</summary>
          {archived.map((card) => {
            const open = props.openKey === card.id;
            const log = logOf(card.id);
            return (
              <article key={card.id} className={open ? "rp-card is-open" : "rp-card"}>
                <button type="button" className="rp-card-top" aria-expanded={open} onClick={() => props.onOpen(open ? "" : card.id)}>
                  <span className="rp-ico is-flags"><Flag size={14} /></span>
                  <span><b>{card.name}</b><small>{card.when} · {card.scope}{card.tags ? <FlagTagChips tags={card.tags} /> : null}</small></span>
                  <b className="rp-end">{card.count} vines</b>
                  <ChevronDown size={16} className={open ? "is-up" : ""} />
                </button>
                {open ? (
                  <div className="rp-card-body">
                    {card.rows.map((row) => (
                      <p key={row.row} className="rp-line"><span>Row {row.row}</span><b>{row.vines}</b></p>
                    ))}
                    {card.note ? <p className="rp-note">{card.note}</p> : null}
                    <p className="rp-card-foot">
                      {canWrite && log ? (
                        <span className="rp-arch-acts">
                          <button type="button" onClick={() => props.onCommit?.(restoreFlagWalkOp(props.query.doc.id, props.query.doc.version, log, crypto.randomUUID()))}>Restore</button>
                          <button type="button" onClick={() => props.onCommit?.(deleteFlagWalkOp(props.query.doc.id, props.query.doc.version, log.id, crypto.randomUUID()))}>Delete</button>
                        </span>
                      ) : <span />}
                      {props.onShowOnMap && card.keys.length > 0 ? (
                        <button type="button" className="rp-map" onClick={() => props.onShowOnMap?.(card.keys, { flagTitle: card.name, flagId: card.id })}>Show on map</button>
                      ) : null}
                    </p>
                  </div>
                ) : null}
              </article>
            );
          })}
        </details>
      ) : null}
    </div>
  );
}

function Issues(props: { query: ReportQuery }) {
  const cards = issueCards(props.query);
  if (cards.length === 0) return empty("None this season");
  return (
    <div className="rp-stack">
      {cards.map((card) => (
        <p key={card.id} className="rp-issue">
          <i style={{ background: card.color }} />
          <span>
            <b>{card.title}</b>
            <small>{[card.spot, card.category, card.open ? card.age : card.resolved ? `Resolved ${card.resolved}` : "Resolved"].filter(Boolean).join(" · ")}</small>
          </span>
          <em>{card.severity}</em>
        </p>
      ))}
    </div>
  );
}

function Labor(props: { query: ReportQuery; openKey: string | null; onOpen: (key: string | null) => void }) {
  const view = laborReport(props.query);
  if (!(view.hours > 0)) return empty("No labor logged");
  const max = Math.max(...view.groups.map((group) => group.hours), 1);
  return (
    <div className="rp-stack">
      <p className="rp-hero">
        <span>Season hours</span>
        <b>{view.text.replace(/ h$/, "")}<small> h · {view.people} {view.people === 1 ? "person" : "people"} · {view.days} {view.days === 1 ? "day" : "days"}</small></b>
      </p>
      <div className="rp-bar" aria-hidden="true">
        {view.groups.map((group) => <i key={group.category} style={{ flexGrow: group.hours, background: group.color }} />)}
      </div>
      <div className="rp-card">
        {view.groups.map((group) => (
          <p key={group.category} className="rp-cat">
            <i style={{ background: group.color }} />
            <span>{group.category}</span>
            <span className="rp-track"><i style={{ width: `${(group.hours / max) * 100}%`, background: group.color }} /></span>
            <b>{group.text}</b>
          </p>
        ))}
      </div>
      <p className="rp-kicker">By project</p>
      {view.projects.map((project, index) => {
        const open = isOpen(props.openKey, project.id, index, false);
        const sub = project.id === "none"
          ? `${project.entries.length} ${project.entries.length === 1 ? "entry" : "entries"}`
          : [project.when, project.people].filter(Boolean).join(" · ");
        return (
          <div key={project.id} className="rp-proj">
            <button type="button" className="rp-proj-top" aria-expanded={open} onClick={() => props.onOpen(open ? "" : project.id)}>
              <span><b>{project.name}</b><small>{sub}</small></span>
              <b>{project.text}</b>
              <ChevronRight size={16} className={open ? "is-up" : ""} />
            </button>
            {open ? project.entries.map((entry) => (
              <p key={entry.id} className="rp-line"><span>{[entry.when, entry.who, entry.task].filter(Boolean).join(" · ")}</span><b>{entry.text}</b></p>
            )) : null}
          </div>
        );
      })}
    </div>
  );
}

function SprayLog(props: {
  query: ReportQuery;
  mode: SprayMode;
  onMode: (mode: SprayMode) => void;
  openKey: string | null;
  onOpen: (key: string | null) => void;
}) {
  const cards = sprayCards(props.query, props.mode);
  const months: { month: string; cards: typeof cards }[] = [];
  for (const card of cards) {
    const last = months[months.length - 1];
    if (!last || last.month !== card.month) months.push({ month: card.month, cards: [card] });
    else last.cards.push(card);
  }
  return (
    <div className="rp-stack">
      <div className="rp-picks" role="group" aria-label="Spray log">
        {(["all", "spray", "send"] as const).map((item) => (
          <button key={item} type="button" aria-pressed={props.mode === item} onClick={() => props.onMode(item)}>
            {item === "all" ? "All" : item === "spray" ? "Sprays" : "Sends"}
          </button>
        ))}
      </div>
      {cards.length === 0 ? empty(props.mode === "spray" ? "No sprays" : props.mode === "send" ? "No sends" : "No sprays or sends") : null}
      {months.map((group) => (
        <div key={group.month}>
          <p className="rp-month">{group.month}</p>
          {group.cards.map((card) => {
            const open = props.openKey === card.id;
            const bits = [card.route, card.scope, card.stage].filter(Boolean).join(" · ");
            const sprayed = [card.when, card.time, card.who].filter(Boolean).join(" · ");
            const area = [card.scope, card.vines > 0 ? `${card.vines.toLocaleString("en-US")} vines` : "", card.acres ? `${card.acres} ac` : ""].filter(Boolean).join(" · ");
            return (
              <article key={card.id} className={open ? "rp-card is-open" : "rp-send"}>
                <button type="button" className="rp-send-top" aria-expanded={open} onClick={() => props.onOpen(open ? "" : card.id)}>
                  <b className="rp-when">{card.when}</b>
                  <span><b>{card.product}</b><small>{bits}</small></span>
                  <b className="rp-end">{card.rate}</b>
                  <ChevronDown size={16} className={open ? "is-up" : ""} />
                </button>
                {open ? (
                  <div className="rp-card-body">
                    <p className="rp-line"><span>Method</span><b>{[card.route, card.method].filter(Boolean).join(" · ") || "—"}</b></p>
                    <p className="rp-line"><span>Area</span><b>{area || "—"}</b></p>
                    {card.varietals ? <p className="rp-line"><span>Varietals</span><b>{card.varietals}</b></p> : null}
                    {card.stage ? <p className="rp-line"><span>Stage</span><b>{card.stage}</b></p> : null}
                    {card.nutrients ? nutrientBits(card.nutrients).map((bit) => (
                      <p key={bit.name} className="rp-line"><span>{bit.name}</span><b>{bit.amount}</b></p>
                    )) : null}
                    {card.weather ? <p className="rp-line"><span>Weather</span><b>{card.weather}</b></p> : null}
                    {sprayed ? <p className="rp-line"><span>Sprayed</span><b>{sprayed}</b></p> : null}
                    {card.rei ? <p className="rp-line"><span>REI</span><b>{card.rei}</b></p> : null}
                    {card.phi ? <p className="rp-line"><span>PHI</span><b>{card.phi}</b></p> : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Budget(props: { query: ReportQuery }) {
  const blocks = budgetBlocks(props.query);
  if (blocks.length === 0) return empty("No varietals");
  return (
    <div className="rp-stack">
      {blocks.map((block) => (
        <article key={block.id} className="rp-card">
          <p className="rp-block"><i style={{ background: block.color }} />{block.name}</p>
          <p className="rp-grid is-head"><span>Nutrient</span><span>Budget</span><span>Applied</span><span>Left</span></p>
          {block.rows.map((row) => {
            const nutrient = row.nutrient as Nutrient;
            const name = nutrient in ELEMENT_NAME ? ELEMENT_NAME[nutrient] : row.nutrient;
            const unit = planShownUnit(nutrient, 1);
            return (
              <p key={row.nutrient} className="rp-grid">
                <span>{name}</span>
                <span>{row.budget}<small>{unit}</small></span>
                <span>{row.applied}<small>{unit}</small></span>
                <span className={row.over ? "is-over" : ""}>{row.left}<small>{unit}</small></span>
              </p>
            );
          })}
        </article>
      ))}
    </div>
  );
}

function Caps(props: { query: ReportQuery }) {
  const view = capReport(props.query);
  return (
    <div className="rp-stack">
      {(["boron", "copper"] as const).map((key) => {
        const side = view[key];
        return (
          <article key={key} className="rp-card">
            <p className="rp-block">{key === "boron" ? "Boron" : "Copper"}</p>
            <p className="rp-cap">{side.headline}</p>
            {side.lines.map((line) => (
              <p key={`${line.when}:${line.product}`} className="rp-line"><span>{line.when} · {line.product}</span><b>{line.amount}</b></p>
            ))}
          </article>
        );
      })}
    </div>
  );
}

function Water(props: { query: ReportQuery }) {
  const view = waterReport(props.query);
  if (!view) return empty("Set up water");
  return (
    <div className="rp-stack">
      <div className="rp-pair">
        <p><span>This season</span><b>{view.gallonsText}</b><small>{view.inchesText}</small></p>
        <p><span>Last season</span><b>{view.lastGallonsText}</b><small>{view.lastInchesText}</small></p>
      </div>
      {view.phrase ? <p className="rp-sub">{view.phrase}</p> : null}
      {view.valves.map((valve) => (
        <p key={valve.id} className="rp-line"><span><i style={{ background: valve.color }} />{valve.name}</span><b>{valve.text}<small>{valve.inches}</small></b></p>
      ))}
      {view.nitrogen ? <p className="rp-line"><span>Irrigation N</span><b>{view.nitrogen}</b></p> : null}
      {view.runs.length === 0 ? empty("No runs this season") : (
        <>
          <p className="rp-kicker">Runs</p>
          {view.runs.map((run) => (
            <p key={run.id} className="rp-line"><span>{run.when} · {run.name}{run.hours ? ` · ${run.hours}` : ""}</span><b>{run.text}</b></p>
          ))}
        </>
      )}
    </div>
  );
}

function Stock(props: { query: ReportQuery }) {
  const rows = stockRows(props.query);
  if (rows.length === 0) return empty("Nothing used");
  return (
    <div className="rp-stack">
      {rows.map((row) => (
        <p key={row.id} className="rp-line rp-stock"><span><b>{row.name}</b><small>{row.when}</small></span><b>{row.used}{row.left ? <small>{row.left} left</small> : null}</b></p>
      ))}
    </div>
  );
}

function nutrientBits(text: string): { name: string; amount: string }[] {
  return text.split(" · ").filter(Boolean).map((bit) => {
    const match = /^(.*?) (\d[\d.,]*) (.+)$/.exec(bit);
    return match ? { name: match[1]!, amount: `${match[2]} ${match[3]}` } : { name: bit, amount: "" };
  });
}

function Tests(props: { query: ReportQuery }) {
  const items = testItems(props.query);
  if (items.length === 0) return empty("No tests yet");
  return (
    <div className="rp-stack">
      {items.map((item) => (
        <p key={item.id} className="rp-line"><span><b>{item.title}</b><small>{[item.kind, item.when, item.sub].filter(Boolean).join(" · ")}</small></span></p>
      ))}
    </div>
  );
}
