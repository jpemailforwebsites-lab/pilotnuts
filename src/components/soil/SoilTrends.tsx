import React, { useMemo, useState } from "react";
import { seriesForElement, testsForBlock, type LabTest, type TestSource } from "../../lib/soil/tests";
import { unitFor } from "../../lib/nutrient/units";
const SOURCE_COLOR: Record<TestSource, string> = { Home: "#9caf88", Lab: "#C4A035", AI: "#6d7a70", Tissue: "#eeece4" };
interface Props {
  tests: LabTest[];
  blockId: string;
  elements: string[];
}
export function SoilTrends({ tests, blockId, elements }: Props) {
  const [element, setElement] = useState(elements[0] || "N");
  const blockTests = useMemo(() => testsForBlock(tests, blockId), [tests, blockId]);
  const series = useMemo(() => seriesForElement(blockTests, element), [blockTests, element]);
  const stored =
    blockTests.flatMap((t) => t.values).find((v) => v.element === element && v.unit)?.unit || "";
  const unit = unitFor(element, stored);
  if (series.length === 0) {
    return (
      <section className="page" aria-label="Soil trends">
        <h2 className="page-title">Trends</h2>
        <p className="t-caption">No tests for {element} on this block.</p>
      </section>
    );
  }
  const max = Math.max(...series.map((s) => s.amount), 1);
  const w = 320;
  const h = 180;
  const padL = 56;
  const padB = 28;
  const padT = 12;
  const padR = 12;
  return (
    <section className="page" aria-label="Soil trends">
      <h2 className="page-title">Trends · {element}</h2>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
        {elements.map((el) => (
          <button key={el} type="button" className={el === element ? "pill on" : "pill"} onClick={() => setElement(el)}>
            {el}
          </button>
        ))}
      </div>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ background: "#0E0D0B", borderRadius: 12 }}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const y = h - padB - f * (h - padT - padB);
          const val = (max * f).toFixed(1);
          return (
            <g key={f}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#2a2a28" strokeWidth="0.5" />
              <text x={padL - 4} y={y + 3} fontSize="9" fill="#9caf88" textAnchor="end">
                {val} {unit}
              </text>
            </g>
          );
        })}
        {series.map((s, i) => {
          const x = padL + (i / Math.max(1, series.length - 1)) * (w - padL - padR);
          const y = h - padB - (s.amount / max) * (h - padT - padB);
          return (
            <g key={i}>
              {i > 0 ? (
                <line
                  x1={padL + ((i - 1) / Math.max(1, series.length - 1)) * (w - padL - padR)}
                  y1={h - padB - (series[i - 1].amount / max) * (h - padT - padB)}
                  x2={x}
                  y2={y}
                  stroke={SOURCE_COLOR[s.source]}
                  strokeWidth="1.5"
                />
              ) : null}
              <circle cx={x} cy={y} r="4" fill={SOURCE_COLOR[s.source]} />
              <text x={x} y={y - 8} fontSize="9" fill="#eeece4" textAnchor="middle">
                {s.amount} {unit}
              </text>
              <text x={x} y={h - 8} fontSize="8" fill="#9caf88" textAnchor="middle">
                {s.date.slice(5)}
              </text>
            </g>
          );
        })}
      </svg>
      <div style={{ display: "flex", gap: 12, fontSize: 11, color: "#9caf88", marginTop: 4 }}>
        {(Object.keys(SOURCE_COLOR) as TestSource[]).map((src) => (
          <span key={src}>
            <span style={{ color: SOURCE_COLOR[src] }}>●</span> {src}
          </span>
        ))}
      </div>
    </section>
  );
}
