import { useMemo } from "react";
import type { LabLedger } from "@/lib/lab-analyzer/applied";
import type { LabBudgetContext, LabSheet } from "@/lib/lab-analyzer/engine";
import { canonNutrientKey } from "@/lib/lab-analyzer/keys";
import { LabAnalyzeGate } from "./lab-results";

type Row = { nutrient: string; value: string; unit: string; rangeText?: string; method?: string };

/** Brief analyzing animation, then the lab results screen. No countdown. */
export function TerraVineFlow(props: {
  kind: "soil" | "tissue";
  rows: readonly Row[];
  varietal: string;
  stage: string;
  fieldName: string;
  kicker: string;
  date?: string;
  lab?: string;
  onCancel: () => void;
  onDone: () => void;
  onAddToPlan?: () => void;
  budget?: LabBudgetContext;
  ledger?: LabLedger | null;
}) {
  const sheet = useMemo<LabSheet>(() => {
    const values: LabSheet["values"] = {};
    for (const row of props.rows) {
      const num = Number(row.value);
      if (!Number.isFinite(num)) continue;
      const key = canonNutrientKey(row.nutrient);
      if (!key || key === "pH") continue;
      values[key] = {
        value: num,
        unit: row.unit || "",
        ...(row.rangeText ? { rangeText: row.rangeText } : {}),
        ...(row.method ? { method: row.method } : {}),
      };
    }
    const stage = props.stage || (props.kind === "tissue" ? "Petiole" : "Soil");
    return {
      id: props.kicker || "draft",
      name: props.varietal || props.fieldName || "Sample",
      lab: props.lab || "Lab",
      type: props.kind === "tissue" ? "petiole" : "soil",
      date: props.date || "",
      stage,
      variety: props.varietal || props.fieldName || "",
      values,
      pH: values.pH?.value ?? null,
    };
  }, [props.date, props.fieldName, props.kicker, props.kind, props.lab, props.rows, props.stage, props.varietal]);

  return (
    <div className="lab-sheet is-front">
      <LabAnalyzeGate sheet={sheet} onDone={props.onDone} onAddToPlan={props.onAddToPlan} budget={props.budget} ledger={props.ledger} />
    </div>
  );
}
