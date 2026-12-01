import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderSoilPdfPages } from "./soil-pdf.ts";

function simplePdf(stream: string): Uint8Array {
  const objects = [
    "1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n",
    "2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n",
    "3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1200 800] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>endobj\n",
    `4 0 obj<< /Length ${stream.length} >>stream\n${stream}\nendstream\nendobj\n`,
    "5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n",
  ];
  let body = "%PDF-1.4\n";
  const xref = [0];
  for (const obj of objects) {
    xref.push(body.length);
    body += obj;
  }
  const start = body.length;
  body += `xref\n0 ${objects.length + 1}\n`;
  body += "0000000000 65535 f \n";
  for (let i = 1; i < xref.length; i += 1) body += `${String(xref[i]).padStart(10, "0")} 00000 n \n`;
  body += `trailer<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  return new TextEncoder().encode(body);
}

function bytesOf(pdf: Uint8Array): ArrayBuffer {
  return pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer;
}

test("a PDF becomes page images, never extracted text", async () => {
  const stream = "BT /F1 12 Tf 40 700 Td (pH: 6.5) Tj ET";
  const pages = await renderSoilPdfPages(bytesOf(simplePdf(stream)));
  assert.ok(Array.isArray(pages));
  assert.equal(pages.every((page) => page.startsWith("data:image/jpeg;base64,")), true);
  const source = readFileSync(new URL("./soil-pdf.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /extractPdfText|extractable text|\?url/);
  assert.match(source, /getTextContent/);
  assert.match(source, /pdfjsWorker/);
});
