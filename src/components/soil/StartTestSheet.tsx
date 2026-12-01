import React from "react";
import type { TestTile } from "./SoilTests";
import { ICONS } from "./TestIcons";
const JAR_STEPS = ["Shake", "Settle", "Read", "Save"];
interface Props {
  tile: TestTile;
  zone: string;
  onBegin: () => void;
  onClose: () => void;
}
export function StartTestSheet({ tile, zone, onBegin, onClose }: Props) {
  const steps = tile.id === "jar" ? JAR_STEPS : ["Start", "Record", "Save"];
  return (
    <div className="sheet" role="dialog" aria-modal="true" style={{ background: "#0c100d", borderRadius: "16px 16px 0 0", padding: 16, color: "#eeece4" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ margin: 0, color: "#C4A035" }}>Start test</h2>
        <button type="button" aria-label="Close" onClick={onClose} style={{ background: "none", border: "none", color: "#eeece4", fontSize: 20 }}>×</button>
      </div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", margin: "16px 0" }}>
        <span style={{ width: 28, height: 28 }}>{ICONS[tile.id] ? React.createElement(ICONS[tile.id]) : null}</span>
        <div>
          <strong style={{ color: "#C4A035" }}>{tile.name}</strong>
          <div style={{ fontSize: 13, color: "#9caf88" }}>{tile.goodFor} · unlocks conditioning</div>
        </div>
      </div>
      <div style={{ display: "inline-block", padding: "6px 12px", borderRadius: 16, border: "1px solid #C4A035", color: "#C4A035", marginBottom: 16 }}>
        ● {zone} · selected zone
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12 }}>
        {steps.map((s, i) => (
          <React.Fragment key={s}>
            <div style={{ textAlign: "center" }}>
              <div style={{ width: 28, height: 28, borderRadius: "50%", background: i === 0 ? "#C4A035" : "#1a1f1a", color: i === 0 ? "#000" : "#9caf88", display: "grid", placeItems: "center", fontSize: 12 }}>{i + 1}</div>
              <div style={{ fontSize: 11, color: i === 0 ? "#C4A035" : "#9caf88", marginTop: 2 }}>{s}</div>
            </div>
            {i < steps.length - 1 ? <span style={{ color: "#2a2a28" }}>—</span> : null}
          </React.Fragment>
        ))}
      </div>
      <p style={{ fontSize: 12, color: "#9caf88" }}>Posts one card on Home for this zone. Sample steps only — no cutoffs.</p>
      <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
        <button type="button" onClick={onClose} style={{ flex: 1, padding: 12, borderRadius: 12, border: "1px solid #C4A035", background: "transparent", color: "#C4A035" }}>Back</button>
        <button type="button" onClick={onBegin} style={{ flex: 2, padding: 12, borderRadius: 12, background: "#C4A035", color: "#000", border: "none", fontWeight: 600 }}>Begin · {zone}</button>
      </div>
    </div>
  );
}
