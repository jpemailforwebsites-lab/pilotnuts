/**
 * Rebuilds a digital lab page as Markdown from positioned PDF text items.
 * Rows follow the font height. Columns follow gaps in x. No nutrient rules.
 */

export type LaidItem = {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

function median(values: number[]): number {
  if (!values.length) return 10;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] || 10;
}

function clusterX(xs: number[], gap: number): number[] {
  const cols: number[] = [];
  for (const x of [...xs].sort((a, b) => a - b)) {
    const last = cols[cols.length - 1];
    if (last == null || x - last > gap) cols.push(x);
  }
  return cols;
}

function joinItems(items: LaidItem[]): string {
  const ordered = [...items].sort((a, b) => a.x - b.x);
  let text = "";
  let end = -Infinity;
  for (const item of ordered) {
    const gap = Math.max(1.5, item.height * 0.35);
    if (!text) text = item.str;
    else if (item.x <= end + gap) text += item.str;
    else text += ` ${item.str}`;
    end = Math.max(end, item.x + Math.max(item.width, item.str.length));
  }
  return text.replace(/\s+/g, " ").trim();
}

function cellsForRow(row: LaidItem[], cols: number[]): string[] {
  const buckets: LaidItem[][] = cols.map(() => []);
  for (const item of row) {
    let best = 0;
    let dist = Infinity;
    cols.forEach((col, index) => {
      const delta = Math.abs(item.x - col);
      if (delta < dist) {
        dist = delta;
        best = index;
      }
    });
    buckets[best]!.push(item);
  }
  return buckets.map((bucket) => joinItems(bucket));
}

function markdownTable(rows: string[][]): string {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const used: number[] = [];
  for (let col = 0; col < width; col += 1) {
    if (rows.some((row) => (row[col] ?? "").trim())) used.push(col);
  }
  const line = (row: string[]) => used.map((col) => (row[col] ?? "").replace(/\|/g, "/").trim()).join(" ").trim();
  if (used.length < 2) return rows.map(line).filter(Boolean).join("\n");
  const cells = (row: string[]) => used.map((col) => (row[col] ?? "").replace(/\|/g, "/").trim());
  const head = cells(rows[0] ?? []);
  return [
    `| ${head.join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.slice(1).map((row) => `| ${cells(row).join(" | ")} |`),
  ].join("\n");
}

/** One page of positioned text items, top to bottom, as Markdown. */
export function layoutPageMarkdown(items: LaidItem[]): string {
  const clean = items
    .map((item) => ({
      str: item.str.replace(/\s+/g, " ").trim(),
      x: item.x,
      y: item.y,
      width: Number.isFinite(item.width) ? Math.max(0, item.width) : 0,
      height: item.height > 0 ? item.height : 10,
    }))
    .filter((item) => item.str);
  if (!clean.length) return "";
  const height = median(clean.map((item) => item.height));
  const tolerance = 0.45 * height;
  const sorted = [...clean].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: LaidItem[][] = [];
  const rowY: number[] = [];
  for (const item of sorted) {
    let placed = -1;
    for (let index = 0; index < rows.length; index += 1) {
      if (Math.abs(rowY[index]! - item.y) <= tolerance) {
        placed = index;
        break;
      }
    }
    if (placed < 0) {
      rows.push([item]);
      rowY.push(item.y);
    } else {
      rows[placed]!.push(item);
      const ys = rows[placed]!.map((row) => row.y).sort((a, b) => a - b);
      rowY[placed] = ys[Math.floor(ys.length / 2)]!;
    }
  }
  for (const row of rows) row.sort((a, b) => a.x - b.x);
  const cols = clusterX(clean.map((item) => item.x), Math.max(12, height * 1.15));
  const blocks: string[] = [];
  let table: string[][] = [];
  const flush = () => {
    if (!table.length) return;
    blocks.push(markdownTable(table));
    table = [];
  };
  for (const row of rows) {
    const cells = cellsForRow(row, cols);
    const filled = cells.filter((cell) => cell.trim());
    if (filled.length <= 1) {
      flush();
      if (filled[0]) blocks.push(filled[0]);
    } else table.push(cells);
  }
  flush();
  return blocks.join("\n\n");
}

const NUTRIENT = /\b(?:pH|OM|CEC|nitrate|nitrogen|phosphorus|phosphate|p2o5|potassium|k2o|calcium|magnesium|sulfur|sulphur|sulfate|zinc|iron|manganese|copper|boron|chloride|sodium|olsen|bray|mehlich|N|P|K|Ca|Mg|S|Zn|Fe|Mn|Cu|B|Cl|Na)\b/gi;

/** True when a page has too little text, or too few numbers beside nutrient names, to trust. */
export function textIsThin(text: string): boolean {
  const body = text.replace(/\s+/g, " ").trim();
  if (body.length < 40) return true;
  const numbers = body.match(/\d+(?:\.\d+)?|\.\d+/g) ?? [];
  const keywords = body.match(NUTRIENT) ?? [];
  return numbers.length < 3 || keywords.length < 3;
}
