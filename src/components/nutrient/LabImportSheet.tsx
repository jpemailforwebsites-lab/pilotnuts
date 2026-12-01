import { useState, type ChangeEvent } from "react";
import type { ElementCode, LabMapping, LabResult } from "../../lib/nutrient/types";
import { applyMapping, extractPdfText, guessElements, parseCsv } from "../../lib/nutrient/lab-import";
import { toLabTest, type LabTest } from "../../lib/soil/tests";
import { ElementMark } from "../field/element-mark";
import type { Nutrient } from "@/lib/field/budget";
import { ScopeChip, ScopeRow } from "../field/scope-chip";

const ELEMENTS: ElementCode[] = ["N", "P", "K", "Ca", "Mg", "S", "Fe", "Mn", "Zn", "Cu", "B", "Mo"];
const MARKS = new Set<string>(["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"]);

export const EXPECTED_UNITS: Record<string, string[]> = {
  N: ["ppm", "mg/kg", "%"],
  P: ["ppm", "mg/kg", "%"],
  K: ["ppm", "mg/kg", "%"],
  Ca: ["ppm", "mg/kg", "%"],
  Mg: ["ppm", "mg/kg", "%"],
  S: ["ppm", "mg/kg", "%"],
  Fe: ["ppm", "mg/kg"],
  Mn: ["ppm", "mg/kg"],
  Zn: ["ppm", "mg/kg"],
  Cu: ["ppm", "mg/kg"],
  B: ["ppm", "mg/kg"],
  Mo: ["ppm", "mg/kg"],
};

interface Props {
  blockId: string;
  existingMappings: LabMapping[];
  expectedUnits: typeof EXPECTED_UNITS;
  onSaveMapping: (m: LabMapping) => void;
  onImport: (result: LabResult, test: LabTest) => void;
  onClose: () => void;
}

const labelStyle = { display: "flex", flexDirection: "column" as const, gap: 4, fontSize: 13, color: "#eeece4" };
const fieldStyle = {
  background: "#0c100d",
  color: "#eeece4",
  border: "1px solid #3a4f3f",
  borderRadius: 8,
  padding: "8px 10px",
  fontSize: 14,
};

export function LabImportSheet({ blockId, existingMappings, expectedUnits, onSaveMapping, onImport, onClose }: Props) {
  const [labName, setLabName] = useState("");
  const [kind, setKind] = useState<"soil" | "tissue">("soil");
  const [fileName, setFileName] = useState("");
  const [fileDate, setFileDate] = useState(new Date().toISOString().slice(0, 10));
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<{ header: string; element: ElementCode | null; unit: string }[]>([]);
  const [preview, setPreview] = useState<LabResult | null>(null);
  const [unitFixes, setUnitFixes] = useState<Record<string, string>>({});
  const [step, setStep] = useState<"file" | "map" | "preview">("file");
  const [note, setNote] = useState("");

  function begin(parsed: string[][], name: string) {
    setRows(parsed);
    const headers = parsed[0] || [];
    if (headers.length === 0 || parsed.length < 2) {
      setNote("The file needs a header row and one data row.");
      setStep("file");
      return;
    }
    const guessed = guessElements(headers).map((g) => ({ ...g, unit: "" }));
    const existing = existingMappings.find((m) => m.labName.toLowerCase() === labName.trim().toLowerCase());
    if (existing) {
      setMapping(existing.columns.map((c) => ({ header: c.header, element: c.element, unit: c.unit })));
      const result = applyMapping(parsed, existing, blockId, kind, name, fileDate);
      setPreview(result);
      setUnitFixes({});
      setStep("preview");
      setNote(result.values.length ? "" : "No numeric values matched the saved mapping.");
      return;
    }
    setMapping(guessed);
    setPreview(null);
    setStep("map");
    setNote("");
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFileName(file.name);
    setNote("");
    const pdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";
    const reader = new FileReader();
    if (pdf) {
      reader.onload = () => {
        void extractPdfText(reader.result as ArrayBuffer).then((text) => {
          if (!text.trim()) {
            setRows([]);
            setPreview(null);
            setStep("file");
            setNote("No text could be read from this PDF. Export a CSV from the lab.");
            return;
          }
          begin(parseCsv(text), file.name);
        });
      };
      reader.readAsArrayBuffer(file);
      return;
    }
    reader.onload = () => {
      begin(parseCsv(String(reader.result)), file.name);
    };
    reader.readAsText(file);
  }

  function confirmMap() {
    if (!labName.trim()) {
      setNote("Name the lab before continuing.");
      return;
    }
    const m: LabMapping = {
      labName: labName.trim(),
      columns: mapping.filter((c) => c.element).map((c) => ({ header: c.header, element: c.element!, unit: c.unit })),
    };
    if (m.columns.length === 0) {
      setNote("Map at least one column to an element.");
      return;
    }
    onSaveMapping(m);
    const result = applyMapping(rows, m, blockId, kind, fileName, fileDate);
    setPreview(result);
    setUnitFixes({});
    setStep("preview");
    setNote(result.values.length ? "" : "No numeric values in the mapped columns.");
  }

  function save() {
    if (!preview || preview.values.length === 0) return;
    if (unitMismatch.some((v) => !unitFixes[v.element])) return;
    const values = preview.values.map((v) => {
      const fixed = unitFixes[v.element];
      return { element: v.element, amount: v.amount, unit: fixed || v.unit };
    });
    const result: LabResult = { ...preview, values };
    const test = toLabTest(blockId, kind, fileDate, values, fileName, labName.trim());
    onImport(result, test);
    onClose();
  }

  const unitMismatch = preview
    ? preview.values.filter((v) => {
        const allowed = expectedUnits[v.element] || [];
        return allowed.length > 0 && !allowed.includes(v.unit);
      })
    : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import lab"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        background: "rgba(8,10,8,0.72)",
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 520,
          maxHeight: "92dvh",
          overflow: "auto",
          background: "#121614",
          color: "#eeece4",
          borderTop: "1px solid #3a4f3f",
          borderRadius: "16px 16px 0 0",
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <h3 style={{ margin: 0, color: "#C4A035" }}>Import lab</h3>
        {step === "file" ? (
          <>
            <label style={labelStyle}>
              Lab name
              <input value={labName} onChange={(e) => setLabName(e.target.value)} style={fieldStyle} />
            </label>
            {existingMappings.length > 0 ? (
              <ScopeRow label="Saved labs">
                {existingMappings.map((item) => (
                  <ScopeChip
                    key={item.labName}
                    label={item.labName}
                    pressed={labName.trim().toLowerCase() === item.labName.toLowerCase()}
                    onClick={() => setLabName(item.labName)}
                  />
                ))}
              </ScopeRow>
            ) : null}
            <ScopeRow label="Kind">
              <ScopeChip label="Soil" pressed={kind === "soil"} onClick={() => setKind("soil")} />
              <ScopeChip label="Tissue" pressed={kind === "tissue"} onClick={() => setKind("tissue")} />
            </ScopeRow>
            <label style={labelStyle}>
              File date
              <input type="date" value={fileDate} onChange={(e) => setFileDate(e.target.value)} style={fieldStyle} />
            </label>
            <input type="file" accept=".csv,.txt,.pdf" onChange={onFile} />
            <p className="t-caption">CSV uses the first row as headers. A saved lab name skips the map and opens the preview. The unit stays blank until you pick one.</p>
          </>
        ) : null}
        {step === "map" ? (
          <>
            <p style={{ margin: 0 }}>Map columns for {labName || "this lab"}</p>
            {mapping.map((col, i) => (
              <div key={`${col.header}-${i}`} style={{ display: "flex", gap: 8, marginBottom: 4, alignItems: "center" }}>
                <span style={{ flex: 1 }}>{col.header}</span>
                {col.element && MARKS.has(col.element) ? <ElementMark nutrient={col.element as Nutrient} /> : null}
                <select
                  aria-label={`Element for ${col.header}`}
                  value={col.element || ""}
                  onChange={(e) => {
                    const next = [...mapping];
                    next[i] = { ...next[i], element: (e.target.value || null) as ElementCode | null };
                    setMapping(next);
                  }}
                  style={fieldStyle}
                >
                  <option value="">—</option>
                  {ELEMENTS.map((el) => <option key={el} value={el}>{el}</option>)}
                </select>
                <input
                  aria-label={`Unit for ${col.header}`}
                  placeholder="unit"
                  style={{ ...fieldStyle, width: 72 }}
                  value={col.unit}
                  onChange={(e) => {
                    const next = [...mapping];
                    next[i] = { ...next[i], unit: e.target.value };
                    setMapping(next);
                  }}
                />
              </div>
            ))}
            <button type="button" className="btn btn-primary" onClick={confirmMap}>Continue</button>
          </>
        ) : null}
        {step === "preview" && preview ? (
          <>
            <p style={{ margin: 0 }}>{preview.fileName} · {preview.fileDate} · {kind}</p>
            {preview.values.length === 0 ? <p>No values to save.</p> : (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {preview.values.map((v) => (
                  <li key={v.element}>
                    {MARKS.has(v.element) ? <ElementMark nutrient={v.element as Nutrient} /> : v.element}
                    {" "}
                    {v.amount} {unitFixes[v.element] || v.unit || "unit not set"}
                  </li>
                ))}
              </ul>
            )}
            {unitMismatch.length > 0 ? (
              <div>
                <p style={{ margin: 0 }}>Unit does not match the expected list. Pick the unit on the file. Nothing is converted.</p>
                {unitMismatch.map((v) => (
                  <label key={v.element} style={labelStyle}>
                    {v.element}
                    <select
                      aria-label={`Unit for ${v.element}`}
                      value={unitFixes[v.element] || ""}
                      onChange={(e) => setUnitFixes({ ...unitFixes, [v.element]: e.target.value })}
                      style={fieldStyle}
                    >
                      <option value="">—</option>
                      {(expectedUnits[v.element] || []).map((u) => (
                        <option key={u} value={u}>{u}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            ) : null}
            <button
              type="button"
              className="btn btn-primary"
              disabled={preview.values.length === 0 || unitMismatch.some((v) => !unitFixes[v.element])}
              onClick={save}
            >
              Save to Tests and budget
            </button>
            <button type="button" onClick={() => setStep("map")}>Edit mapping</button>
          </>
        ) : null}
        {note ? <p className="t-caption" role="status">{note}</p> : null}
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
