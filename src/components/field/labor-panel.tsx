import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { shiftMonth } from "@/lib/field/agenda";
import { activeValves, activeVarietals } from "@/lib/field/doc";
import { categoryHours, hoursTotal, laborCategory, laborInSpan, laborProjectName, laborSpan, laborWhereText, type LaborSpan } from "@/lib/field/labor";
import { displayAcres, formatFixed } from "@/lib/field/math";
import { LABOR_CATEGORIES, LABOR_LABEL, type BookSettings, type FieldDoc, type LaborCategory } from "@/lib/field/types";
import { acresToArea, areaSuffix, displayValveName, formatDay } from "@/lib/field/units";
import { addDays } from "@/lib/field/water";
import { ZeroSafeBar } from "./bars";
import { Confirm, Sheet } from "./panels";

const BAR = ["var(--cat-1)", "var(--cat-2)", "var(--cat-3)", "var(--cat-4)", "var(--cat-5)", "var(--cat-6)", "var(--cat-7)", "var(--cat-8)"];

export function LaborBook({
  doc,
  settings,
  today,
  editor,
  onClose,
  onDelete,
}: {
  doc: FieldDoc;
  settings: BookSettings;
  today: string;
  editor: boolean;
  onClose: () => void;
  onDelete: (id: string) => void;
}) {
  const [mode, setMode] = useState<LaborSpan>("week");
  const [anchor, setAnchor] = useState(today);
  const [category, setCategory] = useState<"all" | LaborCategory>("all");
  const [target, setTarget] = useState("all");
  const [ask, setAsk] = useState<string | null>(null);
  const span = laborSpan(mode, anchor, settings.laborSeasonStart);
  const rows = useMemo(
    () => laborInSpan(doc.labor, span.start, span.end, category, target, doc.projects),
    [doc.labor, doc.projects, span.start, span.end, category, target],
  );
  const shown = displayAcres(doc);
  const acres = acresToArea(shown.acres, settings.areaUnit);
  const unit = areaSuffix(settings.areaUnit);
  const total = hoursTotal(rows);
  const per = shown.acres > 0 ? total / shown.acres : null;
  const parts = categoryHours(rows, doc.projects);
  const max = parts.reduce((sum, part) => sum + part.hours, 0);
  const valves = activeValves(doc);
  const irrigation = doc.labor.filter((entry) => !entry.deletedAt && entry.date >= span.start && entry.date <= span.end && laborCategory(entry, doc.projects) === "irrigation");
  const byValve = valves.map((valve) => ({
    id: valve.id,
    name: displayValveName(valve.name),
    hours: irrigation.filter((entry) => entry.valveId === valve.id).reduce((sum, entry) => sum + entry.hours, 0),
  })).filter((row) => row.hours > 0);
  const unassigned = irrigation.filter((entry) => !entry.valveId).reduce((sum, entry) => sum + entry.hours, 0);
  const shift = (delta: number) => {
    if (mode === "week") setAnchor(addDays(anchor, delta * 7));
    else if (mode === "month") setAnchor(shiftMonth(anchor, delta));
    else setAnchor(addDays(anchor, delta * 365));
  };
  return (
    <Sheet
      title="Labor hours"
      onClose={onClose}
      footer={<button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button>}
    >
      <div className="seg" role="tablist" aria-label="Labor range">
        {([["week", "Week"], ["month", "Month"], ["season", "Season"]] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={mode === id} className={mode === id ? "on" : ""} onClick={() => setMode(id)}>{label}</button>
        ))}
      </div>
      <div className="spread">
        <button type="button" className="icon-btn" aria-label="Previous" onClick={() => shift(-1)}><ChevronLeft size={24} strokeWidth={1.75} /></button>
        <strong className="t-section">{span.label}</strong>
        <button type="button" className="icon-btn" aria-label="Next" onClick={() => shift(1)}><ChevronRight size={24} strokeWidth={1.75} /></button>
      </div>
      <p className="t-stat">{formatFixed(total, 2)} h</p>
      <p className="t-caption">
        {per == null ? "No acreage yet" : `${formatFixed(per, 2)} h/${unit}`}
        {" · "}
        {formatFixed(acres, 2)} {unit}{shown.override ? " typed acres" : ""}
        . Pay, overtime, and cost are not tracked.
      </p>
      {max > 0 ? (
        <>
          <ZeroSafeBar
            parts={parts.map((part) => ({
              key: part.category,
              value: part.hours,
              className: "",
              style: { background: BAR[LABOR_CATEGORIES.indexOf(part.category)] },
            }))}
          />
          <p className="t-caption">{parts.map((part) => `${LABOR_LABEL[part.category]} ${formatFixed(part.hours, 2)} h`).join(" · ")}</p>
        </>
      ) : <p className="note">No hours in this range.</p>}
      <label className="stack">
        <span className="field-label">Category</span>
        <select className="field-input" value={category} onChange={(event) => setCategory(event.target.value as "all" | LaborCategory)}>
          <option value="all">All categories</option>
          {LABOR_CATEGORIES.map((item) => <option key={item} value={item}>{LABOR_LABEL[item]}</option>)}
        </select>
      </label>
      <label className="stack">
        <span className="field-label">Target</span>
        <select className="field-input" value={target} onChange={(event) => setTarget(event.target.value)}>
          <option value="all">Field and varietals</option>
          <option value="field">Field-wide</option>
          {activeVarietals(doc).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {mode === "month" ? <MonthHours anchor={anchor} rows={rows} today={today} /> : null}
      {byValve.length || unassigned > 0 ? (
        <>
          <h3 className="section">Irrigation hours</h3>
          <ul className="plain">
            {byValve.map((row) => (
              <li key={row.id} className="rowcard">
                <div className="kv"><span className="k">{row.name}</span><span className="v">{formatFixed(row.hours, 2)} h{shown.acres > 0 ? ` · ${formatFixed(row.hours / shown.acres, 2)} h/${unit}` : ""}</span></div>
              </li>
            ))}
            {unassigned > 0 ? <li className="rowcard"><div className="kv"><span className="k">No valve</span><span className="v">{formatFixed(unassigned, 2)} h</span></div></li> : null}
          </ul>
        </>
      ) : null}
      <div className="spread">
        <h3 className="section">Lines</h3>
      </div>
      {rows.length === 0 ? <div className="empty"><p>Nothing in this range.</p></div> : (
        <ul className="plain">
          {rows.slice().reverse().map((entry) => {
            const place = laborWhereText(doc, entry);
            const name = place === "Whole field" ? "Field" : place;
            const project = laborProjectName(entry, doc.projects);
            const mark = project && place !== project ? ` · ● ${project}` : "";
            const valve = entry.valveId ? valves.find((item) => item.id === entry.valveId)?.name : "";
            const valveBit = valve && place !== valve ? ` · ${valve}` : "";
            const linePer = shown.acres > 0 ? entry.hours / shown.acres : null;
            return (
              <li key={entry.id} className="rowcard">
                <div className="spread">
                  <strong>{formatDay(entry.date)} · {entry.task}</strong>
                  {editor ? <button type="button" className="btn btn-destructive" onClick={() => setAsk(entry.id)}><Trash2 size={18} aria-hidden="true" />Delete</button> : null}
                </div>
                <span className="t-caption">
                  {LABOR_LABEL[laborCategory(entry, doc.projects)]} · {name}{mark}{valveBit} · {entry.crew} people · {formatFixed(entry.hours, 2)} h
                  {linePer == null ? "" : ` · ${formatFixed(linePer, 2)} h/${unit}`}
                </span>
                {entry.workers ? <span className="t-caption">{entry.workers}</span> : null}
                {entry.note ? <span className="t-caption">{entry.note}</span> : null}
              </li>
            );
          })}
        </ul>
      )}
      {ask ? (
        <Confirm
          title="Delete these hours?"
          body="The line comes off the labor book."
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            const id = ask;
            setAsk(null);
            onDelete(id);
          }}
        />
      ) : null}
    </Sheet>
  );
}

function MonthHours({ anchor, rows, today }: { anchor: string; rows: { date: string; hours: number }[]; today: string }) {
  const year = Number(anchor.slice(0, 4));
  const month = Number(anchor.slice(5, 7));
  const pad = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells = Array.from({ length: pad }, () => "");
  for (let day = 1; day <= days; day += 1) cells.push(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.date, (totals.get(row.date) ?? 0) + row.hours);
  return (
    <div className="cal-grid" aria-label="Hours this month">
      {cells.map((date, index) => (
        <div key={date || `pad-${index}`} className={date === today ? "on" : ""} style={{ minHeight: 48, textAlign: "center" }}>
          {date ? <span>{Number(date.slice(8))}</span> : null}
          {date && totals.get(date) ? <span className="t-caption">{formatFixed(totals.get(date) ?? 0, 1)}</span> : null}
        </div>
      ))}
    </div>
  );
}
