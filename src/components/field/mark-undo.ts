export interface MarkEntry {
  keys: string[];
  before: string[];
}
export function pushMark(stack: MarkEntry[], keys: string[], before: string[]): MarkEntry[] {
  return [...stack, { keys, before }];
}
export function popMark(stack: MarkEntry[]): { next: MarkEntry[]; entry: MarkEntry | null } {
  if (stack.length === 0) return { next: stack, entry: null };
  const entry = stack[stack.length - 1];
  return { next: stack.slice(0, -1), entry };
}
