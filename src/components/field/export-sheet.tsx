import { useMemo, useState } from "react";
import { Calendar } from "lucide-react";
import { seasonOf } from "@/lib/field/budget";
import {
  backupJson,
  exportFileName,
  exportRange,
  fieldCsv,
  hoursLabel,
  laborCsv,
  laborHours,
  nutrientReport,
  reportSeason,
  sprayCsv,
  sprayRecords,
  sprayReport,
  type DatePreset,
  type ExportRange,
  type ReportKind,
  type SprayFile,
} from "@/lib/field/export-sheet";
import { printReport } from "@/lib/field/report";
import type { FieldDoc } from "@/lib/field/types";
import { formatDay } from "@/lib/field/units";
import { Sheet } from "./panels";
import { VarietalChips } from "./varietal-chips";

const REPORTS: { id: ReportKind; label: string }[] = [
  { id: "spray", label: "Spray records" },
  { id: "nutrient", label: "Nutrient report" },
  { id: "labor", label: "Labor" },
  { id: "field", label: "Field CSV" },
  { id: "backup", label: "Full backup" },
];

function download(name: string, body: string, type: string) {
  const blob = new Blob([body], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** One export sheet. Dates and scope filter spray and labor. Backup and the field CSV stay whole. */
export function ExportSheet(props: {
  doc: FieldDoc;
  today: string;
  scopeId?: string;
  onClose: () => void;
}) {
  const { doc, today } = props;
  const current = seasonOf(today, doc.lat);
  const [preset, setPreset] = useState<DatePreset>("season");
  const [custom, setCustom] = useState<ExportRange>(() => exportRange({ preset: "season", today, lat: doc.lat }));
  const [scopeId, setScopeId] = useState(props.scopeId || "field");
  const [kind, setKind] = useState<ReportKind>("spray");
  const [sprayFile, setSprayFile] = useState<SprayFile>("pdf");
  const range = exportRange({ preset, today, lat: doc.lat, custom });
  const season = reportSeason(preset, today, doc.lat, range);
  const counts = useMemo(() => ({
    sends: sprayRecords(doc, scopeId, range).length,
    hours: laborHours(doc, scopeId, range),
  }), [doc, scopeId, range.start, range.end]);

  function pickPreset(next: DatePreset) {
    setPreset(next);
    if (next !== "custom") setCustom(exportRange({ preset: next, today, lat: doc.lat }));
  }

  function run() {
    const file = exportFileName(doc.name, kind, range, kind === "backup" ? "json" : kind === "spray" && sprayFile === "pdf" ? "pdf" : kind === "nutrient" ? "pdf" : "csv");
    if (kind === "backup") download(file, backupJson(doc), "application/json");
    else if (kind === "field") download(file, fieldCsv(doc), "text/csv");
    else if (kind === "labor") download(file, laborCsv(doc, scopeId, range), "text/csv");
    else if (kind === "spray" && sprayFile === "csv") download(file, sprayCsv(doc, scopeId, range), "text/csv");
    else if (kind === "spray") printReport({ ...sprayReport(doc, scopeId, range), fileName: file });
    else printReport({ ...nutrientReport(doc, scopeId, season), fileName: file });
  }

  const dates: { id: DatePreset; label: string }[] = [
    { id: "season", label: `Season ${current}` },
    { id: "days", label: "Last 30 days" },
    { id: "last", label: String(current - 1) },
    { id: "custom", label: "Custom" },
  ];
  const sends = `${counts.sends} ${counts.sends === 1 ? "send" : "sends"}`;

  return (
    <Sheet
      title="Export"
      className="ex-sheet"
      guard={false}
      aside={<span className="ex-field">{doc.name}</span>}
      onClose={props.onClose}
      footer={<button type="button" className="ex-go" onClick={run}>Export</button>}
    >
      <p className="ex-k">Dates</p>
      <div className="ex-chips" role="group" aria-label="Dates">
        {dates.map((item) => (
          <button key={item.id} type="button" className={preset === item.id ? "ex-chip is-on" : "ex-chip"} aria-pressed={preset === item.id} onClick={() => pickPreset(item.id)}>{item.label}</button>
        ))}
      </div>
      <div className="ex-span">
        <label>
          <b>{formatDay(range.start, 0)}</b>
          <Calendar size={16} aria-hidden="true" />
          <input type="date" aria-label="From" value={range.start} onChange={(event) => { setPreset("custom"); setCustom({ start: event.target.value, end: range.end }); }} />
        </label>
        <label>
          <b>{formatDay(range.end, 0)}</b>
          <Calendar size={16} aria-hidden="true" />
          <input type="date" aria-label="To" value={range.end} onChange={(event) => { setPreset("custom"); setCustom({ start: range.start, end: event.target.value }); }} />
        </label>
      </div>
      <p className="ex-k">Scope</p>
      <VarietalChips doc={doc} mode="single" selected={scopeId} onSelect={setScopeId} />
      <p className="ex-k">Report</p>
      <div className="ex-reports" role="radiogroup" aria-label="Report">
        {REPORTS.map((item) => {
          const on = kind === item.id;
          const meta = item.id === "spray"
            ? sends
            : item.id === "nutrient"
              ? "N and all"
              : item.id === "labor"
                ? hoursLabel(counts.hours)
                : item.id === "field"
                  ? "whole field"
                  : "everything";
          const format = item.id === "spray" ? sprayFile === "pdf" ? "PDF" : "CSV" : item.id === "nutrient" ? "PDF" : item.id === "backup" ? "JSON" : "CSV";
          return (
            <div key={item.id} className={on ? "ex-row is-on" : "ex-row"} role="radio" aria-checked={on} tabIndex={0} onClick={() => setKind(item.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setKind(item.id); } }}>
              <i />
              <b>{item.label}</b>
              <span>
                {item.id === "spray" && on ? (
                  <em className="ex-fmt">
                    <button type="button" aria-pressed={sprayFile === "csv"} onClick={(event) => { event.stopPropagation(); setSprayFile("csv"); }}>CSV</button>
                    <button type="button" aria-pressed={sprayFile === "pdf"} onClick={(event) => { event.stopPropagation(); setSprayFile("pdf"); }}>PDF</button>
                  </em>
                ) : format}
                {" · "}
                {meta}
              </span>
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}
