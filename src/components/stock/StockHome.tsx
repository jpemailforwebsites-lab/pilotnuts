import React, { useMemo, useState } from "react";
import { onHand, type Lot, type Movement } from "../../lib/stock/ledger";
import { lotsForProduct } from "../../lib/stock/lots";
import { isBelowReorder } from "../../lib/stock/reorder";
import { formatAmount, type MassUnit, type VolumeUnit } from "../../lib/units";
export interface StockItem {
  id: string;
  name: string;
  kind: "mass" | "volume";
  unit: MassUnit | VolumeUnit;
  productId: string;
  reorderLevel?: number | null;
  locationId?: string | null;
  analysis?: { element: string; pct: number }[];
}
interface Props {
  items: StockItem[];
  movements: Movement[];
  lots: Lot[];
  locations: { id: string; name: string }[];
  today: string;
  onOpenProduct: (item: StockItem) => void;
  onReceive: () => void;
  onOpenLog: () => void;
  onSetReorder: (productId: string, level: number | null) => void;
}
export function StockHome({ items, movements, lots, locations, today, onOpenProduct, onReceive, onOpenLog, onSetReorder }: Props) {
  const [filter, setFilter] = useState<string>("all");
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const rows = useMemo(() => {
    return items.map((item) => {
      const raw = onHand(movements, item.productId);
      const itemLots = lotsForProduct(lots, item.productId, movements, today);
      const hasLevel = item.reorderLevel != null;
      const low = hasLevel && isBelowReorder(item.productId, movements, item.reorderLevel!);
      const expiring = itemLots.some((l) => l.status === "expiring" || l.status === "expired");
      const loc = locations.find((l) => l.id === item.locationId)?.name ?? "—";
      const value = itemLots.reduce((sum, l) => sum + (l.onHand * (l.costPerUnit ?? 0)), 0);
      return { ...item, raw, lots: itemLots, low, hasLevel, expiring, loc, value };
    });
  }, [items, movements, lots, locations, today]);
  const filtered = rows.filter((r) => {
    if (filter === "all") return true;
    if (filter === "low") return r.low;
    if (filter === "expiring") return r.expiring;
    return r.locationId === filter;
  });
  const totalValue = rows.reduce((s, r) => s + r.value, 0);
  const needsAttention = rows.filter((r) => r.low || r.expiring).length;
  function saveLevel(productId: string) {
    const n = editText.trim() === "" ? null : Number(editText);
    onSetReorder(productId, Number.isFinite(n as number) ? (n as number) : null);
    setEditing(null);
    setEditText("");
  }
  return (
    <section className="page" aria-label="Stock" style={{ padding: "12px 16px", color: "#eeece4" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
        <span style={{ fontSize: 11, letterSpacing: 1.2, color: "#9caf88" }}>◆ FIELDVIEW</span>
        <span style={{ fontSize: 10, border: "1px dashed #C4A035", borderRadius: 12, padding: "2px 8px", color: "#C4A035" }}>EXAMPLE DATA</span>
      </header>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 32, color: "#C4A035" }}>Stock</h1>
          <p style={{ margin: 0, fontSize: 13, color: "#9caf88" }}>{items.length} products · {locations.length} locations · ex.</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" onClick={onOpenLog} style={{ width: 56, height: 36, borderRadius: 18, border: "1px solid #2a2a28", background: "transparent", color: "#eeece4" }}>Log</button>
          <button type="button" onClick={onReceive} style={{ height: 36, padding: "0 16px", borderRadius: 18, background: "#C4A035", color: "#000", border: "none", fontWeight: 600 }}>+ Receive</button>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
        <div className="card" style={{ padding: 12, borderRadius: 14, border: "1px solid #2a2a28" }}>
          <div style={{ fontSize: 12, color: "#9caf88" }}>Inventory value</div>
          <div style={{ fontSize: 22, fontWeight: 600 }}>${totalValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}</div>
          <div style={{ fontSize: 11, color: "#9caf88" }}>on hand · ex.</div>
        </div>
        <div className="card" style={{ padding: 12, borderRadius: 14, border: "1px solid #2a2a28" }}>
          <div style={{ fontSize: 12, color: "#9caf88" }}>Needs attention</div>
          <div style={{ fontSize: 22, fontWeight: 600, color: "#c45c4a" }}>{needsAttention}</div>
          <div style={{ fontSize: 11, color: "#9caf88" }}>Low · Exp · Reorder</div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 6, overflowX: "auto", marginBottom: 12, paddingBottom: 4 }}>
        <button type="button" className={filter === "all" ? "pill on" : "pill"} onClick={() => setFilter("all")}>All</button>
        {locations.map((l) => (
          <button key={l.id} type="button" className={filter === l.id ? "pill on" : "pill"} onClick={() => setFilter(l.id)}>{l.name}</button>
        ))}
        <button type="button" className={filter === "low" ? "pill on" : "pill"} onClick={() => setFilter("low")}>Low</button>
        <button type="button" className={filter === "expiring" ? "pill on" : "pill"} onClick={() => setFilter("expiring")}>Expiring</button>
      </div>
      <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {filtered.map((row) => (
          <li key={row.id} style={{ marginBottom: 8 }}>
            <button type="button" onClick={() => onOpenProduct(row)} style={{ width: "100%", textAlign: "left", background: "#0E0D0B", border: "1px solid #2a2a28", borderRadius: 14, padding: 14, color: "inherit" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <strong style={{ fontSize: 16, color: "#C4A035" }}>{row.name}</strong>
                <span style={{ fontSize: 15 }}>{formatAmount(row.raw, row.unit)}</span>
              </div>
              <div style={{ fontSize: 12, color: "#9caf88", marginTop: 4 }}>
                {row.loc} · {row.lots.length} lot{row.lots.length === 1 ? "" : "s"}
                {row.low ? <span style={{ color: "#c45c4a", marginLeft: 6 }}>Low · Reorder</span> : null}
                {row.expiring ? <span style={{ color: "#C4A035", marginLeft: 6 }}>· Exp 30 d</span> : null}
              </div>
              {!row.hasLevel ? (
                <div style={{ fontSize: 11, color: "#C4A035", marginTop: 4 }} onClick={(e) => { e.stopPropagation(); setEditing(row.productId); setEditText(""); }}>
                  Set reorder level
                </div>
              ) : null}
            </button>
            {editing === row.productId ? (
              <div style={{ marginTop: 4, display: "flex", gap: 4 }}>
                <input inputMode="decimal" placeholder="blank = off" value={editText} onChange={(e) => setEditText(e.target.value)} />
                <button type="button" onClick={() => saveLevel(row.productId)}>Save</button>
                <button type="button" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
