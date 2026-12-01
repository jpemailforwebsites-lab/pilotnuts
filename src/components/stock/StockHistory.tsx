import type { Movement } from "../../lib/stock/ledger";
import { formatAmount } from "../../lib/units";

interface Props {
  movements: Movement[];
  unit: string;
}

export function StockHistory({ movements, unit }: Props) {
  const sorted = [...movements].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  if (sorted.length === 0) {
    return <p className="t-caption">No movements yet.</p>;
  }
  return (
    <ul className="history-list" style={{ listStyle: "none", margin: "8px 0 0", padding: 0, width: "100%" }}>
      {sorted.map((m) => (
        <li key={m.id} className="card" style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: 12 }}>
          <div>
            <strong>{m.type}</strong>
            <div style={{ fontSize: 12, color: "#9caf88" }}>
              {m.date} · {m.sourceLabel || m.reason || "—"}
            </div>
          </div>
          <span>{formatAmount(m.quantity, unit)}</span>
        </li>
      ))}
    </ul>
  );
}
