import { alerts, type ReorderLevel } from "../../lib/stock/reorder";
import type { Movement } from "../../lib/stock/ledger";

interface Props {
  products: { productId: string; name: string }[];
  movements: Movement[];
  levels: ReorderLevel[];
}

export function HomeAlerts({ products, movements, levels }: Props) {
  const list = alerts(products, movements, levels);
  if (list.length === 0) return null;
  return (
    <section className="home-alerts" aria-label="Reorder alerts" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <h3 style={{ margin: 0, fontSize: 14, color: "#c4a574" }}>Reorder</h3>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
        {list.map((a) => {
          const unit = levels.find((level) => level.productId === a.productId)?.unit ?? "";
          return (
            <li key={a.productId} className="card" style={{ color: "#eeece4" }}>
              {a.name}: on hand {a.onHand} {unit} · reorder {a.level} {unit}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
