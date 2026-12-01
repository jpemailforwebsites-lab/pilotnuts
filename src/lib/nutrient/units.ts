export const STANDARD_UNIT: Record<string, string> = {
  N: "ppm",
  P: "ppm",
  K: "ppm",
  Ca: "ppm",
  Mg: "ppm",
  S: "ppm",
  Fe: "ppm",
  Mn: "ppm",
  Zn: "ppm",
  Cu: "ppm",
  B: "ppm",
  Mo: "ppm",
  pH: "pH",
  EC: "dS/m",
  OM: "%",
  CEC: "meq/100g",
};
export function unitFor(element: string, stored?: string | null): string {
  if (stored && stored.trim() && stored.trim() !== "—") return stored.trim();
  return STANDARD_UNIT[element] || "ppm";
}
