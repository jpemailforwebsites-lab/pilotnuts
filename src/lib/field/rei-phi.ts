/** Per-product REI / PHI / rain-free hours. Device storage. Null means not set. */
export type ProductReiPhi = {
  reiHours: number | null;
  phiDays: number | null;
  rainFreeHours: number | null;
  epaRegNo?: string;
};

function storedNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** 0–72 inclusive. Anything else, including a missing field, is not set. */
export function normalizeRainFree(value: unknown): number | null {
  const n = storedNumber(value);
  if (n == null || n < 0 || n > 72) return null;
  return n;
}

/** Older records omit rainFreeHours. REI and PHI are left as stored numbers. */
export function normalizeReiPhi(raw: unknown): ProductReiPhi {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const epa = typeof row.epaRegNo === "string" && row.epaRegNo.trim() ? row.epaRegNo : undefined;
  return {
    reiHours: storedNumber(row.reiHours),
    phiDays: storedNumber(row.phiDays),
    rainFreeHours: normalizeRainFree(row.rainFreeHours),
    ...(epa ? { epaRegNo: epa } : {}),
  };
}

export function normalizeReiBook(raw: unknown): Record<string, ProductReiPhi> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, ProductReiPhi> = {};
  for (const [id, row] of Object.entries(raw as Record<string, unknown>)) out[id] = normalizeReiPhi(row);
  return out;
}

/** Blank is not set. A trailing dot is the number before it. Out of 0–72 is not set. */
export function parseRainFree(text: string): number | null {
  let trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith(".")) trimmed = trimmed.slice(0, -1);
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  return normalizeRainFree(Number(trimmed));
}

/** Keystrokes still in progress: "", "4", "4.", "4.5", never above 72. */
export function rainFreeTyping(text: string): boolean {
  if (text === "") return true;
  if (!/^\d*\.?\d*$/.test(text)) return false;
  if (text === ".") return true;
  const head = text.endsWith(".") ? text.slice(0, -1) : text;
  const n = Number(head);
  return Number.isFinite(n) && n >= 0 && n <= 72;
}

/** Empty when not set. Integers stay whole: " · Rain-free 4 h". */
export function rainFreeLabel(hours: number | null | undefined): string {
  if (hours == null || !Number.isFinite(hours)) return "";
  return ` · Rain-free ${hours} h`;
}
