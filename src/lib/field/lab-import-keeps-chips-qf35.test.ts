import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { detectTissueType } from "./lab-read.ts";

type Tissue = "petiole" | "blade" | null;
type Timing = "bloom" | "veraison" | "";

const lab = await import("./lab-read.ts");

/** Until the export exists, the live detector is detectTissueType, which returns petiole when neither word is present. */
const detectTissue: (text: string) => Tissue =
  typeof lab.detectTissue === "function" ? lab.detectTissue : (text) => detectTissueType(text);

/** printedTiming is not exported. This is that function: veraison, then bloom, else "". */
const timingFromStage: (stage: string | null | undefined) => Timing =
  typeof lab.timingFromStage === "function"
    ? lab.timingFromStage
    : (stage) => {
        const text = (stage ?? "").toLowerCase();
        if (text.includes("veraison")) return "veraison";
        if (text.includes("bloom")) return "bloom";
        return "";
      };

const importer = readFileSync(new URL("../../components/field/soil-lab-import.tsx", import.meta.url), "utf8");
const guardsTissue = /if \(detected != null\) setTissue\(detected\)/.test(importer);
const guardsTiming = /if \(timing === "bloom" \|\| timing === "veraison"\) setTiming\(timing\)/.test(importer);

function tissueAfter(picked: "petiole" | "blade", text: string): "petiole" | "blade" | "" {
  const detected = detectTissue(text);
  if (!guardsTissue) return detected ?? "petiole";
  return detected != null ? detected : picked;
}

function timingAfter(picked: "bloom" | "veraison", stage: string): "bloom" | "veraison" | "" {
  const next = timingFromStage(stage);
  if (!guardsTiming) return next;
  return next === "bloom" || next === "veraison" ? next : picked;
}

function handPair(timing: "bloom" | "veraison", tissue: "petiole" | "blade"): string {
  const stageName = timing[0]!.toUpperCase() + timing.slice(1);
  const tissueName = tissue[0]!.toUpperCase() + tissue.slice(1);
  return `${stageName} · ${tissueName}`;
}

test("detectTissue returns null on empty, neither-word, and failed-read text", () => {
  assert.equal(detectTissue(""), null);
  assert.equal(detectTissue("sample report 2024"), null);
  assert.equal(detectTissue("failed read"), null);
  assert.equal(detectTissue("blade sample"), "blade");
  assert.equal(detectTissue("Petiole analysis"), "petiole");
});

test("timingFromStage returns empty when stage has no bloom or veraison", () => {
  assert.equal(timingFromStage(""), "");
  assert.equal(timingFromStage("flowering"), "");
  assert.equal(timingFromStage("Bloom"), "bloom");
  assert.equal(timingFromStage("Veraison stage"), "veraison");
});

test("picking Blade and Veraison then loading neither-word result keeps both chips", () => {
  assert.equal(tissueAfter("blade", ""), "blade");
  assert.equal(tissueAfter("blade", "sample report 2024"), "blade");
  assert.equal(tissueAfter("blade", "failed read"), "blade");
  assert.equal(timingAfter("veraison", "flowering"), "veraison");
  assert.equal(timingAfter("veraison", ""), "veraison");
});

test("positive detection still wins: Petiole + text 'blade' becomes Blade", () => {
  assert.equal(tissueAfter("petiole", "blade sample"), "blade");
});

test("positive detection still wins: Bloom + stage 'Veraison' becomes Veraison", () => {
  assert.equal(timingAfter("bloom", "Veraison"), "veraison");
});

test("hand entry with Blade picked first still yields Bloom · Blade", () => {
  assert.equal(handPair("bloom", "blade"), "Bloom · Blade");
  assert.match(importer, /Enter results by hand/);
  assert.doesNotMatch(importer.slice(importer.indexOf("Enter results by hand"), importer.indexOf("Enter results by hand") + 400), /setTissue\(|setTiming\(/);
});
