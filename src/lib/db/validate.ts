export function validateStockMovement(data: unknown): string | null {
  if (!data || typeof data !== "object") return "movement must be an object";
  const m = data as Record<string, unknown>;
  if (typeof m.productId !== "string" || !m.productId) return "productId required";
  if (typeof m.quantity !== "number" || !Number.isFinite(m.quantity)) return "quantity must be a number";
  if (typeof m.unit !== "string" || !m.unit) return "unit required";
  if (typeof m.type !== "string") return "type required";
  return null;
}
export function validateApplication(data: unknown): string | null {
  if (!data || typeof data !== "object") return "application must be an object";
  const a = data as Record<string, unknown>;
  if (!Array.isArray(a.lines) || a.lines.length === 0) return "lines required";
  return null;
}
export function validateSoilTest(data: unknown): string | null {
  if (!data || typeof data !== "object") return "test must be an object";
  const t = data as Record<string, unknown>;
  if (typeof t.blockId !== "string") return "blockId required";
  if (!Array.isArray(t.values)) return "values required";
  return null;
}
