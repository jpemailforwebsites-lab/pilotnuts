/**
 * QF-44: lab report date helpers.
 * parseLabDate: the Sample date the user sees → ISO YYYY-MM-DD for storage.
 * Empty → today. Unparsable or impossible calendar date → null (save blocked).
 * normalizeServerReportDate: whatever the server returns in reportDate → MM/DD/YYYY
 * so the field is prefilled in a form parseLabDate accepts. Unknown → ''.
 */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"] as const;

function isValidIso(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(iso + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

function toMMDDYYYY(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${m}/${d}/${y}`;
}

/** Parse the Sample date field text to ISO YYYY-MM-DD. Empty → today. Invalid → null. */
export function parseLabDate(text: string, today: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return today;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return isValidIso(trimmed) ? trimmed : null;
  }
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (slash) {
    const month = Number(slash[1]);
    const day = Number(slash[2]);
    const year = Number(slash[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return isValidIso(iso) ? iso : null;
  }
  return null;
}

/**
 * Normalise a server reportDate (ISO, slash, or "Nov 20, 2026" style) into MM/DD/YYYY.
 * Returns '' when the string cannot be parsed, so the field stays blank.
 */
export function normalizeServerReportDate(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  if (isoMatch && isValidIso(isoMatch[1])) {
    return toMMDDYYYY(isoMatch[1]);
  }
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (slash) {
    const month = Number(slash[1]);
    const day = Number(slash[2]);
    const year = Number(slash[3]);
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (isValidIso(iso)) return toMMDDYYYY(iso);
  }
  const name = /^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i.exec(trimmed);
  if (name) {
    const mon = MONTHS.indexOf(name[1].toLowerCase().slice(0, 3) as typeof MONTHS[number]) + 1;
    if (mon > 0) {
      const day = Number(name[2]);
      const year = Number(name[3]);
      const iso = `${year}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (isValidIso(iso)) return toMMDDYYYY(iso);
    }
  }
  return "";
}
