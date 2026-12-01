import { useMemo, useState } from "react";
import type { BookSettings, FieldDoc } from "@/lib/field/types";
import { buildFieldReport, printReport, reportHtml, type ReportScope } from "@/lib/field/report";
import { Sheet } from "./panels";

export function ReportSheet({
  doc,
  settings,
  today,
  gdd,
  onClose,
}: {
  doc: FieldDoc;
  settings: BookSettings;
  today: string;
  gdd: number | null;
  onClose: () => void;
}) {
  const [scope, setScope] = useState<ReportScope>("season");
  const report = useMemo(() => buildFieldReport({ doc, settings, today, scope, gdd }), [doc, settings, today, scope, gdd]);
  const download = () => {
    const blob = new Blob([reportHtml(report)], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${doc.name}-report.html`;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Sheet
      title="Report"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button>
          <button type="button" className="btn btn-primary btn-lg" onClick={() => printReport(report)}>Print</button>
        </>
      }
    >
      <div className="seg" role="group" aria-label="Report range">
        <button type="button" aria-pressed={scope === "season"} className={scope === "season" ? "on" : ""} onClick={() => setScope("season")}>This season</button>
        <button type="button" aria-pressed={scope === "all"} className={scope === "all" ? "on" : ""} onClick={() => setScope("all")}>All years</button>
      </div>
      <p className="t-caption">{report.subtitle}</p>
      <p className="note">Print opens a page you can save as a PDF. Labor cost is not stored.</p>
      <button type="button" className="btn secondary" onClick={download}>Download HTML</button>
      {report.sections.map((section) => (
        <article key={section.title} className="rowcard">
          <h3 className="section">{section.title}</h3>
          {section.lines.map((line) => (
            <div key={`${section.title}-${line.label}`} className="kv">
              <span className="k">{line.swatch ? <i className={`swatch ${line.swatch}`} /> : null}{line.label}</span>
              <span className="v">{line.value}</span>
            </div>
          ))}
        </article>
      ))}
    </Sheet>
  );
}
