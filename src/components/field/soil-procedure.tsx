import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft } from "lucide-react";
import { activeVarietals } from "@/lib/field/doc";
import { listenSoil, readBook, type ProcedureRun } from "@/lib/field/soil-status";
import type { FieldDoc } from "@/lib/field/types";
import type { ProcedureSpec } from "@/lib/field/soil-unit";
import { useBackLayer } from "./use-back";
import { ScopeChip, ScopeRow } from "./scope-chip";
import {
  advanceSoilRun,
  boardRows,
  finishSoilRun,
  procedureSpec,
  promoteSoilRuns,
  setSoilRunZone,
  skipSoilTimer,
  SOIL_RULES,
  type FinishBody,
} from "@/lib/field/soil-unit";

function testTitle(name: string): string {
  if (name === "Jar") return "Jar test";
  return name;
}

function elapsedCompact(sinceIso: string | null, nowMs: number): string {
  if (!sinceIso) return "";
  const ms = nowMs - Date.parse(sinceIso);
  if (!Number.isFinite(ms) || ms < 0) return "";
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 1) return "<1m";
  if (totalMin < 60) return `${totalMin}m`;
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return `${hours}h${String(mins).padStart(2, "0")}m`;
}

function clock(untilIso: string | undefined, nowMs: number): string {
  if (!untilIso) return "0:00";
  const ms = Math.max(0, Date.parse(untilIso) - nowMs);
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}:${String(mins).padStart(2, "0")}`;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function ZonePick(props: { doc: FieldDoc; onPick: (zoneId: string) => void }) {
  const zones = activeVarietals(props.doc);
  return (
    <ScopeRow label="Zone">
      <ScopeChip label="Whole field" pressed={false} onClick={() => props.onPick("")} />
      {zones.map((zone) => (
        <ScopeChip key={zone.id} label={zone.name} color={zone.color} dot pressed={false} onClick={() => props.onPick(zone.id)} />
      ))}
    </ScopeRow>
  );
}

export function SoilProjectRows(props: {
  doc: FieldDoc;
  today: string;
  soilRunId?: string | null;
  onSoilRunConsumed?: () => void;
  live?: boolean;
  list?: boolean;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => listenSoil(() => setRev((n) => n + 1)), []);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    promoteSoilRuns(new Date(now).toISOString());
  }, [now]);
  useEffect(() => {
    if (props.live === false) setOpenId(null);
  }, [props.live]);
  useEffect(() => {
    if (!props.soilRunId || props.live === false) return;
    setOpenId(props.soilRunId);
    props.onSoilRunConsumed?.();
  }, [props.soilRunId, props.live]);
  const book = readBook();
  const rows = boardRows(book, props.doc.id).filter((row) => row.runId);
  void rev;
  if (rows.length === 0 && !openId) return null;
  return (
    <>
      {props.list === false ? null : rows.map((row) => {
        const zone = row.zoneId ? props.doc.varietals.find((item) => item.id === row.zoneId)?.name || "Zone" : props.doc.name;
        const waiting = row.status === "waiting";
        const attention = row.status === "attention";
        const run = (book.runs ?? []).find((item) => item.id === row.runId);
        const spec = procedureSpec(row.test);
        const step = spec.steps[Math.min(run?.step ?? 0, Math.max(0, spec.steps.length - 1))];
        const stepShort = (step?.label ?? "Open").replace(/\bthe\b/gi, "").replace(/\s+/g, " ").trim().toLowerCase();
        return (
          <button key={row.key} type="button" className="hb-soil" onClick={() => row.runId && setOpenId(row.runId)}>
            <span className="hb-soil-top">
              <b>{testTitle(row.name)}</b>
              {attention ? <i className="fx-soil-dot" aria-hidden="true" /> : null}
              {waiting ? <strong>{elapsedCompact(row.since, now)}</strong> : null}
            </span>
            <small>{zone} · {stepShort}</small>
            {attention && row.test === "jar" && step?.id === "layers" ? <small>Settle done · tap to score</small> : null}
          </button>
        );
      })}
      {openId && props.live !== false ? <ProcedureSheet doc={props.doc} runId={openId} today={props.today} now={now} onClose={() => setOpenId(null)} /> : null}
    </>
  );
}

function railLabels(spec: ProcedureSpec): string[] {
  const labels = spec.steps.map((step) => {
    if (step.kind === "layers" || step.kind === "score" || step.kind === "minutes" || step.kind === "fizz" || step.kind === "meters") return "Read";
    return step.label;
  });
  labels.push("Save");
  return labels;
}

function ProcedureSheet(props: { doc: FieldDoc; runId: string; today: string; now: number; onClose: () => void }) {
  const book = readBook();
  const run = (book.runs ?? []).find((item) => item.id === props.runId) ?? null;
  useBackLayer("sheet", true, props.onClose);
  useEffect(() => {
    if (!run) props.onClose();
  }, [run, props]);
  if (!run) return null;
  const spec = procedureSpec(run.test);
  const step = spec.steps[run.step];
  const varietals = activeVarietals(props.doc);
  const zoneName = run.zoneId ? varietals.find((item) => item.id === run.zoneId)?.name || "Zone" : "Whole field";
  const year = props.today.slice(0, 4);
  const labels = railLabels(spec);
  const nowIso = new Date(props.now).toISOString();
  const pickZone = (zoneId: string) => setSoilRunZone(run.id, zoneId);
  const sheet = (
    <div className="sl-proc-page" role="dialog" aria-modal="true" aria-label={spec.name}>
      <button type="button" className="sl-back" onClick={props.onClose}><ChevronLeft size={16} /> Home · Projects</button>
      <h2>{testTitle(spec.name)}</h2>
      <div className="sl-proc-switch">
        <label className="sl-zone-select">
          <select aria-label="Zone" value={run.zoneId} onChange={(event) => pickZone(event.target.value)}>
            <option value="">Whole field</option>
            {varietals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <div className="dt-year">{year}</div>
      </div>
      <p className="sl-proc-cap">Home test · saves texture to zone</p>
      <ScopeRow label="Scope">
        <ScopeChip label="Whole field" pressed={run.zoneId === ""} onClick={() => pickZone("")} />
        {varietals.map((item) => (
          <ScopeChip key={item.id} label={item.name} color={item.color} dot pressed={run.zoneId === item.id} onClick={() => pickZone(item.id)} />
        ))}
      </ScopeRow>
      <article className="sl-proc-card">
        <header>
          <h3>{step?.label ?? "Save"}</h3>
          {step?.kind === "timer" ? <b>{clock(run.settleUntil, props.now)}</b> : null}
        </header>
        <p>{stepHint(run, spec)}</p>
        <div className="sl-steps" aria-label="Steps">
          {labels.map((label, index) => {
            const state = index < run.step ? "done" : index === run.step ? "now" : "wait";
            return (
              <div key={label} data-state={state}>
                <i>{state === "done" ? "✓" : index + 1}</i>
                {label}
              </div>
            );
          })}
        </div>
        {step?.kind === "mark" ? (
          <button type="button" className="sl-gold" onClick={() => advanceSoilRun(run.id, nowIso)}>{step.label}</button>
        ) : null}
        {step?.kind === "timer" ? (
          <>
            {run.test === "jar" ? <LayerTiles sand="" silt="" clay="" locked /> : null}
            <ZoneSave zoneName={zoneName} zoneId={run.zoneId} varietals={varietals} onPick={pickZone} hint="after layers read" />
            <div className="sl-proc-actions">
              <button type="button" className="sl-ghost" onClick={() => skipSoilTimer(run.id, nowIso)}>Skip settle</button>
              <button type="button" className="sl-gold" onClick={() => skipSoilTimer(run.id, nowIso)}>Read layers ›</button>
            </div>
          </>
        ) : null}
        {step && step.kind !== "mark" && step.kind !== "timer" ? (
          <ReadStep kind={step.kind} today={props.today} runId={run.id} zoneName={zoneName} zoneId={run.zoneId} varietals={varietals} onPick={pickZone} />
        ) : null}
      </article>
    </div>
  );
  return typeof document === "undefined" ? sheet : createPortal(sheet, document.body);
}

function stepHint(run: ProcedureRun, spec: ProcedureSpec): string {
  const step = spec.steps[run.step];
  if (run.test === "jar" && step?.kind === "timer") return "Shake done · countdown · then read layers";
  if (run.test === "jar" && step?.kind === "layers") return "Read sand · silt · clay · then save";
  if (step?.kind === "timer") return `Countdown · ${step.minutes} min`;
  if (step?.kind === "mark") return "Mark this step, then the next one opens";
  return step?.label ?? "";
}

function ZoneSave(props: {
  zoneName: string;
  zoneId: string;
  varietals: { id: string; name: string }[];
  onPick: (zoneId: string) => void;
  hint: string;
}) {
  return (
    <div className="sl-save-row">
      <span><b>Save to zone</b><small>{props.zoneName} · {props.hint}</small></span>
      <label>
        <select aria-label="Save to zone" value={props.zoneId} onChange={(event) => props.onPick(event.target.value)}>
          <option value="">Whole field</option>
          {props.varietals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
    </div>
  );
}

function LayerTiles(props: { sand: string; silt: string; clay: string; locked?: boolean; onSand?: (value: string) => void; onSilt?: (value: string) => void; onClay?: (value: string) => void }) {
  const tiles = [
    { key: "Sand", value: props.sand, onChange: props.onSand },
    { key: "Silt", value: props.silt, onChange: props.onSilt },
    { key: "Clay", value: props.clay, onChange: props.onClay, clay: true },
  ];
  return (
    <div className="sl-layers">
      {tiles.map((tile) => (
        <label key={tile.key} className={tile.clay ? "is-clay" : ""}>
          {props.locked ? <b>{tile.value || "—"}</b> : <input inputMode="decimal" aria-label={tile.key} value={tile.value} onChange={(event) => tile.onChange?.(event.target.value)} />}
          <small>{tile.key}</small>
        </label>
      ))}
    </div>
  );
}

function ReadStep(props: {
  kind: "layers" | "score" | "minutes" | "fizz" | "meters";
  today: string;
  runId: string;
  zoneName: string;
  zoneId: string;
  varietals: { id: string; name: string }[];
  onPick: (zoneId: string) => void;
}) {
  const [sand, setSand] = useState("");
  const [silt, setSilt] = useState("");
  const [clay, setClay] = useState("");
  const [score, setScore] = useState("");
  const [minutes, setMinutes] = useState("");
  const [ec, setEc] = useState("");
  const [ph, setPh] = useState("");
  const [source, setSource] = useState<"" | "1:1 cup" | "jar-slurry">("");
  const [dispersant, setDispersant] = useState(false);
  const [water, setWater] = useState<"" | "distilled" | "rain" | "tap">("");
  const [tapEc, setTapEc] = useState("");
  const [tds, setTds] = useState("");
  const [factor, setFactor] = useState("");
  const [cloudy, setCloudy] = useState(false);
  const [color, setColor] = useState<"" | NonNullable<FinishBody["colorNote"]>>("");
  const [smell, setSmell] = useState<"" | NonNullable<FinishBody["smellNote"]>>("");
  const [fizz, setFizz] = useState<boolean | null>(null);
  const [fizzNote, setFizzNote] = useState("");
  const [error, setError] = useState("");
  const save = (body: FinishBody) => {
    const next = finishSoilRun(props.runId, props.today, body);
    setError(next ?? "");
  };
  const layerSave = () => {
    const body: FinishBody = { sand: Number(sand), silt: Number(silt), clay: Number(clay) };
    const any = source !== "" || dispersant || water !== "" || ec.trim() !== "" || ph.trim() !== "" || tds.trim() !== "" || factor.trim() !== "" || cloudy || color !== "" || smell !== "" || fizz !== null || fizzNote.trim() !== "";
    if (!any) {
      save(body);
      return;
    }
    if (source !== "1:1 cup" && source !== "jar-slurry") {
      setError("Pick a method for the extra readings.");
      return;
    }
    body.source = source;
    body.dispersant = dispersant;
    if (water) body.water = water;
    if (water === "tap") {
      const tap = Number(tapEc);
      if (tapEc.trim() === "" || !Number.isFinite(tap) || tap < 0) {
        setError("Enter tap EC.");
        return;
      }
      body.tapEc = tap;
    }
    if (ec.trim()) {
      const n = Number(ec);
      if (!Number.isFinite(n) || n < 0) {
        setError("EC is 0 or more.");
        return;
      }
      body.ec = n;
    }
    if (ph.trim()) {
      const n = Number(ph);
      if (!Number.isFinite(n) || n < 0 || n > 14) {
        setError("pH is 0–14.");
        return;
      }
      body.ph = n;
    }
    if (tds.trim()) {
      const n = Number(tds);
      if (!Number.isFinite(n) || n < 0) {
        setError("TDS is 0 or more.");
        return;
      }
      body.tdsPpm = n;
    }
    if (factor.trim()) {
      const n = Number(factor);
      if (!Number.isFinite(n) || n <= 0) {
        setError("TDS factor is ppm per µS/cm.");
        return;
      }
      body.tdsFactor = n;
    }
    if (cloudy) body.cloudy = true;
    if (color) body.colorNote = color;
    if (smell) body.smellNote = smell;
    if (fizz !== null) body.fizz = fizz;
    if (fizzNote.trim()) body.fizzNote = fizzNote.trim();
    save(body);
  };
  return (
    <form className="sl-form" onSubmit={(event) => event.preventDefault()}>
      {props.kind === "layers" ? (
        <>
          <LayerTiles sand={sand} silt={silt} clay={clay} onSand={setSand} onSilt={setSilt} onClay={setClay} />
          <ZoneSave zoneName={props.zoneName} zoneId={props.zoneId} varietals={props.varietals} onPick={props.onPick} hint="after layers read" />
          <details>
            <summary>Optional readings</summary>
            <label>Method
              <select value={source} onChange={(event) => {
                const next = event.target.value as "" | "1:1 cup" | "jar-slurry";
                setSource(next);
                if (next === "jar-slurry") setDispersant(true);
              }}>
                <option value="">—</option>
                <option value="1:1 cup">1:1 vol cup</option>
                <option value="jar-slurry">jar slurry</option>
              </select>
            </label>
            <label className="sl-check"><input type="checkbox" checked={dispersant} onChange={(event) => setDispersant(event.target.checked)} /> Dispersant added</label>
            <label>Water
              <select value={water} onChange={(event) => setWater(event.target.value as "" | "distilled" | "rain" | "tap")}>
                <option value="">—</option>
                <option value="distilled">distilled</option>
                <option value="rain">rain</option>
                <option value="tap">tap</option>
              </select>
            </label>
            {water === "tap" ? <label>Tap EC<input inputMode="decimal" value={tapEc} onChange={(event) => setTapEc(event.target.value)} /></label> : null}
            <label>EC<input inputMode="decimal" value={ec} onChange={(event) => setEc(event.target.value)} /></label>
            <label>pH<input inputMode="decimal" value={ph} onChange={(event) => setPh(event.target.value)} /></label>
            <label>TDS ppm<input inputMode="decimal" value={tds} onChange={(event) => setTds(event.target.value)} /></label>
            <label>TDS factor<input inputMode="decimal" value={factor} onChange={(event) => setFactor(event.target.value)} /></label>
            <label className="sl-check"><input type="checkbox" checked={cloudy} onChange={(event) => setCloudy(event.target.checked)} /> Water still cloudy after 24–48h</label>
            <label>Color
              <select value={color} onChange={(event) => setColor(event.target.value as "" | NonNullable<FinishBody["colorNote"]>)}>
                <option value="">—</option>
                <option value="normal">normal</option>
                <option value="black + greasy/oily surface">black + greasy/oily surface</option>
                <option value="white crust">white crust</option>
                <option value="gray/mottled">gray/mottled</option>
              </select>
            </label>
            <label>Smell
              <select value={smell} onChange={(event) => setSmell(event.target.value as "" | NonNullable<FinishBody["smellNote"]>)}>
                <option value="">—</option>
                <option value="earthy">earthy</option>
                <option value="rotten egg">rotten egg</option>
                <option value="none noted">none noted</option>
              </select>
            </label>
            <div className="sl-proc-actions">
              <button type="button" className="sl-ghost" aria-pressed={fizz === false} onClick={() => setFizz(false)}>No fizz</button>
              <button type="button" className="sl-gold" aria-pressed={fizz === true} onClick={() => setFizz(true)}>Fizz</button>
            </div>
            <label>Fizz note<input value={fizzNote} onChange={(event) => setFizzNote(event.target.value)} /></label>
          </details>
          <button type="button" className="sl-gold" onClick={layerSave}>Save layers</button>
        </>
      ) : null}
      {props.kind === "score" ? (
        <>
          <label>Score 0–{SOIL_RULES.slakeScoreMax}<input inputMode="decimal" value={score} onChange={(event) => setScore(event.target.value)} /></label>
          <button type="button" className="sl-gold" onClick={() => save({ score: Number(score) })}>Save score</button>
        </>
      ) : null}
      {props.kind === "minutes" ? (
        <>
          <label>Minutes to drain<input inputMode="decimal" value={minutes} onChange={(event) => setMinutes(event.target.value)} /></label>
          <button type="button" className="sl-gold" onClick={() => save({ minutes: Number(minutes) })}>Save time</button>
        </>
      ) : null}
      {props.kind === "fizz" ? (
        <div className="sl-proc-actions">
          <button type="button" className="sl-ghost" onClick={() => save({ positive: false })}>No fizz</button>
          <button type="button" className="sl-gold" onClick={() => save({ positive: true })}>Fizz</button>
        </div>
      ) : null}
      {props.kind === "meters" ? (
        <>
          <label>EC<input inputMode="decimal" value={ec} onChange={(event) => setEc(event.target.value)} /></label>
          <label>pH<input inputMode="decimal" value={ph} onChange={(event) => setPh(event.target.value)} /></label>
          <button type="button" className="sl-gold" onClick={() => save({ ec: Number(ec), ph: Number(ph) })}>Save meters</button>
        </>
      ) : null}
      {error ? <p className="sl-help">{error}</p> : null}
    </form>
  );
}
