import { useCallback, useEffect, useRef, useState } from "react";
import { Trash2, TriangleAlert } from "lucide-react";
import { activeValves } from "@/lib/field/doc";
import { formatFixed } from "@/lib/field/math";
import {
  MAP_COLORS,
  type BookSettings,
  type FieldDoc,
  type KcKey,
  type MaintEntry,
  type Op,
  type Schedule,
  type Valve,
  type WaterPrefs,
  type WaterRun,
} from "@/lib/field/types";
import { displayValveName, formatClock, formatDay, formatVolume, galToVolume, isDateOnly, todayInZone, timeInZone } from "@/lib/field/units";
import {
  addDays,
  appliedMinutes,
  demandGalPerVine,
  demandGalPerVineVarietal,
  galPerVineDay,
  hoursToMeet,
  KC_BANDS,
  nominalGph,
  plannedMinutes,
  rainPeak,
  runGallons,
  runGalPerVine,
  runsInRange,
  scheduleOn,
  seasonStart,
  planWaterBounds,
  runsForWaterSeason,
  settingsOn,
  rateOn,
  dripRateText,
  stageForMonth,
  sumGalPerVine,
  valveApplicationInHr,
  varietalGalPerVine,
  vinesOnValve,
  vinesOnVarietal,
  weekGalText,
  type WeatherDay,
} from "@/lib/field/water";
import { Confirm, DateField, Sheet, TimeField } from "./panels";
import { ValveMarker } from "./valve-marker";
import { FinishToast } from "@/components/home/FinishToast";
import { withNamedUndo } from "@/lib/field/quiet-toast";
import { acceptWaterSave, formAfterRunDeleted, formAfterRunSaved, keptRunDraft } from "@/lib/field/water-form";

const KC_ORDER: KcKey[] = ["dormant", "bud", "shoot", "bloom", "veraison", "ripening", "post"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type View = "home" | "record" | "valve" | "demand" | "crop";

export function WaterSheet({
  doc,
  editor,
  settings,
  focusValveId,
  days,
  weatherNote,
  onClose,
  onOp,
  embedded = false,
  startRecord = false,
  closeOnBack = false,
  signedIn,
  planSeason,
}: {
  doc: FieldDoc;
  editor: boolean;
  settings: BookSettings;
  focusValveId: string | null;
  days: WeatherDay[] | null;
  weatherNote: string;
  onClose: () => void;
  onOp: (op: Op) => { ok: boolean; reason?: string };
  embedded?: boolean;
  startRecord?: boolean;
  /** Back leaves this sheet instead of stepping to the water home. Used when Water was opened from a vine. */
  closeOnBack?: boolean;
  /** False on an unsigned phone, which can still type a run note. */
  signedIn?: boolean;
  /** Plan season being viewed. Omit on the field sheet, which keeps the calendar water season. */
  planSeason?: number;
}) {
  const [unitFlip, setUnitFlip] = useState(false);
  const shownSettings = unitFlip
    ? { ...settings, volumeUnit: "L" as const }
    : { ...settings, volumeUnit: "gal" as const };
  const today = todayInZone(settings.timezone);
  const valves = activeValves(doc);
  const [view, setView] = useState<View>(startRecord ? "record" : focusValveId ? "valve" : "home");
  const [valveId, setValveId] = useState(focusValveId || valves[0]?.id || "");
  const [error, setError] = useState("");
  const [hideRain, setHideRain] = useState(false);
  const saveRecord = useRef<(() => boolean) | null>(null);
  const canWrite = editor || signedIn === false;
  const liveStart = seasonStart(today, settings.waterSeasonStart);
  const bounds = typeof planSeason === "number" ? planWaterBounds(planSeason, today, settings.waterSeasonStart) : null;
  const season = bounds?.start ?? liveStart;
  const seasonEnd = bounds?.end ?? today;
  const weekStart = addDays(today, -6);

  const send = (op: Op) => {
    const result = onOp(op);
    setError(result.ok ? "" : result.reason ?? "Not saved");
    return result.ok;
  };

  function createValve(name: string): boolean {
    const clean = name.trim().slice(0, 40);
    if (!clean) {
      setError("Name the valve.");
      return false;
    }
    if (!(doc.rows > 0 && doc.vinesPerRow > 0)) {
      setError("Add vines on the map before creating a valve.");
      return false;
    }
    const id = crypto.randomUUID();
    const ok = send({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "valve.create",
      baseVersion: doc.version,
      valve: {
        id,
        name: clean,
        color: MAP_COLORS[activeValves(doc).length % MAP_COLORS.length] ?? MAP_COLORS[0],
        notes: "",
        deletedAt: null,
        noRate: true,
        settings: [],
      },
      cells: [{ r: 1, v: 1, before: doc.valveIds[0] ?? "" }],
    });
    if (ok) setValveId(id);
    return ok;
  }

  const peak = days ? rainPeak(days, today) : null;
  const showRain = doc.water.rainSkip && !hideRain && peak != null && peak.inches >= doc.water.rainIn;
  const valveIndex = Math.max(0, valves.findIndex((item) => item.id === valveId));
  const valveName = valves[valveIndex]?.name ?? "";
  const title = view === "record" ? "Record a run" : view === "valve" ? valveSheetTitle(valveName, valveIndex) : view === "demand" ? "Water demand" : view === "crop" ? "Crop and rain" : "Water";

  const body = (
    <>
      {error ? <p className="note warn">{error}</p> : null}
      {showRain && peak ? (
        <div className="banner" role="status">
          <TriangleAlert size={22} aria-hidden="true" />
          <span>
            <strong>{peak.kind === "forecast" ? "Forecast rain" : "Recorded rain"}</strong>
            <span className="t-caption">{formatDay(peak.date)} is {formatFixed(peak.inches, 2)} in, at or above {formatFixed(doc.water.rainIn, 2)} in. Consider skipping.</span>
          </span>
          <button type="button" className="btn btn-ghost" onClick={() => setHideRain(true)}>Hide</button>
        </div>
      ) : null}
      {view === "home" ? (
        <Home
          doc={doc}
          valves={valves}
          settings={shownSettings}
          season={season}
          through={seasonEnd}
          planSeason={planSeason}
          onRecord={() => { setError(""); setView("record"); }}
          onValve={(id) => { setValveId(id); setError(""); setView("valve"); }}
          onDemand={() => setView("demand")}
          onCrop={() => setView("crop")}
          onSwitchUnit={() => setUnitFlip((value) => !value)}
        />
      ) : null}
      {view === "record" ? (
        <Record
          doc={doc}
          canWrite={canWrite}
          settings={settings}
          valves={valves}
          valveId={valveId}
          today={today}
          onValve={setValveId}
          onCreateValve={createValve}
          onBindSave={(save) => { saveRecord.current = save; }}
          onSave={(run) => send({ id: crypto.randomUUID(), fieldId: doc.id, type: "run.upsert", baseVersion: doc.version, run })}
          onDelete={(runId) => send(withNamedUndo({ id: crypto.randomUUID(), fieldId: doc.id, type: "run.delete", baseVersion: doc.version, runId }))}
        />
      ) : null}
      {view === "valve" ? (
        <ValveView
          doc={doc}
          editor={editor}
          settings={settings}
          valveId={valveId}
          today={today}
          season={season}
          through={seasonEnd}
          planSeason={planSeason}
          weekStart={weekStart}
          onSave={(op) => send(op)}
        />
      ) : null}
      {view === "demand" ? (
        <Demand doc={doc} settings={settings} today={today} season={season} through={seasonEnd} planSeason={planSeason} weekStart={weekStart} days={days} weatherNote={weatherNote} />
      ) : null}
      {view === "crop" ? (
        <Crop
          doc={doc}
          editor={editor}
          onSave={(prefs) => send({ id: crypto.randomUUID(), fieldId: doc.id, type: "water.prefs", baseVersion: doc.version, prefs })}
        />
      ) : null}
    </>
  );
  if (embedded) {
    return (
      <section className="page" aria-label={title}>
        <h2 className="page-title">{title}</h2>
        {body}
      </section>
    );
  }
  return (
    <Sheet
      title={title}
      onClose={onClose}
      gold
      footer={
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={() => { setError(""); if (closeOnBack || view === "home") onClose(); else setView("home"); }}>Back</button>
          <button type="button" className="btn btn-primary btn-lg" onClick={() => {
            if (view === "record") {
              const ok = saveRecord.current?.() ?? false;
              if (!ok && !canWrite) onClose();
              return;
            }
            onClose();
          }}>Save</button>
        </>
      }
    >
      {body}
    </Sheet>
  );
}

function valveTitle(name: string, index: number): string {
  return displayValveName(name, index);
}

function valveSheetTitle(name: string, index: number): string {
  const shown = displayValveName(name, index);
  const short = /^Valve\s+(\d+)/.exec(shown);
  if (short) return `Valve ${short[1]}`;
  return shown || `Valve ${index + 1}`;
}

function whole(gal: number, settings: BookSettings): string {
  return formatVolume(gal, settings.volumeUnit);
}

function rateLabel(gph: number, settings: BookSettings): string {
  const suffix = settings.volumeUnit === "gal" ? "gal/hr" : "L/hr";
  const value = galToVolume(gph, settings.volumeUnit);
  if (!Number.isFinite(value)) return `– ${suffix}`;
  if (settings.volumeUnit === "gal" && value > 0 && value < 10) return `${value.toFixed(1)} ${suffix}`;
  return `${Math.round(value).toLocaleString("en-US")} ${suffix}`;
}

/** gal/vine rates stay one decimal. Other volume units keep the existing volume format. */
function vineRate(gal: number, settings: BookSettings): string {
  if (settings.volumeUnit !== "gal") return `${whole(gal, settings)}/vine`;
  return `${weekGalText(gal)} gal/vine`;
}

function Home({
  doc,
  valves,
  settings,
  season,
  through,
  planSeason,
  onRecord,
  onValve,
  onDemand,
  onCrop,
  onSwitchUnit,
}: {
  doc: FieldDoc;
  valves: Valve[];
  settings: BookSettings;
  season: string;
  through: string;
  planSeason?: number;
  onRecord: () => void;
  onValve: (id: string) => void;
  onDemand: () => void;
  onCrop: () => void;
  onSwitchUnit: () => void;
}) {
  return (
    <div className="stack">
      <button type="button" className="card is-nav" onClick={onRecord}>
        <span><strong>Water runs</strong><span className="t-caption">Record or review a run</span></span>
      </button>
      <button type="button" className="text-btn" onClick={onSwitchUnit}>Switch unit</button>
      <p className="t-caption">Season from {formatDay(season)} through {formatDay(through)}. Dead vines count.</p>
      {valves.length === 0 ? <p className="note">Group vines into a valve before recording water.</p> : null}
      <ul className="plain">
        {valves.map((valve, index) => {
          const seasonRuns = typeof planSeason === "number"
            ? runsForWaterSeason(doc.runs, planSeason, season, through, valve.id)
            : runsInRange(doc.runs, season, through, valve.id);
          const seasonGal = sumGalPerVine(doc, valve.id, seasonRuns);
          return (
            <li key={valve.id}>
              <button type="button" className="valve-row" onClick={() => onValve(valve.id)}>
                <ValveMarker n={index + 1} />
                <span>
                  <strong>{valveTitle(valve.name, valves.indexOf(valve))}</strong>
                  <span className="t-caption">{vineRate(seasonGal, settings)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="row-actions">
        <button type="button" className="text-btn" onClick={onDemand}>Demand vs applied</button>
        <button type="button" className="text-btn" onClick={onCrop}>Crop and rain</button>
      </div>
    </div>
  );
}

function Record({
  doc,
  canWrite,
  settings,
  valves,
  valveId,
  today,
  onValve,
  onCreateValve,
  onBindSave,
  onSave,
  onDelete,
}: {
  doc: FieldDoc;
  canWrite: boolean;
  settings: BookSettings;
  valves: Valve[];
  valveId: string;
  today: string;
  onValve: (id: string) => void;
  onCreateValve: (name: string) => boolean;
  onBindSave: (save: () => boolean) => void;
  onSave: (run: WaterRun) => boolean;
  onDelete: (runId: string) => boolean;
}) {
  const [editId, setEditId] = useState<string | null>(null);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState(() => timeInZone(settings.timezone));
  const [minutes, setMinutes] = useState("60");
  const [status, setStatus] = useState<"ran" | "skipped">("ran");
  const [note, setNote] = useState("");
  const [dirty, setDirty] = useState(true);
  const [valveName, setValveName] = useState("Valve 1");
  const [formError, setFormError] = useState("");
  const [ask, setAsk] = useState<string | null>(null);
  const [undoRun, setUndoRun] = useState<WaterRun | null>(null);
  const minutesRef = useRef<HTMLInputElement>(null);
  const clearUndo = useCallback(() => setUndoRun(null), []);
  const todayRuns = doc.runs.filter((run) => run.date === today).sort((a, b) => (a.time < b.time ? 1 : -1));
  const valve = doc.valves.find((item) => item.id === valveId);

  const load = (run: WaterRun) => {
    setEditId(run.id);
    onValve(run.valveId);
    setDate(run.date);
    setTime(run.time);
    setMinutes(String(run.minutes));
    setStatus(run.status);
    setNote(run.note);
    setFormError("");
    setDirty(true);
  };

  const saveRun = (): boolean => {
    if (!canWrite) return false;
    if (!acceptWaterSave(dirty)) return true;
    const parsed = Number(minutes);
    if (!valveId || !isDateOnly(date) || !Number.isInteger(parsed) || parsed < 1 || parsed > 1440) {
      setFormError(valves.length === 0 ? "A run needs a valve. Name one below, or pick a valve." : "Pick a valve, a date, and whole minutes from 1 to 1440.");
      return false;
    }
    const run: WaterRun = {
      id: editId ?? crypto.randomUUID(),
      valveId,
      date,
      time,
      minutes: parsed,
      status,
      note: note.trim(),
    };
    if (!onSave(run)) return false;
    const next = formAfterRunSaved();
    const kept = keptRunDraft(valveId, date);
    onValve(kept.valveId);
    setDate(kept.date);
    setEditId(next.editId);
    setMinutes(kept.minutes);
    setNote(next.note);
    setStatus("ran");
    setFormError("");
    setDirty(true);
    minutesRef.current?.focus();
    return true;
  };
  onBindSave(saveRun);

  return (
    <div className="stack">
      {canWrite ? null : <p className="note">View only. An editor can log a run.</p>}
      {valves.length === 0 ? (
        <div className="stack">
          <p className="note">A run needs a valve.</p>
          <label className="stack">
            <span>New valve</span>
            <input className="field-input" aria-label="New valve" maxLength={40} value={valveName} disabled={!canWrite} onChange={(event) => setValveName(event.target.value)} />
          </label>
          {canWrite ? (
            <button type="button" className="btn" onClick={() => { if (onCreateValve(valveName)) setFormError(""); }}>Create valve</button>
          ) : null}
        </div>
      ) : (
        <label className="stack">
          <span>Valve</span>
          <select className="field-input" value={valveId} disabled={!canWrite} onChange={(event) => { onValve(event.target.value); setDirty(true); setFormError(""); }}>
            {valves.map((item, index) => <option key={item.id} value={item.id}>{displayValveName(item.name, index)}</option>)}
            {valve && valve.deletedAt ? <option value={valve.id}>{displayValveName(valve.name)} (removed)</option> : null}
          </select>
        </label>
      )}
      <label className="stack">
        <span>Date</span>
        <DateField value={date} disabled={!canWrite} onChange={(value) => { setDate(value); setDirty(true); setFormError(""); }} />
      </label>
      <label className="stack">
        <span>Start time</span>
        <TimeField value={time} disabled={!canWrite} onChange={(value) => { setTime(value); setDirty(true); }} />
      </label>
      <label className="stack">
        <span>Minutes (1–1440)</span>
        <input ref={minutesRef} className="field-input" inputMode="decimal" type="number" min={1} max={1440} step={1} value={minutes} disabled={!canWrite} onChange={(event) => { setMinutes(event.target.value); setDirty(true); setFormError(""); }} />
      </label>
      <div className="segment" role="group" aria-label="Run status">
        <button type="button" className={status === "ran" ? "on" : ""} disabled={!canWrite} onClick={() => { setStatus("ran"); setDirty(true); }}>Ran</button>
        <button type="button" className={status === "skipped" ? "on" : ""} disabled={!canWrite} onClick={() => { setStatus("skipped"); setDirty(true); }}>Skipped</button>
      </div>
      <label className="stack vp-note">
        <span>Reason or note</span>
        <input
          className="field-input"
          type="text"
          maxLength={200}
          value={note}
          disabled={!canWrite}
          placeholder="Rain, breakdown…"
          onChange={(event) => { setNote(event.target.value); setDirty(true); }}
        />
      </label>
      {formError ? <p className="note warn">{formError}</p> : null}
      {canWrite ? (
        <button type="button" className="btn" onClick={() => { saveRun(); }}>
          {editId ? "Update run" : "Save run"}
        </button>
      ) : null}
      <h3 className="section">Today</h3>
      {todayRuns.length === 0 ? <p className="note">No runs dated today.</p> : (
        <ul className="plain">
          {todayRuns.map((run) => {
            const owner = doc.valves.find((item) => item.id === run.valveId);
            const gal = owner ? runGallons(doc, owner, run) : 0;
            return (
              <li key={run.id} className="rowcard">
                <strong>{displayValveName(owner?.name ?? "Valve")}</strong>
                <span className="t-caption">{formatClock(run.time)} · {run.minutes} min · {run.status === "skipped" ? "Skipped" : "Ran"} · {whole(gal, settings)}{run.note ? ` · ${run.note}` : ""}</span>
                {canWrite ? (
                  <span className="row-actions">
                    <button type="button" className="text-btn" onClick={() => load(run)}>Edit</button>
                    <button type="button" className="text-btn" onClick={() => setAsk(run.id)}>Delete</button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {ask ? (
        <Confirm
          title="Delete this run?"
          body="The water run comes off the history."
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            const id = ask;
            const run = doc.runs.find((item) => item.id === id);
            setAsk(null);
            if (run && onDelete(id)) {
              const next = formAfterRunDeleted({ dirty, minutes, note, editId }, id);
              setEditId(next.editId);
              setMinutes(next.minutes);
              setNote(next.note);
              setDirty(next.dirty);
              setFormError("");
              setUndoRun(run);
            }
          }}
        />
      ) : null}
      {undoRun ? (
        <FinishToast
          projectId={undoRun.id}
          tone="bar"
          label="Water run deleted"
          onUndo={() => {
            onSave(undoRun);
            setUndoRun(null);
          }}
          onExpire={clearUndo}
        />
      ) : null}
    </div>
  );
}

function ValveView({
  doc,
  editor,
  settings,
  valveId,
  today,
  season,
  through,
  planSeason,
  weekStart,
  onSave,
}: {
  doc: FieldDoc;
  editor: boolean;
  settings: BookSettings;
  valveId: string;
  today: string;
  season: string;
  through: string;
  planSeason?: number;
  weekStart: string;
  onSave: (op: Op) => boolean;
}) {
  const valve = doc.valves.find((item) => item.id === valveId);
  const [name, setName] = useState(valve?.name ?? "");
  const [color, setColor] = useState(valve?.color ?? MAP_COLORS[0]);
  const [notes, setNotes] = useState(valve?.notes ?? "");
  const stored = valve ? rateOn(valve, today) : null;
  const current = stored ?? { emitters: 0, gph: 0, from: today };
  const [emitters, setEmitters] = useState(stored ? String(current.emitters) : "");
  const [gph, setGph] = useState(stored ? String(current.gph) : "");
  const [capped, setCapped] = useState(String(valve?.cappedEmitters ?? 0));
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [maintDate, setMaintDate] = useState(today);
  const [maintKind, setMaintKind] = useState<"emitter" | "line">("emitter");
  const [maintNote, setMaintNote] = useState("");
  const [ask, setAsk] = useState<{ kind: "run" | "maint" | "valve"; id: string } | null>(null);

  useEffect(() => {
    if (!valve) return;
    setName(valve.name);
    setColor(valve.color);
    setNotes(valve.notes);
    const flow = rateOn(valve, today);
    setEmitters(flow ? String(flow.emitters) : "");
    setGph(flow ? String(flow.gph) : "");
    setCapped(String(valve.cappedEmitters ?? 0));
  }, [valve, today]);

  if (!valve) return <p className="note">That valve is not on this field.</p>;
  const census = vinesOnValve(doc, valve.id);
  const gphNow = nominalGph(doc, valve, today);
  const inches = valveApplicationInHr(doc, valve, today);
  const seasonRuns = typeof planSeason === "number"
    ? runsForWaterSeason(doc.runs, planSeason, season, through, valve.id)
    : runsInRange(doc.runs, season, through, valve.id);
  const seasonGal = sumGalPerVine(doc, valve.id, seasonRuns);
  const recent = [...doc.runs.filter((run) => run.valveId === valve.id)].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.time < b.time ? 1 : -1)).slice(0, 8);
  const scheduled = doc.schedules.find((item) => item.valveId === valve.id && scheduleOn(item, today));
  const already = doc.runs.some((run) => run.valveId === valve.id && run.date === today && run.status === "ran");
  const maint = doc.maintenance.filter((entry) => entry.valveId === valve.id).slice().reverse();

  return (
    <div className="stack">
      <p className="note">{census.planted.toLocaleString("en-US")} planted ({census.live.toLocaleString("en-US")} live, {census.stunted.toLocaleString("en-US")} weak, {census.dead.toLocaleString("en-US")} dead, {census.baby.toLocaleString("en-US")} young). Dead vines still count. Not counted and cells past an Edge are off this valve's flow.</p>
      <p className="t-caption">{rateLabel(gphNow, settings)} · {inches == null ? "–" : `${formatFixed(inches, 3)} in/hr`} · season {vineRate(seasonGal, settings)}{valve.cappedEmitters ? ` · ${valve.cappedEmitters} capped` : ""}</p>
      <label className="stack">
        <span>Name</span>
        <input className="field-input" maxLength={40} value={name} disabled={!editor} onChange={(event) => setName(event.target.value)} />
      </label>
      <div className="color-row" role="group" aria-label="Valve color">
        {MAP_COLORS.map((swatch, index) => (
          <button key={swatch} type="button" className={color === swatch ? "color-dot on" : "color-dot"} style={{ background: swatch }} disabled={!editor} aria-pressed={color === swatch} aria-label={`Color ${index + 1}`} onClick={() => setColor(swatch)} />
        ))}
      </div>
      <label className="stack">
        <span>Notes</span>
        <input className="field-input" maxLength={500} value={notes} disabled={!editor} onChange={(event) => setNotes(event.target.value)} />
      </label>
      {editor ? (
        <button
          type="button"
          className="btn secondary"
          onClick={() => onSave({ id: crypto.randomUUID(), fieldId: doc.id, type: "valve.patch", baseVersion: doc.version, valveId: valve.id, name, color, notes, cappedEmitters: Math.max(0, Math.round(Number(capped) || 0)) })}
        >
          Save valve
        </button>
      ) : null}
      <h3 className="section">Flow from today</h3>
      <p className="note">A new flow applies from {formatDay(today)}. Earlier runs keep the flow they ran with.</p>
      <label className="stack">
        <span>Drippers per vine</span>
        <input className="field-input" inputMode="decimal" type="number" min={0.1} max={100} step={0.1} value={emitters} disabled={!editor} onChange={(event) => setEmitters(event.target.value)} />
      </label>
      <label className="stack">
        <span>gal/hr per dripper</span>
        <input className="field-input" inputMode="decimal" type="number" min={0.01} max={1000} step={0.01} value={gph} disabled={!editor} onChange={(event) => setGph(event.target.value)} />
      </label>
      <label className="stack">
        <span>Drippers capped, per vine</span>
        <input className="field-input" inputMode="numeric" type="number" min={0} max={100} step={1} value={capped} disabled={!editor} onChange={(event) => setCapped(event.target.value)} />
      </label>
      <p className="t-caption">Capped drippers are off. Dead vines still get a drip unless you cap them.</p>
      {editor ? (
        <button
          type="button"
          className="btn"
          onClick={() => {
            const emittersN = Number(emitters);
            const gphN = Number(gph);
            onSave({
              id: crypto.randomUUID(),
              fieldId: doc.id,
              type: "valve.patch",
              baseVersion: doc.version,
              valveId: valve.id,
              settings: { emitters: emittersN, gph: gphN, from: today },
            });
          }}
        >
          Save flow from today
        </button>
      ) : null}
      <ul className="plain">
        {valve.settings.map((row) => (
          <li key={row.from} className="note">From {row.from === "1970-01-01" ? "the start" : formatDay(row.from)}: {dripRateText(row.emitters, row.gph)}</li>
        ))}
      </ul>
      {editor && !valve.deletedAt ? (
        <button
          type="button"
          className="btn"
          disabled={!scheduled || already}
          onClick={() => {
            if (!scheduled || already) return;
            const run: WaterRun = {
              id: crypto.randomUUID(),
              valveId: valve.id,
              date: today,
              time: scheduled.startTime,
              minutes: scheduled.minutes,
              status: "ran",
              note: scheduled.reason || "Ran as scheduled",
            };
            onSave({ id: crypto.randomUUID(), fieldId: doc.id, type: "run.upsert", baseVersion: doc.version, run });
          }}
        >
          Ran as scheduled
        </button>
      ) : null}
      {!scheduled ? <p className="note">Nothing is scheduled today.</p> : null}
      {already ? <p className="note">A ran entry is already on this valve today.</p> : null}
      <h3 className="section">Planned vs applied</h3>
      <p>Last 7 days: planned {plannedMinutes(doc.schedules, valve.id, weekStart, today)} min · applied {appliedMinutes(doc.runs, valve.id, weekStart, today)} min</p>
      <p>Season: planned {plannedMinutes(doc.schedules, valve.id, season, through)} min · applied {seasonRuns.reduce((sum, run) => sum + (run.status === "skipped" ? 0 : run.minutes), 0)} min</p>
      <h3 className="section">Recent runs</h3>
      {recent.length === 0 ? <p className="note">No runs yet.</p> : (
        <ul className="plain">
          {recent.map((run) => (
            <li key={run.id} className="card">
              <span><strong>{formatDay(run.date)}</strong><span className="t-caption">{formatClock(run.time)} · {run.minutes} min · {run.status} · {whole(runGallons(doc, valve, run), settings)} · {whole(runGalPerVine(valve, run), settings)}/vine{run.note ? ` · ${run.note}` : ""}</span></span>
              {editor ? (
                <button type="button" className="btn btn-destructive" onClick={() => setAsk({ kind: "run", id: run.id })}><Trash2 size={18} aria-hidden="true" />Delete</button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <h3 className="section">Schedules</h3>
      <ScheduleList doc={doc} valve={valve} editor={editor} onEdit={setSchedule} onDelete={(scheduleId) => onSave({ id: crypto.randomUUID(), fieldId: doc.id, type: "schedule.delete", baseVersion: doc.version, scheduleId })} />
      {editor ? (
        <ScheduleForm
          valveId={valve.id}
          today={today}
          initial={schedule}
          onSave={(next) => {
            const ok = onSave({ id: crypto.randomUUID(), fieldId: doc.id, type: "schedule.upsert", baseVersion: doc.version, schedule: next });
            if (ok) setSchedule(null);
            return ok;
          }}
        />
      ) : null}
      <h3 className="section">Maintenance</h3>
      {maint.length === 0 ? <p className="note">No dripper or line notes.</p> : (
        <ul className="plain">
          {maint.map((entry) => (
            <li key={entry.id} className="card">
              <span><strong>{entry.kind === "emitter" ? "Dripper" : "Line"}</strong><span className="t-caption">{formatDay(entry.date)}{entry.note ? ` · ${entry.note}` : ""}</span></span>
              {editor ? <button type="button" className="btn btn-destructive" onClick={() => setAsk({ kind: "maint", id: entry.id })}><Trash2 size={18} aria-hidden="true" />Delete</button> : null}
            </li>
          ))}
        </ul>
      )}
      {editor && !valve.deletedAt ? (
        <div className="stack">
          <label className="stack">
            <span>Date</span>
            <DateField value={maintDate} onChange={setMaintDate} />
          </label>
          <div className="segment">
            <button type="button" className={maintKind === "emitter" ? "on" : ""} onClick={() => setMaintKind("emitter")}>Dripper</button>
            <button type="button" className={maintKind === "line" ? "on" : ""} onClick={() => setMaintKind("line")}>Line</button>
          </div>
          <input className="field-input" maxLength={200} placeholder="Note" value={maintNote} onChange={(event) => setMaintNote(event.target.value)} />
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              const entry: MaintEntry = { id: crypto.randomUUID(), valveId: valve.id, date: maintDate, kind: maintKind, note: maintNote.trim() };
              if (onSave({ id: crypto.randomUUID(), fieldId: doc.id, type: "maint.add", baseVersion: doc.version, entry })) setMaintNote("");
            }}
          >
            Add maintenance
          </button>
        </div>
      ) : null}
      {editor && !valve.deletedAt ? (
        <button
          type="button"
          className="btn btn-destructive"
          onClick={() => setAsk({ kind: "valve", id: valve.id })}
        >
          <Trash2 size={18} aria-hidden="true" />Remove valve
        </button>
      ) : null}
      {ask ? (
        <Confirm
          title={ask.kind === "run" ? "Delete this run?" : ask.kind === "valve" ? "Remove this valve?" : "Delete this note?"}
          body={ask.kind === "run" ? "The water run comes off this valve's history." : ask.kind === "valve" ? "The valve comes off the map. Water history stays." : "The maintenance note comes off this valve."}
          confirm={ask.kind === "valve" ? "Remove" : "Delete"}
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            const pending = ask;
            setAsk(null);
            if (pending.kind === "run") {
              onSave({ id: crypto.randomUUID(), fieldId: doc.id, type: "run.delete", baseVersion: doc.version, runId: pending.id });
            } else if (pending.kind === "valve") {
              onSave({ id: crypto.randomUUID(), fieldId: doc.id, type: "entity.delete", kind: "valve", entityId: pending.id, baseVersion: doc.version });
            } else {
              onSave({ id: crypto.randomUUID(), fieldId: doc.id, type: "maint.delete", baseVersion: doc.version, entryId: pending.id });
            }
          }}
        />
      ) : null}
    </div>
  );
}

function ScheduleList({
  doc,
  valve,
  editor,
  onEdit,
  onDelete,
}: {
  doc: FieldDoc;
  valve: Valve;
  editor: boolean;
  onEdit: (schedule: Schedule) => void;
  onDelete: (id: string) => void;
}) {
  const rows = doc.schedules.filter((item) => item.valveId === valve.id);
  const [ask, setAsk] = useState<string | null>(null);
  if (rows.length === 0) return <p className="note">No schedule yet.</p>;
  return (
    <>
    <ul className="plain">
      {rows.map((item) => (
        <li key={item.id} className="rowcard">
          <strong>{MONTHS[item.monthFrom - 1]}–{MONTHS[item.monthTo - 1]}</strong>
          <span className="t-caption">{item.mode === "every" ? `every ${item.everyN} days` : item.weekdays.map((day) => WEEKDAYS[day]).join(" ")} · {formatClock(item.startTime)} · {item.minutes} min{item.active ? "" : " · off"}{item.reason ? ` · ${item.reason}` : ""}</span>
          {editor ? (
            <span className="row-actions">
              <button type="button" className="text-btn" onClick={() => onEdit(item)}>Edit</button>
              <button type="button" className="text-btn" onClick={() => setAsk(item.id)}>Delete</button>
            </span>
          ) : null}
        </li>
      ))}
    </ul>
    {ask ? (
      <Confirm
        title="Delete this schedule?"
        body="The planned run comes off this valve."
        onCancel={() => setAsk(null)}
        onConfirm={() => { const id = ask; setAsk(null); onDelete(id); }}
      />
    ) : null}
    </>
  );
}

function ScheduleForm({
  valveId,
  today,
  initial,
  onSave,
}: {
  valveId: string;
  today: string;
  initial: Schedule | null;
  onSave: (schedule: Schedule) => boolean;
}) {
  const [monthFrom, setMonthFrom] = useState(initial?.monthFrom ?? 1);
  const [monthTo, setMonthTo] = useState(initial?.monthTo ?? 12);
  const [mode, setMode] = useState<"weekdays" | "every">(initial?.mode ?? "weekdays");
  const [weekdays, setWeekdays] = useState<number[]>(initial?.weekdays ?? [1, 3, 5]);
  const [everyN, setEveryN] = useState(String(initial?.everyN ?? 1));
  const [anchor, setAnchor] = useState(initial?.anchor && initial.anchor !== "1970-01-01" ? initial.anchor : today);
  const [startTime, setStartTime] = useState(initial?.startTime ?? "05:30");
  const [minutes, setMinutes] = useState(String(initial?.minutes ?? 60));
  const [active, setActive] = useState(initial?.active ?? true);
  const [reason, setReason] = useState(initial?.reason ?? "");
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (!initial) return;
    setMonthFrom(initial.monthFrom);
    setMonthTo(initial.monthTo);
    setMode(initial.mode);
    setWeekdays(initial.weekdays);
    setEveryN(String(initial.everyN));
    setAnchor(initial.anchor || today);
    setStartTime(initial.startTime);
    setMinutes(String(initial.minutes));
    setActive(initial.active);
    setReason(initial.reason);
  }, [initial, today]);

  return (
    <div className="stack">
      <div className="row-actions">
        <label>From
          <select className="field-input" value={monthFrom} onChange={(event) => setMonthFrom(Number(event.target.value))}>
            {MONTHS.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}
          </select>
        </label>
        <label>To
          <select className="field-input" value={monthTo} onChange={(event) => setMonthTo(Number(event.target.value))}>
            {MONTHS.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}
          </select>
        </label>
      </div>
      <div className="segment">
        <button type="button" className={mode === "weekdays" ? "on" : ""} onClick={() => setMode("weekdays")}>Weekdays</button>
        <button type="button" className={mode === "every" ? "on" : ""} onClick={() => setMode("every")}>Every N days</button>
      </div>
      {mode === "weekdays" ? (
        <div className="segment" role="group" aria-label="Weekdays">
          {WEEKDAYS.map((label, index) => (
            <button
              key={label}
              type="button"
              className={weekdays.includes(index) ? "on" : ""}
              onClick={() => setWeekdays((current) => current.includes(index) ? current.filter((day) => day !== index) : [...current, index].sort())}
            >
              {label}
            </button>
          ))}
        </div>
      ) : (
        <div className="stack">
          <label className="stack">
            <span>Every N days (1–60)</span>
            <input className="field-input" inputMode="decimal" type="number" min={1} max={60} step={1} value={everyN} onChange={(event) => setEveryN(event.target.value)} />
          </label>
          <label className="stack">
            <span>Anchor date</span>
            <DateField value={anchor} onChange={setAnchor} />
          </label>
        </div>
      )}
      <label className="stack">
        <span>Start time</span>
        <TimeField value={startTime} onChange={setStartTime} />
      </label>
      <label className="stack">
        <span>Duration minutes</span>
        <input className="field-input" inputMode="decimal" type="number" min={1} max={1440} step={1} value={minutes} onChange={(event) => setMinutes(event.target.value)} />
      </label>
      <label className="check-row">
        <span>Active</span>
        <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
      </label>
      <input className="field-input" maxLength={200} placeholder="Reason" value={reason} onChange={(event) => setReason(event.target.value)} />
      {formError ? <p className="note warn">{formError}</p> : null}
      <button
        type="button"
        className="btn secondary"
        onClick={() => {
          const mins = Number(minutes);
          const n = Number(everyN);
          if (!Number.isInteger(mins) || mins < 1 || mins > 1440) {
            setFormError("Duration must be whole minutes from 1 to 1440.");
            return;
          }
          const next: Schedule = {
            id: initial?.id ?? crypto.randomUUID(),
            valveId,
            monthFrom,
            monthTo,
            mode,
            weekdays,
            everyN: Number.isInteger(n) ? n : 1,
            anchor,
            startTime,
            minutes: mins,
            active,
            reason: reason.trim(),
          };
          if (onSave(next)) setFormError("");
        }}
      >
        Save schedule
      </button>
    </div>
  );
}

function Demand({
  doc,
  settings,
  today,
  season,
  through,
  planSeason,
  weekStart,
  days,
  weatherNote,
}: {
  doc: FieldDoc;
  settings: BookSettings;
  today: string;
  season: string;
  through: string;
  planSeason?: number;
  weekStart: string;
  days: WeatherDay[] | null;
  weatherNote: string;
}) {
  const [stage, setStage] = useState<KcKey | "canopy">(() => (doc.water.canopyPct != null ? "canopy" : stageForMonth(Number(today.slice(5, 7)))));
  const past = (days ?? []).filter((day) => day.date >= weekStart && day.date <= today);
  const seasonDays = (days ?? []).filter((day) => day.date >= season && day.date <= through);
  const todayEt = (days ?? []).find((day) => day.date === today) ?? [...(days ?? [])].filter((day) => day.date <= today).at(-1);
  const kc = stage === "canopy"
    ? (doc.water.canopyPct == null ? null : 0.017 * doc.water.canopyPct)
    : doc.water.kc[stage];
  const oneDay = todayEt?.et0Mm != null && kc != null ? galPerVineDay(todayEt.et0Mm, kc, doc.vineFt, doc.rowFt, doc.water.efficiency) : null;
  let weekDemand = 0;
  if (kc != null) {
    for (const day of past) {
      if (day.et0Mm == null) continue;
      const gal = galPerVineDay(day.et0Mm, kc, doc.vineFt, doc.rowFt, doc.water.efficiency);
      if (gal != null) weekDemand += gal;
    }
  }
  const seasonDemand = demandGalPerVine(doc, doc.water, seasonDays);

  return (
    <div className="stack">
      <p className="note">Estimate. ET0 is stored in millimeters and shown here in inches. {weatherNote || "Open-Meteo grid, not a station instrument, until a station is chosen."}</p>
      <label className="stack">
        <span>Stage for today's suggestion</span>
        <select className="field-input" value={stage} onChange={(event) => setStage(event.target.value as KcKey | "canopy")}>
          {KC_ORDER.map((key) => <option key={key} value={key}>{KC_BANDS[key].label} · Kc {doc.water.kc[key]}</option>)}
          <option value="canopy">Canopy {doc.water.canopyPct == null ? "(not set)" : `${doc.water.canopyPct}%`}</option>
        </select>
      </label>
      <p>
        ET0 {todayEt?.et0Mm == null ? "–" : `${formatFixed(todayEt.et0Mm / 25.4, 3)} in`} · Kc {kc == null ? "–" : formatFixed(kc, 3)} · {oneDay == null ? "–" : whole(oneDay, settings)}/vine/day
      </p>
      <ul className="plain">
        {activeValves(doc).map((valve) => {
          const flow = settingsOn(valve, today);
          const hours = oneDay == null ? null : hoursToMeet(oneDay, flow.emitters, flow.gph);
          const applied = sumGalPerVine(doc, valve.id, runsInRange(doc.runs, weekStart, today, valve.id));
          return (
            <li key={valve.id}>
              <strong>{displayValveName(valve.name)}</strong>
              <span className="note"> {hours == null ? "–" : formatFixed(hours, 2)} h to meet today · 7-day demand {whole(weekDemand, settings)}/vine · applied {whole(applied, settings)}/vine</span>
            </li>
          );
        })}
      </ul>
      <h3 className="section">Varietals, last 7 days</h3>
      <ul className="plain">
        {doc.varietals.filter((item) => !item.deletedAt).map((varietal) => {
          const planted = vinesOnVarietal(doc, varietal.id).planted;
          const demand = demandGalPerVineVarietal(doc, doc.water, past, varietal);
          const applied = varietalGalPerVine(doc, varietal.id, runsInRange(doc.runs, weekStart, today));
          return (
            <li key={varietal.id}>
              {varietal.name}: demand {planted ? whole(demand, settings) : "–"}/vine · applied {applied == null ? "–" : whole(applied, settings)}/vine
            </li>
          );
        })}
      </ul>
      <h3 className="section">Season</h3>
      <ul className="plain">
        {activeValves(doc).map((valve) => {
          const applied = sumGalPerVine(doc, valve.id, typeof planSeason === "number" ? runsForWaterSeason(doc.runs, planSeason, season, through, valve.id) : runsInRange(doc.runs, season, through, valve.id));
          return <li key={valve.id} className="rowcard"><strong>{displayValveName(valve.name)}</strong><span className="t-caption">demand {days ? whole(seasonDemand, settings) : "–"}/vine · applied {whole(applied, settings)}/vine</span></li>;
        })}
        {doc.varietals.filter((item) => !item.deletedAt).map((varietal) => {
          const applied = varietalGalPerVine(doc, varietal.id, typeof planSeason === "number" ? runsForWaterSeason(doc.runs, planSeason, season, through) : runsInRange(doc.runs, season, through));
          const demand = demandGalPerVineVarietal(doc, doc.water, seasonDays, varietal);
          return <li key={varietal.id}>{varietal.name}: demand {vinesOnVarietal(doc, varietal.id).planted ? (days ? whole(demand, settings) : "–") : "–"}/vine · applied {applied == null ? "–" : whole(applied, settings)}/vine</li>;
        })}
      </ul>
      <p className="note">Estimate. Season demand sums ET0 from the water-season start through {through === today ? "today" : formatDay(through)}, using each day's stage, or canopy if that is set. Days the weather service left out are skipped.</p>
    </div>
  );
}

function Crop({
  doc,
  editor,
  onSave,
}: {
  doc: FieldDoc;
  editor: boolean;
  onSave: (prefs: WaterPrefs) => boolean;
}) {
  const [prefs, setPrefs] = useState<WaterPrefs>(doc.water);
  const [canopyOn, setCanopyOn] = useState(doc.water.canopyPct != null);
  const [canopy, setCanopy] = useState(doc.water.canopyPct == null ? "" : String(doc.water.canopyPct));
  const [formError, setFormError] = useState("");

  useEffect(() => {
    setPrefs(doc.water);
    setCanopyOn(doc.water.canopyPct != null);
    setCanopy(doc.water.canopyPct == null ? "" : String(doc.water.canopyPct));
  }, [doc.water]);

  return (
    <div className="stack">
      <p className="note">Kc starts from the vineyard elevation and stays editable. Efficiency starts at 0.90. Rain skip starts at 0.05 in.</p>
      <label className="stack">
        <span>Application efficiency (0.05–1)</span>
        <input className="field-input" inputMode="decimal" type="number" min={0.05} max={1} step={0.01} value={prefs.efficiency} disabled={!editor} onChange={(event) => setPrefs({ ...prefs, efficiency: Number(event.target.value) })} />
      </label>
      <label className="check-row">
        <span>Suggest a skip when rain passes that</span>
        <input type="checkbox" checked={prefs.rainSkip} disabled={!editor} onChange={(event) => setPrefs({ ...prefs, rainSkip: event.target.checked })} />
      </label>
      {KC_ORDER.map((key) => (
        <label key={key} className="stack">
          <span>{KC_BANDS[key].label} ({KC_BANDS[key].low}–{KC_BANDS[key].high})</span>
          <input
            className="field-input"
            inputMode="decimal" type="number"
            min={0}
            max={1.5}
            step={0.01}
            value={prefs.kc[key]}
            disabled={!editor}
            onChange={(event) => setPrefs({ ...prefs, kc: { ...prefs.kc, [key]: Number(event.target.value) } })}
          />
        </label>
      ))}
      <label className="check-row">
        <span>Use canopy Kc (0.017 × % shade) instead of stage</span>
        <input type="checkbox" checked={canopyOn} disabled={!editor} onChange={(event) => setCanopyOn(event.target.checked)} />
      </label>
      {canopyOn ? (
        <label className="stack">
          <span>Shaded ground %</span>
          <input className="field-input" inputMode="decimal" type="number" min={0} max={100} step={1} value={canopy} disabled={!editor} onChange={(event) => setCanopy(event.target.value)} />
        </label>
      ) : null}
      {formError ? <p className="note warn">{formError}</p> : null}
      {editor ? (
        <button
          type="button"
          className="btn"
          onClick={() => {
            const canopyPct = canopyOn ? Number(canopy) : null;
            const next: WaterPrefs = { ...prefs, canopyPct, kc: { ...prefs.kc } };
            if (canopyOn && (!Number.isFinite(canopyPct) || canopyPct == null)) {
              setFormError("Enter a canopy percent, or turn canopy off.");
              return;
            }
            if (onSave(next)) setFormError("");
          }}
        >
          Save crop settings
        </button>
      ) : null}
    </div>
  );
}
