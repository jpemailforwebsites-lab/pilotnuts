import React from "react";
export interface TexturePoint {
  sand?: number | null;
  silt?: number | null;
  clay?: number | null;
  label?: string;
}
interface Props {
  point: TexturePoint | null;
  classOnly?: string | null;
}
const STEPS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
function toXY(sand: number, silt: number, clay: number, size: number) {
  const s = sand / 100;
  const si = silt / 100;
  const c = clay / 100;
  const x = size * (0.5 + (si - s) * 0.5);
  const y = size * (1 - c * 0.866);
  return { x, y };
}
export function TextureTriangle({ point, classOnly }: Props) {
  const size = 280;
  const pad = 28;
  const hasPoint =
    point != null &&
    Number.isFinite(point.sand) &&
    Number.isFinite(point.silt) &&
    Number.isFinite(point.clay);
  const pos = hasPoint
    ? toXY(point!.sand as number, point!.silt as number, point!.clay as number, size - pad * 2)
    : null;
  return (
    <div style={{ position: "relative", width: size, height: size + 48, margin: "0 auto" }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-label="Soil texture triangle">
        <polygon
          points={`${pad},${size - pad} ${size / 2},${pad} ${size - pad},${size - pad}`}
          fill="none"
          stroke="#C4A035"
          strokeWidth="1.5"
        />
        {STEPS.map((pct) => {
          const t = pct / 100;
          const y = size - pad - t * (size - pad * 2) * 0.866;
          const half = (size - pad * 2) * (1 - t) * 0.5;
          return (
            <g key={pct}>
              <line x1={size / 2 - half} y1={y} x2={size / 2 + half} y2={y} stroke="#2a2a28" strokeWidth="0.5" />
              <text x={pad - 6} y={y + 3} fontSize="8" fill="#9caf88" textAnchor="end">{pct}</text>
            </g>
          );
        })}
        {STEPS.map((pct) => {
          const t = pct / 100;
          const x = pad + t * (size - pad * 2);
          return <text key={`s-${pct}`} x={x} y={size - pad + 14} fontSize="8" fill="#9caf88" textAnchor="middle">{pct}</text>;
        })}
        <text x={size / 2} y={pad - 8} fontSize="10" fill="#9caf88" textAnchor="middle">CLAY</text>
        <text x={pad} y={size - pad + 26} fontSize="10" fill="#9caf88" textAnchor="start">SAND</text>
        <text x={size - pad} y={size - pad + 26} fontSize="10" fill="#9caf88" textAnchor="end">SILT</text>
        {classOnly && !hasPoint ? (
          <polygon
            points={`${size / 2},${pad + 50} ${size / 2 - 36},${size / 2 + 10} ${size / 2 + 36},${size / 2 + 10}`}
            fill="rgba(196,160,53,0.18)"
            stroke="#C4A035"
            strokeWidth="1"
          />
        ) : null}
        {pos ? (
          <>
            <circle cx={pos.x + pad} cy={pos.y + pad} r="6" fill="#C4A035" />
            <text x={pos.x + pad + 10} y={pos.y + pad - 4} fontSize="11" fill="#C4A035">{point?.label || classOnly || ""}</text>
            <text x={pos.x + pad + 10} y={pos.y + pad + 10} fontSize="10" fill="#eeece4">
              {point!.sand}% / {point!.silt}% / {point!.clay}%
            </text>
          </>
        ) : null}
      </svg>
      {!hasPoint ? (
        <p style={{ textAlign: "center", fontSize: 12, color: "#9caf88", margin: "4px 0 0" }}>
          {classOnly ? `${classOnly} · no point yet, run a jar test` : "no point yet, run a jar test"}
        </p>
      ) : null}
      <div style={{ display: "flex", gap: 12, justifyContent: "center", fontSize: 11, color: "#9caf88", marginTop: 4 }}>
        <span>□ Classes</span>
        <span style={{ color: "#C4A035" }}>□ Your class</span>
        <span style={{ color: "#C4A035" }}>● This field</span>
      </div>
    </div>
  );
}
