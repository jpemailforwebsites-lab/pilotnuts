import { useEffect, useMemo, useState } from "react";
import { Cloud, Droplets, Flag, FlaskConical, Leaf, Snowflake, Sun } from "lucide-react";
import type { FieldDoc } from "@/lib/field/types";
import type { ResolvedDay } from "@/lib/field/weather";
import { dayWeatherForCalendar } from "@/lib/field/weather";
import { agendaBetween, shiftMonth, upNextList, upNextWeekCount, type AgendaItem } from "@/lib/field/agenda";
import { monthGrid } from "@/lib/field/home-cal";
import { countCells, displayAcres } from "@/lib/field/math";
import { addDays } from "@/lib/field/water";
import { PlanSomethingSheet, type CalendarPlan, type CheckKind, type PlanKind } from "./PlanSomethingSheet";

type Props = {
  doc: FieldDoc;
  today: string;
  days: readonly ResolvedDay[];
  onPlanAdded?: (plan: CalendarPlan) => void;
};

type View = "week" | "month";

const DOW = ["M", "T", "W", "T", "F", "S", "S"];

function weekdayShort(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }).toUpperCase();
}

function monthTitle(date: string): string {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

function weekFrom(anchor: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(anchor, index));
}

function deg(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "";
  return String(Math.round(n));
}

function skyOf(day: ResolvedDay | undefined): "sun" | "cloud" | "none" {
  if (!day || (day.tmaxF == null && day.tminF == null)) return "none";
  if ((day.precipIn ?? 0) > 0.01 || (day.rainChancePct ?? 0) >= 40) return "cloud";
  return "sun";
}

function iconKinds(items: AgendaItem[], plans: CalendarPlan[]): Array<"water" | "flag" | "spray" | "leaf"> {
  const icons: Array<"water" | "flag" | "spray" | "leaf"> = [];
  const push = (icon: "water" | "flag" | "spray" | "leaf") => {
    if (!icons.includes(icon) && icons.length < 3) icons.push(icon);
  };
  for (const item of items) {
    if (item.kind === "run" || item.kind === "plan" || item.kind === "gauge") push("water");
    else if (item.kind === "spray" || item.kind === "fert" || item.kind === "phi" || item.kind === "rei") push("spray");
    else if (item.kind === "pheno" || item.kind === "soil" || item.kind === "window" || item.kind === "ripeness" || item.kind === "harvest") push("leaf");
    else push("flag");
  }
  for (const plan of plans) {
    if (plan.kind === "spray") push("spray");
    else if (plan.kind === "labor") push("flag");
    else if (plan.check === "vigor") push("flag");
    else push("leaf");
  }
  return icons;
}

function Mark({ kind }: { kind: "water" | "flag" | "spray" | "leaf" }) {
  if (kind === "water") return <Droplets size={12} aria-hidden="true" />;
  if (kind === "spray") return <FlaskConical size={12} aria-hidden="true" />;
  if (kind === "leaf") return <Leaf size={12} aria-hidden="true" />;
  return <Flag size={12} aria-hidden="true" />;
}

const PLAN_KEY = (id: string) => `fv.home.plans.${id}`;

function loadPlans(id: string): CalendarPlan[] {
  try {
    const raw = localStorage.getItem(PLAN_KEY(id));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePlans(id: string, plans: CalendarPlan[]) {
  try {
    localStorage.setItem(PLAN_KEY(id), JSON.stringify(plans));
  } catch { /* ignore */ }
}

export function HomeCalendar({ doc, today, days, onPlanAdded }: Props) {
  const [view, setView] = useState<View>("week");
  const [selected, setSelected] = useState(today);
  const [planOpen, setPlanOpen] = useState(false);
  const [seed, setSeed] = useState<{ kind?: PlanKind; check?: CheckKind; date?: string } | undefined>();
  const [weekAnchor, setWeekAnchor] = useState(today);
  const [monthAnchor, setMonthAnchor] = useState(today);
  const [plans, setPlans] = useState<CalendarPlan[]>(() => loadPlans(doc.id));
  const [dismissed, setDismissed] = useState<string[]>([]);
  useEffect(() => {
    setPlans(loadPlans(doc.id));
  }, [doc.id]);

  const acres = displayAcres(doc);
  const tally = countCells(doc);
  const week = useMemo(() => weekFrom(weekAnchor), [weekAnchor]);
  const weekItems = useMemo(() => agendaBetween(doc, week[0]!, week[6]!), [doc, week]);
  const grid = useMemo(() => monthGrid(monthAnchor), [monthAnchor]);
  const monthItems = useMemo(
    () => (grid.length ? agendaBetween(doc, grid[0]!, grid[grid.length - 1]!) : []),
    [doc, grid],
  );
  const dayItems = useMemo(() => agendaBetween(doc, selected, selected), [doc, selected]);
  const weatherFor = (date: string) => days.find((day) => day.date === date);
  const faceFor = (date: string) => dayWeatherForCalendar(date, today, weatherFor(date));
  const plansOn = (date: string) => plans.filter((plan) => plan.date === date);

  const suggested = useMemo(() => {
    const bloom = (doc.phenology ?? [])
      .map((row) => row.kind === "bloom" ? row.date : "")
      .filter((date) => date >= today && date <= addDays(today, 7))
      .sort()[0];
    if (!bloom || dismissed.includes("sug-petiole")) return [];
    return [{ id: "sug-petiole", title: "Petiole test · Bloom", detail: "App-scheduled at Bloom", date: bloom }];
  }, [doc.phenology, today, dismissed]);

  const upNext = useMemo(() => upNextList(doc, plans, today), [doc, plans, today]);

  const weekCount = upNextWeekCount(doc, plans, week[0]!);
  const monthOf = monthAnchor.slice(0, 7);
  const selectedFace = faceFor(selected);
  const selectedWx = selectedFace.label === "No weather recorded" ? undefined : weatherFor(selected);
  const selectedPlans = plansOn(selected);
  const waterOrLabor = dayItems.some((item) => item.kind === "run" || item.kind === "plan" || item.kind === "labor");

  const openPlan = (next?: { kind?: PlanKind; check?: CheckKind; date?: string }) => {
    setSeed(next);
    setPlanOpen(true);
  };

  const addPlan = (plan: CalendarPlan) => {
    setPlans((current) => {
      const next = [...current, plan];
      savePlans(doc.id, next);
      return next;
    });
    onPlanAdded?.(plan);
    setPlanOpen(false);
  };

  const dayButton = (date: string, compact: boolean) => {
    const face = faceFor(date);
    const wx = date < today ? (face.label === "Recorded" ? weatherFor(date) : undefined) : weatherFor(date);
    const items = (compact ? monthItems : weekItems).filter((item) => item.date === date);
    const mine = plansOn(date);
    const icons = iconKinds(items, mine);
    const freeze = wx?.tminF != null && wx.tminF <= 32;
    const sky = skyOf(wx);
    const high = deg(wx?.tmaxF);
    const low = deg(wx?.tminF);
    return (
      <button
        key={date}
        type="button"
        className={`${compact ? "cal-mday" : "cal-day"} ${date === today ? "is-today" : ""} ${date === selected && view === "month" ? "is-selected" : ""} ${compact && !date.startsWith(monthOf) ? "is-out" : ""}`}
        onClick={() => {
          setSelected(date);
          setMonthAnchor(date);
          setView("month");
        }}
      >
        {compact ? (
          <>
            <b>{Number(date.slice(8))}</b>
            {freeze ? <Snowflake size={10} className="cal-freeze" aria-label="Freeze" /> : null}
            <small>{high && low ? `${high}° ${low}°` : high ? `${high}°` : ""}</small>
            <div className="cal-icons">{icons.map((icon) => <Mark key={icon} kind={icon} />)}</div>
          </>
        ) : (
          <>
            <span>{weekdayShort(date)}{freeze ? <Snowflake size={10} className="cal-freeze" aria-label="Freeze" /> : null}</span>
            <strong>{Number(date.slice(8))}</strong>
            <small>{high || low ? `${high || "—"}° ${low || "—"}°` : "—"}</small>
            <i className="cal-sky" aria-hidden="true">{sky === "sun" ? <Sun size={14} /> : sky === "cloud" ? <Cloud size={14} /> : null}</i>
            <div className="cal-icons">{icons.map((icon) => <Mark key={icon} kind={icon} />)}</div>
          </>
        )}
      </button>
    );
  };

  const heading = new Date(`${selected}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).toUpperCase();

  return (
    <div className="home-cal">
      <div className="cal-field-header">
        <div>
          <b>{doc.name}</b>
          <span>
            {" "}· {acres.acres.toFixed(2)} ac{acres.override ? "" : " est."} · {tally.vines.toLocaleString("en-US")} {tally.vines === 1 ? "vine" : "vines"} · {tally.spaces.toLocaleString("en-US")} spaces
          </span>
        </div>
        <button type="button" className="cal-plan-btn" onClick={() => openPlan({ date: selected })}>+ Plan</button>
        <button
          type="button"
          className="cal-toggle"
          onClick={() => setView(view === "week" ? "month" : "week")}
          aria-label={view === "week" ? "expand to month" : "back to week"}
        >
          {view === "week" ? "▼" : "▲"}
        </button>
      </div>

      {view === "week" ? (
        <>
          <div className="cal-week">
            {week.map((date) => dayButton(date, false))}
          </div>
          <p className="cal-hint">
            <button type="button" onClick={() => setWeekAnchor(addDays(weekAnchor, -7))} aria-label="Previous week">‹</button>
            <button type="button" onClick={() => setWeekAnchor(addDays(weekAnchor, 7))} aria-label="Next week">›</button>
            <span> page week · </span>
            <button type="button" onClick={() => setView("month")}>▼ expand to month</button>
          </p>
        </>
      ) : (
        <>
          <div className="cal-month-nav">
            <b>{monthTitle(monthAnchor)}</b>
            <span>
              <button type="button" onClick={() => setMonthAnchor(shiftMonth(monthAnchor, -1))} aria-label="Previous month">‹</button>
              <button type="button" onClick={() => setMonthAnchor(shiftMonth(monthAnchor, 1))} aria-label="Next month">›</button>
            </span>
          </div>
          <div className="cal-month-grid">
            {DOW.map((label, index) => <span key={`dow-${index}`} className="cal-dow">{label}</span>)}
            {grid.map((date) => dayButton(date, true))}
          </div>
          <div className="cal-day-detail">
            <p className="cal-day-kicker">{selected === today ? `TODAY · ${heading}` : heading}</p>
            {selectedFace.label === "No weather recorded" ? (
              <p className="cal-day-wx"><span>No weather recorded</span></p>
            ) : selectedWx && (selectedWx.tmaxF != null || selectedWx.tminF != null || selectedFace.label === "Forecast") ? (
              <p className="cal-day-wx">
                {skyOf(selectedWx) === "cloud" ? <Cloud size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
                <b>{skyOf(selectedWx) === "cloud" ? "Cloudy" : "Clear"}</b>
                <span>{doc.name} · {selectedFace.label === "Recorded" ? "recorded" : "forecast"}</span>
                <strong>{deg(selectedFace.temps.tmaxF) || "—"}° <small>{deg(selectedFace.temps.tminF) || "—"}°</small></strong>
              </p>
            ) : null}
            {dayItems.map((item) => (
              <div key={item.id} className="cal-event">
                <Mark kind={iconKinds([item], [])[0] ?? "flag"} />
                <b>{item.title}</b>
                <small>{[item.time, item.detail].filter(Boolean).join(" · ")}</small>
              </div>
            ))}
            {selectedPlans.map((plan) => (
              <div key={plan.id} className="cal-event is-planned">
                <Mark kind={plan.kind === "spray" ? "spray" : plan.kind === "labor" || plan.check === "vigor" ? "flag" : "leaf"} />
                <b>{plan.title}</b>
                <small>{[plan.time, plan.note || "Planned"].filter(Boolean).join(" · ")}</small>
              </div>
            ))}
            {!waterOrLabor ? <p className="cal-quiet">No water or labor logged</p> : null}
            <button type="button" className="cal-plan-btn is-wide" onClick={() => openPlan({ date: selected })}>
              + Plan something on {weekdayShort(selected).slice(0, 1) + weekdayShort(selected).slice(1).toLowerCase()} {Number(selected.slice(8))}
            </button>
          </div>
        </>
      )}

      <section className="cal-upnext">
        <div className="cal-upnext-head">
          <span>● UP NEXT</span>
          <span>{weekCount} planned this week</span>
        </div>
        {suggested.map((row) => (
          <div key={row.id} className="cal-suggested">
            <Leaf size={16} aria-hidden="true" />
            <b>{row.title}</b>
            <span className="cal-tag">SUGGESTED</span>
            <small>{row.detail}</small>
            <button type="button" onClick={() => setDismissed((current) => [...current, row.id])}>Dismiss</button>
            <button type="button" className="is-gold" onClick={() => openPlan({ kind: "check", check: "petiole", date: row.date })}>Accept</button>
          </div>
        ))}
        {upNext.map((item) => (
          <div key={item.id} className="cal-next">
            <b>{item.title}</b>
            <small>{item.date.slice(5)}{item.time ? ` · ${item.time}` : ""}</small>
          </div>
        ))}
      </section>

      <PlanSomethingSheet
        open={planOpen}
        onClose={() => setPlanOpen(false)}
        doc={doc}
        today={selected}
        seed={seed}
        onAdd={addPlan}
      />
    </div>
  );
}
