import { useState } from "react";
import { formatGramAmount, type CapElement, type CapLevel, type CapView } from "@/lib/field/caps";
import type { FieldCapSetting } from "@/lib/field/types";

export function CapRing({ ring, level }: { ring: number; level: CapLevel }) {
  const length = 2 * Math.PI * 5.5;
  const fill = Math.max(0, Math.min(1, ring)) * length;
  return (
    <svg className={`cap-ring is-${level}`} viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.7" opacity="0.28" />
      <circle
        cx="8"
        cy="8"
        r="5.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeDasharray={`${fill} ${length}`}
        strokeLinecap="round"
        transform="rotate(-90 8 8)"
      />
    </svg>
  );
}

export function CapPanel({ view, onSource }: { view: CapView; onSource: () => void }) {
  const scale = Math.max(view.capG, view.usedG + view.pendingG, 1e-9);
  const usedPct = (view.usedG / scale) * 100;
  const pendPct = (view.pendingG / scale) * 100;
  const tickPct = Math.max(0, Math.min(100, (view.capG / scale) * 100));
  const usedUnder = Math.min(usedPct, tickPct);
  const totalEnd = Math.min(100, usedPct + pendPct);
  const pendUnder = Math.max(0, Math.min(totalEnd, tickPct) - usedUnder);
  const overStart = Math.max(usedUnder, tickPct);
  const overWidth = Math.max(0, totalEnd - overStart) + Math.max(0, usedPct - tickPct);
  return (
    <div className="cap-panel">
      <p className="cap-lead">{view.lead}</p>
      {view.nearText ? <p className="cap-near">{view.nearText}</p> : null}
      <div className="cap-head">
        <span>{view.headline}</span>
        {view.overG > 0 ? <em className="cap-pill">+{formatGramAmount(view.overG)} g/ac over</em> : null}
        {view.sprayPill ? <em className="cap-pill">{view.sprayPill}</em> : null}
      </div>
      <div className="cap-bar" aria-hidden="true">
        <i className="cap-used" style={{ width: `${usedUnder}%` }} />
        <i className="cap-pend" style={{ left: `${usedUnder}%`, width: `${pendUnder}%` }} />
        <i className="cap-hot" style={{ left: `${overStart}%`, width: `${overWidth}%` }} />
        <i className="cap-tick" style={{ left: `${tickPct}%` }} />
      </div>
      {view.overText ? <p className="cap-warn">{view.overText}</p> : null}
      {view.sprayText ? <p className="cap-warn">{view.sprayText}</p> : null}
      {view.lines.length ? (
        <ul className="cap-lines">
          {view.lines.map((line, index) => (
            <li key={`${line.date}-${line.product}-${index}`} className={line.pending ? "is-now" : ""}>
              <span>{line.when}</span>
              <b>{line.water ? <i className="cap-drop" aria-hidden="true" /> : null}{line.pending ? `${line.product} · in tank` : line.product}</b>
              <em>{line.pending ? `+${formatGramAmount(line.gPerAc)}` : formatGramAmount(line.gPerAc)} g/ac</em>
            </li>
          ))}
        </ul>
      ) : null}
      <button type="button" className="cap-source" onClick={onSource}>{view.sourceLabel} ›</button>
    </div>
  );
}

export function CapSheet(props: {
  element: CapElement;
  setting: FieldCapSetting | undefined;
  sourceLine: string;
  onClose: () => void;
  onSave: (setting: FieldCapSetting) => void;
}) {
  const current = props.setting?.mode ?? "default";
  const [mode, setMode] = useState<"default" | "own" | "off">(current);
  const [own, setOwn] = useState(props.setting?.ownGPerAc != null ? String(props.setting.ownGPerAc) : "");
  const title = props.element === "Cu" ? "Copper limit" : "Boron limit";
  function save(next: "default" | "own" | "off", text = own) {
    if (next === "own") {
      const value = Number(text);
      if (!Number.isFinite(value) || value < 0) return;
      props.onSave({ mode: "own", ownGPerAc: value });
      return;
    }
    props.onSave({ mode: next });
  }
  return (
    <div className="cap-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={props.onClose}>
      <div className="cap-sheet-card" onClick={(event) => event.stopPropagation()}>
        <header>
          <b>{title}</b>
          <button type="button" aria-label="Close" onClick={props.onClose}>×</button>
        </header>
        <p>{props.sourceLine}</p>
        <div className="cap-choices" role="group" aria-label={`${title} choice`}>
          <button type="button" aria-pressed={mode === "default"} onClick={() => { setMode("default"); save("default"); }}>
            {props.element === "Cu" ? "EU limit · 11,331 g/ac" : "UC limit · 454 g/ac"}
          </button>
          <button type="button" aria-pressed={mode === "own"} onClick={() => setMode("own")}>Use my own limit</button>
          {mode === "own" ? (
            <label>
              Grams per acre, same window
              <input
                inputMode="decimal"
                aria-label="Own limit grams per acre"
                value={own}
                onChange={(event) => setOwn(event.target.value)}
              />
              <button type="button" onClick={() => save("own")}>Save limit</button>
            </label>
          ) : null}
          <button type="button" aria-pressed={mode === "off"} onClick={() => { setMode("off"); save("off"); }}>Off</button>
        </div>
      </div>
    </div>
  );
}
