/**
 * Digital pages become positioned text. Thin or scanned pages become small JPEGs.
 * The worker runs inside the page bundle, so production never fetches pdf.worker.
 */
import { layoutPageMarkdown, type LaidItem } from "./lab-layout.ts";

const PAGE_CAP = 24;

type PdfPage = {
  getViewport: (opts: { scale: number }) => { width: number; height: number };
  render: (opts: { canvasContext: CanvasRenderingContext2D; viewport: unknown }) => { promise: Promise<void> };
  getTextContent?: () => Promise<{ items: Array<{ str?: string; transform?: number[]; width?: number; height?: number }> }>;
  cleanup?: () => void;
};

type PdfDoc = {
  numPages: number;
  getPage: (pageNo: number) => Promise<PdfPage>;
  destroy?: () => Promise<void>;
};

type PdfJs = {
  getDocument: (src: unknown) => { promise: Promise<PdfDoc>; destroy?: () => void };
};

function jpegOf(canvas: HTMLCanvasElement): string {
  let source = canvas;
  const long = Math.max(source.width, source.height);
  if (long > 1000) {
    const next = document.createElement("canvas");
    const scale = 1000 / long;
    next.width = Math.max(1, Math.round(source.width * scale));
    next.height = Math.max(1, Math.round(source.height * scale));
    const ctx = next.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, next.width, next.height);
      ctx.drawImage(source, 0, 0, next.width, next.height);
      source = next;
    }
  }
  let quality = 0.7;
  let url = source.toDataURL("image/jpeg", quality);
  while (url.length > 220_000 && quality > 0.45) {
    quality = Math.round((quality - 0.08) * 100) / 100;
    url = source.toDataURL("image/jpeg", quality);
  }
  return url.startsWith("data:image/jpeg;base64,") ? url : "";
}

async function drawPage(page: PdfPage): Promise<string> {
  const base = page.getViewport({ scale: 1 });
  if (!base.width || !base.height) return "";
  const long = Math.max(base.width, base.height) || 1;
  const scale = Math.min(2, 1000 / long);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return "";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return jpegOf(canvas);
}

async function openDocument(data: ArrayBuffer): Promise<PdfDoc | null> {
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs") as { WorkerMessageHandler?: unknown };
  const host = globalThis as { pdfjsWorker?: { WorkerMessageHandler?: unknown } };
  if (worker.WorkerMessageHandler) host.pdfjsWorker = { WorkerMessageHandler: worker.WorkerMessageHandler };
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs") as PdfJs;
  const task = pdfjs.getDocument({
    data: new Uint8Array(data.slice(0)),
    isEvalSupported: false,
  });
  return await task.promise;
}

/** One JPEG data URL per page, in order. Fails closed instead of hanging. */
export async function renderSoilPdfPages(data: ArrayBuffer): Promise<string[]> {
  if (typeof document === "undefined") return [];
  let doc: PdfDoc | null = null;
  try {
    doc = await openDocument(data);
    if (!doc) return [];
    const pages: string[] = [];
    const limit = Math.min(doc.numPages, PAGE_CAP);
    for (let pageNo = 1; pageNo <= limit; pageNo += 1) {
      const page = await doc.getPage(pageNo);
      try {
        const url = await drawPage(page);
        if (url) pages.push(url);
      } finally {
        page.cleanup?.();
      }
    }
    return pages;
  } catch {
    return [];
  } finally {
    await doc?.destroy?.();
  }
}

function laidItems(content: { items: Array<{ str?: string; transform?: number[]; width?: number; height?: number }> }): LaidItem[] {
  return content.items.map((item) => {
    const transform = item.transform ?? [];
    const a = transform[0] ?? 0;
    const b = transform[1] ?? 0;
    const rotated = Math.abs(a) < Math.abs(b);
    const height = item.height || Math.abs(rotated ? b : (transform[3] ?? 0)) || 10;
    return {
      str: item.str ?? "",
      x: rotated ? (transform[5] ?? 0) : (transform[4] ?? 0),
      y: rotated ? (transform[4] ?? 0) : (transform[5] ?? 0),
      width: item.width ?? 0,
      height,
    };
  });
}

export { laidItems as labItems };

export type LabTextItem = { str: string; x: number; y: number; height: number };

/** Positioned text for every page, as Markdown plus the visual items. Empty when the PDF has no text layer. */
export async function extractLabLayout(data: ArrayBuffer): Promise<{ text: string; items: LabTextItem[] }> {
  let doc: PdfDoc | null = null;
  try {
    doc = await openDocument(data);
    if (!doc) return { text: "", items: [] };
    const pages: string[] = [];
    const items: LabTextItem[] = [];
    const limit = Math.min(doc.numPages, PAGE_CAP);
    for (let pageNo = 1; pageNo <= limit; pageNo += 1) {
      const page = await doc.getPage(pageNo);
      try {
        const content = await page.getTextContent?.();
        const laid = laidItems(content ?? { items: [] });
        const markdown = layoutPageMarkdown(laid);
        if (markdown) pages.push(`## Page ${pageNo}\n\n${markdown}`);
        const shift = (pageNo - 1) * 2000;
        for (const item of laid) {
          if (!item.str.trim()) continue;
          items.push({ str: item.str, x: item.x, y: item.y + shift, height: item.height });
        }
      } finally {
        page.cleanup?.();
      }
    }
    return { text: pages.join("\n\n"), items };
  } catch {
    return { text: "", items: [] };
  } finally {
    await doc?.destroy?.();
  }
}
