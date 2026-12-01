/** Compact visual targets. Classification still uses the engine, not these strings. */
export function displayRange(key: string, type: string, stage: string): string {
  const isPet = type === "petiole";
  const ver = /veraison|petiole/i.test(stage);
  const map: Record<string, string> = {
    N: isPet ? (ver ? "[0.8–1.2]" : "[0.9–1.3]") : "[5–30]",
    P: isPet ? (ver ? "[0.1–0.3]" : "[0.15–0.3]") : "[4–10]",
    K: isPet ? (ver ? "[1.3–2.0]" : "[1.5–2.5]") : "[80–240]",
    Ca: isPet ? "[1.2–2.0]" : "[500–2000]",
    Mg: isPet ? "[0.35–0.5]" : "[60–300]",
    Mn: isPet ? "[50–1000]" : "[10–25]",
    Fe: isPet ? "[30–100]" : "[30–100]",
    Cu: isPet ? "[5–15]" : "[0.4–1]",
    B: isPet ? "[30–50]" : "[0.5–1.1]",
    Zn: isPet ? "[35–50]" : "[0.5–2.5]",
    S: isPet ? "[0.1–0.3]" : "[4–25]",
  };
  return map[key] || "";
}

export function rangeBounds(range: string): { lo: number; hi: number } | null {
  const match = range.match(/([\d.]+)\s*[–-]\s*([\d.]+)/);
  if (!match) return null;
  const lo = Number(match[1]);
  const hi = Number(match[2]);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  return { lo, hi };
}
