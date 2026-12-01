import { useEffect, useMemo, useState } from "react";
import { ELEMENT_COLOR } from "./element-mark";
import type { Nutrient } from "@/lib/field/budget";
import { soilBandWord } from "@/lib/field/soil-class";
import { RECIPE_NAMES, recipeLine, tissueAnalysisCard, type AnalysisCard, type RecipeName } from "@/lib/field/terravine-recipes";

const STEPS = ["VALUES", "VINE", "RECIPES", "WRITE"] as const;
const TOTAL_MS = 0;
const MARKS = [0, 0.22, 0.48, 0.78];

type Row = { nutrient: string; value: string; unit: string };

function ease(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - x, 3);
}

function stepAt(progress: number): number {
  let index = 0;
  for (let i = 0; i < MARKS.length; i += 1) {
    if (progress >= MARKS[i]!) index = i;
  }
  return index;
}

function soilCard(rows: readonly Row[]): AnalysisCard {
  const findings: AnalysisCard["findings"] = [];
  for (const row of rows) {
    const word = soilBandWord({ nutrient: row.nutrient, value: row.value, unit: row.unit, method: "" });
    if (word === "Low" || word === "High") {
      findings.push({ nutrient: row.nutrient, text: `${word} on the published soil band`, tag: "Watch" });
    } else if (!word) {
      findings.push({ nutrient: row.nutrient, text: "No published soil band for this method", tag: "No band" });
    }
  }
  const watched = findings.filter((row) => row.tag === "Watch");
  return {
    verdict: watched.length
      ? "Soil sample has values in a published band to watch."
      : "No published soil band on this sample was crossed.",
    findings: findings.slice(0, 6),
    watch: "A soil band is a diagnostic, not a rate.",
    recipe: null,
  };
}

function chipColor(nutrient: string): string {
  return ELEMENT_COLOR[nutrient as Nutrient] ?? "#C9A227";
}

export function TerraVineAnalysis(props: {
  kind: "soil" | "tissue";
  rows: readonly Row[];
  varietal: string;
  stage: string;
  fieldName: string;
}) {
  const signature = props.rows.map((row) => `${row.nutrient}:${row.value}:${row.unit}`).join("|");
  const engine = useMemo(
    () => props.kind === "tissue"
      ? tissueAnalysisCard({ timing: props.stage, rows: props.rows })
      : soilCard(props.rows),
    [props.kind, props.stage, signature],
  );
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<"wait" | "card" | "off">("wait");
  const [prose, setProse] = useState("");

  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const total = reduce ? 0 : TOTAL_MS;
    let frame = 0;
    const start = performance.now();
    let dead = false;
    const tick = (now: number) => {
      if (dead) return;
      const next = total === 0 ? 1 : Math.min(1, (now - start) / total);
      setProgress(ease(next));
      if (next < 1) frame = requestAnimationFrame(tick);
      else setPhase("card");
    };
    frame = requestAnimationFrame(tick);
    const controller = new AbortController();
    void fetch("/api/terravine-analysis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        kind: props.kind,
        varietal: props.varietal,
        stage: props.stage,
        field: props.fieldName,
        values: props.rows.map((row) => ({ nutrient: row.nutrient, value: row.value, unit: row.unit })),
      }),
    })
      .then(async (res) => (res.ok ? res.json() as Promise<{ prose?: string }> : null))
      .then((json) => {
        if (!dead && json?.prose) setProse(json.prose);
      })
      .catch(() => undefined);
    return () => {
      dead = true;
      cancelAnimationFrame(frame);
      controller.abort();
    };
  }, [props.kind, props.fieldName, props.stage, props.varietal, signature]);

  if (phase === "off" || props.rows.length === 0) return null;
  const step = stepAt(progress);
  const stageFace = props.stage.trim() || "this stage";
  const status = step === 0
    ? "Pulling in your approved values..."
    : step === 1
      ? `Fitting this to ${props.varietal || "this varietal"} at ${stageFace.toLowerCase()}...`
      : step === 2
        ? "Matching TerraVine recipes..."
        : "Writing the analysis...";
  const recipe: RecipeName | null = engine.recipe;
  const line = recipeLine(recipe, props.stage);

  if (phase === "card") {
    return (
      <section aria-label="TerraVine analysis" style={{ marginTop: 16, border: "1px solid #3A3428", borderRadius: 16, background: "#14120E", padding: "14px 14px 16px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <b style={{ color: "#C9A227", fontSize: 18 }}>TerraVine analysis</b>
          <span style={{ fontSize: 10, letterSpacing: "0.08em", color: "#8A8173", border: "1px solid #3A3428", borderRadius: 999, padding: "2px 8px" }}>SAMPLE</span>
        </div>
        <p style={{ margin: "12px 0", fontSize: 16, lineHeight: 1.35 }}>{prose || engine.verdict}</p>
        {engine.findings.map((row) => (
          <div key={`${row.nutrient}-${row.text}`} style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
            <i style={{ width: 28, height: 28, borderRadius: 8, border: `1.5px solid ${chipColor(row.nutrient)}`, color: chipColor(row.nutrient), display: "inline-flex", alignItems: "center", justifyContent: "center", fontStyle: "normal", fontSize: 12 }}>{row.nutrient}</i>
            <span style={{ flex: 1, fontSize: 14 }}>{row.text}</span>
            <span style={{ border: "1px solid #C9A227", color: row.tag === "Watch" ? "#1A1508" : "#8A8173", background: row.tag === "Watch" ? "#C9A227" : "transparent", borderRadius: 999, fontSize: 12, padding: "3px 10px" }}>{row.tag}</span>
          </div>
        ))}
        {line ? (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 14, paddingTop: 10, borderTop: "1px solid #3A3428", color: "#C9A227", fontWeight: 650 }}>
            <span>{line}</span>
            <span aria-hidden="true">›</span>
          </div>
        ) : null}
        <p style={{ margin: "12px 0 0", fontSize: 11, letterSpacing: "0.08em", color: "#8A8173" }}>WHAT TO WATCH</p>
        <p style={{ margin: "4px 0 0", fontSize: 14, color: "#C8C0B0" }}>{engine.watch}</p>
      </section>
    );
  }

  return (
    <section aria-label="TerraVine analysis" style={{ marginTop: 16, border: "1px solid #C9A227", borderRadius: 16, background: "#14120E", padding: "14px 14px 16px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <b style={{ fontSize: 16 }}>TerraVine analysis</b>
          <span style={{ fontSize: 10, letterSpacing: "0.08em", color: "#8A8173", border: "1px solid #3A3428", borderRadius: 999, padding: "2px 8px" }}>SAMPLE</span>
        </span>
        <button type="button" onClick={() => setPhase("off")} style={{ minHeight: 48, background: "none", border: 0, color: "#C9A227", fontSize: 16, padding: "0 4px" }}>Cancel</button>
      </div>
      <p style={{ margin: "8px 0 8px", color: "#C9A227", fontSize: 15 }}>{status}</p>
      <div style={{ height: 3, background: "#3A3428", borderRadius: 2 }}>
        <div style={{ height: 3, width: `${Math.round(progress * 100)}%`, background: "#C9A227", borderRadius: 2 }} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, fontSize: 11, letterSpacing: "0.06em" }}>
        {STEPS.map((name, index) => (
          <span key={name} style={{ color: index === step ? "#C9A227" : "#8A8173" }}>{name}</span>
        ))}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        {props.rows.map((row) => (
          <span key={row.nutrient} style={{ display: "inline-flex", alignItems: "center", gap: 6, border: `1.5px solid ${chipColor(row.nutrient)}`, borderRadius: 999, padding: "4px 8px", fontSize: 13 }}>
            <i style={{ fontStyle: "normal", color: chipColor(row.nutrient) }}>{row.nutrient}</i>
            {row.value} {row.unit}
          </span>
        ))}
      </div>
      {step >= 1 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
          <span style={{ border: "1px solid #3A3428", borderRadius: 999, padding: "4px 10px", fontSize: 13 }}><i style={{ color: "#E07A3A", fontStyle: "normal" }}>●</i> {props.varietal || "Varietal"}</span>
          <span style={{ border: "1px solid #3A3428", borderRadius: 999, padding: "4px 10px", fontSize: 13 }}>{stageFace[0] ? stageFace[0].toUpperCase() + stageFace.slice(1) : "Stage"}</span>
          <span style={{ border: "1px solid #3A3428", borderRadius: 999, padding: "4px 10px", fontSize: 13 }}>{props.fieldName || "Field"}</span>
        </div>
      ) : null}
      {step >= 2 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
          {RECIPE_NAMES.map((name) => (
            <span key={name} style={{ borderRadius: 999, padding: "4px 10px", fontSize: 13, background: name === recipe ? "#C9A227" : "transparent", color: name === recipe ? "#1A1508" : "#C8C0B0", border: "1px solid #3A3428" }}>{name}</span>
          ))}
        </div>
      ) : null}
    </section>
  );
}
