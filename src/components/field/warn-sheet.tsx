import { useEffect, useRef } from "react";
import { ChevronRight, CloudLightning, CloudRain, Flame, Thermometer, ThermometerSun, TriangleAlert, Wind } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { formatClock, fToTemp } from "@/lib/field/units";
import { clockLabel, type Finding, type WarnLevel } from "@/lib/field/warn";
import { Sheet } from "./panels";
import { useWarn } from "./use-warnings";

const LEVEL_WORD = { 1: "INFO", 2: "WATCH", 3: "WARNING" } as const;
const CAPTION: Record<WarnLevel, string> = {
  fewer: "Fewer: warnings only",
  normal: "Normal: warnings and watches",
  more: "More: warnings, watches and info",
};

export function warnIcon(row: { hazard: string }): LucideIcon {
  if (row.hazard === "frost") return Thermometer;
  if (row.hazard === "heat") return ThermometerSun;
  if (row.hazard === "wind") return Wind;
  if (row.hazard === "storms") return CloudLightning;
  if (row.hazard === "rain") return CloudRain;
  if (row.hazard === "smoke") return Flame;
  return TriangleAlert;
}

function iconFor(row: Finding): LucideIcon {
  return warnIcon(row);
}

function levelWord(row: Finding): string {
  return LEVEL_WORD[row.severity].toLowerCase();
}

function wasText(row: Finding, prev: { v: number; at: number } | null, unit: "F" | "C", zone: string): string {
  if (!prev) return "";
  const clock = formatClock(new Date(prev.at).toISOString(), zone);
  if (row.rule === "wind") return ` Was ${Math.round(prev.v)} mph at ${clock}.`;
  if (row.rule === "rain") return ` Was ${prev.v.toFixed(1)} in at ${clock}.`;
  if (row.rule === "nws") return "";
  const n = Math.round(fToTemp(prev.v, unit));
  return ` Was ${n} °${unit} at ${clock}.`;
}

export function WarnLine({ finding, onOpen, compact }: { finding?: Finding; onOpen?: () => void; compact?: boolean } = {}) {
  const warn = useWarn();
  const top = finding ?? warn.active[0];
  if (!top) return null;
  const more = compact || finding ? 0 : Math.max(0, warn.active.length - 1);
  const Icon = warnIcon(top);
  return (
    <button
      type="button"
      className={`fx-wbanner is-sev${top.severity}`}
      onClick={() => (onOpen ? onOpen() : warn.open(top.key))}
      aria-label={`${top.title} ${top.when}${top.value ? `, ${top.value}` : ""}. ${more ? `${more} more. ` : ""}Open weather warnings`}
    >
      <Icon size={18} aria-hidden="true" />
      <span><b>{top.title}</b> · {top.when.toLowerCase()} {top.value}</span>
      {more ? <small>+{more} more</small> : null}
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
}

export function WarnSheet() {
  const warn = useWarn();
  const restore = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (warn.isOpen && !wasOpen.current) {
      restore.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      queueMicrotask(() => (document.getElementById("fx-whero-h") ?? document.getElementById("fx-wempty"))?.focus());
    }
    if (!warn.isOpen && wasOpen.current) {
      const el = restore.current;
      if (el && document.contains(el)) el.focus();
    }
    wasOpen.current = warn.isOpen;
  }, [warn.isOpen, warn.openKey]);

  if (!warn.isOpen) return null;
  const hero = warn.shown.find((row) => row.key === warn.openKey) ?? warn.shown[0] ?? null;
  const rest = warn.shown.filter((row) => row !== hero);
  const limitText = (row: Finding) => {
    if (row.limit == null) return "";
    if (row.rule === "wind") return ` · limit ${Math.round(row.limit)} mph`;
    const n = Math.round(fToTemp(row.limit, warn.unit));
    return ` · limit ${n} °${warn.unit}`;
  };

  return (
    <Sheet title={`${warn.fieldName || "Field"} · weather`} readOnly onClose={warn.close}>
      <div className="fx-wsheet">
        {hero ? (
          <Hero row={hero} limitText={limitText(hero)} />
        ) : warn.status === "loading" || warn.status === "idle" ? (
          <p id="fx-wempty" className="fx-wempty" tabIndex={-1}>Checking the forecast…</p>
        ) : warn.status === "error" || warn.status === "offline" ? (
          <p id="fx-wempty" className="fx-wempty" tabIndex={-1}>Weather warnings need a connection.</p>
        ) : (
          <>
            <p id="fx-wempty" className="fx-wempty" tabIndex={-1}>No weather warnings in the next 7 days.</p>
            <p className="t-caption">{CAPTION[warn.level]}</p>
          </>
        )}
        {rest.map((row) => {
          const Icon = iconFor(row);
          return (
            <button
              key={row.key}
              type="button"
              className={`fx-wrow is-sev${row.severity}`}
              onClick={() => {
                warn.open(row.key);
                queueMicrotask(() => document.getElementById("fx-whero-h")?.focus());
              }}
            >
              <Icon size={16} aria-hidden="true" />
              <b>{row.title}</b> · {row.when}
              {warn.isSnoozed(row.key) ? <em className="fx-wtag">Snoozed</em> : null}
              <span>{row.value || levelWord(row)}</span>
              <ChevronRight size={16} />
            </button>
          );
        })}
        <p className="t-caption fx-wcredit">
          <a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a>
          {" · NWS · Checked "}
          {warn.checkedAt ? formatClock(warn.checkedAt, warn.zone) : "—"}
        </p>
      </div>
    </Sheet>
  );
}

function Hero({ row, limitText }: { row: Finding; limitText: string }) {
  const warn = useWarn();
  const Icon = iconFor(row);
  const snoozed = warn.isSnoozed(row.key);
  const until = warn.snoozeUntil(row.key);
  const low = row.hours && row.hours.length ? row.hours.reduce((min, hour) => Math.min(min, hour.f), row.hours[0].f) : null;
  return (
    <section className={`fx-card fx-whero is-sev${row.severity}`} aria-labelledby="fx-whero-h">
      <header>
        <Icon size={18} aria-hidden="true" />
        <h3 id="fx-whero-h" tabIndex={-1}>{row.title}</h3>
        <span className="fx-wchip">{LEVEL_WORD[row.severity]}</span>
      </header>
      <p>{row.rule === "nws" ? row.when : `${row.when} · ${row.detail}`}{row.rule === "nws" ? "" : limitText}</p>
      {row.hours && row.hours.length > 0 && row.limit != null ? (
        <>
          <div
            className="fx-wbars"
            role="img"
            aria-label={`Hourly temperature ${clockLabel(row.hours[0].t)}–${clockLabel(row.hours[row.hours.length - 1].t)}, lowest ${low == null ? "" : `${Math.round(fToTemp(low, warn.unit))} °${warn.unit}`} at ${row.lowAt ? clockLabel(row.lowAt) : ""}`}
          >
            {row.hours.map((hour) => {
              const height = Math.min(100, Math.max(8, ((hour.f - (row.limit! - 10)) / 25) * 100));
              return <i key={hour.t} style={{ ["--h" as string]: `${height}%` }} className={hour.f <= row.limit! ? "is-below" : ""} />;
            })}
          </div>
          <p className="fx-wbars-ticks">6 PM · 12 AM · 9 AM</p>
        </>
      ) : null}
      {row.nws ? (
        <>
          {row.nws.headline ? <b>{row.nws.headline}</b> : null}
          {row.nws.description ? <p className="fx-wdesc">{row.nws.description}</p> : null}
          {row.nws.ends ? <p>Until {untilLabel(row.nws.ends, warn.zone)}</p> : null}
          {row.nws.sender ? <p className="t-caption">{row.nws.sender}</p> : null}
        </>
      ) : null}
      <p>{row.action}{wasText(row, warn.was(row.key), warn.unit, warn.zone)}</p>
      {snoozed ? (
        <p>Snoozed until {until ? formatClock(new Date(until).toISOString(), warn.zone) : ""}. <button type="button" className="fx-wlink" onClick={() => warn.unsnooze(row.key)}>Undo</button></p>
      ) : (
        <button type="button" className="btn" onClick={() => warn.snooze(row.key)}>Snooze</button>
      )}
    </section>
  );
}

function untilLabel(iso: string, zone: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  let day = "";
  try {
    day = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short" }).format(new Date(ms));
  } catch {
    day = "";
  }
  return `${day} ${formatClock(iso, zone)}`.trim();
}
