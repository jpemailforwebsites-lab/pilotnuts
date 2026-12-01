import { useEffect, useRef, useState, type ReactNode } from "react";
import { AZMET_STATIONS, azmetById } from "@/lib/field/azmet";
import { autoEdges, expandField, FIELD_NAME_MAX, FIELD_SIZE_CAP, renumberWarning } from "@/lib/field/doc";
import { countCells, displayAcres, formatFixed, percentOf, selectionAcres, statusShares } from "@/lib/field/math";
import type { BookSettings, Edge, FieldDoc, WeatherPoint } from "@/lib/field/types";
import { TIMEZONES } from "@/lib/field/types";
import { acresToArea, areaSuffix, formatClock, formatDay, formatMonthDay, ftToLength, isMonthDay, lengthSuffix, lengthToFt, validRowFt, validVineFt } from "@/lib/field/units";
import { loadReminderPrefs, saveReminderPrefs } from "@/lib/field/notify";
import { resolvePlace } from "@/lib/field/weather-server";
import type { RejectedEdit } from "@/lib/sync/local";
import { Check, CircleHelp, Trash2, X } from "lucide-react";
import { useBackLayer } from "./use-back";

export type PlaceDraft = {
  lat: string;
  lon: string;
  zip: string;
  elevation: string;
  timezone: string;
  stationId: string;
};

export function Sheet({
  title,
  onClose,
  children,
  footer,
  short = false,
  hug = false,
  backOnly = false,
  gold = false,
  create = false,
  readOnly = false,
  className = "",
  aside,
  guard = true,
  headAction,
  bodyClassName = "",
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  short?: boolean;
  /** Size the sheet to its content so a short form has no empty band. */
  hug?: boolean;
  backOnly?: boolean;
  gold?: boolean;
  create?: boolean;
  /** Read-only sheet: no footer at all (X, Esc, scrim and swipe close it), like Build's X. */
  readOnly?: boolean;
  className?: string;
  aside?: ReactNode;
  /** False when the URL hash is already the history entry for this sheet. */
  guard?: boolean;
  /** Optional control in the header, immediately before Close. Weather uses it for Refresh. */
  headAction?: ReactNode;
  bodyClassName?: string;
}) {
  useBackLayer("sheet", guard, onClose);
  const offset = useRef(0);
  const startY = useRef(0);
  const dragging = useRef(false);
  const [shift, setShift] = useState(0);
  const [live, setLive] = useState(false);
  const move = (clientY: number) => {
    const next = Math.max(0, clientY - startY.current);
    offset.current = next;
    setShift(next);
  };
  const end = () => {
    if (!dragging.current) return;
    dragging.current = false;
    setLive(false);
    if (offset.current > 120) onClose();
    else {
      offset.current = 0;
      setShift(0);
    }
  };
  return (
    <div className="scrim is-open" onClick={onClose} role="presentation">
      <div
        className={[create ? "fv-sheet is-open is-create" : hug ? "fv-sheet is-open is-hug" : short ? "fv-sheet is-open is-short" : "fv-sheet is-open is-tall", className].filter(Boolean).join(" ")}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        style={{ transform: shift ? `translateY(${shift}px)` : undefined, transition: live ? "none" : "transform 180ms ease" }}
      >
        <div
          className="fv-sheet-handle"
          onPointerDown={(event) => {
            dragging.current = true;
            startY.current = event.clientY;
            setLive(true);
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => { if (dragging.current) move(event.clientY); }}
          onPointerUp={end}
          onPointerCancel={end}
        />
        <div className="fv-sheet-head">
          <h2 className={gold ? "fv-sheet-title is-gold" : "fv-sheet-title"}>{title}</h2>
          {aside}
          {headAction}
          <button type="button" className="fv-sheet-close" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className={["fv-sheet-body", bodyClassName].filter(Boolean).join(" ")} style={readOnly ? { paddingBottom: "calc(var(--sp-4) + var(--safe-bottom))" } : undefined}>{children}</div>
        {readOnly ? null : <div className="fv-sheet-foot">
          {footer ?? (backOnly ? (
            <button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button>
          ) : (
            <>
              <button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button>
              <button type="button" className="btn btn-primary btn-lg" onClick={onClose}>Save</button>
            </>
          ))}
        </div>}
      </div>
    </div>
  );
}

export function Confirm({
  title,
  body,
  confirm = "Delete",
  cancel = "Back",
  tone,
  onCancel,
  onConfirm,
}: {
  title: string;
  body: string;
  confirm?: string;
  cancel?: string;
  tone?: "signout";
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useBackLayer("pop", true, onCancel);
  const signout = tone === "signout";
  return (
    <div className="scrim is-open" onClick={onCancel} role="presentation">
      <div className={signout ? "dialog is-signout" : "dialog"} role="alertdialog" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <h2>{title}</h2>
        <p>{body}</p>
        <div className="dialog-foot">
          <button type="button" className={signout ? "am-stay" : "btn btn-ghost btn-lg"} onClick={onCancel}>{cancel}</button>
          <button type="button" className={signout ? "am-go" : "btn btn-destructive btn-lg"} onClick={onConfirm}>
            {signout ? null : <Trash2 size={18} aria-hidden="true" />}
            {confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Hint({ label, text, children }: { label: string; text: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  useBackLayer("pop", open, () => setOpen(false));
  return (
    <span className="hint-wrap">
      <button type="button" className="hint-btn" aria-expanded={open} aria-label={label} onClick={() => setOpen((value) => !value)}>
        <CircleHelp size={24} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {open ? <span className="hint-pop">{text}{children}</span> : null}
    </span>
  );
}

export function DateField({
  value,
  onChange,
  disabled,
  max,
  face,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  max?: string;
  face?: string;
}) {
  const shown = face ?? (/^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDay(value) : "Pick a date");
  return (
    <span className="date-field">
      <span className="date-face">{shown}</span>
      <input className="field-input" type="date" value={value} max={max} disabled={disabled} aria-label={shown} onChange={(event) => onChange(event.target.value)} />
    </span>
  );
}

export function TimeField({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const shown = value ? formatClock(value) : "Pick a time";
  return (
    <span className="date-field">
      <span className="date-face">{shown}</span>
      <input className="field-input" type="time" value={value} disabled={disabled} aria-label={shown} onChange={(event) => onChange(event.target.value)} />
    </span>
  );
}

export function Wizard({
  settings,
  onCancel,
  onCreate,
}: {
  settings: BookSettings;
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
    weatherPoint: WeatherPoint;
    property: string;
  }) => void;
}) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [vineyard, setVineyard] = useState("");
  const [rows, setRows] = useState("12");
  const [vines, setVines] = useState("20");
  const [vine, setVine] = useState(String(ftToLength(6, settings.lengthUnit)));
  const [row, setRow] = useState(String(ftToLength(10, settings.lengthUnit)));
  const [headland, setHeadland] = useState(String(ftToLength(settings.headlandFt, settings.lengthUnit)));
  const [place, setPlace] = useState<PlaceDraft>({ lat: "", lon: "", zip: "", elevation: "", timezone: settings.timezone, stationId: "" });
  const [error, setError] = useState("");
  const unit = lengthSuffix(settings.lengthUnit);
  const titles = ["Name the field", "Set the grid", "Spacing", "Location"];
  const next = () => {
    setError("");
    if (step === 0) {
      if (!name.trim() || name.trim().length > FIELD_NAME_MAX) { setError("Name the field in 60 characters or fewer."); return; }
      if (vineyard.trim().length > 40) { setError("Keep the vineyard name to 40 characters."); return; }
    }
    if (step === 1) {
      const rowN = Number(rows);
      const vineN = Number(vines);
      if (!Number.isInteger(rowN) || rowN < 1 || rowN > FIELD_SIZE_CAP || !Number.isInteger(vineN) || vineN < 1 || vineN > FIELD_SIZE_CAP) {
        setError("Rows and vines are 1 to 120.");
        return;
      }
    }
    if (step === 2) {
      const vineFt = lengthToFt(Number(vine), settings.lengthUnit);
      const rowFt = lengthToFt(Number(row), settings.lengthUnit);
      const headlandFt = lengthToFt(Number(headland), settings.lengthUnit);
      if (!validVineFt(vineFt)) { setError(`Vine spacing is 1 to 30 ${unit}, in half steps.`); return; }
      if (!validRowFt(rowFt)) { setError(`Row spacing is 1 to 30 ${unit}.`); return; }
      if (!Number.isFinite(headlandFt) || headlandFt < 0) { setError("Headland is zero or more."); return; }
    }
    if (step < 3) setStep(step + 1);
    else {
      const vineFt = lengthToFt(Number(vine), settings.lengthUnit);
      const rowFt = lengthToFt(Number(row), settings.lengthUnit);
      const headlandFt = lengthToFt(Number(headland), settings.lengthUnit);
      const lat = place.lat.trim() ? Number(place.lat) : null;
      const lon = place.lon.trim() ? Number(place.lon) : null;
      const elevationFt = place.elevation.trim() ? Number(place.elevation) : null;
      onCreate({
        name: name.trim(),
        property: vineyard.trim(),
        rows: Number(rows),
        vinesPerRow: Number(vines),
        vineFt,
        rowFt,
        headlandFt,
        lat: lat != null && Number.isFinite(lat) ? lat : null,
        lon: lon != null && Number.isFinite(lon) ? lon : null,
        elevationFt: elevationFt != null && Number.isFinite(elevationFt) ? elevationFt : null,
        weatherZip: place.zip.trim() ? place.zip.trim() : null,
        timezone: place.timezone.trim() || settings.timezone,
        weatherPoint: place.stationId ? { kind: "azmet", id: place.stationId } : { kind: "grid" },
      });
    }
  };
  return (
    <Sheet
      title={titles[step]}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={() => (step === 0 ? onCancel() : setStep(step - 1))}>Back</button>
          <button type="button" className="btn btn-primary btn-lg" onClick={next}>{step === 3 ? "Save" : "Save"}</button>
        </>
      }
    >
      {step === 0 ? (
        <>
          <label className="stack">
            <span className="field-label">Field name</span>
            <input className="field-input" maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="stack">
            <span className="field-label">Vineyard</span>
            <input className="field-input" maxLength={40} value={vineyard} onChange={(event) => setVineyard(event.target.value)} placeholder="Unnamed vineyard" />
          </label>
        </>
      ) : null}
      {step === 1 ? (
        <div className="pair">
          <label className="stack"><span className="field-label">Rows</span><input className="field-input" inputMode="numeric" value={rows} onChange={(event) => setRows(event.target.value)} /></label>
          <label className="stack"><span className="field-label">Vines per row</span><input className="field-input" inputMode="numeric" value={vines} onChange={(event) => setVines(event.target.value)} /></label>
        </div>
      ) : null}
      {step === 2 ? (
        <>
          <label className="stack"><span className="field-label">Vine spacing ({unit})</span><input className="field-input" inputMode="decimal" value={vine} onChange={(event) => setVine(event.target.value)} /></label>
          <label className="stack"><span className="field-label">Row spacing ({unit})</span><input className="field-input" inputMode="decimal" value={row} onChange={(event) => setRow(event.target.value)} /></label>
          <label className="stack"><span className="field-label">Headland ({unit})</span><input className="field-input" inputMode="decimal" value={headland} onChange={(event) => setHeadland(event.target.value)} /></label>
        </>
      ) : null}
      {step === 3 ? <PlaceFields draft={place} onChange={setPlace} /> : null}
      {error ? <p className="note warn">{error}</p> : null}
    </Sheet>
  );
}

export function PlaceFields({
  draft,
  onChange,
  disabled = false,
}: {
  draft: PlaceDraft;
  onChange: (next: PlaceDraft) => void;
  disabled?: boolean;
}) {
  const [note, setNote] = useState("");
  const patch = (part: Partial<PlaceDraft>) => onChange({ ...draft, ...part });
  const lookup = () => {
    const lat = draft.lat.trim() ? Number(draft.lat) : null;
    const lon = draft.lon.trim() ? Number(draft.lon) : null;
    void resolvePlace({ data: { lat, lon, zip: draft.zip.trim() || null } }).then((hit) => {
      if (!hit.ok) { setNote(hit.reason); return; }
      setNote("");
      patch({
        lat: String(hit.lat),
        lon: String(hit.lon),
        elevation: hit.elevationFt == null ? draft.elevation : String(hit.elevationFt),
        timezone: hit.timezone,
      });
    }).catch(() => setNote("Could not look up that place."));
  };
  return (
    <div className="stack">
      <label className="stack">
        <span className="field-label">ZIP</span>
        <input className="field-input" inputMode="numeric" maxLength={10} disabled={disabled} value={draft.zip} onChange={(event) => patch({ zip: event.target.value })} />
      </label>
      <div className="pair">
        <label className="stack"><span className="field-label">Latitude</span><input className="field-input" inputMode="decimal" disabled={disabled} value={draft.lat} onChange={(event) => patch({ lat: event.target.value })} /></label>
        <label className="stack"><span className="field-label">Longitude</span><input className="field-input" inputMode="decimal" disabled={disabled} value={draft.lon} onChange={(event) => patch({ lon: event.target.value })} /></label>
      </div>
      <label className="stack">
        <span className="field-label">Elevation (ft)</span>
        <input className="field-input" inputMode="decimal" disabled={disabled} value={draft.elevation} onChange={(event) => patch({ elevation: event.target.value })} />
      </label>
      <label className="stack">
        <span className="field-label">Time zone</span>
        <select className="field-input" disabled={disabled} value={draft.timezone} onChange={(event) => patch({ timezone: event.target.value })}>
          {draft.timezone && !(TIMEZONES as readonly string[]).includes(draft.timezone) ? <option value={draft.timezone}>{draft.timezone}</option> : null}
          {TIMEZONES.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
        </select>
      </label>
      <label className="stack">
        <span className="field-label">AZMET station</span>
        <select className="field-input" disabled={disabled} value={draft.stationId} onChange={(event) => {
          const stationId = event.target.value;
          const station = stationId ? azmetById(stationId) : null;
          patch(station ? { stationId, lat: String(station.lat), lon: String(station.lon) } : { stationId });
        }}>
          <option value="">Grid at this place</option>
          {AZMET_STATIONS.map((station) => <option key={station.id} value={station.id}>{station.name}</option>)}
        </select>
      </label>
      {disabled ? null : <button type="button" className="btn secondary" onClick={lookup}>Look up ZIP</button>}
      {note ? <p className="note warn">{note}</p> : null}
    </div>
  );
}

export function SettingsPanel({
  settings,
  editor,
  onClose,
  onSave,
  extra,
}: {
  settings: BookSettings;
  editor: boolean;
  onClose: () => void;
  onSave: (next: BookSettings) => void;
  extra?: ReactNode;
}) {
  const [draft, setDraft] = useState(settings);
  const [error, setError] = useState("");
  const patch = (part: Partial<BookSettings>) => setDraft({ ...draft, ...part });
  return (
    <Sheet
      title="Settings"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button>
          {editor ? (
            <button type="button" className="btn btn-primary btn-lg" onClick={() => {
              if (!draft.timezone.trim()) { setError("Pick a time zone."); return; }
              onSave(draft);
            }}>Save</button>
          ) : null}
        </>
      }
    >
      <label className="stack">
        <span>Time zone, if a field has no location yet</span>
        <select className="field-input" value={draft.timezone} disabled={!editor} onChange={(event) => patch({ timezone: event.target.value })}>
          {(TIMEZONES as readonly string[]).includes(draft.timezone) ? null : <option value={draft.timezone}>{draft.timezone}</option>}
          {TIMEZONES.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
        </select>
      </label>
      <Choice label="Area" value={draft.areaUnit} options={["acres", "ha"]} disabled={!editor} onChange={(areaUnit) => patch({ areaUnit: areaUnit as BookSettings["areaUnit"] })} />
      <Choice label="Volume" value={draft.volumeUnit} options={["gal", "L"]} disabled={!editor} onChange={(volumeUnit) => patch({ volumeUnit: volumeUnit as BookSettings["volumeUnit"] })} />
      <Choice label="Temperature" value={draft.tempUnit} options={["F", "C"]} disabled={!editor} onChange={(tempUnit) => patch({ tempUnit: tempUnit as BookSettings["tempUnit"] })} />
      <Choice label="Length" value={draft.lengthUnit} options={["ft", "m"]} disabled={!editor} onChange={(lengthUnit) => patch({ lengthUnit: lengthUnit as BookSettings["lengthUnit"] })} />
      <label className="stack">
        <span className="field-label">Water season starts</span>
        <DateField
          disabled={!editor}
          value={`${new Date().getFullYear()}-${draft.waterSeasonStart}`}
          onChange={(value) => {
            const monthDay = value.slice(5);
            if (isMonthDay(monthDay)) patch({ waterSeasonStart: monthDay });
          }}
        />
        <span className="t-caption">Shows as {formatMonthDay(draft.waterSeasonStart)}. Repeats every year.</span>
      </label>
      <label className="stack">
        <span className="field-label">Hours season starts</span>
        <DateField
          disabled={!editor}
          value={`${new Date().getFullYear()}-${draft.laborSeasonStart}`}
          onChange={(value) => {
            const monthDay = value.slice(5);
            if (isMonthDay(monthDay)) patch({ laborSeasonStart: monthDay });
          }}
        />
        <span className="t-caption">Shows as {formatMonthDay(draft.laborSeasonStart)}. Repeats every year.</span>
      </label>
      <label className="stack">
        <span>Default headland ({lengthSuffix(draft.lengthUnit)})</span>
        <input
          className="field-input"
          inputMode="decimal"
          disabled={!editor}
          value={String(ftToLength(draft.headlandFt, draft.lengthUnit))}
          onChange={(event) => {
            const feet = lengthToFt(Number(event.target.value), draft.lengthUnit);
            if (Number.isFinite(feet)) patch({ headlandFt: feet });
          }}
        />
      </label>
      <ReminderSetup />
      {extra}
      {error ? <p className="note warn">{error}</p> : null}
      {editor ? null : <p className="note">View only. An editor can change the book.</p>}
    </Sheet>
  );
}

export function ReminderSetup() {
  const [email, setEmail] = useState("");
  const [mailOn, setMailOn] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    const prefs = loadReminderPrefs();
    setEmail(prefs.email);
    setMailOn(prefs.emailOn);
  }, []);
  return (
    <div className="stack">
      <h3 className="section">Reminders</h3>
      <button
        type="button"
        className="btn secondary"
        onClick={() => {
          if (typeof Notification === "undefined") {
            setNote("This browser does not show push alerts.");
            return;
          }
          void Notification.requestPermission().then((result) => {
            setNote(result === "granted" ? "Push is allowed." : "Push stays off until the browser allows it.");
          });
        }}
      >
        Allow push
      </button>
      <label className="stack">
        <span className="field-label">Email address</span>
        <input className="field-input" type="email" inputMode="email" value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>
      <button
        type="button"
        className="btn secondary"
        onClick={() => {
          const clean = email.trim();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
            setNote("Enter a full email address.");
            return;
          }
          saveReminderPrefs({ email: clean, emailOn: true });
          setMailOn(true);
          setNote(`Email is on for ${clean}.`);
        }}
      >
        {mailOn ? "Email on" : "Email me"}
      </button>
      {note ? <p className="t-caption">{note}</p> : null}
    </div>
  );
}

function Choice({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="stack">
      <span>{label}</span>
      <div className="segment" role="group" aria-label={label}>
        {options.map((option) => (
          <button key={option} type="button" disabled={disabled} className={option === value ? "on" : ""} onClick={() => onChange(option)}>
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

export function EdgesSheet({
  doc,
  editor,
  preview,
  onPreview,
  onSavePreview,
  onEdge,
  onClose,
}: {
  doc: FieldDoc;
  editor: boolean;
  preview: Edge[] | null;
  onPreview: (edges: Edge[] | null) => void;
  onSavePreview: () => void;
  onEdge: (row: number, patch: { start?: number; end?: number; startLocked?: boolean; endLocked?: boolean }) => string | null;
  onClose: () => void;
}) {
  const [error, setError] = useState("");
  const edges = preview ?? doc.edges;
  return (
    <Sheet
      title="Edges"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button>
          <button type="button" className="btn btn-primary btn-lg" disabled={!preview} onClick={onSavePreview}>Save</button>
        </>
      }
    >
      <p className="note">Posts mark the first and last vine in the row. A post will not cut a live, dead, or young vine.</p>
      {editor ? (
        <div className="row-actions">
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              const next = autoEdges(doc);
              if (next.changed.length === 0) setError("Fit to vines would not move a post.");
              else {
                setError("");
                onPreview(next.edges);
              }
            }}
          >
            Fit to vines
          </button>
          {preview ? <button type="button" className="btn" onClick={() => { onSavePreview(); setError(""); }}>Save posts</button> : null}
        </div>
      ) : null}
      {error ? <p className="note warn">{error}</p> : null}
      <ul className="plain edge-list">
        {edges.map((edge, index) => (
          <li key={index} className="rowcard">
            <strong>Row {index + 1}</strong>
            <span className="t-caption">First vine {edge.start} · last vine {edge.end}{edge.startLocked || edge.endLocked ? " · locked" : ""}</span>
            {editor && !preview ? (
              <div className="stepper">
                <button type="button" className="btn secondary" onClick={() => setError(onEdge(index + 1, { start: Math.max(1, edge.start - 1) }) ?? "")}>First −</button>
                <button type="button" className="btn secondary" onClick={() => setError(onEdge(index + 1, { start: Math.min(doc.vinesPerRow, edge.start + 1) }) ?? "")}>First +</button>
                <button type="button" className="btn secondary" onClick={() => setError(onEdge(index + 1, { end: Math.max(1, edge.end - 1) }) ?? "")}>Last −</button>
                <button type="button" className="btn secondary" onClick={() => setError(onEdge(index + 1, { end: Math.min(doc.vinesPerRow, edge.end + 1) }) ?? "")}>Last +</button>
                <button type="button" className="btn secondary" onClick={() => setError(onEdge(index + 1, { startLocked: !edge.startLocked, endLocked: !edge.endLocked }) ?? "")}>{edge.startLocked ? "Unlock" : "Lock"}</button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

export function ExpandSheet({
  doc,
  settings,
  onClose,
  onApply,
}: {
  doc: FieldDoc;
  settings: BookSettings;
  onClose: () => void;
  onApply: (spec: { top: number; bottom: number; start: number; end: number }) => string | null;
}) {
  const [top, setTop] = useState("0");
  const [bottom, setBottom] = useState("0");
  const [start, setStart] = useState("0");
  const [end, setEnd] = useState("0");
  const [error, setError] = useState("");
  const spec = {
    top: Number(top),
    bottom: Number(bottom),
    start: Number(start),
    end: Number(end),
  };
  const preview = [spec.top, spec.bottom, spec.start, spec.end].every((n) => Number.isInteger(n) && n >= 0) ? expandField(doc, spec) : { ok: false as const, reason: "" };
  const before = displayAcres(doc);
  const after = preview.ok ? displayAcres(preview.doc) : null;
  const unit = areaSuffix(settings.areaUnit);
  const warn = renumberWarning(spec);
  const save = () => {
    const reason = onApply(spec);
    setError(reason ?? "");
    if (!reason) onClose();
  };
  return (
    <Sheet
      title="Expand"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button>
          <button type="button" className="btn btn-primary btn-lg" onClick={save}>Save</button>
        </>
      }
    >
      <p className="note">New vines at the ends sit outside the posts until you move them, so they do not add acreage by themselves.</p>
      <div className="pair">
        <label className="stack"><span className="field-label">Rows above</span><input className="field-input" inputMode="numeric" value={top} onChange={(event) => setTop(event.target.value)} /></label>
        <label className="stack"><span className="field-label">Rows below</span><input className="field-input" inputMode="numeric" value={bottom} onChange={(event) => setBottom(event.target.value)} /></label>
        <label className="stack"><span className="field-label">Vines before</span><input className="field-input" inputMode="numeric" value={start} onChange={(event) => setStart(event.target.value)} /></label>
        <label className="stack"><span className="field-label">Vines after</span><input className="field-input" inputMode="numeric" value={end} onChange={(event) => setEnd(event.target.value)} /></label>
      </div>
      {after ? (
        <p className="t-caption">
          {formatFixed(acresToArea(before.acres, settings.areaUnit), 2)} {unit}
          {before.override ? " override" : ""} → {formatFixed(acresToArea(after.acres, settings.areaUnit), 2)} {unit}
        </p>
      ) : null}
      {warn ? <p className="note">{warn}</p> : null}
      {error ? <p className="note warn">{error}</p> : null}
    </Sheet>
  );
}

export function CountSheet({
  doc,
  keys,
  settings,
  onClose,
}: {
  doc: FieldDoc;
  keys: string[];
  settings: BookSettings;
  onClose: () => void;
}) {
  const c = countCells(doc, keys.length ? keys : undefined);
  const shares = statusShares(c);
  const shown = keys.length ? null : displayAcres(doc);
  const acres = keys.length ? selectionAcres(doc, keys) : (shown?.acres ?? 0);
  const unit = areaSuffix(settings.areaUnit);
  const rows = [
    { key: "live", label: "Live", count: c.live, share: ` · ${shares.live.text}%` },
    { key: "stunted", label: "Weak", count: c.stunted, share: ` · ${shares.stunted.text}%` },
    { key: "dead", label: "Dead", count: c.dead, share: ` · ${shares.dead.text}%` },
    { key: "baby", label: "Young", count: c.young, share: ` · ${shares.young.text}%` },
    { key: "vacant", label: "Empty", count: c.empty, share: ` · ${shares.empty.text}%` },
    { key: "planted", label: "Planted", count: c.live + c.stunted + c.young, share: ` · ${shares.planted.text}%` },
  ] as const;
  return (
    <Sheet
      title={keys.length ? "Box count" : "Count field"}
      onClose={onClose}
      readOnly
    >
      <p className="spread">
        <span className="t-caption">Not counted vines are left out of counts and acreage. Empty is one hollow ring.</span>
        <Hint label="What is Not counted?" text="Not counted is a vine spot left out of vine counts and acreage. Empty spots still count as places in the row. Every empty ring is the same size." />
      </p>
      <p className="spread">
        <span>Spaces</span>
        <span className="t-stat">{c.spaces.toLocaleString("en-US")}</span>
      </p>
      <p className="spread">
        <span>Vines (Live+Weak+Dead+Young)</span>
        <span className="t-stat">{c.vines.toLocaleString("en-US")}</span>
      </p>
      <ul className="plain">
        {rows.map((row) => (
          <li key={row.key} className="spread">
            <span><i className={`swatch swatch-${row.key}`} /> {row.label}</span>
            <span className="t-stat">{row.count.toLocaleString("en-US")}{row.share}</span>
          </li>
        ))}
      </ul>
      {c.outside > 0 ? (
        <p className="note">Outside row edges {c.outside.toLocaleString("en-US")}</p>
      ) : null}
      <p className="note">
        {percentOf(c.live, c.vines)}% live
      </p>
      <p className="note">
        {formatFixed(acresToArea(acres, settings.areaUnit), 2)} {unit}
        {shown?.override ? " · typed acres" : ""}
      </p>
    </Sheet>
  );
}

export function PendingSheet({
  ops,
  rejected,
  paused,
  reason,
  onRetry,
  onDiscard,
  onDismiss,
  onClose,
  labels,
  sourceLabel,
  applyTarget,
  onApplyHere,
}: {
  ops: { id: string; summary: string; reason?: string }[];
  rejected: RejectedEdit[];
  paused: boolean;
  reason: string;
  onRetry: () => void;
  onDiscard: () => void;
  onDismiss: (id: string) => void;
  onClose: () => void;
  labels: (id: string) => string;
  sourceLabel?: (item: RejectedEdit) => string;
  applyTarget?: { name: string } | null;
  onApplyHere?: (item: RejectedEdit) => string | null;
}) {
  const [askDiscard, setAskDiscard] = useState(false);
  const [askApply, setAskApply] = useState<RejectedEdit | null>(null);
  const [rejNote, setRejNote] = useState("");
  useBackLayer("pop", !!askApply && !!applyTarget, () => setAskApply(null));
  return (
    <>
      <Sheet
        title="Pending changes"
        onClose={onClose}
        footer={
          ops.length || rejected.length ? (
            <>
              <button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button>
              <button type="button" className="btn btn-primary btn-lg" onClick={onRetry}>Retry</button>
            </>
          ) : (
            <button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button>
          )
        }
      >
        {paused ? <p className="banner banner-danger">{reason}</p> : null}
        {ops.length === 0 ? (
          <div className="empty">
            <Check size={48} strokeWidth={1.75} aria-hidden="true" />
            <h3>Nothing waiting</h3>
            <p>Every change on this phone is already saved.</p>
          </div>
        ) : (
          <ul className="plain">{ops.map((op) => (
            <li key={op.id} className="rowcard">
              <strong>{op.summary || labels(op.id)}</strong>
              {op.reason ? <span className="t-caption">{op.reason}</span> : null}
            </li>
          ))}</ul>
        )}
        {ops.length ? (
          <button type="button" className="btn btn-destructive" onClick={() => setAskDiscard(true)}><Trash2 size={18} aria-hidden="true" />Discard pending changes</button>
        ) : null}
        {rejected.length ? (
          <>
            <h3 className="section">Rejected</h3>
            <ul className="plain">
              {rejected.map((item) => (
                <li key={item.id} className="rowcard">
                  <strong>{item.summary}</strong>
                  <span className="t-caption">{item.reason}</span>
                  {sourceLabel ? <span className="t-caption">{sourceLabel(item)}</span> : null}
                  {onApplyHere && applyTarget && item.op?.type === "paint"
                    && item.reason === "That field is not on this phone." ? (
                    <button type="button" className="btn secondary" style={{ minHeight: 44 }}
                      onClick={() => { setRejNote(""); setAskApply(item); }}>Apply to this field</button>
                  ) : null}
                  <button type="button" className="btn btn-destructive" onClick={() => onDismiss(item.id)}><Trash2 size={18} aria-hidden="true" />Discard</button>
                  <button type="button" className="text-btn" onClick={() => {
                    const text = JSON.stringify(item, null, 2);
                    const done = () => setRejNote("Copied details.");
                    const fail = () => setRejNote("Could not copy on this phone.");
                    try {
                      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, fail);
                      else fail();
                    } catch { fail(); }
                  }}>Copy details</button>
                </li>
              ))}
            </ul>
            {rejNote ? <p className="note warn">{rejNote}</p> : null}
          </>
        ) : null}
      </Sheet>
      {askDiscard ? (
        <Confirm
          title="Discard pending changes?"
          body="These edits leave this phone and are not synced."
          confirm="Discard"
          onCancel={() => setAskDiscard(false)}
          onConfirm={() => { setAskDiscard(false); onDiscard(); }}
        />
      ) : null}
      {askApply && applyTarget ? (
        <div className="scrim is-open" onClick={() => setAskApply(null)} role="presentation">
          <div className="dialog" role="alertdialog" aria-label="Apply to this field" onClick={(e) => e.stopPropagation()}>
            <h2>Apply to {applyTarget.name}?</h2>
            <p>{`Apply ${askApply.op?.type === "paint" ? askApply.op.cells.length : 0} painted vines to ${applyTarget.name}? This changes those vines on ${applyTarget.name}.`}</p>
            <div className="dialog-foot">
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => setAskApply(null)}>Cancel</button>
              <button type="button" className="btn btn-primary btn-lg" onClick={() => {
                const item = askApply; setAskApply(null);
                const err = onApplyHere?.(item) ?? null;
                setRejNote(err ?? "");
              }}>Apply</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
