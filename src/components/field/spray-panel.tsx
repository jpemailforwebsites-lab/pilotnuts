import { useState } from "react";
import { Trash2 } from "lucide-react";
import { activeVarietals } from "@/lib/field/doc";
import { pestLabel, SCALE_LINES } from "@/lib/field/season";
import { driftWarning, phiHarvestWarning, sulfurHeatWarning } from "@/lib/field/spray";
import { sprayPhiEnd, sprayReiEnd } from "@/lib/field/agenda";
import type { FieldDoc, Op } from "@/lib/field/types";
import { formatClock, formatDay } from "@/lib/field/units";
import { Confirm, Sheet } from "./panels";

export function SprayDiary({
  doc,
  editor,
  days,
  onClose,
  onOp,
}: {
  doc: FieldDoc;
  editor: boolean;
  days: readonly { date: string; tmaxF: number | null }[];
  onClose: () => void;
  onOp: (op: Op) => { ok: boolean; reason?: string };
}) {
  const [ask, setAsk] = useState<string | null>(null);
  const scouts = doc.scouts.filter((log) => log.kind === "watch" || log.kind === "disease" || log.kind === "frost");
  return (
    <Sheet title="Spray diary" onClose={onClose} backOnly>
      <p className="t-caption">Pre-harvest wait and restricted entry end dates are calculated. Add a spray from the gold Add button.</p>
      {doc.sprays.length === 0 ? <div className="empty"><p>No sprays yet.</p></div> : (
        <ul className="plain">
          {doc.sprays.slice().reverse().map((spray) => {
            const block = spray.varietalId ? activeVarietals(doc).find((item) => item.id === spray.varietalId)?.name ?? "Varietal" : "Whole field";
            const vines = spray.cells?.length ? `${spray.cells.length} vines` : block;
            const phi = sprayPhiEnd(spray);
            const rei = sprayReiEnd(spray);
            const drift = driftWarning(spray);
            const heat = sulfurHeatWarning(spray, days);
            const wait = phiHarvestWarning(doc, spray);
            const epa = spray.epa && !/example|placeholder/i.test(spray.epa) ? spray.epa : "";
            const name = spray.product.trim() || "Spray";
            return (
              <li key={spray.id} className="rowcard">
                <div className="spread">
                  <strong>{name} · {formatDay(spray.date)}</strong>
                  {editor ? <button type="button" className="btn btn-destructive" onClick={() => setAsk(spray.id)}><Trash2 size={18} aria-hidden="true" />Delete</button> : null}
                </div>
                <div className="kv"><span className="k">Pre-harvest wait ends</span><span className="v">{formatDay(phi)}</span></div>
                {heat ? <p className="banner">{heat}</p> : null}
                {drift ? <p className="banner banner-danger">{drift}</p> : null}
                {wait ? <p className="banner">{wait}</p> : null}
                <div className="kv"><span className="k">Time</span><span className="v">{formatClock(spray.time)}</span></div>
                <div className="kv"><span className="k">Block</span><span className="v">{vines}</span></div>
                {spray.rate ? <div className="kv"><span className="k">Rate</span><span className="v">{spray.rate}</span></div> : null}
                {spray.volumeGal != null ? <div className="kv"><span className="k">Volume</span><span className="v">{spray.volumeGal} gal</span></div> : null}
                {spray.windMph != null ? <div className="kv"><span className="k">Wind</span><span className="v">{spray.windMph} mph</span></div> : null}
                {spray.tempF != null ? <div className="kv"><span className="k">Temperature</span><span className="v">{spray.tempF} °F</span></div> : null}
                {spray.applicator ? <div className="kv"><span className="k">Applicator</span><span className="v">{spray.applicator}</span></div> : null}
                {epa ? <div className="kv"><span className="k">EPA</span><span className="v">{epa}</span></div> : null}
                <div className="kv"><span className="k">Restricted entry ends</span><span className="v">{formatDay(rei.date)} · {formatClock(rei.time)}</span></div>
              </li>
            );
          })}
        </ul>
      )}
      <h3 className="section">Scouting</h3>
      {scouts.length === 0 ? <p className="note">No scout, disease, or frost notes yet.</p> : (
        <ul className="plain">
          {scouts.slice().reverse().map((log) => (
            <li key={log.id} className="rowcard">
              <strong>{log.kind === "disease" ? pestLabel(log) : log.kind === "frost" ? "Frost" : "Watch"} · {formatDay(log.date)}</strong>
              {log.severityMode === "scale" && log.scale != null ? <span className="t-caption">Scale {log.scale} · {SCALE_LINES[log.scale] ?? ""}</span> : null}
              {log.note ? <span className="t-caption">{log.note}</span> : null}
              {log.photos.map((photo, index) => (
                <img key={index} src={photo} alt="" style={{ width: "100%", borderRadius: 8 }} />
              ))}
            </li>
          ))}
        </ul>
      )}
      {ask ? (
        <Confirm
          title="Delete this spray?"
          body="The diary keeps the date, but this record goes away."
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            const id = ask;
            setAsk(null);
            onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "spray.delete", baseVersion: doc.version, sprayId: id });
          }}
        />
      ) : null}
    </Sheet>
  );
}
