import { useEffect, useState } from "react";
import type { AlertThresholds, BookSettings, FieldDoc, Op } from "@/lib/field/types";
import { DEFAULT_THRESHOLDS, DEFAULT_WATER, DEFAULT_WEATHER_BOOK } from "@/lib/field/types";
import { fToTemp, tempToF } from "@/lib/field/units";
import { WarnSettingsCard } from "./warn-settings";

const WIND_SRC = "EPA drift label language for airblast: 3–10 mph at the site. Your product label wins.";
const DRY_SRC = "GRDC: spray when Delta T is 2–8 °C (3.6–14.4 °F).";
const SULFUR_SRC = "UC IPM: sulfur can injure leaves on days over 100 °F.";
const CALM_SRC = "Iowa State: inversions are likely under 3 mph wind, from 3–5 h before sunset to 2–3 h after sunrise.";
const RAIN_SRC = "UCCE Sonoma: effective rain = (rain − 0.25 in) × 0.8.";

const HEAT: [keyof AlertThresholds, string][] = [
  ["frostWarnF", "Frost watch"],
  ["fallEndF", "Freeze"],
  ["hardFreezeF", "Hard freeze"],
  ["heatSunburnF", "Heat"],
  ["heatShutdownF", "Heat shutdown"],
];

function trim(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  return String(rounded);
}

function showDelta(f: number, unit: BookSettings["tempUnit"]): string {
  const n = unit === "C" ? (f * 5) / 9 : f;
  return trim(n);
}

function readDelta(text: string, currentF: number, emptyF: number, unit: BookSettings["tempUnit"]): number {
  if (text.trim() === "") return emptyF;
  const n = Number(text);
  if (!Number.isFinite(n)) return currentF;
  const f = unit === "C" ? (n * 9) / 5 : n;
  return Math.round(f * 10) / 10;
}

function showTemp(f: number, unit: BookSettings["tempUnit"]): string {
  return trim(fToTemp(f, unit));
}

function readTemp(text: string, currentF: number, emptyF: number, unit: BookSettings["tempUnit"]): number {
  if (text.trim() === "") return emptyF;
  const n = Number(text);
  if (!Number.isFinite(n)) return currentF;
  return Math.round(tempToF(n, unit) * 10) / 10;
}

function readNum(text: string, current: number, empty: number): number {
  if (text.trim() === "") return empty;
  const n = Number(text);
  return Number.isFinite(n) ? n : current;
}

function rainShown(inches: number, ha: boolean): string {
  const n = ha ? inches * 25.4 : inches;
  return String(Math.round(n * 100) / 100);
}

function readRain(text: string, currentIn: number, emptyIn: number, ha: boolean): number {
  const picked = readNum(text, ha ? currentIn * 25.4 : currentIn, ha ? emptyIn * 25.4 : emptyIn);
  const inches = ha ? picked / 25.4 : picked;
  return Math.round(inches * 1000) / 1000;
}

type Draft = {
  windMin: string;
  windMax: string;
  deltaMin: string;
  deltaMax: string;
  sulfur: string;
  calm: boolean;
  mildew: boolean;
  botrytis: boolean;
  shoot: string;
  bud: string;
  winterHi: string;
  winterLo: string;
  heat: Record<string, string>;
  wet: string;
  chance: string;
  rainFloor: string;
};

function draftFrom(doc: FieldDoc, settings: BookSettings): Draft {
  const book = doc.weatherBook;
  const unit = settings.tempUnit;
  const ha = settings.areaUnit === "ha";
  const heat: Record<string, string> = {};
  for (const [key] of HEAT) heat[key] = showTemp(book.thresholds[key], unit);
  return {
    windMin: trim(book.sprayWindMin),
    windMax: trim(book.sprayWindMax),
    deltaMin: showDelta(book.sprayDeltaTMinF, unit),
    deltaMax: showDelta(book.sprayDeltaTMaxF, unit),
    sulfur: showTemp(book.sulfurHeatF, unit),
    calm: book.calmWarn !== false,
    mildew: book.lightAlerts.mildew === true,
    botrytis: book.lightAlerts.botrytis === true,
    shoot: showTemp(book.thresholds.frostShootF, unit),
    bud: showTemp(book.thresholds.frostBudF, unit),
    winterHi: showTemp(book.thresholds.winterHighF, unit),
    winterLo: showTemp(book.thresholds.winterLowF, unit),
    heat,
    wet: rainShown(book.thresholds.rainIn, ha),
    chance: String(Math.round(book.thresholds.rainChancePct)),
    rainFloor: rainShown(doc.water.rainIn, ha),
  };
}

export function ThresholdsPage({
  doc,
  editor,
  settings,
  back,
  onBack,
  onCommit,
  onOpenStock,
}: {
  doc: FieldDoc | null;
  editor: boolean;
  settings: BookSettings;
  back: string;
  onBack: () => void;
  onCommit: (op: Op) => { ok: boolean; reason?: string };
  onOpenStock: () => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(doc ? draftFrom(doc, settings) : null);
  const [open, setOpen] = useState("");
  const [error, setError] = useState("");
  const sig = doc ? `${settings.tempUnit}|${settings.areaUnit}|${doc.water.rainIn}|${JSON.stringify(doc.weatherBook.thresholds)}|${doc.weatherBook.sprayWindMin}|${doc.weatherBook.sprayWindMax}|${doc.weatherBook.sprayDeltaTMinF}|${doc.weatherBook.sprayDeltaTMaxF}|${doc.weatherBook.sulfurHeatF}|${doc.weatherBook.calmWarn}|${doc.weatherBook.lightAlerts.mildew}|${doc.weatherBook.lightAlerts.botrytis}` : "";
  useEffect(() => {
    if (doc) setDraft(draftFrom(doc, settings));
  }, [sig]);
  if (!doc || !draft) return null;
  const unit = settings.tempUnit === "C" ? "°C" : "°F";
  const ha = settings.areaUnit === "ha";
  const rainUnit = ha ? "mm" : "in";
  const toggle = (key: string) => setOpen((cur) => (cur === key ? "" : key));
  const heat = (key: string, value: string) => setDraft({ ...draft, heat: { ...draft.heat, [key]: value } });
  const same = (text: string, fallback: string) => text === fallback;
  const save = () => {
    if (!editor) return;
    const book = doc.weatherBook;
    const thresholds = { ...book.thresholds };
    for (const [key] of HEAT) {
      thresholds[key] = readTemp(draft.heat[key] ?? "", book.thresholds[key], DEFAULT_THRESHOLDS[key], settings.tempUnit);
    }
    thresholds.frostShootF = readTemp(draft.shoot, book.thresholds.frostShootF, DEFAULT_THRESHOLDS.frostShootF, settings.tempUnit);
    thresholds.frostBudF = readTemp(draft.bud, book.thresholds.frostBudF, DEFAULT_THRESHOLDS.frostBudF, settings.tempUnit);
    thresholds.winterHighF = readTemp(draft.winterHi, book.thresholds.winterHighF, DEFAULT_THRESHOLDS.winterHighF, settings.tempUnit);
    thresholds.winterLowF = readTemp(draft.winterLo, book.thresholds.winterLowF, DEFAULT_THRESHOLDS.winterLowF, settings.tempUnit);
    thresholds.rainIn = readRain(draft.wet, book.thresholds.rainIn, DEFAULT_THRESHOLDS.rainIn, ha);
    thresholds.rainChancePct = readNum(draft.chance, book.thresholds.rainChancePct, DEFAULT_THRESHOLDS.rainChancePct);
    let sprayWindMin = readNum(draft.windMin, book.sprayWindMin, DEFAULT_WEATHER_BOOK.sprayWindMin);
    let sprayWindMax = readNum(draft.windMax, book.sprayWindMax, DEFAULT_WEATHER_BOOK.sprayWindMax);
    if (sprayWindMin > sprayWindMax) {
      sprayWindMin = book.sprayWindMin;
      sprayWindMax = book.sprayWindMax;
    }
    let sprayDeltaTMinF = readDelta(draft.deltaMin, book.sprayDeltaTMinF, DEFAULT_WEATHER_BOOK.sprayDeltaTMinF, settings.tempUnit);
    let sprayDeltaTMaxF = readDelta(draft.deltaMax, book.sprayDeltaTMaxF, DEFAULT_WEATHER_BOOK.sprayDeltaTMaxF, settings.tempUnit);
    if (sprayDeltaTMinF > sprayDeltaTMaxF) {
      sprayDeltaTMinF = book.sprayDeltaTMinF;
      sprayDeltaTMaxF = book.sprayDeltaTMaxF;
    }
    const weather = onCommit({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "weather.prefs",
      baseVersion: doc.version,
      gddMode: book.gddMode,
      gddModified: book.gddModified,
      budBreak: book.budBreak,
      stageMode: book.stageMode,
      thresholds,
      winklerContext: book.winklerContext,
      sprayWindMin,
      sprayWindMax,
      sprayDeltaTMinF,
      sprayDeltaTMaxF,
      sulfurHeatF: readTemp(draft.sulfur, book.sulfurHeatF, DEFAULT_WEATHER_BOOK.sulfurHeatF, settings.tempUnit),
      calmWarn: draft.calm,
      lightAlerts: { mildew: draft.mildew, botrytis: draft.botrytis },
    });
    const rainIn = readRain(draft.rainFloor, doc.water.rainIn, DEFAULT_WATER.rainIn, ha);
    const water = onCommit({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "water.prefs",
      baseVersion: doc.version,
      prefs: { ...doc.water, rainIn },
    });
    if (!weather.ok) setError(weather.reason ?? "Not saved");
    else if (!water.ok) setError(water.reason ?? "Not saved");
    else setError("");
  };
  return (
    <section className="fx-page th-page" aria-label="Thresholds">
      <header className="fx-bar">
        <button type="button" className="fx-back fs-back" onClick={onBack}>{back}</button>
        <div className="fx-titles"><h1>Thresholds</h1></div>
      </header>
      <div className="fx-body">
        <div className="th-sub">
          <p>{doc.name || "Field"} · used everywhere in the app</p>
          <button type="button" className="th-save" disabled={!editor} onClick={save}>Save</button>
        </div>
        {error ? <p className="note warn">{error}</p> : null}
        <h2>Spray</h2>
        <div className="th-card">
          <div className={open === "wind" ? "th-row is-open" : "th-row"}>
            <button type="button" className="th-label" onClick={() => toggle("wind")}>Wind</button>
            {same(draft.windMin, trim(DEFAULT_WEATHER_BOOK.sprayWindMin)) && same(draft.windMax, trim(DEFAULT_WEATHER_BOOK.sprayWindMax)) ? <em>default</em> : null}
            <input className="th-num" inputMode="decimal" aria-label="Wind minimum" disabled={!editor} value={draft.windMin} onChange={(event) => setDraft({ ...draft, windMin: event.target.value })} />
            <span className="th-to">to</span>
            <input className="th-num" inputMode="decimal" aria-label="Wind maximum" disabled={!editor} value={draft.windMax} onChange={(event) => setDraft({ ...draft, windMax: event.target.value })} />
            <span className="th-unit">mph</span>
            {open === "wind" ? <p className="th-src">{WIND_SRC}</p> : null}
          </div>
          <div className={open === "dry" ? "th-row is-open" : "th-row"}>
            <button type="button" className="th-label" onClick={() => toggle("dry")}>Drying air</button>
            {same(draft.deltaMin, showDelta(DEFAULT_WEATHER_BOOK.sprayDeltaTMinF, settings.tempUnit)) && same(draft.deltaMax, showDelta(DEFAULT_WEATHER_BOOK.sprayDeltaTMaxF, settings.tempUnit)) ? <em>default</em> : null}
            <input className="th-num" inputMode="decimal" aria-label="Drying air minimum" disabled={!editor} value={draft.deltaMin} onChange={(event) => setDraft({ ...draft, deltaMin: event.target.value })} />
            <span className="th-to">to</span>
            <input className="th-num" inputMode="decimal" aria-label="Drying air maximum" disabled={!editor} value={draft.deltaMax} onChange={(event) => setDraft({ ...draft, deltaMax: event.target.value })} />
            <span className="th-unit">{unit}</span>
            {open === "dry" ? <p className="th-src">{DRY_SRC}</p> : null}
          </div>
          <div className={open === "sulfur" ? "th-row is-open" : "th-row"}>
            <button type="button" className="th-label" onClick={() => toggle("sulfur")}>Sulfur heat</button>
            {same(draft.sulfur, showTemp(DEFAULT_WEATHER_BOOK.sulfurHeatF, settings.tempUnit)) ? <em>default</em> : null}
            <input className="th-num" inputMode="decimal" aria-label="Sulfur heat" disabled={!editor} value={draft.sulfur} onChange={(event) => setDraft({ ...draft, sulfur: event.target.value })} />
            <span className="th-unit">{unit}</span>
            {open === "sulfur" ? <p className="th-src">{SULFUR_SRC}</p> : null}
          </div>
          <button type="button" className="th-row th-link" onClick={onOpenStock}>
            <span>Rain-free after spray</span>
            <b>From product ›</b>
          </button>
          <div className={open === "calm" ? "th-row is-open" : "th-row"}>
            <button type="button" className="th-label" onClick={() => toggle("calm")}>Calm-air warning</button>
            <button type="button" className={draft.calm ? "th-switch is-on" : "th-switch"} role="switch" aria-checked={draft.calm} aria-label="Calm-air warning" disabled={!editor} onClick={() => setDraft({ ...draft, calm: !draft.calm })}><i /></button>
            {open === "calm" ? <p className="th-src">{CALM_SRC}</p> : null}
          </div>
        </div>
        <h2>Frost and heat</h2>
        <div className="th-card">
          <div className="th-row">
            <span className="th-label">Frost watch</span>
            {same(draft.heat.frostWarnF ?? "", showTemp(DEFAULT_THRESHOLDS.frostWarnF, settings.tempUnit)) ? <em>default</em> : null}
            <input className="th-num" inputMode="decimal" aria-label="Frost watch" disabled={!editor} value={draft.heat.frostWarnF ?? ""} onChange={(event) => heat("frostWarnF", event.target.value)} />
            <span className="th-unit">{unit}</span>
          </div>
          <div className="th-row">
            <span className="th-label">Shoot and bud frost</span>
            {same(draft.shoot, showTemp(DEFAULT_THRESHOLDS.frostShootF, settings.tempUnit)) && same(draft.bud, showTemp(DEFAULT_THRESHOLDS.frostBudF, settings.tempUnit)) ? <em>default</em> : null}
            <input className="th-num" inputMode="decimal" aria-label="Shoot frost" disabled={!editor} value={draft.shoot} onChange={(event) => setDraft({ ...draft, shoot: event.target.value })} />
            <input className="th-num" inputMode="decimal" aria-label="Bud frost" disabled={!editor} value={draft.bud} onChange={(event) => setDraft({ ...draft, bud: event.target.value })} />
            <span className="th-unit">{unit}</span>
          </div>
          {HEAT.filter(([key]) => key !== "frostWarnF").map(([key, label]) => (
            <div key={key} className="th-row">
              <span className="th-label">{label}</span>
              {same(draft.heat[key] ?? "", showTemp(DEFAULT_THRESHOLDS[key], settings.tempUnit)) ? <em>default</em> : null}
              <input className="th-num" inputMode="decimal" aria-label={label} disabled={!editor} value={draft.heat[key] ?? ""} onChange={(event) => heat(key, event.target.value)} />
              <span className="th-unit">{unit}</span>
            </div>
          ))}
          <div className="th-row">
            <span className="th-label">Winter</span>
            {same(draft.winterHi, showTemp(DEFAULT_THRESHOLDS.winterHighF, settings.tempUnit)) && same(draft.winterLo, showTemp(DEFAULT_THRESHOLDS.winterLowF, settings.tempUnit)) ? <em>default</em> : null}
            <input className="th-num" inputMode="decimal" aria-label="Winter warm" disabled={!editor} value={draft.winterHi} onChange={(event) => setDraft({ ...draft, winterHi: event.target.value })} />
            <input className="th-num" inputMode="decimal" aria-label="Winter cold" disabled={!editor} value={draft.winterLo} onChange={(event) => setDraft({ ...draft, winterLo: event.target.value })} />
            <span className="th-unit">{unit}</span>
          </div>
        </div>
        <h2>Rain and water</h2>
        <div className="th-card">
          <div className={open === "rain" ? "th-row is-open" : "th-row"}>
            <button type="button" className="th-label" onClick={() => toggle("rain")}>Rain that counts for water</button>
            {open === "rain" ? (
              <input className="th-num" inputMode="decimal" aria-label="Rain that counts for water" disabled={!editor} value={draft.rainFloor} onChange={(event) => setDraft({ ...draft, rainFloor: event.target.value })} />
            ) : (
              <button type="button" className="th-go" onClick={() => toggle("rain")}>over {draft.rainFloor || "—"} {rainUnit} ›</button>
            )}
            {open === "rain" ? <p className="th-src">{RAIN_SRC}</p> : null}
          </div>
          <div className="th-row">
            <span className="th-label">Wet day</span>
            {same(draft.wet, rainShown(DEFAULT_THRESHOLDS.rainIn, ha)) ? <em>default</em> : null}
            <input className="th-num" inputMode="decimal" aria-label="Wet day" disabled={!editor} value={draft.wet} onChange={(event) => setDraft({ ...draft, wet: event.target.value })} />
            <span className="th-unit">{rainUnit}</span>
          </div>
          <div className="th-row">
            <span className="th-label">Rain chance</span>
            {same(draft.chance, String(DEFAULT_THRESHOLDS.rainChancePct)) ? <em>default</em> : null}
            <input className="th-num" inputMode="decimal" aria-label="Rain chance" disabled={!editor} value={draft.chance} onChange={(event) => setDraft({ ...draft, chance: event.target.value })} />
            <span className="th-unit">%</span>
          </div>
        </div>
        <h2>Warnings</h2>
        <WarnSettingsCard doc={doc} editor={editor} settings={settings} onCommit={onCommit} />
        <div className="th-head">
          <h2>Light alerts</h2>
          <small>never on Home</small>
        </div>
        <div className="th-card">
          <div className="th-row">
            <span className="th-label">Mildew risk</span>
            <button type="button" className={draft.mildew ? "th-switch is-on" : "th-switch"} role="switch" aria-checked={draft.mildew} aria-label="Mildew risk" disabled={!editor} onClick={() => setDraft({ ...draft, mildew: !draft.mildew })}><i /></button>
          </div>
          <div className="th-row">
            <span className="th-label">Botrytis risk</span>
            <button type="button" className={draft.botrytis ? "th-switch is-on" : "th-switch"} role="switch" aria-checked={draft.botrytis} aria-label="Botrytis risk" disabled={!editor} onClick={() => setDraft({ ...draft, botrytis: !draft.botrytis })}><i /></button>
          </div>
        </div>
      </div>
    </section>
  );
}
