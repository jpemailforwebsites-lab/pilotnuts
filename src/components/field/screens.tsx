import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Clock, Download, Droplets, LayoutGrid, Leaf, TriangleAlert } from "lucide-react";
import {
  agendaBetween,
  agendaMarks,
  agendaOn,
  agendaToIcs,
  coveredByAlert,
  latestSample,
  shiftMonth,
  weekDates,
  sprayPhiEnd,
  sprayReiEnd,
  type AgendaItem,
  type Reminder,
} from "@/lib/field/agenda";
import { activeValves, propertyLabel } from "@/lib/field/doc";
import { displayAcres, formatFixed, formatPercent, percentLive, tallyField, vineCount } from "@/lib/field/math";
import { deliverReminders, latestMail, loadReminderPrefs, saveReminderPrefs } from "@/lib/field/notify";
import { brixOf } from "@/lib/field/season";
import type { BookSettings, FieldDoc, LaborEntry, Op, ScoutLog } from "@/lib/field/types";
import { acresToArea, areaSuffix, displayValveName, fieldZone, formatClock, formatDay, formatMonth, formatMonthDay, formatVolume, isDateOnly, isTimeHM, parseHours } from "@/lib/field/units";
import { runGallons, seasonStart, type WeatherDay } from "@/lib/field/water";
import { type GddReport } from "@/lib/field/weather";
import { driftWarning, phiHarvestWarning } from "@/lib/field/spray";
import { Sheet, Hint, Confirm, DateField, TimeField } from "./panels";
import { VIEW_ONLY } from "@/lib/field/write-gate";
import { ZeroSafeBar } from "./bars";

const WEEK = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export type QuickKind = "log" | "labor" | "ripeness" | "run";
export type AddKind = "menu" | "labor" | "run" | "spray" | "event" | "harvest";

export function HomePage({
  doc,
  settings,
  summary,
  today,
  editor,
  stages,
  gdd,
  weatherDays,
  waterDays,
  reminders,
  onField,
  onWeather,
  onWater,
  onSeason,
  onNew,
  onSwitch,
  onQuick,
  onNotice,
  onOpenField,
  onCreateField,
  fields,
  status,
  children,
}: {
  doc: FieldDoc | null;
  settings: BookSettings;
  summary: string;
  today: string;
  editor: boolean;
  stages?: { id: string; name: string; label: string; detail: string; stage?: string }[];
  gdd: GddReport | null;
  weatherDays: { date: string; precipIn: number | null }[];
  waterDays: WeatherDay[] | null;
  reminders: Reminder[];
  onField: () => void;
  onWeather: () => void;
  onWater: () => void;
  onSeason: () => void;
  onNew: () => void;
  onSwitch: () => void;
  onQuick: (kind: QuickKind) => void;
  onNotice: (line: string) => void;
  onOpenField?: (id: string) => void;
  onCreateField?: () => void;
  fields?: { id: string; name: string; acres: string; live: number; dead: number; baby: number; stunted?: number; vacant: number; attention: boolean }[];
  status?: ReactNode;
  children?: ReactNode;
}) {
  const shownAlerts = reminders.slice(0, 3);
  const extra = reminders.length - shownAlerts.length;
  const todayItems = doc ? agendaOn(doc, today).filter((item) => !coveredByAlert(item, reminders)) : [];
  const stage = stages?.[0];
  const sample = doc && stage ? latestSample(doc, stage.id === "field" ? "" : stage.id, today) : null;
  const stageOrder = ["dormant", "bud", "shoot", "bloom", "set", "veraison", "ripening", "harvest", "post", "leaf"];
  const stageAt = stage?.stage ? Math.max(0, stageOrder.indexOf(stage.stage)) : 0;
  const progress = stage ? ((stageAt + 1) / stageOrder.length) * 100 : 0;
  return (
    <section className="page hub" aria-label="Home">
      {doc ? (
        <>
          <header className="hub-top">
            <div className="hub-top-row">
              <button type="button" className="chip" onClick={onSwitch}>{doc.name}</button>
              {status}
            </div>
            <div>
              <p className="hub-date">{formatDay(today)}</p>
              <p className="hub-field">{propertyLabel(doc)}</p>
            </div>
          </header>
          <div className="hub-stack">
            {fields && fields.length >= 2 ? (
              <div className="home-fields">
                {fields.map((field) => {
                  return (
                    <button key={field.id} type="button" className="home-field" onClick={() => onOpenField?.(field.id)}>
                      {field.attention ? <i className="attn" aria-label="Needs attention" /> : null}
                      <strong>{field.name}</strong>
                      <span className="acres">{field.acres}</span>
                      <ZeroSafeBar
                        parts={[
                          { key: "live", value: field.live, className: "live" },
                          { key: "dead", value: field.dead, className: "dead" },
                          { key: "baby", value: field.baby, className: "baby" },
                          { key: "stunted", value: field.stunted ?? 0, className: "stunted" },
                          { key: "vacant", value: field.vacant, className: "vacant" },
                        ]}
                      />
                      <span className="counts">{field.live.toLocaleString("en-US")} live · {field.dead.toLocaleString("en-US")} dead</span>
                    </button>
                  );
                })}
                {editor ? (
                  <button type="button" className="home-field is-new" onClick={onCreateField ?? onNew}>+ New field</button>
                ) : null}
              </div>
            ) : null}
            {children}
            {shownAlerts.map((item) => (
              <button key={item.id} type="button" className="banner" onClick={onSeason}>
                <TriangleAlert size={22} aria-hidden="true" />
                <span>
                  <strong>{item.title}</strong>
                  <span className="t-caption">{item.detail.replace(/\.$/, "")}</span>
                </span>
                <ChevronRight className="chev" size={20} aria-hidden="true" />
              </button>
            ))}
            {extra > 0 ? (
              <button type="button" className="banner" onClick={onSeason}>
                <TriangleAlert size={22} aria-hidden="true" />
                <span><strong>{extra} more alerts</strong></span>
                <ChevronRight className="chev" size={20} aria-hidden="true" />
              </button>
            ) : null}
            <div className="hub-today">
              <p className="t-eyebrow">Today</p>
              {todayItems.length === 0 ? (
                <div className="empty"><h3>Nothing else today</h3><p>Alerts above are the only notes for this day.</p></div>
              ) : todayItems.map((item) => (
                <button key={item.id} type="button" className="card is-nav" onClick={onSeason}>
                  <Leaf size={22} aria-hidden="true" />
                  <span>
                    <strong>{item.title}</strong>
                    <span className="t-caption">{item.detail}</span>
                  </span>
                </button>
              ))}
            </div>
            <button type="button" className="btn btn-primary btn-lg hub-addlog" disabled={!editor} onClick={() => onQuick("log")}>
              Log
            </button>
            <button type="button" className="card is-nav is-featured hub-season" onClick={onSeason}>
              <Leaf size={22} aria-hidden="true" />
              <span>
                <strong className="t-section">Season</strong>
                <span className="t-caption">{stage ? `${stage.name} · ${stage.label}` : "No stage yet"}</span>
                <span className="strip" aria-hidden="true">{progress > 0 ? <i style={{ width: `${progress}%`, background: "var(--gold)" }} /> : null}</span>
                <span className="t-caption">{sample ? `Last sample ${brixOf(sample.brixTenths).toFixed(1)} Bx · ${formatDay(sample.date)}` : "No ripeness sample yet"}</span>
              </span>
            </button>
            <ReminderDelivery name={doc.name} reminders={reminders} onNotice={onNotice} />
          </div>
        </>
      ) : (
        <div className="empty">
          <h3>No field yet</h3>
          {editor ? <button type="button" className="btn btn-primary" onClick={onNew}>New field</button> : <p>View only until an editor adds a field.</p>}
        </div>
      )}
    </section>
  );
}

function weekdayLong(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
}

function ReminderDelivery({ name, reminders, onNotice }: { name: string; reminders: Reminder[]; onNotice: (line: string) => void }) {
  useEffect(() => {
    const line = deliverReminders(name, reminders);
    if (line) onNotice(line);
  }, [name, reminders, onNotice]);
  return null;
}

export function DataPage({
  doc,
  settings,
  today,
  editor,
  onInfo,
  onWater,
  onWeather,
  onSeason,
  onExportJson,
  onExportCsv,
  onImport,
  onHistory,
  onLabor,
  onDeleteLabor,
  onHours,
}: {
  doc: FieldDoc | null;
  settings: BookSettings;
  today: string;
  editor: boolean;
  onInfo: () => void;
  onWater: () => void;
  onWeather: () => void;
  onSeason: () => void;
  onExportJson: () => void;
  onExportCsv: () => void;
  onImport: () => void;
  onHistory: () => void;
  onLabor: (entry: LaborEntry) => void;
  onDeleteLabor: (id: string) => void;
  onHours: () => void;
}) {
  if (!doc) {
    return (
      <section className="page" aria-label="Data">
        <h2 className="page-title">Data</h2>
        <div className="empty">
          <h3>No field</h3>
          <p>Create a field to see data.</p>
        </div>
      </section>
    );
  }

  const tally = tallyField(doc);
  const shown = displayAcres(doc);
  const unit = areaSuffix(settings.areaUnit);
  const area = acresToArea(shown.acres, settings.areaUnit);
  const season = seasonStart(today, settings.waterSeasonStart);
  const gallons = doc.runs.reduce((sum, run) => {
    if (run.date < season || run.status !== "ran") return sum;
    const valve = doc.valves.find((item) => item.id === run.valveId);
    return valve ? sum + runGallons(doc, valve, run) : sum;
  }, 0);
  const perAcre = shown.acres > 0 ? gallons / shown.acres : null;
  const varietals = doc.varietals.filter((item) => !item.deletedAt);
  const nextWindow = varietals.find((item) => item.harvestFrom && item.harvestTo);
  const laborSeason = seasonStart(today, settings.laborSeasonStart);
  const laborHours = doc.labor
    .filter((entry) => !entry.deletedAt && entry.date >= laborSeason && entry.date <= today)
    .reduce((sum, entry) => sum + entry.hours, 0);
  const vines = vineCount(tally);
  const livePct = formatPercent(percentLive(tally.live, vines));

  return (
    <section className="page" aria-label="Data">
      <h2 className="page-title">Data</h2>
      <button type="button" className="card is-nav" onClick={onInfo}>
        <LayoutGrid size={22} aria-hidden="true" />
        <span>
          <strong className="t-section">Vine states</strong>
          <ZeroSafeBar
            parts={[
              { key: "live", value: tally.live, className: "live" },
              { key: "dead", value: tally.dead, className: "dead" },
              { key: "baby", value: tally.baby, className: "baby" },
              { key: "stunted", value: tally.stunted, className: "stunted" },
            ]}
          />
          <span className="t-caption">
            {tally.live} Live · {tally.dead} Dead · {tally.baby} Young · {tally.stunted} Weak · {livePct} live · {formatFixed(area, 2)} {unit}
          </span>
        </span>
      </button>
      <button type="button" className="card is-nav" onClick={onWater}>
        <Droplets size={22} aria-hidden="true" />
        <span>
          <strong className="t-section">Valves and water</strong>
          <span className="t-caption">
            {activeValves(doc).map((valve, index) => displayValveName(valve.name, index)).join(", ") || "No valves yet"}
            {" · "}
            {formatVolume(gallons, "gal")}
            {perAcre == null ? "" : ` · ${formatVolume(perAcre, "gal")}/${unit}`}
          </span>
        </span>
      </button>
      <button type="button" className="card is-nav" onClick={onSeason}>
        <Leaf size={22} aria-hidden="true" />
        <span>
          <strong className="t-section">Varietals</strong>
          <span className="t-caption">
            {varietals.length} varietal{varietals.length === 1 ? "" : "s"}
            {nextWindow ? ` · ${formatMonthDay(nextWindow.harvestFrom)} to ${formatMonthDay(nextWindow.harvestTo)}` : ""}
          </span>
        </span>
      </button>
      <button type="button" className="card is-nav" onClick={onHours}>
        <Clock size={22} aria-hidden="true" />
        <span>
          <strong className="t-section">Labor hours</strong>
          <span className="t-caption">
            {formatFixed(laborHours, 2)} h since {formatMonthDay(settings.laborSeasonStart)}
          </span>
        </span>
      </button>
    </section>
  );
}

export function CalendarPage({
  doc,
  settings,
  today,
  editor,
  onAdd,
}: {
  doc: FieldDoc;
  settings: BookSettings;
  today: string;
  editor: boolean;
  onAdd: (date: string) => void;
}) {
  const [mode, setMode] = useState<"month" | "week" | "day">("month");
  const [anchor, setAnchor] = useState(today);
  const [picked, setPicked] = useState(today);
  const [keyOn, setKeyOn] = useState(false);
  const year = Number(anchor.slice(0, 4));
  const month = Number(anchor.slice(5, 7));
  const cells = useMemo(() => monthCells(year, month), [year, month]);
  const week = useMemo(() => weekDates(anchor), [anchor]);
  const dated = cells.filter((date): date is string => Boolean(date));
  const rangeStart = mode === "week" ? week[0] : dated[0] ?? today;
  const rangeEnd = mode === "week" ? week[6] : dated.at(-1) ?? rangeStart;
  const marks = useMemo(() => {
    const map = new Map<string, ReturnType<typeof agendaMarks>>();
    const days = mode === "week" ? week : dated;
    for (const date of days) map.set(date, agendaMarks(agendaOn(doc, date)));
    return map;
  }, [doc, mode, week, dated]);
  const pickedItems = useMemo(() => agendaOn(doc, picked), [doc, picked]);
  const zone = fieldZone(doc, settings);
  const label = mode === "month" ? formatMonth(anchor) : mode === "week" ? `${formatDay(week[0])}–${formatDay(week[6])}` : formatDay(picked);
  const shift = (delta: number) => {
    const next = mode === "day" ? addIso(picked, delta) : mode === "week" ? addIso(anchor, delta * 7) : shiftMonth(anchor, delta);
    setAnchor(next);
    setPicked(next);
  };
  const choose = (date: string) => {
    setPicked(date);
    setAnchor(date);
  };
  const exportIcs = () => {
    const items = agendaBetween(doc, rangeStart, rangeEnd);
    const body = agendaToIcs(doc.name, zone, items, new Date().toISOString());
    downloadText(`${doc.name}-calendar.ics`, body, "text/calendar");
  };
  return (
    <section className="page is-calendar" aria-label="Calendar">
      <div className="cal-bar">
        <div className="seg" role="tablist" aria-label="Calendar view">
          <button type="button" aria-pressed={mode === "month"} className={mode === "month" ? "on" : ""} onClick={() => setMode("month")}>Month</button>
          <button type="button" aria-pressed={mode === "week"} className={mode === "week" ? "on" : ""} onClick={() => setMode("week")}>Week</button>
          <button type="button" aria-pressed={mode === "day"} className={mode === "day" ? "on" : ""} onClick={() => setMode("day")}>Day</button>
        </div>
        <button type="button" className="icon-btn" onClick={() => shift(-1)} aria-label="Previous"><ChevronLeft size={24} strokeWidth={1.75} aria-hidden="true" /></button>
        <button type="button" className="cal-label" onClick={() => choose(today)}>{label}</button>
        <button type="button" className="icon-btn" onClick={() => shift(1)} aria-label="Next"><ChevronRight size={24} strokeWidth={1.75} aria-hidden="true" /></button>
        <button type="button" className="chip" aria-pressed={keyOn} onClick={() => setKeyOn((value) => !value)}>Key</button>
      </div>
      {keyOn ? (
        <p className="legend">
          <i className="water" /> Water
          <i className="work" /> Work
          <i className="crop" /> Crop
          <button type="button" className="icon-btn" onClick={exportIcs} aria-label="Export calendar (ICS)"><Download size={24} strokeWidth={1.75} aria-hidden="true" /></button>
        </p>
      ) : null}
      {mode === "month" ? (
        <>
          <div className="cal-week">{WEEK.map((day) => <span key={day}>{day}</span>)}</div>
          <div className="cal-grid">
            {cells.map((date, index) => {
              const marksFor = date ? (marks.get(date) ?? []) : [];
              return (
                <button
                  key={date || `pad-${index}`}
                  type="button"
                  disabled={!date}
                  className={date === picked ? "on" : date === today ? "today" : ""}
                  onClick={() => date && (choose(date), setMode("day"))}
                >
                  {date ? Number(date.slice(8)) : ""}
                  {marksFor.length ? (
                    <span className="dots">
                      {marksFor.slice(0, 3).map((mark) => <i key={mark} className={mark} />)}
                      {marksFor.length > 1 ? <em>{marksFor.length}</em> : null}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </>
      ) : null}
      {mode === "week" ? (
        <div className="week-list">
          {week.map((date) => {
            const items = agendaOn(doc, date);
            return (
              <button key={date} type="button" className={date === picked ? "day-card on" : "day-card"} onClick={() => { choose(date); setMode("day"); }}>
                <strong>{formatDay(date)}</strong>
                {items.length === 0 ? <span className="t-caption">Nothing planned</span> : items.slice(0, 3).map((item) => (
                  <span key={item.id} className="t-caption">{item.title}</span>
                ))}
              </button>
            );
          })}
        </div>
      ) : null}
      {mode === "day" ? <DayList date={picked} items={pickedItems} editor={editor} onAdd={() => onAdd(picked)} /> : null}
    </section>
  );
}

function DayList({ date, items }: { date: string; items: AgendaItem[]; editor: boolean; onAdd: () => void }) {
  return (
    <div className="stack">
      <h3 className="page-title">{weekdayLong(date)}</h3>
      <p className="t-caption">{formatDay(date)}</p>
      {items.length === 0 ? <div className="empty"><p>Nothing planned this day.</p></div> : (
        <ul className="plain">
          {items.map((item) => (
            <li key={item.id} className="card is-nav">
              <span>
                <strong>{item.title}</strong>
                <span className="t-caption">{item.time ? `${formatClock(item.time)} · ` : ""}{item.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AddSheet({
  doc,
  date,
  kind,
  editor,
  cells = [],
  onClose,
  onOp,
  onLog,
  onRipeness,
}: {
  doc: FieldDoc;
  date: string;
  kind: AddKind;
  editor: boolean;
  cells?: { r: number; v: number }[];
  onClose: () => void;
  onOp: (op: Op) => { ok: boolean; reason?: string };
  onLog: () => void;
  onRipeness: () => void;
}) {
  const [mode, setMode] = useState<AddKind>(kind);
  const title = mode === "menu" ? "Add" : mode === "labor" ? "Labor" : mode === "run" ? "Water run" : mode === "spray" ? "Spray" : mode === "harvest" ? "Harvest" : "Event";
  const writing = mode !== "menu" && mode !== "harvest";
  return (
    <Sheet
      title={title}
      short={false}
      onClose={onClose}
      backOnly={mode === "menu"}
      readOnly={mode === "harvest"}
      footer={writing ? (
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={() => (kind === "menu" ? setMode("menu") : onClose())}>Back</button>
          <button type="submit" form="add-form" className="btn btn-primary btn-lg">Save</button>
        </>
      ) : undefined}
    >
      {mode === "menu" ? (
        <div className="quick-grid">
          <button type="button" className="btn secondary" disabled={!editor} onClick={onLog}>Log</button>
          <button type="button" className="btn secondary" disabled={!editor} onClick={() => setMode("labor")}>Labor</button>
          <button type="button" className="btn secondary" disabled={!editor} onClick={onRipeness}>Ripeness sample</button>
          <button type="button" className="btn secondary" disabled={!editor} onClick={() => setMode("run")}>Water run</button>
          <button type="button" className="btn secondary" disabled={!editor} onClick={() => setMode("spray")}>Spray</button>
          <button type="button" className="btn secondary" disabled={!editor} onClick={() => setMode("event")}>Event</button>
        </div>
      ) : null}
      {mode === "labor" ? <LaborForm doc={doc} date={date} editor={editor} onOp={onOp} onDone={onClose} /> : null}
      {mode === "run" ? <RunForm doc={doc} date={date} editor={editor} onOp={onOp} onDone={onClose} /> : null}
      {mode === "spray" ? <SprayForm doc={doc} date={date} editor={editor} cells={cells} onOp={onOp} onDone={onClose} /> : null}
      {mode === "event" ? <EventForm doc={doc} date={date} editor={editor} onOp={onOp} onDone={onClose} /> : null}
      {mode === "harvest" ? <p className="note">Harvest is entered on Plan.</p> : null}
    </Sheet>
  );
}

function HoursBlock({
  doc,
  settings,
  today,
  editor,
  onDelete,
}: {
  doc: FieldDoc;
  settings: BookSettings;
  today: string;
  editor: boolean;
  onDelete: (id: string) => void;
}) {
  const shown = displayAcres(doc);
  const unit = areaSuffix(settings.areaUnit);
  const season = seasonStart(today, settings.laborSeasonStart);
  const rows = doc.labor.filter((entry) => !entry.deletedAt && entry.date >= season && entry.date <= today);
  const total = rows.reduce((sum, entry) => sum + entry.hours, 0);
  const per = shown.acres > 0 ? total / shown.acres : null;
  const [ask, setAsk] = useState<string | null>(null);
  return (
    <div className="stack">
      <article className="rowcard">
        <strong>Since {formatMonthDay(settings.laborSeasonStart)}</strong>
        <div className="kv"><span className="k">Hours</span><span className="v">{formatFixed(total, 2)} h</span></div>
        <div className="kv"><span className="k">Per acre</span><span className="v">{per == null ? "–" : `${formatFixed(per, 2)} h/${unit}`}</span></div>
        <p className="t-caption">Pay, overtime, and cost are not tracked.</p>
      </article>
      {rows.length === 0 ? <div className="empty"><p>No hours logged this season.</p></div> : (
        <ul className="plain">
          {rows.slice().reverse().map((entry) => {
            const each = shown.acres > 0 ? entry.hours / shown.acres : null;
            const names = entry.workers.split(",").map((name) => name.trim()).filter(Boolean);
            return (
              <li key={entry.id} className="rowcard">
                <div className="spread">
                  <strong>{formatDay(entry.date)} · {entry.task}</strong>
                  {editor ? <button type="button" className="icon-btn" aria-label={`Remove ${entry.task}`} onClick={() => setAsk(entry.id)}>Remove</button> : null}
                </div>
                <span className="chip-row">{names.length ? names.map((name) => <span key={name} className="chip">{name}</span>) : <span className="chip">{entry.crew} people</span>}</span>
                <div className="kv"><span className="k">Hours</span><span className="v">{formatFixed(entry.hours, 2)} h</span></div>
                <div className="kv"><span className="k">Per acre</span><span className="v">{each == null ? "–" : `${formatFixed(each, 2)} h/${unit}`}</span></div>
              </li>
            );
          })}
        </ul>
      )}
      {ask ? (
        <Confirm
          title="Remove these hours?"
          body="You can undo this from the notice that follows."
          onCancel={() => setAsk(null)}
          onConfirm={() => { const id = ask; setAsk(null); onDelete(id); }}
        />
      ) : null}
    </div>
  );
}

function downloadText(name: string, body: string, mime = "text/csv") {
  const blob = new Blob([body], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function monthCells(year: number, month: number): string[] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const startPad = first.getUTCDay();
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: string[] = Array.from({ length: startPad }, () => "");
  for (let day = 1; day <= days; day += 1) {
    cells.push(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  }
  return cells;
}

function addIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

function LaborForm({
  doc,
  date,
  editor,
  onOp,
  onDone,
}: {
  doc: FieldDoc;
  date: string;
  editor: boolean;
  onOp: (op: Op) => { ok: boolean; reason?: string };
  onDone: () => void;
}) {
  const [day, setDay] = useState(date);
  const [task, setTask] = useState("");
  const [crew, setCrew] = useState("2");
  const [workers, setWorkers] = useState("");
  const [hours, setHours] = useState("4");
  const [category, setCategory] = useState<LaborEntry["category"]>("field");
  const [varietalId, setVarietalId] = useState("");
  const [valveId, setValveId] = useState(activeValves(doc)[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const save = () => {
    const parsed = parseHours(Number(hours));
    const size = Number(crew);
    if (!isDateOnly(day) || !task.trim() || !Number.isInteger(size) || size < 1 || parsed == null) {
      setError("Need a date, a task, a whole crew size, and hours above 0 through 24.");
      return;
    }
    const result = onOp({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "labor.upsert",
      baseVersion: doc.version,
      entry: {
        id: crypto.randomUUID(),
        date: day,
        task: task.trim(),
        crew: size,
        workers: workers.trim(),
        hours: parsed,
        category,
        varietalId,
        valveId: category === "irrigation" ? valveId : "",
        note: note.trim(),
      },
    });
    setError(result.ok ? "" : result.reason ?? "Not saved");
    if (result.ok) onDone();
  };
  if (!editor) return <p className="note">{VIEW_ONLY}</p>;
  const varietals = doc.varietals.filter((item) => !item.deletedAt);
  return (
    <form id="add-form" className="stack" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <label className="stack"><span className="field-label">Date</span><DateField value={day} onChange={setDay} /></label>
      <label className="stack">
        <span className="field-label">Category</span>
        <select className="field-input" value={category} onChange={(event) => setCategory(event.target.value as LaborEntry["category"])}>
          <option value="field">Field</option>
          <option value="canopy">Canopy</option>
          <option value="irrigation">Irrigation</option>
          <option value="fertilizer">Fertilizer</option>
          <option value="pest">Pest</option>
          <option value="plant">Plant</option>
          <option value="harvest">Harvest</option>
          <option value="misc">Misc</option>
        </select>
      </label>
      <label className="stack">
        <span className="field-label">Target</span>
        <select className="field-input" value={varietalId} onChange={(event) => setVarietalId(event.target.value)}>
          <option value="">Field-wide</option>
          {varietals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {category === "irrigation" ? (
        <label className="stack">
          <span className="field-label">Valve</span>
          <select className="field-input" value={valveId} onChange={(event) => setValveId(event.target.value)}>
            <option value="">No valve</option>
            {activeValves(doc).map((valve, index) => <option key={valve.id} value={valve.id}>{displayValveName(valve.name, index)}</option>)}
          </select>
        </label>
      ) : null}
      <label className="stack"><span className="field-label">Task</span><input className="field-input" maxLength={80} value={task} onChange={(event) => setTask(event.target.value)} /></label>
      <label className="stack"><span className="field-label">Crew size</span><input className="field-input" inputMode="numeric" value={crew} onChange={(event) => setCrew(event.target.value)} /></label>
      <label className="stack"><span className="field-label">Worker names</span><input className="field-input" maxLength={200} value={workers} onChange={(event) => setWorkers(event.target.value)} /></label>
      <label className="stack"><span className="field-label">Hours</span><input className="field-input" inputMode="decimal" value={hours} onChange={(event) => setHours(event.target.value)} /></label>
      <label className="stack"><span className="field-label">Note</span><input className="field-input" maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} /></label>
      {error ? <p className="note warn">{error}</p> : null}
    </form>
  );
}

function RunForm({
  doc,
  date,
  editor,
  onOp,
  onDone,
}: {
  doc: FieldDoc;
  date: string;
  editor: boolean;
  onOp: (op: Op) => { ok: boolean; reason?: string };
  onDone: () => void;
}) {
  const valves = activeValves(doc);
  const [day, setDay] = useState(date);
  const [valveId, setValveId] = useState(valves[0]?.id ?? "");
  const [time, setTime] = useState("05:30");
  const [minutes, setMinutes] = useState("90");
  const [status, setStatus] = useState<"ran" | "skipped">("ran");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const save = () => {
    const result = onOp({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "run.upsert",
      baseVersion: doc.version,
      run: { id: crypto.randomUUID(), valveId, date: day, time, minutes: Number(minutes), status, note: note.trim() },
    });
    setError(result.ok ? "" : result.reason ?? "Not saved");
    if (result.ok) onDone();
  };
  if (!editor) return <p className="note">{VIEW_ONLY}</p>;
  if (valves.length === 0) return <p className="note">Group a valve on the map before logging a run.</p>;
  return (
    <form id="add-form" className="stack" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <label className="stack">
        <span>Valve</span>
        <select className="field-input" value={valveId} onChange={(event) => setValveId(event.target.value)}>
          {valves.map((valve, index) => <option key={valve.id} value={valve.id}>{displayValveName(valve.name, index)}</option>)}
        </select>
      </label>
      <label className="stack"><span>Date</span><DateField value={day} onChange={setDay} /></label>
      <label className="stack"><span>Time</span><TimeField value={time} onChange={setTime} /></label>
      <label className="stack"><span>Minutes</span><input className="field-input" inputMode="numeric" value={minutes} onChange={(event) => setMinutes(event.target.value)} /></label>
      <div className="segment">
        <button type="button" className={status === "ran" ? "on" : ""} onClick={() => setStatus("ran")}>Ran</button>
        <button type="button" className={status === "skipped" ? "on" : ""} onClick={() => setStatus("skipped")}>Skipped</button>
      </div>
      <label className="stack"><span>Note</span><input className="field-input" maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} /></label>
      {error ? <p className="note warn">{error}</p> : null}
    </form>
  );
}

function SprayForm({
  doc,
  date,
  editor,
  cells,
  onOp,
  onDone,
}: {
  doc: FieldDoc;
  date: string;
  editor: boolean;
  cells: { r: number; v: number }[];
  onOp: (op: Op) => { ok: boolean; reason?: string };
  onDone: () => void;
}) {
  const [day, setDay] = useState(date);
  const [time, setTime] = useState("06:00");
  const [product, setProduct] = useState("");
  const [target, setTarget] = useState("");
  const [phi, setPhi] = useState("7");
  const [rei, setRei] = useState("24");
  const [epa, setEpa] = useState("");
  const [rate, setRate] = useState("");
  const [volume, setVolume] = useState("");
  const [wind, setWind] = useState("");
  const [temp, setTemp] = useState("");
  const [applicator, setApplicator] = useState("");
  const [varietalId, setVarietalId] = useState("");
  const [nearby24d, setNearby24d] = useState(false);
  const [error, setError] = useState("");
  const draft = {
    id: "draft",
    date: day,
    time,
    product,
    target,
    phiDays: Number(phi) || 0,
    reiHours: Number(rei) || 0,
    varietalId,
    note: "",
    epa,
    rate,
    volumeGal: volume.trim() === "" ? null : Number(volume),
    windMph: wind.trim() === "" ? null : Number(wind),
    tempF: temp.trim() === "" ? null : Number(temp),
    applicator,
    nearby24d,
    cells,
  };
  const save = () => {
    const result = onOp({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "spray.upsert",
      baseVersion: doc.version,
      spray: { ...draft, id: crypto.randomUUID(), product: product.trim(), target: target.trim(), applicator: applicator.trim(), epa: epa.trim(), rate: rate.trim() },
    });
    setError(result.ok ? "" : result.reason ?? "Not saved");
    if (result.ok) onDone();
  };
  if (!editor) return <p className="note">{VIEW_ONLY}</p>;
  const phiEnd = isDateOnly(day) && Number.isInteger(Number(phi)) ? sprayPhiEnd({ date: day, phiDays: Number(phi) }) : "";
  const reiEnd = isDateOnly(day) && isTimeHM(time) && Number.isInteger(Number(rei)) ? sprayReiEnd({ date: day, time, reiHours: Number(rei) }) : null;
  const drift = driftWarning(draft);
  const harvestWait = isDateOnly(day) ? phiHarvestWarning(doc, draft) : null;
  const varietals = doc.varietals.filter((item) => !item.deletedAt);
  return (
    <form id="add-form" className="stack" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <label className="stack"><span className="field-label">Date</span><DateField value={day} onChange={setDay} /></label>
      <label className="stack"><span className="field-label">Time</span><TimeField value={time} onChange={setTime} /></label>
      <label className="stack"><span className="field-label">Product</span><input className="field-input" maxLength={80} value={product} onChange={(event) => setProduct(event.target.value)} /></label>
      <label className="stack"><span className="field-label">EPA number</span><input className="field-input" maxLength={40} value={epa} onChange={(event) => setEpa(event.target.value)} /></label>
      <label className="stack"><span className="field-label">Target</span><input className="field-input" maxLength={80} value={target} onChange={(event) => setTarget(event.target.value)} /></label>
      <label className="stack">
        <span className="field-label">Block</span>
        <select className="field-input" value={varietalId} onChange={(event) => setVarietalId(event.target.value)}>
          <option value="">Whole field</option>
          {varietals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {cells.length ? <p className="t-caption">{cells.length} vines attached from the map.</p> : <p className="t-caption">Box vines on the map first if this spray is not the whole block.</p>}
      <label className="stack"><span className="field-label">Rate per acre</span><input className="field-input" maxLength={40} placeholder="2 lb/ac" value={rate} onChange={(event) => setRate(event.target.value)} /></label>
      <label className="stack"><span className="field-label">Volume (gal)</span><input className="field-input" inputMode="decimal" value={volume} onChange={(event) => setVolume(event.target.value)} /></label>
      <label className="stack"><span className="field-label">Wind (mph)</span><input className="field-input" inputMode="decimal" value={wind} onChange={(event) => setWind(event.target.value)} /></label>
      <label className="stack"><span className="field-label">Temperature (°F)</span><input className="field-input" inputMode="decimal" value={temp} onChange={(event) => setTemp(event.target.value)} /></label>
      <label className="stack"><span className="field-label">Applicator</span><input className="field-input" maxLength={80} value={applicator} onChange={(event) => setApplicator(event.target.value)} /></label>
      <label className="stack"><span className="field-label spread">Pre-harvest wait (days) <Hint label="What is the pre-harvest wait?" text="PHI is the pre-harvest interval: days after a spray before you can pick. The end date is calculated." /></span><input className="field-input" inputMode="numeric" value={phi} onChange={(event) => setPhi(event.target.value)} /></label>
      <label className="stack"><span className="field-label spread">Restricted entry (hours) <Hint label="What is restricted entry?" text="REI is the restricted-entry interval: hours after a spray before people can go back in the rows." /></span><input className="field-input" inputMode="numeric" value={rei} onChange={(event) => setRei(event.target.value)} /></label>
      {phiEnd ? <p className="t-caption">Pre-harvest wait ends {formatDay(phiEnd)}.</p> : null}
      {reiEnd ? <p className="t-caption">Restricted entry ends {formatDay(reiEnd.date)} · {formatClock(reiEnd.time)}.</p> : null}
      <button type="button" className={nearby24d ? "chip is-selected" : "chip"} aria-pressed={nearby24d} onClick={() => setNearby24d((value) => !value)}>Nearby 2,4-D</button>
      {drift ? <p className="banner banner-danger">{drift}</p> : null}
      {harvestWait ? <p className="banner">{harvestWait}</p> : null}
      {error ? <p className="note warn">{error}</p> : null}
    </form>
  );
}

function EventForm({
  doc,
  date,
  editor,
  onOp,
  onDone,
}: {
  doc: FieldDoc;
  date: string;
  editor: boolean;
  onOp: (op: Op) => { ok: boolean; reason?: string };
  onDone: () => void;
}) {
  const [day, setDay] = useState(date);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const save = () => {
    const log: ScoutLog = {
      id: crypto.randomUUID(),
      kind: "event",
      date: day,
      scope: "field",
      varietalId: "",
      valveId: "",
      cells: [],
      note,
      photos: [],
      pest: "",
      pestOther: "",
      severityMode: "",
      incidencePct: null,
      severityPct: null,
      scale: null,
      replant: "",
    };
    const result = onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "scout.upsert", baseVersion: doc.version, log });
    setError(result.ok ? "" : result.reason ?? "Not saved");
    if (result.ok) onDone();
  };
  if (!editor) return <p className="note">{VIEW_ONLY}</p>;
  return (
    <form id="add-form" className="stack" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <label className="stack"><span>Date</span><DateField value={day} onChange={setDay} /></label>
      <label className="stack"><span>Event</span><input className="field-input" maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} /></label>
      {error ? <p className="note warn">{error}</p> : null}
    </form>
  );
}
