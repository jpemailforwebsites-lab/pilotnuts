import type { Op } from "./types.ts";

/** A delete that already shows "{name} deleted · UNDO" must not also raise "Removed". */
export function withNamedUndo(op: Op): Op {
  return { ...op, quietToast: true } as unknown as Op;
}

export function namedUndo(op: Op): boolean {
  return (op as { quietToast?: boolean }).quietToast === true;
}

/** Drop the flag before the op is stored. It is not part of the book. */
export function stripNamedUndo(op: Op): Op {
  if (!("quietToast" in op)) return op;
  const next = { ...op } as Op & { quietToast?: boolean };
  delete next.quietToast;
  return next;
}
