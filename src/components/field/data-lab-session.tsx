import { useState } from "react";
import { activeVarietals } from "@/lib/field/doc";
import { saveReport, type LabReport } from "@/lib/field/plan-evidence";
import { viewSeason } from "@/lib/field/phenology";
import type { FieldDoc } from "@/lib/field/types";
import { labBudgetContext } from "@/lib/field/vigor";
import { analyzeSample } from "@/lib/lab-analyzer/engine";
import { requestPlanChipFlight } from "@/lib/lab-analyzer/plan-chips";
import { LabResults, sheetForReport } from "./lab-results";
import { SoilLabImport, type SoilSpotHandlers } from "./soil-lab-import";
import { useBackLayer } from "./use-back";

export type DataLabRequest = {
  kind: "soil" | "tissue";
  varietalId: string;
  from?: "data";
  report?: LabReport;
};

/**
 * Soil lab / petiole importer launched from Data → Varietal → Tests.
 * Stays mounted until Back, Discard, or Done. Does not touch Plan's lab route.
 */
export function DataLabSession(props: {
  doc: FieldDoc;
  today: string;
  request: DataLabRequest;
  onClose: () => void;
  onOpenPlan?: (scopeId: string) => void;
  onPickSoilSpot?: (pick: SoilSpotHandlers) => void;
}) {
  const { doc, request } = props;
  const varietal = doc.varietals.find((item) => item.id === request.varietalId && !item.deletedAt);
  const name = varietal?.name ?? "Varietal";
  const season = viewSeason(doc, props.today);
  const budget = labBudgetContext(doc, request.varietalId, season);
  const ledger = { doc, scopeId: request.varietalId, season };
  const [report, setReport] = useState<LabReport | null>(props.request.report ?? null);
  useBackLayer("sheet", true, props.onClose);
  function addToPlan(next: LabReport) {
    const scopeId = next.scopeId || request.varietalId;
    requestPlanChipFlight({ nonce: Date.now(), scopeId, reportId: next.id });
    props.onOpenPlan?.(scopeId);
    props.onClose();
  }

  if (report) {
    const done = props.onClose;
    const sheet = sheetForReport(report, name);
    return (
      <div className="lab-sheet">
        <LabResults sheet={sheet} analysis={analyzeSample(sheet, budget)} ledger={ledger} onDone={done} onAddToPlan={() => addToPlan(report)} />
      </div>
    );
  }

  return (
    <SoilLabImport
      varietalName={name}
      scopeId={request.varietalId}
      varietals={activeVarietals(doc).map((item) => ({ id: item.id, name: item.name, color: item.color }))}
      fieldId={doc.id}
      today={props.today}
      kind={request.kind}
      initialTissue={request.kind === "tissue" ? "petiole" : ""}
      initialTiming={request.kind === "tissue" ? "bloom" : ""}
      onBack={props.onClose}
      onManual={() => undefined}
      field={{ rows: doc.rows, vinesPerRow: doc.vinesPerRow, edges: doc.edges }}
      fieldName={doc.name}
      onPickSoilSpot={props.onPickSoilSpot}
      budget={budget}
      ledger={ledger}
      onAddToPlan={addToPlan}
      onSave={(next, ctx) => {
        const stamped = { ...next, season };
        const result = saveReport(stamped, doc.lat);
        if (!result.ok) return result;
        if (!ctx?.more) setReport(stamped);
        return result;
      }}
    />
  );
}
