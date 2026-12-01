/** Display-only USDA naming for the texture module. Not a conditioning input. */
export type TextureResult = {
  sand?: number;
  silt?: number;
  clay?: number;
  className: string;
  testedAt?: string;
};

type LayerRow = {
  fieldId: string;
  zoneId: string;
  test: string;
  date: string;
  sand?: number;
  silt?: number;
  clay?: number;
  texture?: string;
};

/** Spec classifier. Unknown when the point is outside the covered classes — never a guessed loam. */
export function classifyUSDA(sand: number, silt: number, clay: number): string {
  const s = sand, si = silt, c = clay;
  if (c >= 40) {
    if (s >= 45 && si < 20) return "Sandy clay";
    if (si >= 40 && s < 20) return "Silty clay";
    return "Clay";
  }
  if (c >= 35 && s >= 45 && si < 20) return "Sandy clay";
  if (c >= 27 && c < 40) {
    if (s >= 45 && si < 28) return "Sandy clay loam";
    if (s < 20) return "Silty clay loam";
    return "Clay loam";
  }
  if (c >= 20 && c < 35 && s >= 45 && si < 28) return "Sandy clay loam";
  if (s >= 85 && c < 10 && si + 1.5 * c < 15) return "Sand";
  if (s >= 70 && s <= 90 && c < 15 && si + 2 * c < 30) return "Loamy sand";
  if (c < 20 && s >= 52 && si + 2 * c >= 30) return "Sandy loam";
  if (si >= 80 && c < 12) return "Silt";
  if (si >= 50 && c < 27) return "Silt loam";
  if (c >= 7 && c < 27 && si >= 28 && si < 50 && s <= 52) return "Loam";
  return "Unknown";
}

function hasLayers(row: LayerRow): row is LayerRow & { sand: number; silt: number; clay: number } {
  return typeof row.sand === "number" && typeof row.silt === "number" && typeof row.clay === "number";
}

/**
 * Latest jar that actually recorded sand, silt, and clay.
 * A class name alone (lab or unfinished jar) returns null — percentages are never filled in.
 * Whole field reads the newest jar in any zone. A zone prefers its own jar, then a whole-field jar.
 */
export function latestMeasuredTexture(results: readonly LayerRow[], fieldId: string, zoneId: string): TextureResult | null {
  const rows = results.filter((item) => item.fieldId === fieldId && item.test === "jar" && hasLayers(item) && (zoneId === "" || item.zoneId === zoneId || item.zoneId === ""));
  rows.sort((a, b) => (a.date < b.date ? 1 : -1));
  const hit = zoneId === "" ? rows[0] : (rows.find((item) => item.zoneId === zoneId) ?? rows.find((item) => item.zoneId === ""));
  if (!hit || !hasLayers(hit)) return null;
  const named = hit.texture?.trim() || "";
  const className = named || classifyUSDA(hit.sand, hit.silt, hit.clay);
  if (!className || className === "Unknown") return null;
  return { sand: hit.sand, silt: hit.silt, clay: hit.clay, className, testedAt: hit.date };
}

export function jarRowStatus(
  runs: readonly { fieldId: string; zoneId: string; test: string; status: string; step: number; date?: string }[],
  results: readonly { fieldId: string; zoneId: string; test: string; date: string; texture?: string; sand?: number }[],
  fieldId: string,
  zoneId: string,
): string {
  const logged = results.some((item) => item.fieldId === fieldId && item.test === "jar" && (item.texture || typeof item.sand === "number") && (zoneId === "" || item.zoneId === zoneId || item.zoneId === ""));
  if (logged) return "Logged";
  const run = runs.find((item) => item.fieldId === fieldId && item.test === "jar" && (zoneId === "" || item.zoneId === zoneId || item.zoneId === ""));
  if (!run) return "Not started";
  if (run.status === "attention" && run.step >= 2) return "Settle done";
  if (run.status === "waiting") return "Settling";
  if (run.status === "attention") return "In progress";
  return "Not started";
}

export function labRowStatus(lab: { status?: string; backDate?: string } | null | undefined, today: string): string {
  if (!lab || lab.status !== "back") return lab?.status === "sent" ? "Sent" : lab?.status === "bagged" ? "Bagged" : "Not started";
  const from = Date.parse((lab.backDate || "").slice(0, 10));
  const to = Date.parse(today.slice(0, 10));
  if (!Number.isFinite(from) || !Number.isFinite(to)) return "Back";
  const days = Math.round((to - from) / 86400000);
  if (days <= 0) return "today";
  if (days < 14) return `${days} d`;
  if (days < 60) return `${Math.round(days / 7)} wk`;
  const months = Math.round(days / 30.44);
  if (months < 18) return `${months} mo`;
  return `${Math.round(months / 12)} yr`;
}
