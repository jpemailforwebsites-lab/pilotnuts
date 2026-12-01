import { useState } from "react";
import type { Nutrient } from "@/lib/field/budget";
import type { LedgerRow } from "../../lib/nutrient/ledger";
import type { ElementCode } from "../../lib/nutrient/types";
import { ZeroSafeBar } from "../field/bars";
import { ElementMark } from "../field/element-mark";

const MARKS = new Set<string>(["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"]);

interface Props {
  rows: LedgerRow[];
  onTarget?: (element: ElementCode, targetG: number | null) => void;
  canWrite?: boolean;
}

function Mark({ element }: { element: string }) {
  if (MARKS.has(element)) return <ElementMark nutrient={element as Nutrient} />;
  return <strong>{element}</strong>;
}

export function NutrientLedger({ rows, onTarget, canWrite = true }: Props) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  return (
    <section aria-label="Nutrient ledger" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h2 style={{ margin: "4px 0 0", fontSize: 16, color: "#eeece4" }}>Nutrient ledger</h2>
      {rows.map((row) => {
        const pct = row.targetG && row.targetG > 0 ? Math.min(100, (row.appliedG / row.targetG) * 100) : 0;
        const shown = row.element in drafts ? drafts[row.element] : row.targetG == null ? "" : String(row.targetG);
        return (
          <article key={row.element} style={{ padding: 12, marginBottom: 0, background: "#161a17", border: "1px solid #2c382e", borderRadius: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <Mark element={row.element} />
              <span className="t-caption">
                {row.appliedG.toFixed(0)} g applied
                {row.targetG != null ? ` · target ${row.targetG.toFixed(0)} g` : ""}
              </span>
            </div>
            <ZeroSafeBar parts={[{ key: "applied", value: pct, className: "live" }]} />
            <div className="t-caption">
              Gap {row.gapG == null ? "n/a" : `${row.gapG.toFixed(0)} g`}
              {" · "}
              Removed {row.removedG > 0 ? `${row.removedG.toFixed(0)} g` : "not set"}
              {" · "}
              Balance {row.balanceG.toFixed(0)} g
              {" · "}
              Cost/kg {row.costPerKg == null ? "n/a" : `$${row.costPerKg.toFixed(2)}`}
            </div>
            {onTarget ? (
              <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, fontSize: 12, color: "#c4a574" }}>
                Target g
                <input
                  inputMode="decimal"
                  placeholder="not set"
                  aria-label={`Target grams for ${row.element}`}
                  disabled={!canWrite}
                  value={shown ?? ""}
                  onChange={(event) => {
                    const raw = event.target.value;
                    setDrafts((prev) => ({ ...prev, [row.element]: raw }));
                    const trimmed = raw.trim();
                    if (trimmed === "") {
                      onTarget(row.element, null);
                      return;
                    }
                    const next = Number(trimmed);
                    if (!Number.isFinite(next) || next < 0) return;
                    onTarget(row.element, next);
                  }}
                  style={{
                    width: 96,
                    background: "#0c100d",
                    color: "#eeece4",
                    border: "1px solid #3a4f3f",
                    borderRadius: 8,
                    padding: "6px 8px",
                  }}
                />
              </label>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}
