import { useEffect, useMemo, useState } from "react";
import { Upload } from "lucide-react";
import { nReport, nReportPrint } from "@/lib/field/n-report";
import { printReport } from "@/lib/field/report";
import type { FieldDoc, Op } from "@/lib/field/types";

/** Nitrogen report. Scope and season come from the Data chips. */
export function NReportView(props: {
  doc: FieldDoc;
  scopeId: string;
  season: number;
  editor?: boolean;
  onCommit?: (op: Op) => unknown;
  onOpenWater?: () => void;
  onBack?: () => void;
  /** Reports wraps its own title. The hash view keeps the page chrome. */
  bare?: boolean;
  backLabel?: string;
  heading?: string;
}) {
  const view = useMemo(
    () => nReport({ doc: props.doc, scopeId: props.scopeId, season: props.season }),
    [props.doc, props.scopeId, props.season],
  );
  const [cite, setCite] = useState(false);
  const [draft, setDraft] = useState(view.factorText);
  useEffect(() => { setDraft(view.factorText); }, [view.factorText]);

  function commit(value: string) {
    if (!props.editor || !props.onCommit) return;
    const trimmed = value.trim();
    const next = trimmed === "" ? null : Number(trimmed);
    if (next != null && !Number.isFinite(next)) return;
    if (next == null && props.doc.fruitNLbPerTon == null) return;
    if (next != null && next === props.doc.fruitNLbPerTon) return;
    props.onCommit({
      id: crypto.randomUUID(),
      fieldId: props.doc.id,
      type: "field.meta",
      baseVersion: props.doc.version,
      patch: { fruitNLbPerTon: next },
    });
  }

  const showNet = view.rows.some((row) => row.tons != null);

  return (
    <section className="nr" aria-label="Nitrogen">
      {props.bare ? null : (
        <button type="button" className="fx-back nr-back" onClick={props.onBack}>{props.backLabel ?? "‹ Data"}</button>
      )}
      {props.bare ? null : <h2>{props.heading ?? "Nitrogen"}</h2>}
      <p className="nr-total">
        <span>Applied · lb N</span>
        <b>
          {view.appliedText}
          <small>{view.perAcreText} lb/ac</small>
        </b>
      </p>
      <div className="nr-meter">
        <div className="nr-bar">
          {view.segments.map((part) => (
            <i key={part.id} style={{ flexGrow: part.lb, background: part.color }} />
          ))}
          {view.removedAt != null ? <span className="nr-tick" style={{ left: `${view.removedAt}%` }} /> : null}
        </div>
        {view.removedLabel ? (
          <p className="nr-tick-label" style={{ left: `${Math.min(78, Math.max(22, view.removedAt ?? 0))}%` }}>{view.removedLabel}</p>
        ) : null}
      </div>
      <div className="nr-sources">
        {view.sources.map((source) => {
          const body = (
            <>
              <i style={{ background: source.lb == null ? "transparent" : source.color }} />
              <span>
                {source.lb == null ? `${source.name} · ${source.text}` : source.name}
                {source.detail ? <small className="nr-sub">{source.detail}</small> : null}
              </span>
              {source.lb == null ? null : (
                <b>
                  {source.text}
                  {source.perAcre ? <small>{source.perAcre} lb/ac</small> : null}
                </b>
              )}
            </>
          );
          if (source.kind === "irrigation") {
            return (
              <button key={source.id} type="button" className={source.lb == null ? "is-miss" : source.detail ? "has-sub" : ""} onClick={props.onOpenWater}>
                {body}
              </button>
            );
          }
          return (
            <p key={source.id} className={source.lb == null ? "is-miss" : ""}>
              {body}
            </p>
          );
        })}
        <p className={view.harvest ? "" : "is-wait"}>
          <i />
          <span>{view.harvest ? `Removed by crop · ${view.tonsText}` : "Removed by crop · No harvest yet"}</span>
          {view.harvest ? <b>{view.removedText}</b> : null}
        </p>
      </div>
      <div className="nr-factor">
        {props.editor ? (
          <input
            inputMode="decimal"
            aria-label="lb N per short ton"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => commit(draft)}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
          />
        ) : <b>{view.factorText}</b>}
        <button type="button" aria-expanded={cite} onClick={() => setCite((open) => !open)}>lb N / short ton</button>
      </div>
      {cite ? <p className="nr-cite">{view.sourcePlain}</p> : null}
      {view.harvest ? (
        <p className="nr-net"><span>Applied minus removed</span><b>{view.netText}</b></p>
      ) : null}
      <div className={showNet ? "nr-scope" : "nr-scope is-no-net"}>
        <p className="nr-head"><span>By scope · lb N</span><span>Applied</span><span>Removed</span>{showNet ? <span>Net</span> : null}</p>
        {view.rows.map((row) => (
          <p key={row.id || "unassigned"} className={row.id === props.scopeId ? "is-on" : ""}>
            <span><i style={{ background: row.color }} />{row.name}</span>
            <span>{row.appliedText}</span>
            <span className={row.removedLb == null ? "is-wait" : ""}>{row.removedText}</span>
            {showNet ? <span className={row.netLb == null ? "is-dash" : ""}>{row.netText || "—"}</span> : null}
          </p>
        ))}
      </div>
      {props.bare ? null : (
        <button type="button" className="nr-pdf" onClick={() => printReport(nReportPrint(view, props.doc.name))}>
          <Upload size={16} /> Export PDF
        </button>
      )}
    </section>
  );
}
