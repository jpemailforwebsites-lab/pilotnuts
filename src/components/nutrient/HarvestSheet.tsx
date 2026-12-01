import { useState } from "react";
import type { ElementCode, HarvestEntry, RemovalRate } from "../../lib/nutrient/types";
import { ElementMark } from "../field/element-mark";
import type { Nutrient } from "@/lib/field/budget";

const ELEMENTS: ElementCode[] = ["N", "P", "K", "Ca", "Mg", "S", "Fe", "Mn", "Zn", "Cu", "B", "Mo"];
const MARKS = new Set<string>(["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"]);

interface Props {
  blockId: string;
  existingRates: RemovalRate[];
  onLog: (entry: HarvestEntry, rates: RemovalRate[]) => void;
  onClose: () => void;
}

const labelStyle = { display: "flex", flexDirection: "column" as const, gap: 4, fontSize: 13, color: "#eeece4" };
const fieldStyle = {
  background: "#0c100d",
  color: "#eeece4",
  border: "1px solid #3a4f3f",
  borderRadius: 8,
  padding: "8px 10px",
  fontSize: 14,
};

export function HarvestSheet({ blockId, existingRates, onLog, onClose }: Props) {
  const [crop, setCrop] = useState("");
  const [yieldAmount, setYieldAmount] = useState("");
  const [yieldUnit, setYieldUnit] = useState("lb");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [rates, setRates] = useState<Record<string, string>>({});

  function submit() {
    const amt = Number(yieldAmount);
    if (!crop.trim() || !Number.isFinite(amt) || amt <= 0) return;
    const entry: HarvestEntry = {
      id: crypto.randomUUID(),
      blockId,
      crop: crop.trim(),
      yieldAmount: amt,
      yieldUnit,
      date,
    };
    const nextRates: RemovalRate[] = ELEMENTS.map((el) => {
      const raw = rates[el];
      const existing = existingRates.find((r) => r.crop === crop.trim() && r.element === el);
      const gPerUnit = raw === "" || raw == null ? (existing?.gPerUnit ?? null) : Number(raw);
      return {
        crop: crop.trim(),
        element: el,
        gPerUnit: Number.isFinite(gPerUnit as number) ? (gPerUnit as number) : null,
        unit: yieldUnit,
      };
    });
    onLog(entry, nextRates);
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Log harvest"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        background: "rgba(8,10,8,0.72)",
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 520,
          maxHeight: "92dvh",
          overflow: "auto",
          background: "#121614",
          color: "#eeece4",
          borderTop: "1px solid #3a4f3f",
          borderRadius: "16px 16px 0 0",
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <h3 style={{ margin: 0, color: "#C4A035" }}>Log harvest</h3>
        <label style={labelStyle}>
          Crop
          <input value={crop} onChange={(e) => setCrop(e.target.value)} style={fieldStyle} />
        </label>
        <label style={labelStyle}>
          Yield
          <input inputMode="decimal" value={yieldAmount} onChange={(e) => setYieldAmount(e.target.value)} style={fieldStyle} />
        </label>
        <label style={labelStyle}>
          Unit
          <select value={yieldUnit} onChange={(e) => setYieldUnit(e.target.value)} style={fieldStyle}>
            <option value="lb">lb</option>
            <option value="kg">kg</option>
            <option value="t">t</option>
          </select>
        </label>
        <label style={labelStyle}>
          Date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={fieldStyle} />
        </label>
        <h4 style={{ margin: "4px 0 0", fontSize: 13, color: "#c4a574" }}>Removal rates (g per unit yield) · leave blank for not set</h4>
        {ELEMENTS.map((el) => (
          <label key={el} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            {MARKS.has(el) ? <ElementMark nutrient={el as Nutrient} /> : <span style={{ width: 28 }}>{el}</span>}
            <input
              inputMode="decimal"
              placeholder="not set"
              aria-label={`Removal rate for ${el}`}
              value={rates[el] || ""}
              onChange={(e) => setRates({ ...rates, [el]: e.target.value })}
              style={{ ...fieldStyle, flex: 1 }}
            />
          </label>
        ))}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn btn-primary" onClick={submit}>Log</button>
          <button type="button" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
