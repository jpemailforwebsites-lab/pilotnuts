import { activeValves, activeVarietals } from "./doc.ts";
import { isLaborCategory, LABOR_CATEGORY_LABEL } from "./labor.ts";
import type { FieldDoc, LaborCategory, LaborEntry } from "./types.ts";

export type ImportMapped = {
  date: boolean;
  project: boolean;
  task: boolean;
  category: boolean;
  hours: boolean;
  target: boolean;
  valve: boolean;
  notes: boolean;
};

export type ParsedLaborRow = {
  line: number;
  ok: boolean;
  error: string;
  duplicate: boolean;
  entry: LaborEntry | null;
  projectName: string;
  task: string;
  category: LaborCategory | null;
  hours: number | null;
  targetLabel: string;
  dateLabel: string;
};

export type LaborImport = {
  rows: ParsedLaborRow[];
  mapped: ImportMapped;
  matched: number;
  expected: number;
};

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

function norm(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function fieldOf(header: string): keyof ImportMapped | null {
  const key = norm(header);
  if (["date", "workdate", "day"].includes(key)) return "date";
  if (["project", "projectname"].includes(key)) return "project";
  if (["task", "description", "work", "activity"].includes(key)) return "task";
  if (["category", "type", "cat"].includes(key)) return "category";
  if (["hours", "hrs", "hr", "time", "duration"].includes(key)) return "hours";
  if (["target", "varietal", "block", "place", "location"].includes(key)) return "target";
  if (["valve", "valveid", "zone"].includes(key)) return "valve";
  if (["notes", "note", "comment"].includes(key)) return "notes";
  return null;
}

export function categoryFromText(value: string): LaborCategory {
  const key = norm(value);
  if (isLaborCategory(key)) return key;
  if (["water", "drip", "irrig", "irrigation"].some((item) => key.includes(item))) return "irrigation";
  if (["spray", "weed", "net", "netting", "pest"].some((item) => key.includes(item))) return "pest";
  if (["prune", "pruning", "sucker", "leaf", "canopy"].some((item) => key.includes(item))) return "canopy";
  if (["compost", "fert", "fertilizer"].some((item) => key.includes(item))) return "fertilizer";
  if (["pick", "harvest"].some((item) => key.includes(item))) return "harvest";
  if (["replant", "planting", "plant"].some((item) => key.includes(item))) return "plant";
  if (key === "field") return "field";
  return "misc";
}

function parseDate(value: string, yearHint: number): string {
  const text = value.trim();
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slash) {
    const year = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
    return `${year}-${slash[1].padStart(2, "0")}-${slash[2].padStart(2, "0")}`;
  }
  const named = text.match(/^([A-Za-z]{3,9})\s+(\d{1,2})(?:\s+(\d{4}))?$/);
  if (named) {
    const month = MONTHS[named[1].slice(0, 3).toLowerCase()];
    if (month) return `${named[3] ?? yearHint}-${month}-${named[2].padStart(2, "0")}`;
  }
  const dayMon = text.match(/^(\d{1,2})\s+([A-Za-z]{3,9})(?:\s+(\d{4}))?$/);
  if (dayMon) {
    const month = MONTHS[dayMon[2].slice(0, 3).toLowerCase()];
    if (month) return `${dayMon[3] ?? yearHint}-${month}-${dayMon[1].padStart(2, "0")}`;
  }
  return "";
}

function shortDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${iso.slice(8)} ${months[Number(iso.slice(5, 7)) - 1] ?? ""}`.trim();
}

export function splitTable(text: string): string[][] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length === 0) return [];
  const delimiter = (lines[0].match(/\t/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? "\t" : ",";
  return lines.map((line) => {
    const cells: string[] = [];
    let current = "";
    let quote = false;
    for (let i = 0; i < line.length; i += 1) {
      const char = line[i];
      if (char === '"') {
        if (quote && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else quote = !quote;
      } else if (char === delimiter && !quote) {
        cells.push(current.trim());
        current = "";
      } else current += char;
    }
    cells.push(current.trim());
    return cells;
  });
}

function rowsFromTable(table: string[][], doc: FieldDoc): LaborImport {
  const header = table[0] ?? [];
  const columns = header.map((cell) => fieldOf(cell));
  const mapped: ImportMapped = {
    date: columns.includes("date"),
    project: columns.includes("project"),
    task: columns.includes("task"),
    category: columns.includes("category"),
    hours: columns.includes("hours"),
    target: columns.includes("target"),
    valve: columns.includes("valve"),
    notes: columns.includes("notes"),
  };
  const expected = 5;
  const matched = [mapped.date, mapped.task || mapped.project, mapped.category, mapped.hours, mapped.target].filter(Boolean).length;
  const varietals = activeVarietals(doc);
  const valves = activeValves(doc);
  const yearHint = new Date().getFullYear();
  const rows: ParsedLaborRow[] = [];
  for (let index = 1; index < table.length; index += 1) {
    const cells = table[index];
    if (!cells || cells.every((cell) => !cell.trim())) continue;
    const pick = (key: keyof ImportMapped) => {
      const at = columns.indexOf(key);
      return at >= 0 ? (cells[at] ?? "").trim() : "";
    };
    const projectName = pick("project");
    const rawTask = pick("task");
    const categoryText = pick("category");
    const category = categoryText ? categoryFromText(categoryText) : "misc";
    const hours = Number(pick("hours").replace(/h$/i, ""));
    const date = parseDate(pick("date"), yearHint);
    const targetText = pick("target");
    const valveText = pick("valve");
    const notes = pick("notes").slice(0, 200);
    const task = (rawTask || projectName || LABOR_CATEGORY_LABEL[category]).slice(0, 80);
    let error = "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) error = "Date";
    else if (!Number.isFinite(hours) || hours <= 0 || hours > 24) error = "Hours";
    else if (!task) error = "Task";
    const targetKey = targetText.trim().toLowerCase();
    const fieldWide = !targetText || targetKey === doc.name.trim().toLowerCase() || targetKey === "block" || targetKey === "field";
    const varietal = fieldWide ? undefined : varietals.find((item) => item.name.trim().toLowerCase() === targetKey);
    const valve = valves.find((item) => item.name.trim().toLowerCase() === (valveText || (category === "irrigation" && !varietal ? targetText : "")).trim().toLowerCase());
    const entry: LaborEntry | null = error ? null : {
      id: crypto.randomUUID(),
      date,
      task,
      crew: 1,
      workers: "",
      hours: Math.round(hours * 100) / 100,
      category,
      varietalId: varietal?.id ?? "",
      valveId: category === "irrigation" ? (valve?.id ?? "") : "",
      projectId: null,
      projectName: projectName ? projectName.slice(0, 80) : null,
      note: notes,
    };
    const duplicate = !!entry && doc.labor.some((item) => !item.deletedAt && item.date === entry.date && (item.category ?? "misc") === entry.category && item.hours === entry.hours && item.task.trim().toLowerCase() === entry.task.trim().toLowerCase());
    const targetLabel = varietal?.name || (valve && category === "irrigation" ? valve.name : "") || doc.name;
    rows.push({
      line: index + 1,
      ok: !error,
      error,
      duplicate,
      entry,
      projectName,
      task,
      category,
      hours: Number.isFinite(hours) ? hours : null,
      targetLabel,
      dateLabel: shortDate(date),
    });
  }
  return { rows, mapped, matched, expected };
}

export function parseLaborText(text: string, doc: FieldDoc): LaborImport {
  return rowsFromTable(splitTable(text), doc);
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

async function unzip(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const files = new Map<string, Uint8Array>();
  let offset = 0;
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    const compressed = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
    const start = offset + 30 + nameLen + extraLen;
    const slice = bytes.subarray(start, start + compressed);
    if (method === 0) files.set(name, slice);
    else if (method === 8) files.set(name, await inflate(slice));
    offset = start + compressed;
  }
  return files;
}

function decodeXml(value: string): string {
  return value.replace(/</g, "<").replace(/>/g, ">").replace(/&/g, "&").replace(/"/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function xlsxTable(shared: string, sheet: string): string[][] {
  const strings = [...shared.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1]));
  const rows: string[][] = [];
  for (const row of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    let col = 0;
    for (const cell of row[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>|<c([^>]*)\/>/g)) {
      const attrs = cell[1] || cell[3] || "";
      const ref = attrs.match(/r="([A-Z]+)/);
      const index = ref ? ref[1].split("").reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0) - 1 : col;
      while (cells.length < index) cells.push("");
      const inline = cell[2]?.match(/<t[^>]*>([\s\S]*?)<\/t>/);
      const value = cell[2]?.match(/<v>([\s\S]*?)<\/v>/);
      const text = inline ? decodeXml(inline[1]) : value ? (attrs.includes('t="s"') ? strings[Number(value[1])] ?? "" : value[1]) : "";
      cells[index] = text.trim();
      col = index + 1;
    }
    rows.push(cells);
  }
  return rows;
}

export async function parseLaborFile(file: File, doc: FieldDoc): Promise<LaborImport> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".xlsx")) {
    const files = await unzip(await file.arrayBuffer());
    const sheet = files.get("xl/worksheets/sheet1.xml");
    if (!sheet) throw new Error("That workbook has no first sheet. Save it as CSV.");
    const shared = files.get("xl/sharedStrings.xml");
    return rowsFromTable(xlsxTable(shared ? new TextDecoder().decode(shared) : "", new TextDecoder().decode(sheet)), doc);
  }
  return parseLaborText(await file.text(), doc);
}

export function laborTemplateCsv(fieldName: string): string {
  return [
    "Date,Project,Task,Category,Hours,Target,Valve,Notes",
    "2026-10-24,Nets,Bird netting R1-R12,Pest,4.5,Cab A,,Crew of 2",
    "2026-10-23,Pruning,Cane pruning R1-R18,Canopy,6.0,Block,,",
    `2026-10-22,,Drip line flush + filter,Irrigation,4.0,${fieldName || "Block"},V2,Main filter cleaned`,
  ].join("\n");
}
