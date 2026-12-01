import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Applied vs budget back link is one line", () => {
  const reports = readFileSync(new URL("../../components/field/data-reports.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../season-ui.css", import.meta.url), "utf8");
  assert.match(reports, /className="fx-back fs-back"/);
  assert.match(reports, /‹ Reports/);
  assert.match(css, /\.dt-page \.fx-back\.fs-back\{[^}]*width:auto[^}]*white-space:nowrap/);
});

test("deleting a labor entry shows one toast: Removed · Undo", () => {
  const labor = readFileSync(new URL("../../components/field/labor-sheet.tsx", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.equal(labor.includes("showFloatToast"), false);
  assert.equal(labor.includes("Hours removed"), false);
  assert.match(app, /setNotice\(op\.type === "field\.delete" \? "Moved to trash" : "Removed"\)/);
  assert.match(app, /noticeUndo \? <button type="button" className="text-btn"/);
});
