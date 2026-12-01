import { Fragment } from "react";
import { Check } from "lucide-react";
import { harvestView } from "@/lib/field/harvest-view";
import type { FieldDoc } from "@/lib/field/types";
import { Sheet } from "./panels";

/** Read-only season harvest. Entry stays on Plan. */
export function HarvestReadSheet(props: {
  doc: FieldDoc;
  scopeId: string;
  season: number;
  focusId?: string;
  onClose: () => void;
  onOpenPlan?: () => void;
}) {
  const view = harvestView(props.doc, props.scopeId, props.season);
  const empty = view.groups.length === 0;
  return (
    <Sheet
      title="Harvest"
      onClose={props.onClose}
      hug
      readOnly
      className="hv-sheet"
      guard={false}
      aside={<span className="hv-year">{view.season}</span>}
    >
      {empty ? (
        <p className="hv-empty">No harvest saved for {view.season}. Harvest is entered on Plan. <button type="button" className="hv-plan" onClick={props.onOpenPlan}>Open Plan</button></p>
      ) : (
        <>
      <div className="hv-grid">
        <div className="hv-head">
          <span />
          <span>Date</span>
          <span>Tons</span>
          <span>Brix</span>
        </div>
        {view.groups.map((group) => (
          <Fragment key={group.id}>
            {group.picks.map((pick, index) => (
              <div key={pick.id} className="hv-row">
                <span className="hv-who">
                  {index === 0 ? (
                    <b><i style={{ background: group.color }} />{group.name}</b>
                  ) : <b />}
                  <small>{pick.note}</small>
                </span>
                <span className="hv-date">{pick.dateLabel}</span>
                <span className={pick.id === props.focusId ? "hv-tons is-on" : "hv-tons"}>{pick.tons}</span>
                <span className="hv-brix">{pick.brix}</span>
              </div>
            ))}
          </Fragment>
        ))}
      </div>
      <footer className="hv-foot">
        <b>Whole field {view.total}</b>
        {view.total === "—" ? null : <span className="hv-carry"><Check size={14} aria-hidden="true" />{view.carry}</span>}
      </footer>
        </>
      )}
    </Sheet>
  );
}
