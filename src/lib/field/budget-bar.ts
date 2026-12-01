/** LOG-TRACE-3. Budget bar widths in percent of Cap. The fill is Applied only; Expected is the tick. */
export function budgetBar(input: { applied: number; expected: number | null; cap: number; send: number }): { fillPct: number; sendPct: number; tickPct: number } {
  const cap = input.cap > 0 ? input.cap : 0;
  const fillPct = cap > 0 ? Math.min(100, (input.applied / cap) * 100) : 0;
  const sendPct = cap > 0 ? Math.min(100 - fillPct, (Math.max(0, input.send) / cap) * 100) : 0;
  const tickPct = cap > 0 ? Math.min(100, (Math.max(input.expected ?? 0, 0) / cap) * 100) : 0;
  return { fillPct, sendPct, tickPct };
}
