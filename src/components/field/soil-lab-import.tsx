import { useRef, useState } from "react";
import type { Nutrient } from "../../lib/field/budget";
import { getLabFileLocal, putLabFile } from "../../lib/field/lab-files";
import { cachedLabRead, combineLabReads, detectTissue, hashLabPdf, attachPrintedRanges, looksLikeSoilReport, provenLocalRead, PETIOLE_IN_SOIL_WARNING, rememberLabRead, timingFromStage, type LabRead } from "../../lib/field/lab-read";
import { SCREEN_ALWAYS, SCREEN_EXTRA, SOIL_CHECK_ORDER, TISSUE_CHECK_ORDER, checkRoster, needsCheck, type CheckRow } from "../../lib/field/lab-check";
import type { LabReport } from "../../lib/field/plan-evidence";
import { ELEMENT_NAME } from "../../lib/field/soil-status";
import { extractLabLayout, renderSoilPdfPages } from "../../lib/field/soil-pdf";
import { formatDay } from "../../lib/field/units";
import { parseLabDate, normalizeServerReportDate } from "../../lib/field/lab-date";
import { readSoilMethod, soilBandWord } from "../../lib/field/soil-class";
import { TerraVineFlow } from "./terravine-flow";
import type { LabLedger } from "@/lib/lab-analyzer/applied";
import type { LabBudgetContext } from "@/lib/lab-analyzer/engine";
import { ScopeChip, ScopeRow } from "./scope-chip";
import { NutrientBadge } from "./element-mark";

type DraftRow = CheckRow;
type Spot = { row: number; vine: number };
type LabSample = LabRead["samples"][number];

const READ_FAILED = "The lab reader could not finish. Enter the values by hand.";

function printedTiming(stage: string | undefined): "" | "bloom" | "veraison" {
  return timingFromStage(stage);
}

function withTimeout<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    work.then(
      (value) => { clearTimeout(timer); resolve(value); },
      () => { clearTimeout(timer); resolve(fallback); },
    );
  });
}

/** Multi-page layouts are posted one page at a time so a long table is not cut off. */
function splitLabPages(layout: string): string[] {
  const parts = layout.split(/(?=^## Page \d+\b)/m).map((part) => part.trim()).filter(Boolean);
  return parts.length ? parts : [layout];
}

export type SoilSpotHandlers = {
  row: number | null;
  vine: number | null;
  onDone: (row: number, vine: number) => void;
  onClear: () => void;
  onCancel: () => void;
};

const MARKS: readonly Nutrient[] = ["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"];
const WARD_ID = /\b(R\d{1,2}P\d{1,3})\b/i;

function isPlanNutrient(value: string): value is Nutrient {
  return (MARKS as readonly string[]).includes(value);
}

function methodLabel(method: string): string {
  const raw = method.trim();
  if (!raw) return "";
  if (/^ca\s*no₃$|^cano3$|^ca\s*no3$/i.test(raw)) return "CaNO₃";
  if (/hot water/i.test(raw)) return "hot water";
  if (/^nitrate$/i.test(raw)) return "nitrate";
  if (/loi/i.test(raw)) return "LOI";
  const known = readSoilMethod(raw);
  if (known === "Olsen") return "Olsen";
  if (known === "Hot water") return "hot water";
  if (known === "KCl nitrate") return "KCl nitrate";
  if (known === "DTPA") return "DTPA";
  if (known === "Ammonium acetate") return "Ammonium acetate";
  if (known === "Bray P1") return "Bray P1";
  if (known === "Mehlich-3") return "Mehlich-3";
  if (known === "sulfate-S") return "sulfate-S";
  if (known === "kit") return "kit";
  return raw;
}

function methodShown(nutrient: string, method: string): string {
  if (nutrient === "S" && readSoilMethod(method) === "Mehlich-3") return "M-3";
  return methodLabel(method);
}

type MethodOption = { value: string; label: string; unit: string };

const ACETATE: MethodOption[] = [{ value: "Ammonium acetate", label: "Ammonium acetate", unit: "ppm" }];
const DTPA_PICK: MethodOption[] = [{ value: "DTPA", label: "DTPA", unit: "ppm" }];

function methodOptions(nutrient: string): MethodOption[] {
  switch (nutrient) {
    case "P":
      return [
        { value: "Olsen", label: "Olsen", unit: "ppm" },
        { value: "Bray P1", label: "Bray P1", unit: "ppm" },
        { value: "Mehlich-3", label: "Mehlich-3", unit: "ppm" },
      ];
    case "N":
      return [
        { value: "nitrate", label: "nitrate", unit: "ppm" },
        { value: "KCl nitrate", label: "KCl nitrate", unit: "ppm" },
      ];
    case "K":
    case "Ca":
    case "Mg":
    case "Na":
      return ACETATE;
    case "Zn":
    case "Fe":
    case "Mn":
    case "Cu":
      return DTPA_PICK;
    case "B":
      return [
        { value: "Hot water", label: "hot water", unit: "ppm" },
        { value: "CaNO₃", label: "CaNO₃", unit: "ppm" },
      ];
    case "S":
      return [
        { value: "sulfate-S", label: "sulfate-S", unit: "ppm" },
        { value: "Mehlich-3", label: "M-3", unit: "ppm" },
      ];
    default:
      return [];
  }
}

function displayUnit(row: DraftRow): string {
  if (row.field === "pH" || row.nutrient === "pH") return "";
  if (!row.value.trim()) return "";
  const printed = row.unit.trim();
  if (printed) return printed;
  const known = readSoilMethod(row.method);
  if (!known || known === "Unknown" || known === "kit") return "";
  return "ppm";
}

function rowDoubtful(row: DraftRow): boolean {
  if (row.check) return true;
  if (!row.value.trim() || !isPlanNutrient(row.nutrient)) return false;
  const level = soilBandWord({ nutrient: row.nutrient, value: row.value, unit: row.unit || "ppm", method: row.method });
  return level === "Low" || level === "High";
}

function nutrientName(row: DraftRow): string {
  if (isPlanNutrient(row.nutrient)) return ELEMENT_NAME[row.nutrient];
  return row.field || row.nutrient;
}

function rowOpen(map: Record<string, boolean>, row: DraftRow): boolean {
  if (Object.prototype.hasOwnProperty.call(map, row.field)) return !!map[row.field];
  return false;
}

function NotFoundBadge() {
  return (
    <span style={{ boxSizing: "border-box", height: 22, padding: "0 8px", borderRadius: 999, border: "1px solid #2a2c2a", color: "#a0a090", fontSize: 11, lineHeight: "20px", display: "inline-flex", alignItems: "center", flexShrink: 0, whiteSpace: "nowrap" }}>NOT FOUND</span>
  );
}

function Chevron(props: { open: boolean }) {
  return props.open ? (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 6.1 8 10.6l4.8-4.5" fill="none" stroke="#c4a574" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
  ) : (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.1 3.2 10.6 8 6.1 12.8" fill="none" stroke="#8A8173" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
  );
}

function SpotStar() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3.1 14.5 8.7l6.1.6-4.6 4 1.4 5.9L12 16.6 6.6 19.2l1.4-5.9-4.6-4 6.1-.6Z" fill="none" stroke="#c4a574" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

function ValuePill(props: { value: string; unit: string; doubt: boolean; label: string; onChange: (value: string) => void }) {
  return (
    <label style={{ boxSizing: "border-box", display: "inline-flex", alignItems: "center", justifyContent: "flex-end", gap: 4, minWidth: 88, height: 36, padding: "0 12px", borderRadius: 999, border: "1px solid #c4a574", background: "transparent", flexShrink: 0 }}>
      <input aria-label={props.label} value={props.value} onChange={(event) => props.onChange(event.target.value)} style={{ width: `${Math.max(2, props.value.length || 2)}ch`, maxWidth: 88, textAlign: "right", background: "transparent", border: "none", color: "#eeece4", font: "600 14px/1 \"Source Sans 3\", \"Source Sans Pro\", system-ui, sans-serif", padding: 0, outline: "none" }} />
      {props.unit ? <span style={{ color: "#a0a090", fontSize: 13, whiteSpace: "nowrap" }}>{props.unit}</span> : null}
    </label>
  );
}

function isoDate(raw: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const slash = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (slash) {
    const year = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
    return `${year}-${slash[1].padStart(2, "0")}-${slash[2].padStart(2, "0")}`;
  }
  const named = raw.match(/^([A-Za-z]{3})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (named) {
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const month = months.indexOf(named[1].toLowerCase());
    if (month >= 0) return `${named[3]}-${String(month + 1).padStart(2, "0")}-${named[2].padStart(2, "0")}`;
  }
  return "";
}

function toDraft(row: LabSample["fields"][number]): DraftRow {
  return {
    field: row.field,
    nutrient: row.nutrient,
    value: row.value,
    unit: row.unit,
    method: row.method,
    check: false,
    source: "ai",
    ...(row.rangeText ? { rangeText: row.rangeText } : {}),
  };
}

function dataUrlBytes(dataUrl: string): ArrayBuffer {
  const b64 = dataUrl.split(",")[1] || "";
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export function SoilLabImport(props: {
  varietalName: string;
  scopeId: string;
  varietals?: { id: string; name: string; color?: string }[];
  fieldId: string;
  today: string;
  onBack: () => void;
  onSave: (report: LabReport, ctx?: { more?: boolean }) => void | { ok: boolean; reason?: string; id?: string };
  onManual: () => void;
  onAddToPlan?: (report: LabReport) => void;
  kind?: "soil" | "tissue";
  initialTissue?: "" | "petiole" | "blade";
  initialTiming?: "" | "bloom" | "veraison";
  field?: { rows: number; vinesPerRow: number; edges: { start: number; end: number }[] } | null;
  fieldName?: string;
  onPickSoilSpot?: (pick: SoilSpotHandlers) => void;
  budget?: LabBudgetContext;
  ledger?: LabLedger | null;
}) {
  const kind = props.kind ?? "soil";
  const [tissue, setTissue] = useState<"" | "petiole" | "blade">(props.initialTissue ?? "");
  const [timing, setTiming] = useState<"" | "bloom" | "veraison">(props.initialTiming ?? "");
  const [printedStage, setPrintedStage] = useState("");
  const [step, setStep] = useState<"upload" | "check" | "analyze">("upload");
  const [fileName, setFileName] = useState("");
  const [fileData, setFileData] = useState("");
  const [fileId, setFileId] = useState("");
  const [date, setDate] = useState("");
  const [lab, setLab] = useState("");
  const [sampleId, setSampleId] = useState("");
  const [spot, setSpot] = useState<Spot | null>(null);
  const [picking, setPicking] = useState(false);
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [samples, setSamples] = useState<LabSample[]>([]);
  const [sampleScopes, setSampleScopes] = useState<string[]>([props.scopeId]);
  const [sampleIndex, setSampleIndex] = useState(0);
  const [layerIndex, setLayerIndex] = useState(0);
  const [picked, setPicked] = useState(true);
  const [depth] = useState("");
  const [labNumber] = useState("");
  const [notice, setNotice] = useState("");
  const [needsReview, setNeedsReview] = useState(false);
  const [error, setError] = useState("");
  const [metaEdit, setMetaEdit] = useState<"" | "lab" | "date">("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [methodFor, setMethodFor] = useState<string | null>(null);
  const [ok, setOk] = useState<Record<string, boolean>>({});
  const savedRef = useRef<LabReport | null>(null);

  function foldShut(nextRows: DraftRow[]) {
    const nutrients = kind === "tissue" ? TISSUE_CHECK_ORDER : SOIL_CHECK_ORDER;
    const next: Record<string, boolean> = {};
    for (const row of checkRoster(nextRows, nutrients)) next[row.field] = false;
    setOpen(next);
    setMethodFor(null);
    setSpot(null);
  }

  function rememberSample(id: string) {
    const raw = id.trim();
    const hit = raw.match(WARD_ID);
    setSampleId(hit ? hit[1]!.toUpperCase() : raw);
  }

  function putValue(field: string, nutrient: string, value: string, unit: string) {
    setRows((current) => current.some((row) => row.field === field)
      ? current.map((row) => row.field === field ? { ...row, value, unit: row.unit || unit, check: value.trim() ? false : true } : row)
      : [...current, { field, nutrient, value, unit, method: "", check: !value.trim(), source: "" }]);
  }

  function putMethod(field: string, nutrient: string, method: string, unit: string) {
    setRows((current) => current.some((row) => row.field === field)
      ? current.map((row) => row.field === field ? { ...row, method, ...(unit ? { unit } : {}) } : row)
      : [...current, { field, nutrient, value: "", unit, method, check: true, source: "" }]);
    setMethodFor(null);
  }

  function toggleRow(row: DraftRow) {
    setOpen((current) => ({ ...current, [row.field]: !rowOpen(current, row) }));
    setMethodFor(null);
  }

  function openSpotMap() {
    if (kind !== "soil" || !props.onPickSoilSpot) return;
    setPicking(true);
    props.onPickSoilSpot({
      row: spot?.row ?? null,
      vine: spot?.vine ?? null,
      onDone: (row, vine) => { setSpot({ row, vine }); setPicking(false); },
      onClear: () => { setSpot(null); setPicking(false); },
      onCancel: () => setPicking(false),
    });
  }

  function showSample(sample: LabSample, layer = 0) {
    const layers = sample.layers ?? [];
    const useLayer = layers.length > 0 && layer < layers.length ? layers[layer] : null;
    const source = useLayer ? useLayer.fields : sample.fields;
    const drafts = source.map(toDraft);
    setRows(drafts);
    setPicked(true);
    if (sample.date) setDate(normalizeServerReportDate(sample.date));
    rememberSample(sample.label);
    foldShut(drafts);
    setLayerIndex(layer);
  }

  function switchLayer(index: number) {
    const sample = samples[sampleIndex];
    if (!sample?.layers || index < 0 || index >= sample.layers.length || index === layerIndex) return;
    const updatedLayers = sample.layers.map((l, i) => i === layerIndex ? { ...l, fields: fieldsFromRows(rows) } : l);
    const stored = samples.map((s, i) => i === sampleIndex ? { ...s, layers: updatedLayers } : s);
    setSamples(stored);
    setLayerIndex(index);
    const next = updatedLayers[index];
    if (next) {
      const drafts = next.fields.map(toDraft);
      setRows(drafts);
      foldShut(drafts);
    }
  }

  function fieldsFromRows(drafts: DraftRow[]): LabSample["fields"] {
    return drafts.filter((row) => row.value.trim()).map((row) => ({
      field: row.field,
      nutrient: row.nutrient,
      value: row.value.trim(),
      unit: row.unit.trim(),
      method: row.method,
      ...(row.rangeText ? { rangeText: row.rangeText } : {}),
    }));
  }

  function openSample(index: number) {
    if (index < 0 || index >= samples.length || index === sampleIndex) return;
    const stored = samples.map((sample, i) => {
      if (i !== sampleIndex) return sample;
      if (sample.layers?.length) {
        const layers = sample.layers.map((layer, li) => li === layerIndex ? { ...layer, fields: fieldsFromRows(rows) } : layer);
        return { ...sample, layers, ...(layerIndex === 0 ? { fields: fieldsFromRows(rows) } : {}) };
      }
      return { ...sample, fields: fieldsFromRows(rows) };
    });
    setSamples(stored);
    setSampleIndex(index);
    const sample = stored[index];
    if (sample) showSample(sample);
  }

  function clearSpot() {
    setSpot(null);
    setSampleId("");
    setPicking(false);
  }

  async function postLab(payload: unknown): Promise<{ ok?: boolean; error?: string; samples?: unknown; labName?: string; reportDate?: string } | null> {
    try {
      const res = await fetch("/api/lab-read", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(90000),
      });
      return await res.json().catch(() => null);
    } catch {
      return { ok: false, error: "The lab reader took too long. Enter the values by hand." };
    }
  }

  function showRead(read: LabRead, review = false) {
    if (read.labName) setLab(read.labName);
    if (read.reportDate) setDate(normalizeServerReportDate(read.reportDate));
    setPrintedStage(read.stage ?? "");
    const timing = timingFromStage(read.stage);
    if (timing === "bloom" || timing === "veraison") setTiming(timing);
    setSamples(read.samples);
    setSampleScopes(read.samples.map(() => props.scopeId));
    setSampleIndex(0);
    setNeedsReview(review);
    setOk({});
    setNotice(review ? "Needs review — confirm each value before accepting." : "");
    const first = read.samples[0];
    if (first) showSample(first);
    else {
      setRows([]);
      setPicked(true);
      foldShut([]);
    }
    setStep("check");
  }

  async function readPdf(dataUrl: string) {
    clearSpot();
    setNotice("Reading the report…");
    setError("");
    const bytes = dataUrlBytes(dataUrl);
    let hash = "";
    try {
      hash = await hashLabPdf(bytes);
    } catch {
      hash = "";
    }
    if (hash) {
      const cached = cachedLabRead(hash, kind);
      if (cached && kind !== "tissue") {
        showRead(cached);
        return;
      }
    }
    let layout = "";
    let positioned: { str: string; x: number; y: number; height?: number }[] = [];
    try {
      const laid = await withTimeout(extractLabLayout(bytes), 20000, { text: "", items: [] });
      layout = laid.text;
      positioned = laid.items;
    } catch {
      layout = "";
      positioned = [];
    }
    if (layout) {
      const isTissueWord = /\bpetioles?\b/.test(layout.toLowerCase()) || /\b(blades?|leafs?|ear[\s-]?leafs?|leaf[\s-]?blades?)\b/.test(layout.toLowerCase());
      if (kind === "soil" && isTissueWord && !looksLikeSoilReport(layout)) {
        setNotice(PETIOLE_IN_SOIL_WARNING);
        setRows([]);
        setSamples([]);
        setStep("upload");
        return;
      }
    }
    if (kind === "tissue") {
      const detected = detectTissue(layout);
      if (detected != null) setTissue(detected);
      if (hash) {
        const cached = cachedLabRead(hash, kind);
        if (cached) {
          showRead(attachPrintedRanges(cached, layout));
          return;
        }
      }
    }
    // Proven local only (Ward stacked, Agvise depth, Agro-One tissue)
    if (positioned.length) {
      const proven = provenLocalRead(positioned, kind);
      if (proven) {
        const withRanges = attachPrintedRanges(proven, layout);
        if (hash) rememberLabRead(hash, kind, withRanges, "proven");
        showRead(withRanges, false);
        setNotice("");
        return;
      }
    }

    // Every other report: all page images in one vision request
    setSamples([]);
    setRows([]);
    setNotice("Reading the report…");
    let images: string[] = [];
    try {
      images = await withTimeout(renderSoilPdfPages(bytes), 15000, []);
    } catch {
      images = [];
    }
    if (!images.length) {
      setNotice("The lab reader could not finish. Enter the values by hand.");
      setRows([]);
      setSamples([]);
      setStep("upload");
      return;
    }
    setNotice(`Reading ${images.length} page${images.length === 1 ? "" : "s"}…`);
    const body = await postLab({ kind, images, hash });
    if (!body || body.ok !== true) {
      setNotice(typeof body?.error === "string" ? body.error : "The lab reader could not finish. Enter the values by hand.");
      setRows([]);
      setSamples([]);
      setStep("upload");
      return;
    }
    const read = attachPrintedRanges(combineLabReads([body], kind), layout);
    if (hash) rememberLabRead(hash, kind, read, "model");
    showRead(read, true);
  }
  function onFile(file: File | null) {
    if (!file) return;
    if (file.size > 15_000_000) {
      setNotice(READ_FAILED);
      return;
    }
    clearSpot();
    const reader = new FileReader();
    reader.onload = () => {
      const data = typeof reader.result === "string" ? reader.result : "";
      setFileName(file.name);
      setFileData(data);
      const nextId = crypto.randomUUID();
      setFileId(nextId);
      void putLabFile(nextId, data);
      const pdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      if (!pdf) {
        setNotice("This photo can't be read automatically. Enter the values by hand.");
        setRows([]);
        setSamples([]);
        setStep("upload");
        return;
      }
      void readPdf(data);
    };
    reader.readAsDataURL(file);
  }

  function startAnalyze() {
    const labName = lab.trim();
    const named = labNumber && !labName.includes(labNumber) ? `${labName}${labName ? " #" : "#"}${labNumber}` : labName;
    const parsedDate = parseLabDate(date, props.today);
    if (parsedDate === null) {
      setError("Could not save the report");
      return;
    }
    const sample = samples[sampleIndex];
    const layers = sample?.layers;
    let saveRows = rows;
    if (layers?.length) {
      const updated = layers.map((layer, i) => i === layerIndex ? { ...layer, fields: fieldsFromRows(rows) } : layer);
      const top = updated[0]?.fields.map(toDraft) ?? rows;
      saveRows = top.length ? top : rows;
      setSamples((current) => current.map((item, i) => i === sampleIndex ? { ...item, layers: updated, ...(layerIndex === 0 ? { fields: fieldsFromRows(rows) } : {}) } : item));
      setRows(saveRows);
    }
    const report: LabReport = {
      id: crypto.randomUUID(),
      fieldId: props.fieldId,
      scopeId: sampleScopes[sampleIndex] || props.scopeId,
      kind,
      tissue: kind === "tissue" ? tissue : "",
      timing: kind === "tissue" ? timing : "",
      date: parsedDate,
      lab: named,
      method: "",
      depth,
      fileName,
      fileData,
      ...(fileId ? { fileId } : {}),
      ...(sampleId ? { sampleId } : {}),
      ...(spot ? { spotRow: spot.row, spotVine: spot.vine } : {}),
      results: saveRows.filter((row) => row.value.trim()).map((row) => ({
        nutrient: row.nutrient,
        value: row.value.trim(),
        unit: row.unit.trim() || displayUnit(row),
        ...(row.method ? { method: row.method } : {}),
        ...(sampleId ? { sampleId } : {}),
        ...(row.rangeText ? { rangeText: row.rangeText } : {}),
      })),
      savedAt: new Date().toISOString(),
    };
    const result = props.onSave(report, { more: true });
    if (result && result.ok === false) {
      setError(result.reason || "Could not save the report");
      return;
    }
    savedRef.current = result && result.ok && result.id ? { ...report, id: result.id } : report;
    setError("");
    setStep("analyze");
  }

  function finishAnalyze() {
    const more = samples.length > 1 && sampleIndex < samples.length - 1;
    if (more) {
      const next = sampleIndex + 1;
      const sample = samples[next];
      setSampleIndex(next);
      if (sample) showSample(sample);
      setStep("check");
      return;
    }
    props.onBack();
  }

  if (picking) return null;

  const listed = (props.varietals ?? []).filter((item) => item.id && item.id !== "field");
  const varietalChips = listed.some((item) => item.id === props.scopeId) || !props.scopeId || props.scopeId === "field"
    ? listed
    : [{ id: props.scopeId, name: props.varietalName, color: "#e0b84c" }, ...listed];
  const chosenScope = sampleScopes[sampleIndex] || props.scopeId;
  const chosenName = varietalChips.find((item) => item.id === chosenScope)?.name || props.varietalName;
  function pickSampleVarietal(id: string) {
    setSampleScopes((prev) => {
      const count = Math.max(samples.length, sampleIndex + 1, 1);
      const next = Array.from({ length: count }, (_, index) => prev[index] || props.scopeId);
      next[sampleIndex] = id;
      return next;
    });
  }

  if (step === "analyze") {
    const approved = rows.filter((row) => row.value.trim()).map((row) => ({
      nutrient: row.nutrient,
      value: row.value.trim(),
      unit: displayUnit(row) || row.unit.trim(),
      ...(row.method ? { method: row.method } : {}),
      ...(row.rangeText ? { rangeText: row.rangeText } : {}),
    }));
    const stage = kind === "tissue" ? (timing || printedStage) : "";
    const when = date ? formatDay(date).toUpperCase() : "";
    const kicker = [props.fieldName, chosenName, when, "SAMPLE VALUES"].filter(Boolean).join(" · ").toUpperCase();
    return (
      <TerraVineFlow
        kind={kind}
        rows={approved}
        varietal={chosenName}
        stage={stage}
        fieldName={props.fieldName || ""}
        kicker={kicker}
        date={date}
        lab={lab}
        onCancel={() => setStep("check")}
        onDone={finishAnalyze}
        onAddToPlan={props.onAddToPlan ? () => {
          const report = savedRef.current;
          if (report) props.onAddToPlan?.(report);
        } : undefined}
        budget={props.budget}
        ledger={props.ledger}
      />
    );
  }

  if (step === "upload") {
    return (
      <div style={{ background: "#0D0C0A", color: "#E8DFD0", minHeight: "100vh", padding: "16px 16px 80px", position: "fixed", inset: 0, zIndex: 40, overflow: "auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
          <button type="button" className="sp-link" onClick={props.onBack} style={{ fontSize: 22, padding: 0, lineHeight: 1, color: "#C9A227" }}>‹</button>
          <div>
            <h1 style={{ color: "#C9A227", fontFamily: "var(--serif, 'Iowan Old Style', Georgia, serif)", fontSize: 28, margin: 0, lineHeight: 1.1, fontWeight: 500 }}>{kind === "tissue" ? "Petiole lab" : "Soil lab"}</h1>
            <div style={{ color: "#8A8173", fontSize: 14, marginTop: 2 }}>{props.varietalName}</div>
          </div>
        </div>
        {kind === "tissue" ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
            {(["bloom", "veraison"] as const).map((value) => (
              <button key={value} type="button" onClick={() => setTiming(value)} style={{
                border: `1px solid ${timing === value ? "#C9A227" : "#3A3428"}`,
                borderRadius: 999, padding: "6px 14px", background: "transparent",
                color: timing === value ? "#C9A227" : "#E8DFD0", textTransform: "capitalize",
              }}>{value}</button>
            ))}
            {(["petiole", "blade"] as const).map((value) => (
              <button key={value} type="button" onClick={() => setTissue(value)} style={{
                border: `1px solid ${tissue === value ? "#C9A227" : "#3A3428"}`,
                borderRadius: 999, padding: "6px 14px", background: "transparent",
                color: tissue === value ? "#C9A227" : "#E8DFD0", textTransform: "capitalize",
              }}>{value}</button>
            ))}
          </div>
        ) : null}
        <div style={{ border: "1px dashed #C9A227", borderRadius: 16, padding: "32px 16px", textAlign: "center", marginBottom: 20 }}>
          <div style={{ fontSize: 32, color: "#C9A227", lineHeight: 1 }}>↑</div>
          <div style={{ fontSize: 18, margin: "12px 0 4px" }}>Upload lab report</div>
          <div style={{ color: "#8A8173", fontSize: 14, marginBottom: 16 }}>PDF or photo</div>
          <div style={{ display: "flex", justifyContent: "center", gap: 24 }}>
            <label className="sp-link" style={{ color: "#C9A227" }}>
              Choose file
              <input type="file" accept="application/pdf,image/*" hidden onChange={(event) => onFile(event.target.files?.[0] ?? null)} />
            </label>
            <label className="sp-link" style={{ color: "#C9A227" }}>
              Take photo
              <input type="file" accept="image/*" capture="environment" hidden onChange={(event) => onFile(event.target.files?.[0] ?? null)} />
            </label>
          </div>
        </div>
        {notice ? <p role="status" style={{ color: "#C9A227", fontSize: 14, lineHeight: 1.4, margin: "0 0 16px" }}>{notice}</p> : null}
        <div className="fx-card" style={{ border: "1px solid #3A3428", borderRadius: 14, overflow: "hidden" }}>
          <label className="fx-line" style={{ display: "flex", justifyContent: "space-between", padding: "12px 16px", borderBottom: "1px solid #3A3428" }}>
            <span>Sample date</span>
            <input className="sp-input" type="text" inputMode="numeric" value={date} placeholder="mm/dd/yyyy" onChange={(event) => setDate(event.target.value)} aria-label="Sample date" style={{ background: "transparent", border: "none", color: "#8A8173", textAlign: "right" }} />
          </label>
          <label className="fx-line" style={{ display: "flex", justifyContent: "space-between", padding: "12px 16px", borderBottom: "1px solid #3A3428" }}>
            <span>Lab name</span>
            <input className="sp-input" value={lab} onChange={(event) => setLab(event.target.value)} placeholder="Lab name" aria-label="Lab name" style={{ background: "transparent", border: "none", color: "#8A8173", textAlign: "right" }} />
          </label>
          <div className="fx-line" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px" }}>
            <span>Sample spot</span>
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ border: "1px solid #C9A227", borderRadius: 999, padding: "4px 12px", fontSize: 13, display: "inline-flex", alignItems: "center", gap: 4 }}>
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="#C9A227" strokeWidth="1.5" aria-hidden="true"><path d="M8 1.5a4.5 4.5 0 0 0-4.5 4.5c0 3.5 4.5 8.5 4.5 8.5s4.5-5 4.5-8.5A4.5 4.5 0 0 0 8 1.5z" /><circle cx="8" cy="6" r="1.5" fill="#C9A227" /></svg>
                {sampleId || "Spot"}
              </span>
              <button type="button" className="sp-link" style={{ color: "#C9A227" }} onClick={() => {
                const next = prompt("Sample spot", sampleId);
                if (next == null) return;
                rememberSample(next);
              }}>Change</button>
            </span>
          </div>
        </div>
        <button type="button" className="sp-link" style={{ display: "block", width: "100%", textAlign: "center", marginTop: 32, color: "#C9A227", fontSize: 16 }} onClick={() => {
          clearSpot();
          const percent = new Set(["N", "P", "K", "Ca", "Mg", "S"]);
          const empty: DraftRow[] = (kind === "tissue" ? [...TISSUE_CHECK_ORDER] : [...SOIL_CHECK_ORDER]).map((nutrient) => ({ field: nutrient, nutrient, value: "", unit: kind === "tissue" ? (percent.has(nutrient) ? "%" : "ppm") : "", method: nutrient === "N" && kind === "tissue" ? "nitrate" : "", check: true, source: "" }));
          setRows(empty);
          setNotice("");
          foldShut(empty);
          setStep("check");
        }}>Enter results by hand</button>
      </div>
    );
  }

  const nutrientRows = checkRoster(rows, kind === "tissue" ? TISSUE_CHECK_ORDER : SOIL_CHECK_ORDER);
  const hasLayers = Boolean(samples[sampleIndex]?.layers?.length);
  const isDeep = hasLayers && layerIndex > 0;
  const screenItems = kind === "soil" ? [
    ...SCREEN_ALWAYS.map((nutrient) => {
      const row = rows.find((item) => item.field === nutrient || item.nutrient === nutrient);
      const draft: DraftRow = row ?? { field: nutrient, nutrient, value: "", unit: "", method: "", check: false, source: "" };
      return { ...draft, label: nutrient };
    }),
    ...rows.filter((row) => SCREEN_EXTRA.has(row.field) || SCREEN_EXTRA.has(row.nutrient)).map((row) => ({ ...row, label: row.field || row.nutrient })),
  ] : [];
  const card = { border: "1px solid #2a2c2a", borderRadius: 12, background: "#141614", overflow: "hidden" } as const;
  const viewFile = async () => {
    const data = fileData || (fileId ? await getLabFileLocal(fileId) : null);
    if (!data) return;
    const blob = await (await fetch(data)).blob();
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const metaLabel = { color: "#eeece4", fontSize: 15, flexShrink: 0 } as const;
  const metaValue = { color: "#eeece4", fontSize: 15, textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
  const metaRow = { display: "flex", width: "100%", alignItems: "center", justifyContent: "space-between", gap: 12, height: 48, padding: "0 16px", background: "transparent", border: 0, color: "#eeece4", fontSize: 15, cursor: "pointer" } as const;
  const stageName = timing ? timing[0]!.toUpperCase() + timing.slice(1) : printedStage;
  const stageText = `${stageName || "—"}${tissue ? ` · ${tissue[0]!.toUpperCase()}${tissue.slice(1)}` : ""}`;

  return (
    <div style={{ background: "#0c0e0c", color: "#eeece4", position: "fixed", top: 0, left: 0, right: 0, bottom: "calc(var(--tabbar-h) + var(--safe-bottom))", zIndex: 40, display: "flex", flexDirection: "column", fontFamily: "\"Source Sans 3\", \"Source Sans Pro\", system-ui, sans-serif" }}>
      <div style={{ flex: 1, minWidth: 0, overflowX: "hidden", overflowY: "auto" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 4, padding: "16px 16px 0" }}>
          <button type="button" aria-label="Back" onClick={() => { clearSpot(); setStep("upload"); }} style={{ fontSize: 22, lineHeight: 1.1, padding: "1px 4px 0 0", color: "#c4a574", background: "none", border: 0, cursor: "pointer" }}>‹</button>
          <div>
            <h1 style={{ color: "#c9a227", fontFamily: "Outfit, system-ui, sans-serif", fontSize: 28, margin: 0, lineHeight: 1, fontWeight: 600 }}>Check these numbers</h1>
            <div style={{ color: "#a0a090", fontSize: 13, marginTop: 4 }}>Match these to your lab PDF</div>
          </div>
        </div>
        <div style={{ padding: "0 16px 8px", minWidth: 0, maxWidth: "100%", boxSizing: "border-box" }}>
          {varietalChips.length ? (
            <div style={{ marginTop: 12 }}>
              <ScopeRow label="Varietal">
                {varietalChips.map((item) => (
                  <ScopeChip key={item.id} label={item.name} color={item.color} dot pressed={item.id === chosenScope} onClick={() => pickSampleVarietal(item.id)} />
                ))}
              </ScopeRow>
            </div>
          ) : null}
          {samples.length > 1 ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12 }}>
              <button type="button" aria-label="Previous sample" disabled={sampleIndex === 0} onClick={() => openSample(sampleIndex - 1)} style={{ background: "none", border: 0, color: sampleIndex === 0 ? "#5c564c" : "#c4a574", fontSize: 14, padding: 0, cursor: sampleIndex === 0 ? "default" : "pointer", flexShrink: 0 }}>Previous</button>
              <p style={{ color: "#a0a090", margin: 0, fontSize: 13, flex: 1, minWidth: 0 }}>
                Sample {sampleIndex + 1} of {samples.length}{samples[sampleIndex]?.label ? ` · ${samples[sampleIndex].label}` : ""}. {sampleIndex < samples.length - 1 ? "Analyze stores this sample, then opens the next." : "Last sample."}
              </p>
              <button type="button" aria-label="Next sample" disabled={sampleIndex >= samples.length - 1} onClick={() => openSample(sampleIndex + 1)} style={{ background: "none", border: 0, color: sampleIndex >= samples.length - 1 ? "#5c564c" : "#c4a574", fontSize: 14, padding: 0, cursor: sampleIndex >= samples.length - 1 ? "default" : "pointer", flexShrink: 0 }}>Next</button>
            </div>
          ) : null}
          {fileName ? (
            <div style={{ ...card, display: "flex", alignItems: "center", justifyContent: "space-between", height: 48, padding: "0 16px", marginTop: 16 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#c4a574" strokeWidth="1.6" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></svg>
                <span style={{ color: "#eeece4", fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{fileName}</span>
              </span>
              <button type="button" onClick={() => void viewFile()} style={{ background: "none", border: 0, color: "#c4a574", fontSize: 15, cursor: "pointer", flexShrink: 0 }}>View</button>
            </div>
          ) : null}
          <div style={{ ...card, marginTop: 12 }}>
            <button type="button" onClick={() => setMetaEdit(metaEdit === "lab" ? "" : "lab")} style={{ ...metaRow, borderBottom: "1px solid #2a2c2a" }}>
              <span style={metaLabel}>Lab</span>
              {metaEdit === "lab" ? (
                <input aria-label="Lab" value={lab} onClick={(event) => event.stopPropagation()} onChange={(event) => setLab(event.target.value)} style={{ flex: 1, textAlign: "right", background: "transparent", border: 0, color: "#eeece4", fontSize: 15, outline: "none" }} />
              ) : <span style={metaValue}>{lab || "—"} <span style={{ color: "#c4a574" }}>›</span></span>}
            </button>
            <button type="button" onClick={() => setMetaEdit(metaEdit === "date" ? "" : "date")} style={{ ...metaRow, borderBottom: "1px solid #2a2c2a" }}>
              <span style={metaLabel}>Sample date</span>
              {metaEdit === "date" ? (
                <input aria-label="Sample date" value={date} onClick={(event) => event.stopPropagation()} onChange={(event) => setDate(event.target.value)} style={{ flex: 1, textAlign: "right", background: "transparent", border: 0, color: "#eeece4", fontSize: 15, outline: "none" }} />
              ) : <span style={metaValue}>{date ? formatDay(date) : "—"} <span style={{ color: "#c4a574" }}>›</span></span>}
            </button>
            {kind === "soil" ? (
              <button type="button" aria-label={spot ? `Spot, row ${spot.row}, vine ${spot.vine}` : "Choose spot on the map"} onClick={openSpotMap} style={metaRow}>
                <span style={metaLabel}>Spot</span>
                <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-end", gap: 8, marginLeft: "auto", minWidth: 0 }}>
                  {spot ? <span style={{ color: "#eeece4", fontSize: 15, textAlign: "right", whiteSpace: "nowrap" }}>Row {spot.row} · Vine {spot.vine}</span> : null}
                  <SpotStar />
                </span>
              </button>
            ) : (
              <div style={{ ...metaRow, cursor: "default" }}>
                <span style={metaLabel}>Stage</span>
                <span style={metaValue}>{stageText || "—"}</span>
              </div>
            )}
          </div>
          {kind === "soil" && samples[sampleIndex]?.layers && samples[sampleIndex].layers!.length > 1 ? (
            <div style={{ display: "flex", background: "#141614", borderRadius: 12, padding: 4, marginTop: 12, border: "1px solid #2a2c2a" }}>
              {samples[sampleIndex].layers!.map((layer, i) => {
                const on = i === layerIndex;
                return (
                  <button key={layer.depth} type="button" onClick={() => switchLayer(i)} style={{
                    flex: 1, height: 36, borderRadius: 8, border: 0,
                    background: on ? "#1c1e1c" : "transparent",
                    color: on ? "#c9a227" : "#a0a090",
                    fontSize: 14, fontWeight: on ? 600 : 400, cursor: "pointer",
                  }}>{layer.depth}</button>
                );
              })}
            </div>
          ) : null}
          {kind === "soil" ? (
            <>
              <div style={{ fontSize: 12, letterSpacing: "0.04em", textTransform: "uppercase", color: "#a0a090", margin: "20px 0 8px" }}>Soil screen</div>
              <div style={card}>
                {(isDeep ? screenItems.filter((item) => item.value.trim()) : screenItems).map((item, index) => (
                  <div key={item.field} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, height: 48, padding: "0 12px", borderTop: index === 0 ? "none" : "1px solid #2a2c2a" }}>
                    <span style={{ color: "#eeece4", fontSize: 15 }}>{item.label}</span>
                    <ValuePill value={item.value} unit={displayUnit(item)} doubt={Boolean(item.value.trim() && rowDoubtful(item))} label={item.label} onChange={(value) => putValue(item.field, item.nutrient, value, item.unit)} />
                  </div>
                ))}
              </div>
            </>
          ) : null}
          <div style={{ fontSize: 12, letterSpacing: "0.04em", textTransform: "uppercase", color: "#a0a090", margin: "20px 0 8px" }}>Nutrients</div>
          {needsReview ? (
            <div style={{ margin: "8px 0 12px", padding: "8px 12px", borderRadius: 8, background: "#1c1e1c", border: "1px solid #c4a574", color: "#c4a574", fontSize: 13 }}>
              Needs review — confirm each value before accepting.
            </div>
          ) : null}
          <div style={card}>
            {(isDeep ? nutrientRows.filter((row) => row.value.trim()) : nutrientRows).map((row, index) => {
              const openRow = rowOpen(open, row);
              const check = needsCheck(row);
              const name = nutrientName(row);
              const method = methodShown(row.nutrient, row.method);
              const shownUnit = displayUnit(row);
              const options = methodOptions(row.nutrient);
              const confirmed = ok[row.field] ?? (!needsReview && Boolean(row.value.trim()));
              return (
                <div key={`${row.field}-${index}`} style={{ position: "relative", borderTop: index === 0 ? "none" : "1px solid #2a2c2a" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, height: 56, padding: "0 12px" }}>
                    <button type="button" onClick={() => toggleRow(row)} style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, minWidth: 0, background: "none", border: 0, padding: 0, cursor: "pointer", textAlign: "left" }}>
                      {isPlanNutrient(row.nutrient) ? <NutrientBadge nutrient={row.nutrient} /> : null}
                      <span style={{ color: "#eeece4", fontSize: 15, fontWeight: 600 }}>{name}</span>
                      {check ? <NotFoundBadge /> : null}
                    </button>
                    {!openRow && row.value.trim() ? (
                      <ValuePill value={row.value} unit={shownUnit} doubt={check} label={name} onChange={(value) => putValue(row.field, row.nutrient, value, row.unit)} />
                    ) : null}
                    <button
                      type="button"
                      aria-pressed={confirmed}
                      aria-label={`${confirmed ? "Checked" : "Not checked"} ${name}`}
                      onClick={() => setOk((current) => ({ ...current, [row.field]: !(current[row.field] ?? (!needsReview && Boolean(row.value.trim()))) }))}
                      style={{ width: 28, height: 28, borderRadius: 999, border: 0, padding: 0, background: "transparent", display: "grid", placeItems: "center", cursor: "pointer", flexShrink: 0 }}
                    >
                      {confirmed ? (
                        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="9" fill="none" stroke="#c4a574" strokeWidth="1.6" /><path d="M6.2 11.2 9.3 14.3 15.8 7.8" fill="none" stroke="#c4a574" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      ) : (
                        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="8.5" fill="none" stroke="#2a2c2a" strokeWidth="1.6" /></svg>
                      )}
                    </button>
                    <button type="button" aria-expanded={openRow} aria-label={`${openRow ? "Collapse" : "Expand"} ${name}`} onClick={() => toggleRow(row)} style={{ background: "none", border: 0, padding: 0, width: 16, height: 16, display: "grid", placeItems: "center", cursor: "pointer", flexShrink: 0 }}>
                      <Chevron open={openRow} />
                    </button>
                  </div>
                  {openRow ? (
                    <div style={{ padding: "0 12px 12px 12px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 44 }}>
                        <span style={{ color: "#a0a090", fontSize: 14 }}>Level</span>
                        <ValuePill value={row.value} unit={shownUnit} doubt={check} label={`${name} level`} onChange={(value) => putValue(row.field, row.nutrient, value, row.unit)} />
                      </div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 44 }}>
                        <span style={{ color: "#a0a090", fontSize: 14 }}>Method</span>
                        <button type="button" onClick={() => { if (options.length) setMethodFor(methodFor === row.field ? null : row.field); }} style={{ background: "none", border: 0, padding: 0, cursor: options.length ? "pointer" : "default", color: method ? "#eeece4" : "#a0a090", fontSize: 14 }}>
                          {method || "Choose"} <span aria-hidden="true">›</span>
                        </button>
                      </div>
                      {methodFor === row.field && options.length ? (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, paddingTop: 4, maxWidth: "100%" }}>
                          {options.map((item) => {
                            const on = row.method === item.value || method === item.label;
                            return (
                              <button key={item.value} type="button" onClick={() => putMethod(row.field, row.nutrient, item.value, item.unit)} style={{ padding: "4px 10px", borderRadius: 999, border: "1px solid #c4a574", background: on ? "#c9a227" : "transparent", color: on ? "#0c0e0c" : "#eeece4", fontSize: 13, cursor: "pointer" }}>{item.label}</button>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px 24px", background: "#0c0e0c", borderTop: "1px solid #2a2c2a" }}>
        {error ? <p className="note warn" style={{ position: "absolute", margin: "-28px 0 0" }}>{error}</p> : null}
        <button type="button" onClick={props.onBack} style={{ background: "none", border: 0, color: "#a0a090", fontSize: 16, padding: "8px 4px", cursor: "pointer" }}>Discard</button>
        <button type="button" onClick={startAnalyze} disabled={!picked} style={{ flex: 1, height: 48, border: "1px solid #c9a227", borderRadius: 999, background: "#c9a227", color: "#0c0e0c", fontSize: 16, fontWeight: 600, cursor: "pointer" }}>Numbers look right, analyze</button>
      </div>
    </div>
  );
}
