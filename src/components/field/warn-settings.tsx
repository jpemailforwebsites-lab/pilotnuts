import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronRight } from "lucide-react";
import type { BookSettings, FieldDoc, Op } from "@/lib/field/types";
import { fToTemp, tempToF } from "@/lib/field/units";
import { climateFromPlace } from "@/lib/field/climate";
import {
  WARN_HAZARDS,
  WARN_LIMITS,
  cleanWeatherWarn,
  readWarnPrefs,
  warnDefaults,
  type WarnAdjust,
  type WarnLevel,
  type WeatherWarn,
} from "@/lib/field/warn";
import { Sheet } from "./panels";

const LEVELS: { id: WarnLevel; label: string }[] = [
  { id: "fewer", label: "Fewer" },
  { id: "normal", label: "Normal" },
  { id: "more", label: "More" },
];

const CAPTION: Record<WarnLevel, string> = {
  fewer: "Fewer: warnings only",
  normal: "Normal: warnings and watches",
  more: "More: warnings, watches and info",
};

const FIELDS: { key: keyof typeof WARN_LIMITS; label: string; aria: string; unit: "temp" | "h" | "mph" }[] = [
  { key: "frostWatchF", label: "Frost watch", aria: "Frost watch, degrees", unit: "temp" },
  { key: "freezeF", label: "Freeze warning", aria: "Freeze warning, degrees", unit: "temp" },
  { key: "leadH", label: "Frost lead time", aria: "Frost lead time, hours", unit: "h" },
  { key: "heatF", label: "Heat watch", aria: "Heat watch, degrees", unit: "temp" },
  { key: "gustMph", label: "Wind watch gusts", aria: "Wind watch gusts, miles per hour", unit: "mph" },
];

export function WarnSettingsCard({ doc, editor, settings, onCommit }: {
  doc: FieldDoc;
  editor: boolean;
  settings: BookSettings;
  onCommit: (op: Op) => { ok: boolean; reason?: string };
}) {
  const prefs = readWarnPrefs(doc);
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const adjustRef = useRef<HTMLButtonElement>(null);
  const current = cleanWeatherWarn(doc.weatherWarn);

  const commit = (warn: WeatherWarn) => {
    const result = onCommit({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "weather.warn",
      baseVersion: doc.version,
      warn,
    });
    if (!result.ok) setReason(result.reason ?? "Could not save.");
    else setReason("");
    return result;
  };

  const close = () => {
    setOpen(false);
    queueMicrotask(() => adjustRef.current?.focus());
  };

  return (
    <div className="fx-card fx-wwarn">
      <p className="fx-card-title">Weather warnings</p>
      <div className="fx-pills" role="group" aria-label="How many weather alerts">
        {LEVELS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={prefs.level === item.id}
            disabled={!editor}
            onClick={() => commit(cleanWeatherWarn({ ...current, level: item.id }))}
          >
            {item.label}
          </button>
        ))}
      </div>
      <p className="t-caption fx-wwarn-cap">{CAPTION[prefs.level]}</p>
      {WARN_HAZARDS.map((item) => (
        <label key={item.id} className="fx-line">
          <span>{item.label}</span>
          <input
            type="checkbox"
            role="switch"
            aria-label={item.label}
            checked={prefs.hazards[item.id]}
            disabled={!editor}
            onChange={(event) => commit(cleanWeatherWarn({ ...current, hazards: { ...current.hazards, [item.id]: event.target.checked } }))}
          />
        </label>
      ))}
      <button ref={adjustRef} type="button" className="fx-line" onClick={() => setOpen(true)}>
        <span>Adjust</span>
        <b>{prefs.custom ? "Custom" : "Defaults"}</b>
        <ChevronRight size={16} />
      </button>
      {reason ? <p className="note warn" role="alert">{reason}</p> : null}
      {open ? (
        <AdjustSheet
          doc={doc}
          editor={editor}
          settings={settings}
          onClose={close}
          onCommit={(warn) => {
            const result = commit(warn);
            if (result.ok) close();
            return result;
          }}
        />
      ) : null}
    </div>
  );
}

function siteLine(doc: FieldDoc): string {
  const noPlace = doc.elevationFt == null && !(doc.weatherZip ?? "").trim();
  if (noPlace) return "Site defaults";
  const sentence = climateFromPlace(doc.lat, doc.elevationFt).winklerContext.split(".")[0]?.trim() || "Site";
  if (doc.elevationFt == null) return `${sentence} defaults`;
  return `${sentence} defaults · ${Math.round(doc.elevationFt)} ft`;
}

function shown(f: number, temp: boolean, unit: BookSettings["tempUnit"]): string {
  return String(temp && unit === "C" ? Math.round(fToTemp(f, "C")) : Math.round(f));
}

function rangeMessage(label: string, key: keyof typeof WARN_LIMITS, unit: BookSettings["tempUnit"]): string {
  const [lo, hi] = WARN_LIMITS[key];
  if (key === "leadH") return `${label} must be ${lo} to ${hi} h.`;
  if (key === "gustMph") return `${label} must be ${lo} to ${hi} mph.`;
  if (unit === "C") return `${label} must be ${Math.round(fToTemp(lo, "C"))} to ${Math.round(fToTemp(hi, "C"))} °C.`;
  return `${label} must be ${lo} to ${hi} °F.`;
}

function suffix(unit: "temp" | "h" | "mph", tempUnit: BookSettings["tempUnit"]): string {
  if (unit === "h") return "h";
  if (unit === "mph") return "mph";
  return tempUnit === "C" ? "°C" : "°F";
}

function AdjustSheet({ doc, editor, settings, onClose, onCommit }: {
  doc: FieldDoc;
  editor: boolean;
  settings: BookSettings;
  onClose: () => void;
  onCommit: (warn: WeatherWarn) => { ok: boolean; reason?: string };
}) {
  const limits = readWarnPrefs(doc).limits;
  const [draft, setDraft] = useState<Record<keyof typeof WARN_LIMITS, string>>(() => ({
    frostWatchF: shown(limits.frostWatchF, true, settings.tempUnit),
    freezeF: shown(limits.freezeF, true, settings.tempUnit),
    leadH: shown(limits.leadH, false, settings.tempUnit),
    heatF: shown(limits.heatF, true, settings.tempUnit),
    gustMph: shown(limits.gustMph, false, settings.tempUnit),
  }));
  const [error, setError] = useState("");
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);

  const store = (key: keyof typeof WARN_LIMITS, text: string): number | null => {
    if (!/^-?\d+$/.test(text.trim())) return null;
    const n = Number(text.trim());
    const field = FIELDS.find((item) => item.key === key)!;
    const f = field.unit === "temp" ? Math.round(tempToF(n, settings.tempUnit)) : n;
    const [lo, hi] = WARN_LIMITS[key];
    if (f < lo || f > hi) return null;
    return f;
  };

  const save = () => {
    const next: Required<WarnAdjust> = { frostWatchF: 0, freezeF: 0, leadH: 0, heatF: 0, gustMph: 0 };
    for (const field of FIELDS) {
      const value = store(field.key, draft[field.key]);
      if (value == null) {
        setError(rangeMessage(field.label, field.key, settings.tempUnit));
        return;
      }
      next[field.key] = value;
    }
    if (next.freezeF > next.frostWatchF) {
      setError("Freeze warning must be at or below frost watch.");
      return;
    }
    const defaults = warnDefaults(doc);
    const adjust: WarnAdjust = {};
    (Object.keys(next) as (keyof WarnAdjust)[]).forEach((key) => {
      if (next[key] !== defaults[key]) adjust[key] = next[key];
    });
    const result = onCommit(cleanWeatherWarn({ ...cleanWeatherWarn(doc.weatherWarn), adjust }));
    if (!result.ok) setError(result.reason ?? "Could not save.");
  };

  const reset = () => {
    const result = onCommit(cleanWeatherWarn({ ...cleanWeatherWarn(doc.weatherWarn), adjust: {} }));
    if (!result.ok) setError(result.reason ?? "Could not save.");
  };

  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (editor) save();
  };

  return (
    <Sheet
      title="Adjust"
      short
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={!editor} onClick={reset}>Reset</button>
          <button type="button" className="btn btn-primary" disabled={!editor} onClick={save}>Save</button>
        </>
      }
    >
      <p className="t-caption">{siteLine(doc)}</p>
      {FIELDS.map((field, index) => (
        <label key={field.key} className="fx-line">
          <span>{field.label}</span>
          <input
            ref={index === 0 ? first : undefined}
            inputMode="numeric"
            aria-label={field.aria}
            value={draft[field.key]}
            disabled={!editor}
            onChange={(event) => setDraft((prev) => ({ ...prev, [field.key]: event.target.value }))}
            onKeyDown={onEnter}
          />
          <em>{suffix(field.unit, settings.tempUnit)}</em>
        </label>
      ))}
      {error ? <p className="note warn" role="alert">{error}</p> : null}
    </Sheet>
  );
}
