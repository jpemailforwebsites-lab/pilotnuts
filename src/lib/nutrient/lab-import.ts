import type { ElementCode, LabMapping, LabResult } from "./types";
export function parseCsv(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => l.split(",").map((c) => c.trim().replace(/^"|"$/g, "")));
}
/** Pulls literal text operators. Compressed PDF streams stay empty rather than guessed. */
export function extractPdfText(buffer: ArrayBuffer): Promise<string> {
  const raw = new TextDecoder("latin1").decode(buffer);
  const parts: string[] = [];
  const tj = /\(((?:\\.|[^\\)])*)\)\s*Tj/g;
  let match: RegExpExecArray | null;
  while ((match = tj.exec(raw))) {
    parts.push(unescapePdf(match[1] ?? ""));
  }
  const array = /\[((?:\s*\((?:\\.|[^\\)])*\)\s*)+)\]\s*TJ/g;
  while ((match = array.exec(raw))) {
    const chunk = match[1] ?? "";
    const inner = /\(((?:\\.|[^\\)])*)\)/g;
    let piece: RegExpExecArray | null;
    const words: string[] = [];
    while ((piece = inner.exec(chunk))) words.push(unescapePdf(piece[1] ?? ""));
    if (words.length) parts.push(words.join(""));
  }
  return Promise.resolve(parts.join("\n").replace(/[^\S\n]+/g, " ").trim());
}
function unescapePdf(text: string): string {
  return text.replace(/\\n/g, "\n").replace(/\\r/g, "").replace(/\\([()\\])/g, "$1");
}
export function guessElements(headers: string[]): { header: string; element: ElementCode | null }[] {
  const map: Record<string, ElementCode> = {
    n: "N", nitrogen: "N",
    p: "P", phosphorus: "P",
    k: "K", potassium: "K",
    ca: "Ca", calcium: "Ca",
    mg: "Mg", magnesium: "Mg",
    s: "S", sulfur: "S",
    fe: "Fe", iron: "Fe",
    mn: "Mn", manganese: "Mn",
    zn: "Zn", zinc: "Zn",
    cu: "Cu", copper: "Cu",
    b: "B", boron: "B",
    mo: "Mo", molybdenum: "Mo",
  };
  return headers.map((h) => {
    const key = h.toLowerCase().replace(/[^a-z]/g, "");
    return { header: h, element: map[key] ?? null };
  });
}
export function applyMapping(
  rows: string[][],
  mapping: LabMapping,
  blockId: string,
  kind: "soil" | "tissue",
  fileName: string,
  fileDate: string,
): LabResult {
  const header = rows[0] || [];
  const data = rows[1] || [];
  const values = mapping.columns
    .map((col) => {
      const idx = header.indexOf(col.header);
      if (idx < 0) return null;
      const raw = Number(data[idx]);
      if (!Number.isFinite(raw)) return null;
      return { element: col.element, amount: raw, unit: col.unit };
    })
    .filter((v): v is NonNullable<typeof v> => v != null);
  return {
    id: crypto.randomUUID(),
    blockId,
    labName: mapping.labName,
    fileName,
    fileDate,
    kind,
    values,
  };
}
