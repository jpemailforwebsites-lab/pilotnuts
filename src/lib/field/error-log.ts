export type ErrorEntry = {
  at: string;
  tab: string;
  message: string;
};

const KEY = "farm.error.log";

export function loadErrors(): ErrorEntry[] {
  try {
    const raw = globalThis.localStorage?.getItem(KEY) || "[]";
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((row): row is { at?: unknown; tab?: unknown; message: unknown } => !!row && typeof row === "object" && typeof (row as { message?: unknown }).message === "string")
      .map((row) => ({
        at: typeof row.at === "string" ? row.at : "",
        tab: typeof row.tab === "string" ? row.tab : "",
        message: row.message as string,
      }));
  } catch {
    return [];
  }
}

export function clearErrors(): void {
  globalThis.localStorage?.removeItem(KEY);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function errorWhen(at: string, now = new Date()): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return at;
  let hour = date.getHours();
  const minute = String(date.getMinutes()).padStart(2, "0");
  const ap = hour >= 12 ? "PM" : "AM";
  hour = hour % 12 || 12;
  const clock = `${hour}:${minute} ${ap}`;
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  if (sameDay) return `Today ${clock}`;
  return `${MONTHS[date.getMonth()]} ${date.getDate()} ${clock}`;
}

export function errorTabLabel(tab: string): string {
  const clean = tab.trim();
  if (!clean) return "App";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/** Newest first. Every entry's time, tab, and message. */
export function errorLogText(entries: readonly ErrorEntry[], now = new Date()): string {
  return [...entries].reverse().map((entry) => `${errorWhen(entry.at, now)} ${errorTabLabel(entry.tab)}\n${entry.message}`).join("\n");
}
