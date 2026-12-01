import { X } from "lucide-react";
import { viewInfoRows } from "@/lib/field/view-info";
import type { FieldDoc } from "@/lib/field/types";

/** View > Info. Same shell as the vine card. Reads the open field and box; writes nothing. */
export function ViewInfoCard({ doc, keys, onClose }: { doc: FieldDoc; keys: readonly string[]; onClose: () => void }) {
  const model = viewInfoRows(doc, keys);
  return (
    <section className="vine-tray view-info" aria-label={model.title}>
      <header className="vt-head">
        <h2>{model.title}</h2>
        <button type="button" className="vt-x" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </header>
      <div className="vi-rows">
        {model.rows.map((row) => (
          <p key={row.state} className={row.muted ? "vi-row is-muted" : row.planted ? "vi-row is-planted" : "vi-row"}>
            {row.planted ? null : <i className={`swatch swatch-${row.state}`} />}
            <span>{row.label}{row.note ? <small>{row.note}</small> : null}</span>
            <b>{row.count.toLocaleString("en-US")}</b>
            <em>{row.percent}</em>
          </p>
        ))}
      </div>
    </section>
  );
}
