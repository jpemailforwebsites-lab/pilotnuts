import { useEffect, useRef, useState } from "react";
import { AlignJustify, Check, ChevronLeft, ChevronRight, List, MapPin } from "lucide-react";
import { azmetById } from "@/lib/field/azmet";
import { newFieldCreateOps } from "@/lib/field/field-point";
import { guessTimezone } from "@/lib/field/geo";
import type { BookSettings, FieldDoc, WeatherPoint } from "@/lib/field/types";
import { FIELD_NAME_MAX, FIELD_SIZE_CAP, fieldNameTaken, inheritProperty } from "@/lib/field/doc";
import { fieldAcres, fieldAcresPreview } from "@/lib/field/math";
import { useBackLayer } from "./use-back";
import { Sheet } from "./panels";
import { StationEditor } from "./station-editor";

function clampInt(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function GridPreview({ rows, vines, ends }: { rows: number; vines: number; ends?: readonly number[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const signature = ends ? ends.join(",") : "";
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const width = canvas.clientWidth || 340;
    const height = 180;
    const scale = 2;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const pad = 12;
    const cell = Math.min((width - pad * 2) / vines, (height - pad * 2) / rows);
    const gridW = cell * vines;
    const gridH = cell * rows;
    const x0 = (width - gridW) / 2;
    const y0 = (height - gridH) / 2;
    const radius = Math.max(0.6, cell * 0.28);
    const counts = ends && ends.length === rows ? ends : null;
    const dots = counts ? counts.reduce((sum, count) => sum + Math.max(0, count), 0) : rows * vines;
    ctx.fillStyle = "#6d7a70";
    for (let row = 0; row < rows; row += 1) {
      const n = Math.max(0, Math.min(vines, counts ? counts[row] ?? 0 : vines));
      if (dots > 2500) {
        ctx.fillRect(x0, y0 + row * cell, Math.max(cell, n * cell), cell);
      } else {
        for (let vine = 0; vine < n; vine += 1) {
          ctx.beginPath();
          ctx.arc(x0 + (vine + 0.5) * cell, y0 + (row + 0.5) * cell, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (counts && n > 0) {
        ctx.strokeStyle = "rgba(224,184,76,.9)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([]);
        ctx.beginPath();
        const x = x0 + n * cell;
        ctx.moveTo(x, y0 + row * cell + 1);
        ctx.lineTo(x, y0 + (row + 1) * cell - 1);
        ctx.stroke();
      }
    }
    if (!counts) {
      ctx.strokeStyle = "rgba(224,184,76,.75)";
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(x0, y0, gridW, gridH);
    }
  }, [rows, vines, signature, ends]);
  return <canvas ref={ref} className="nf-preview" aria-hidden="true" />;
}

function Stepper({
  label,
  value,
  inputMode,
  onChange,
  onLess,
  onMore,
}: {
  label: string;
  value: string;
  inputMode: "numeric" | "decimal";
  onChange: (value: string) => void;
  onLess: () => void;
  onMore: () => void;
}) {
  return (
    <div className="nf-step">
      <span>{label}</span>
      <div>
        <button type="button" aria-label={`Less ${label}`} onClick={onLess}>–</button>
        <input aria-label={label} inputMode={inputMode} value={value} onChange={(event) => onChange(event.target.value)} />
        <button type="button" aria-label={`More ${label}`} onClick={onMore}>+</button>
      </div>
    </div>
  );
}

type Step = 1 | 2 | "4a" | "4b";

export function NewFieldSheet({
  doc,
  settings,
  names = [],
  onCancel,
  onCreate,
}: {
  doc: FieldDoc | null;
  settings: BookSettings;
  names?: readonly string[];
  today?: string;
  onCancel: () => void;
  onCreate: (input: {
    name: string;
    rows: number;
    vinesPerRow: number;
    vineFt: number;
    rowFt: number;
    headlandFt: number;
    lat: number | null;
    lon: number | null;
    elevationFt: number | null;
    weatherZip: string | null;
    timezone: string;
    property: string;
    weatherPoint: WeatherPoint;
    rowCounts?: number[];
  }) => void;
}) {
  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState("");
  const [rowsText, setRowsText] = useState(String(clampInt(doc?.rows ?? 12, 1, FIELD_SIZE_CAP)));
  const [vinesText, setVinesText] = useState(String(clampInt(doc?.vinesPerRow ?? 20, 1, FIELD_SIZE_CAP)));
  const [vineFtText, setVineFtText] = useState(String(doc?.vineFt ?? 6));
  const [rowFtText, setRowFtText] = useState(String(doc?.rowFt ?? 10));
  const [zip, setZip] = useState(doc?.weatherZip ?? "");
  const [point, setPoint] = useState<WeatherPoint>({ kind: "grid" });
  const [spacingOpen, setSpacingOpen] = useState(false);
  const [draftVine, setDraftVine] = useState(vineFtText);
  const [draftRow, setDraftRow] = useState(rowFtText);
  const [counts, setCounts] = useState<(number | null)[]>([]);
  const [active, setActive] = useState(0);
  const [error, setError] = useState("");
  const [capNote, setCapNote] = useState("");
  const [busy, setBusy] = useState(false);
  const countsStale = useRef(true);
  const rowRefs = useRef<(HTMLInputElement | null)[]>([]);
  const rowsN = /^\d+$/.test(rowsText.trim()) ? Number(rowsText.trim()) : null;
  const vinesN = /^\d+$/.test(vinesText.trim()) ? Number(vinesText.trim()) : null;
  const vineFtN = Number(vineFtText.trim());
  const rowFtN = Number(rowFtText.trim());
  const rowsOk = rowsN != null && rowsN >= 1 && rowsN <= FIELD_SIZE_CAP;
  const vinesOk = vinesN != null && vinesN >= 1 && vinesN <= FIELD_SIZE_CAP;
  const vineOk = vineFtText.trim() !== "" && Number.isFinite(vineFtN) && vineFtN >= 1 && vineFtN <= 30;
  const rowOk = rowFtText.trim() !== "" && Number.isFinite(rowFtN) && rowFtN >= 1 && rowFtN <= 30;
  const rowsDraw = Math.min(80, Math.max(1, rowsN != null && rowsN > 0 ? rowsN : 1));
  const vinesDraw = Math.min(120, Math.max(1, vinesN != null && vinesN > 0 ? vinesN : 1));
  const spots = rowsOk && vinesOk ? rowsN * vinesN : null;
  const headlandFt = doc?.headlandFt ?? settings.headlandFt;
  const acres = spots != null && vineOk && rowOk ? fieldAcresPreview(rowsN!, vinesN!, rowFtN, vineFtN, headlandFt) : null;
  const trimmed = name.trim();
  const taken = trimmed.length > 0 && fieldNameTaken(names.map((item, index) => ({ id: String(index), name: item })), trimmed);
  const nameOk = trimmed.length >= 1 && trimmed.length <= FIELD_NAME_MAX && !taken;
  const countsOk = counts.length >= 1 && counts.length <= FIELD_SIZE_CAP && counts.every((count) => count != null && Number.isInteger(count) && count >= 1 && count <= FIELD_SIZE_CAP);
  const vineTotal = counts.reduce((sum: number, count) => sum + (count ?? 0), 0);
  const maxCount = countsOk ? Math.max(...(counts as number[])) : 1;
  const countAcres = countsOk && vineOk && rowOk
    ? fieldAcres({
      rows: counts.length,
      vinesPerRow: maxCount,
      vineFt: vineFtN,
      rowFt: rowFtN,
      edges: (counts as number[]).map((end) => ({ start: 1, end, startLocked: false, endLocked: false })),
      states: Array.from({ length: counts.length * maxCount }, () => "vacant" as const),
    })
    : null;
  const stepInt = (text: string, delta: number, max: number) => {
    const n = /^\d+$/.test(text.trim()) ? Number(text.trim()) : 1;
    return String(clampInt(n + delta, 1, max));
  };
  const stepUp = (text: string, max: number, note: string) => {
    const n = /^\d+$/.test(text.trim()) ? Number(text.trim()) : 1;
    if (n >= max) {
      setCapNote(note);
      return text;
    }
    setCapNote("");
    return String(clampInt(n + 1, 1, max));
  };
  const stepHalf = (text: string, delta: number) => {
    const n = Number(text.trim());
    const base = Number.isFinite(n) ? n : 1;
    const next = Math.round((base + delta) * 2) / 2;
    return String(Math.min(30, Math.max(1, next)));
  };
  const markSteppers = () => { countsStale.current = true; };
  const nameNext = () => {
    const label = name.trim();
    if (!label || label.length > FIELD_NAME_MAX) {
      setError("Name must be 1 to 60 characters.");
      return;
    }
    if (fieldNameTaken(names.map((item, index) => ({ id: String(index), name: item })), label)) {
      setError("A field already uses that name.");
      return;
    }
    if (zip.trim() && !/^\d{5}$/.test(zip.trim())) {
      setError("ZIP is 5 digits.");
      return;
    }
    setError("");
    setStep(2);
  };
  const openCounts = () => {
    if (!rowsOk || !vinesOk || rowsN == null || vinesN == null) {
      setError("Rows and vines are 1 to 120.");
      setStep("4a");
      return;
    }
    setError("");
    setCounts((current) => {
      if (!countsStale.current && current.length === rowsN) return current;
      return Array.from({ length: rowsN }, () => vinesN);
    });
    countsStale.current = false;
    setActive(0);
    setStep("4b");
  };
  const backToLayout = () => {
    const good = counts.filter((count): count is number => count != null && count >= 1);
    const max = good.length ? Math.max(...good) : (vinesN ?? 1);
    setRowsText(String(Math.max(1, Math.min(FIELD_SIZE_CAP, counts.length || 1))));
    setVinesText(String(Math.max(1, Math.min(FIELD_SIZE_CAP, max))));
    countsStale.current = false;
    setError("");
    setStep(2);
  };
  const back = () => {
    if (step === 1) onCancel();
    else if (step === 2) setStep(1);
    else if (step === "4a") setStep(2);
    else backToLayout();
  };
  useBackLayer("sheet", true, back);
  const setCount = (index: number, value: number | null) => {
    countsStale.current = false;
    setCounts((current) => current.map((count, at) => (at === index ? value : count)));
  };
  const bump = (delta: number) => {
    const current = counts[active];
    const base = current == null ? (delta > 0 ? 0 : 1) : current;
    if (delta > 0 && base >= FIELD_SIZE_CAP) {
      setCapNote("Max 120 vines per row.");
      return;
    }
    setCapNote("");
    setCount(active, clampInt(base + delta, 1, FIELD_SIZE_CAP));
  };
  const create = (rowCounts?: number[]) => {
    setError("");
    if (zip.trim() && !/^\d{5}$/.test(zip.trim())) {
      setError("ZIP is 5 digits.");
      return;
    }
    const rows = rowCounts ? rowCounts.length : (rowsN ?? 12);
    const vinesPerRow = rowCounts ? Math.max(...rowCounts) : (vinesN ?? 20);
    if (!vineOk || !rowOk) return;
    const finish = (lat: number | null, lon: number | null, timezone: string, weatherZip: string | null, weatherPoint: WeatherPoint) => {
      onCreate({
        name: name.trim(),
        rows,
        vinesPerRow,
        vineFt: vineFtN,
        rowFt: rowFtN,
        headlandFt: doc?.headlandFt ?? settings.headlandFt,
        lat,
        lon,
        elevationFt: null,
        weatherZip,
        timezone: timezone || settings.timezone,
        property: inheritProperty(doc?.property),
        weatherPoint,
        ...(rowCounts ? { rowCounts } : {}),
      });
      setBusy(false);
    };
    setBusy(true);
    let weatherPoint: WeatherPoint = { kind: "grid" };
    if (point.kind === "azmet") {
      const station = azmetById(point.id);
      if (!station) {
        setBusy(false);
        setError("That station code was not found.");
        return;
      }
      weatherPoint = { kind: "azmet", id: station.id };
    } else if (point.kind === "asos") {
      weatherPoint = { kind: "asos", id: point.id, name: point.name, lat: point.lat, lon: point.lon };
    }
    const zipValue = zip.trim();
    const fallbackTimezone = doc?.timezone || settings.timezone;
    void newFieldCreateOps(doc, {
      name: name.trim(),
      zip: zipValue || null,
      weatherPoint,
    }).then((built) => {
      const timezone = built.lat != null && built.lon != null ? guessTimezone(built.lat, built.lon) : fallbackTimezone;
      finish(built.lat, built.lon, timezone, zipValue || null, weatherPoint);
    }).catch(() => {
      finish(null, null, fallbackTimezone, zipValue || null, weatherPoint);
    });
  };
  const dot = step === 1 ? 0 : step === 2 ? 1 : 2;
  const spacingLabel = `${vineOk ? vineFtN : vineFtText} ft vines · ${rowOk ? rowFtN : rowFtText} ft rows`;
  return (
    <div className="nf-screen" role="dialog" aria-modal="true" aria-label="New field">
      <header className="fx-bar">
        <button type="button" className="fx-back" aria-label="Back" onClick={back}><ChevronLeft size={22} /></button>
        <div className="fx-titles">
          <h1>New field</h1>
          {step === "4a" ? <p className="nf-sub">Quick rows</p> : null}
          {step === "4b" ? <p className="nf-sub">Count each row</p> : null}
        </div>
        <span className="nf-dots" aria-hidden="true">
          <i className={dot === 0 ? "is-on" : ""} />
          <i className={dot === 1 ? "is-on" : ""} />
          <i className={dot === 2 ? "is-on" : ""} />
        </span>
      </header>
      <div className="fx-body">
        {step === 1 ? (
          <div data-step="name">
            <label className="fx-line"><span>Name</span><input aria-label="Name" maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label>
            {!nameOk && trimmed.length > FIELD_NAME_MAX ? <p className="nf-cap">Name must be 1 to 60 characters.</p> : null}
            {taken ? <p className="nf-cap">A field already uses that name.</p> : null}
            <StationEditor point={point} zip={zip} lat={doc?.lat ?? null} lon={doc?.lon ?? null} noneLabel="Area" onChange={setPoint} />
            <label className="fx-line">
              <MapPin size={18} aria-hidden="true" />
              <span>ZIP</span>
              <input aria-label="ZIP" inputMode="numeric" maxLength={5} placeholder="e.g. 85001" value={zip} onChange={(event) => setZip(event.target.value)} />
              <em className="nf-pill">heads-up only</em>
            </label>
            <p className="nf-cap">Either one can wait. Set it later in Field setup.</p>
            {error ? <p className="nf-cap">{error}</p> : null}
          </div>
        ) : null}
        {step === 2 ? (
          <div data-step="layout">
            <p className="nf-label">Layout</p>
            <div className="nf-choice is-on">
              <i className="nf-ico"><AlignJustify size={18} /></i>
              <span>
                <b>Quick rows</b>
                <small>Number of rows and your longest row. Short rows are fixed after.</small>
              </span>
              <Check size={18} aria-hidden="true" />
            </div>
            <button type="button" className="nf-quiet" onClick={openCounts}>
              <i className="nf-ico"><List size={18} /></i>
              <span>
                <b>Rows uneven? Count each row</b>
                <small>Type how many vines are in each row</small>
              </span>
              <ChevronRight size={16} />
            </button>
          </div>
        ) : null}
        {step === "4a" ? (
          <div data-step="quick">
            <div className="nf-grid">
              <Stepper label="Number of rows" inputMode="numeric" value={rowsText} onChange={(value) => { markSteppers(); setCapNote(""); setRowsText(value); }} onLess={() => { markSteppers(); setCapNote(""); setRowsText(stepInt(rowsText, -1, FIELD_SIZE_CAP)); }} onMore={() => { markSteppers(); setRowsText(stepUp(rowsText, FIELD_SIZE_CAP, "Max 120 rows.")); }} />
              <Stepper label="Vines in your longest row" inputMode="numeric" value={vinesText} onChange={(value) => { markSteppers(); setCapNote(""); setVinesText(value); }} onLess={() => { markSteppers(); setCapNote(""); setVinesText(stepInt(vinesText, -1, FIELD_SIZE_CAP)); }} onMore={() => { markSteppers(); setVinesText(stepUp(vinesText, FIELD_SIZE_CAP, "Max 120 vines per row.")); }} />
              <Stepper label="Vine spacing (ft)" inputMode="decimal" value={vineFtText} onChange={setVineFtText} onLess={() => setVineFtText(stepHalf(vineFtText, -0.5))} onMore={() => setVineFtText(stepHalf(vineFtText, 0.5))} />
              <Stepper label="Row spacing (ft)" inputMode="decimal" value={rowFtText} onChange={setRowFtText} onLess={() => setRowFtText(stepHalf(rowFtText, -0.5))} onMore={() => setRowFtText(stepHalf(rowFtText, 0.5))} />
            </div>
            {!rowsOk || !vinesOk ? <p className="nf-cap">Rows and vines are 1 to 120.</p> : null}
            {capNote ? <p className="nf-cap">{capNote}</p> : null}
            {!vineOk || !rowOk ? <p className="nf-cap">Spacing is 1 to 30 ft.</p> : null}
            <div className="nf-preview-wrap">
              <GridPreview rows={rowsDraw} vines={vinesDraw} />
              <p className="nf-sum"><b>{rowsText || "–"}</b> rows × <b>{vinesText || "–"}</b> vines{spots != null ? ` · ${spots.toLocaleString("en-US")} spots` : ""}{acres != null ? ` · ${acres.toFixed(2)} ac est.` : ""}</p>
            </div>
            <p className="nf-cap">Shorter rows? Move row ends once the field is made.</p>
            {error ? <p className="nf-cap">{error}</p> : null}
          </div>
        ) : null}
        {step === "4b" ? (
          <div data-step="count">
            <button type="button" className="fx-line nf-spacing" onClick={() => { setDraftVine(vineFtText); setDraftRow(rowFtText); setSpacingOpen(true); }}>
              <span>Spacing</span>
              <b>{spacingLabel}</b>
              <ChevronRight size={16} />
            </button>
            <div className="nf-preview-wrap">
              <GridPreview rows={Math.max(1, counts.length)} vines={Math.max(1, maxCount)} ends={counts.map((count) => count ?? 0)} />
              <p className="nf-sum"><b>{counts.length}</b> rows · <b>{vineTotal.toLocaleString("en-US")}</b> vines{countAcres != null ? ` · ${countAcres.toFixed(2)} ac est.` : ""}</p>
            </div>
            <div className="nf-rows">
              {counts.map((count, index) => {
                const on = index === active;
                return on ? (
                  <div key={index} className="nf-rowline is-on">
                    <b>Row {index + 1}</b>
                    {index > 0 ? (
                      <button type="button" className="nf-same" onClick={() => setCount(index, counts[index - 1] ?? null)}>Same as above</button>
                    ) : <span />}
                    <button type="button" aria-label={`Less row ${index + 1}`} onClick={() => bump(-1)}>–</button>
                    <input
                      ref={(node) => { rowRefs.current[index] = node; }}
                      aria-label={`Row ${index + 1}`}
                      inputMode="numeric"
                      value={count == null ? "" : String(count)}
                      onChange={(event) => {
                        const raw = event.target.value.trim();
                        if (raw === "") setCount(index, null);
                        else if (/^\d+$/.test(raw)) setCount(index, Number(raw));
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter") return;
                        event.preventDefault();
                        const next = Math.min(counts.length - 1, index + 1);
                        setActive(next);
                        rowRefs.current[next]?.focus();
                      }}
                    />
                    <button type="button" aria-label={`More row ${index + 1}`} onClick={() => bump(1)}>+</button>
                  </div>
                ) : (
                  <button key={index} type="button" className="nf-rowline" onClick={() => setActive(index)}>
                    <span>Row {index + 1}</span>
                    <em>{count == null ? "–" : count}</em>
                  </button>
                );
              })}
              <div className="nf-rowops">
                <button type="button" onClick={() => {
                  if (counts.length >= FIELD_SIZE_CAP) {
                    setCapNote("Max 120 rows.");
                    return;
                  }
                  setCapNote("");
                  const last = counts[counts.length - 1] ?? 1;
                  setCounts((current) => [...current, last]);
                  setActive(counts.length);
                  countsStale.current = false;
                }}>+ Add row</button>
                <button type="button" disabled={counts.length <= 1} onClick={() => {
                  if (counts.length <= 1) return;
                  setCounts((current) => current.slice(0, -1));
                  setActive((index) => Math.min(index, counts.length - 2));
                  countsStale.current = false;
                }}>Remove last row</button>
              </div>
            </div>
            {!countsOk ? <p className="nf-cap">Each row is 1 to 120 vines.</p> : null}
            {capNote ? <p className="nf-cap">{capNote}</p> : null}
            {!vineOk || !rowOk ? <p className="nf-cap">Spacing is 1 to 30 ft.</p> : null}
            {error ? <p className="nf-cap">{error}</p> : null}
          </div>
        ) : null}
      </div>
      <div className="fx-foot">
        {step === 1 ? (
          <button type="button" className="btn btn-primary btn-lg fx-save" disabled={!nameOk} onClick={nameNext}>Next</button>
        ) : null}
        {step === 2 ? (
          <button type="button" className="btn btn-primary btn-lg fx-save" onClick={() => { setError(""); setStep("4a"); }}>Next</button>
        ) : null}
        {step === "4a" ? (
          <button type="button" className="btn btn-primary btn-lg fx-save" disabled={busy || !rowsOk || !vinesOk || !vineOk || !rowOk} onClick={() => create()}>Create field</button>
        ) : null}
        {step === "4b" ? (
          <button type="button" className="btn btn-primary btn-lg fx-save" disabled={busy || !countsOk || !vineOk || !rowOk} onClick={() => { if (countsOk) create(counts as number[]); }}>Create field</button>
        ) : null}
      </div>
      {spacingOpen ? (
        <Sheet title="Spacing" gold short onClose={() => setSpacingOpen(false)} footer={<button type="button" className="btn btn-primary btn-lg" onClick={() => {
          const vine = Number(draftVine.trim());
          const row = Number(draftRow.trim());
          const ok = draftVine.trim() !== "" && draftRow.trim() !== "" && Number.isFinite(vine) && Number.isFinite(row) && vine >= 1 && vine <= 30 && row >= 1 && row <= 30;
          if (!ok) {
            setError("Spacing is 1 to 30 ft.");
            return;
          }
          setError("");
          setVineFtText(draftVine.trim());
          setRowFtText(draftRow.trim());
          setSpacingOpen(false);
        }}>Save</button>}>
          <Stepper label="Vine spacing (ft)" inputMode="decimal" value={draftVine} onChange={setDraftVine} onLess={() => setDraftVine(stepHalf(draftVine, -0.5))} onMore={() => setDraftVine(stepHalf(draftVine, 0.5))} />
          <Stepper label="Row spacing (ft)" inputMode="decimal" value={draftRow} onChange={setDraftRow} onLess={() => setDraftRow(stepHalf(draftRow, -0.5))} onMore={() => setDraftRow(stepHalf(draftRow, 0.5))} />
          {error ? <p className="nf-cap">{error}</p> : null}
        </Sheet>
      ) : null}
    </div>
  );
}
