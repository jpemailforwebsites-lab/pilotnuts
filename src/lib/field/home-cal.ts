import { addDays } from "./water.ts";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Monday-first month, including the leading and trailing days the grid shows. */
export function monthGrid(anchor: string): string[] {
  const [y, m] = anchor.split("-").map(Number);
  const first = `${y}-${pad(m)}-01`;
  const firstDow = new Date(`${first}T00:00:00Z`).getUTCDay();
  const lead = (firstDow + 6) % 7;
  const start = addDays(first, -lead);
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const total = Math.ceil((lead + daysIn) / 7) * 7;
  return Array.from({ length: total }, (_, index) => addDays(start, index));
}
