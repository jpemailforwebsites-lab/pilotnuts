import { useState } from "react";
import { buildCsv, buildFileName, buildHeader, buildLines, buildSettings, buildText, buildTotals, lineValue, type BuildLine } from "@/lib/field/build";
import { postSettings } from "@/lib/field/posts";
import type { BookSettings, FieldDoc } from "@/lib/field/types";
import { Sheet } from "./panels";

/** Box build list. Computed live from the doc each render; writes nothing. Limits are local to this sheet. */
export function BuildSheet({
  doc,
  keys,
  today,
  settings,
  onClose,
  onDownload,
}: {
  doc: FieldDoc;
  keys: string[];
  today: string;
  settings: BookSettings;
  onClose: () => void;
  onDownload: (name: string, body: string) => void;
}) {
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const s = buildSettings(doc);
  const posts = postSettings(doc);
  const totals = buildTotals(doc, keys, s, today, posts);
  const lines = buildLines(totals, s, posts);
  const metric = settings.lengthUnit === "m";
  const file = buildFileName(doc.name, totals);
  const copy = () => {
    const text = buildText(doc.name, totals, lines, metric);
    if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => setCopied("ok"), () => setCopied("fail"));
    } else {
      setCopied("fail");
    }
  };
  const before = lines.filter((line) => line.section !== "Vines");
  const vines = lines.filter((line) => line.section === "Vines");
  const empty = totals.rows === 0;
  return (
    <Sheet
      title={empty ? "Build" : `Build · ${buildHeader(doc.name, totals)}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-primary btn-lg" disabled={empty} onClick={copy}>{copied === "ok" ? "Copied" : "Copy"}</button>
          <span className="bld-csv">
            <button type="button" className="btn btn-ghost btn-lg" disabled={empty} onClick={() => onDownload(file, buildCsv(totals, lines))}>CSV</button>
            {empty ? null : <small>{file}</small>}
          </span>
        </>
      }
    >
      <div className="bld-body">
        {empty ? <p className="note">No in-field vines in this box. Draw the box over the rows first.</p> : null}
        {totals.cut > 0 ? <p className="bld-meta">{totals.cut} {totals.cut === 1 ? "row" : "rows"} cut by box</p> : null}
        {metric ? <p className="bld-meta">Build list is in feet.</p> : null}
        {copied === "fail" ? <p className="bld-meta">Copy did not work on this phone. Use CSV.</p> : null}
        {empty ? null : (
          <>
            <BuildLines lines={before} />
            <BuildLines lines={vines} />
          </>
        )}
      </div>
    </Sheet>
  );
}

function BuildLines({ lines }: { lines: BuildLine[] }) {
  return (
    <>
      {lines.map((line, i) => (
        <div key={line.item}>
          {i === 0 || lines[i - 1].section !== line.section ? <p className="bld-sec">{line.section}</p> : null}
          <p className="bld-line">
            <span><b>{line.item}</b>{line.note ? <small>{line.note}</small> : null}</span>
            <em>{line.rate != null ? lineValue(line) : <>{line.qty == null ? "–" : line.qty.toLocaleString("en-US")}{line.unit === "ft" && line.qty != null ? <i> ft</i> : null}</>}</em>
          </p>
        </div>
      ))}
    </>
  );
}
