import { useMemo, useState } from "react";
import { canConvert, convertMass, convertVolume, formatAmount, type MassUnit, type VolumeUnit } from "../../lib/units";
import { onHand, type Lot, type Movement, type Supplier, type StorageLocation } from "../../lib/stock/ledger";
import { lotsForProduct } from "../../lib/stock/lots";
import { isBelowReorder } from "../../lib/stock/reorder";
import { StockHistory } from "./StockHistory";
import { ReceiveSheet } from "./ReceiveSheet";

export interface StockItem {
  id: string;
  name: string;
  kind: "mass" | "volume";
  /** Current amount in `unit`, used when this product has no ledger rows yet. */
  amount: number;
  unit: MassUnit | VolumeUnit;
  productId: string;
  reiHours?: number | null;
  phiDays?: number | null;
  rainFreeHours?: number | null;
  reorderLevel?: number | null;
}

interface Props {
  items: StockItem[];
  movements?: Movement[];
  lots?: Lot[];
  suppliers?: Supplier[];
  locations?: StorageLocation[];
  today?: string;
  onChange: (items: StockItem[]) => void;
  onAddLot?: (lot: Lot) => void;
  onAddMovement?: (m: Movement) => void;
  onAddSupplier?: (name: string) => void | string;
  onAddLocation?: (name: string) => void | string;
  onSetReiPhi?: (productId: string, rei: number | null, phi: number | null) => void;
  onSetReorder?: (productId: string, level: number | null) => void;
  displayUnit?: { mass: MassUnit; volume: VolumeUnit };
}

function parseOptional(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}

export function StockPage({
  items,
  movements = [],
  lots = [],
  suppliers = [],
  locations = [],
  today = new Date().toISOString().slice(0, 10),
  onChange,
  onAddLot,
  onAddMovement,
  onAddSupplier,
  onAddLocation,
  onSetReiPhi,
  onSetReorder,
  displayUnit = { mass: "lb", volume: "gal" },
}: Props) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [receiveFor, setReceiveFor] = useState<StockItem | null>(null);
  const [reorderEdit, setReorderEdit] = useState<string | null>(null);
  const [reorderText, setReorderText] = useState("");
  const target = confirmId ? items.find((i) => i.id === confirmId) : null;
  const rows = useMemo(
    () =>
      items.map((item) => {
        const hasLedger = movements.some((m) => m.productId === item.productId);
        const raw = hasLedger ? onHand(movements, item.productId) : item.amount;
        const display =
          item.kind === "mass"
            ? convertMass(raw, item.unit as MassUnit, displayUnit.mass)
            : convertVolume(raw, item.unit as VolumeUnit, displayUnit.volume);
        const showUnit = item.kind === "mass" ? displayUnit.mass : displayUnit.volume;
        const itemLots = lotsForProduct(lots, item.productId, movements, today);
        const low = hasLedger && isBelowReorder(item.productId, movements, item.reorderLevel ?? null);
        return { ...item, display, showUnit, raw, lots: itemLots, low };
      }),
    [items, movements, lots, today, displayUnit],
  );

  function confirmDelete() {
    if (!confirmId) return;
    onChange(items.filter((i) => i.id !== confirmId));
    setConfirmId(null);
  }

  function saveReorder(productId: string) {
    const trimmed = reorderText.trim();
    const n = trimmed === "" ? null : Number(trimmed);
    onSetReorder?.(productId, n != null && Number.isFinite(n) && n >= 0 ? n : null);
    setReorderEdit(null);
    setReorderText("");
  }

  return (
    <section className="page" aria-label="Stock">
      <h2 className="page-title">Stock</h2>
      {rows.length === 0 ? (
        <div className="empty">
          <h3>No stock</h3>
          <p>Add a product to track inventory.</p>
        </div>
      ) : (
        <ul className="stock-list">
          {rows.map((row) => (
            <li key={row.id} className="card" style={{ position: "relative" }}>
              {row.low ? <span style={{ position: "absolute", top: 8, right: 8, background: "#c45c4a", color: "#fff", borderRadius: 8, padding: "2px 6px", fontSize: 11 }}>Low</span> : null}
              <div>
                <strong>{row.name}</strong>
                <span className="t-caption">{formatAmount(row.display, row.showUnit)}</span>
                <span className="t-caption">
                  REI {row.reiHours == null ? "not set" : `${row.reiHours} h`} · PHI {row.phiDays == null ? "not set" : `${row.phiDays} d`}
                </span>
                <span className="t-caption">
                  Reorder {row.reorderLevel == null ? "off" : formatAmount(row.reorderLevel, row.unit)}
                </span>
              </div>
              <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
                REI hours
                <input
                  aria-label={`REI hours for ${row.name}`}
                  inputMode="decimal"
                  placeholder="not set"
                  value={row.reiHours ?? ""}
                  onChange={(e) => onSetReiPhi?.(row.productId, parseOptional(e.target.value), row.phiDays ?? null)}
                  style={{ width: 72 }}
                />
              </label>
              <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
                PHI days
                <input
                  aria-label={`PHI days for ${row.name}`}
                  inputMode="decimal"
                  placeholder="not set"
                  value={row.phiDays ?? ""}
                  onChange={(e) => onSetReiPhi?.(row.productId, row.reiHours ?? null, parseOptional(e.target.value))}
                  style={{ width: 72 }}
                />
              </label>
              <button type="button" onClick={() => { setReorderEdit(row.productId); setReorderText(row.reorderLevel == null ? "" : String(row.reorderLevel)); }}>Reorder level</button>
              <button type="button" onClick={() => setReceiveFor(row)}>Receive</button>
              <button type="button" onClick={() => setOpenHistory(openHistory === row.productId ? null : row.productId)}>
                History
              </button>
              <button type="button" onClick={() => setConfirmId(row.id)}>
                Delete
              </button>
              {reorderEdit === row.productId ? (
                <div>
                  <input aria-label={`Reorder level for ${row.name}`} inputMode="decimal" placeholder="blank = off" value={reorderText} onChange={(e) => setReorderText(e.target.value)} />
                  <button type="button" onClick={() => saveReorder(row.productId)}>Save</button>
                  <button type="button" onClick={() => setReorderEdit(null)}>Cancel</button>
                  <p className="t-caption">Compared with on-hand in {row.unit}. Blank turns the alert off.</p>
                </div>
              ) : null}
              {row.lots.length > 0 ? (
                <ul>
                  {row.lots.map((l) => (
                    <li key={l.id} style={{ fontSize: 13, color: l.status === "expired" ? "#c45c4a" : l.status === "expiring" ? "#C4A035" : undefined }}>
                      Lot {l.lotNumber} · {formatAmount(l.onHand, l.unit)}
                      {l.expiry ? ` · exp ${l.expiry}` : ""}
                      {l.status === "expired" ? " · expired" : l.status === "expiring" ? " · expiring soon" : ""}
                    </li>
                  ))}
                </ul>
              ) : null}
              {openHistory === row.productId ? (
                <StockHistory movements={movements.filter((m) => m.productId === row.productId)} unit={row.showUnit} />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {receiveFor ? (
        <ReceiveSheet
          productId={receiveFor.productId}
          productName={receiveFor.name}
          kind={receiveFor.kind}
          defaultUnit={receiveFor.unit}
          suppliers={suppliers}
          locations={locations}
          onAddSupplier={(name) => onAddSupplier?.(name)}
          onAddLocation={(name) => onAddLocation?.(name)}
          onReceive={(lot, movement) => {
            const entered = lot.unit;
            const target = receiveFor.unit;
            const convertible = entered === target || canConvert(entered, target, receiveFor.kind);
            const quantity = !convertible || entered === target
              ? lot.receivedQty
              : receiveFor.kind === "mass"
                ? convertMass(lot.receivedQty, entered as MassUnit, target as MassUnit)
                : convertVolume(lot.receivedQty, entered as VolumeUnit, target as VolumeUnit);
            const unit = convertible ? target : entered;
            const costPerUnit = lot.costTotal != null && quantity > 0 ? lot.costTotal / quantity : lot.costPerUnit;
            onAddLot?.({ ...lot, receivedQty: quantity, unit, costPerUnit });
            onAddMovement?.({ ...movement, quantity, unit });
          }}
          onClose={() => setReceiveFor(null)}
        />
      ) : null}
      {target ? (
        <div className="confirm-sheet" role="dialog" aria-modal="true">
          <p>Delete {target.name}?</p>
          <div>
            <button type="button" onClick={confirmDelete}>Delete</button>
            <button type="button" onClick={() => setConfirmId(null)}>Cancel</button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
