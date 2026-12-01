import { formatAmount } from "../../lib/units";

export interface Deduction {
  productName: string;
  route: string;
  lotNumber: string;
  expiryLabel: string;
  before: number;
  after: number;
  unit: string;
  qtyTaken: number;
}

interface Props {
  deductions: Deduction[];
  context: string;
  onClose: () => void;
  onOpenMovement: () => void;
}

export function SendDeductionSheet({ deductions, context, onClose, onOpenMovement }: Props) {
  return (
    <div role="dialog" aria-modal="true" aria-label="Stock updated" style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(8,10,8,0.72)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div style={{ width: "100%", maxWidth: 520, maxHeight: "92dvh", overflow: "auto", background: "#0c100d", borderRadius: "16px 16px 0 0", padding: 16, color: "#eeece4" }}>
        <div style={{ width: 36, height: 4, borderRadius: 2, background: "#3a4034", margin: "0 auto 12px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0 }}>Stock updated</h2>
          <button type="button" aria-label="Close" onClick={onClose} style={{ background: "none", border: "none", color: "#eeece4", fontSize: 20 }}>×</button>
        </div>
        {deductions.map((d, i) => (
          <div key={`${d.lotNumber}-${i}`} style={{ marginTop: 12 }}>
            <strong>{d.productName} · {d.route} send</strong>
            <div style={{ fontSize: 13, color: "#9caf88" }}>{context} · {formatAmount(d.qtyTaken, d.unit)}</div>
            <div style={{ display: "inline-block", margin: "8px 0", padding: "4px 10px", borderRadius: 8, background: "#C4A035", color: "#1a1408", fontSize: 12 }}>Deducted by lot, expiring first</div>
            <div style={{ border: "1px solid #2a2a28", borderRadius: 10, padding: 10, marginBottom: 6, display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span>{d.lotNumber} · {d.expiryLabel}</span>
              <span>{d.before.toFixed(1)} {d.unit} → <strong style={{ color: "#3D9A55" }}>{d.after.toFixed(1)} {d.unit}</strong></span>
            </div>
            <div style={{ border: "1px solid #2a2a28", borderRadius: 10, padding: 10, display: "flex", justifyContent: "space-between", fontSize: 13, color: "#9caf88" }}>
              <span>−{formatAmount(d.qtyTaken, d.unit)} from {d.lotNumber}</span>
              <span>FEFO</span>
            </div>
          </div>
        ))}
        <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
          <button type="button" onClick={onOpenMovement} style={{ flex: 1, padding: 12, borderRadius: 12, border: "1px solid #C4A035", background: "transparent", color: "#C4A035" }}>Movement</button>
          <button type="button" onClick={onClose} style={{ flex: 2, padding: 12, borderRadius: 12, background: "#C4A035", color: "#1a1408", border: "none", fontWeight: 600 }}>Done</button>
        </div>
      </div>
    </div>
  );
}
