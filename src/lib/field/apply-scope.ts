/** Apply recipients for this session. One field does not reuse another's scope. */

export type ApplyScope = { whole: boolean; picked: string[] };

const memory = new Map<string, ApplyScope>();

export function readApplyScope(fieldId: string): ApplyScope | null {
  const hit = memory.get(fieldId);
  if (!hit) return null;
  return { whole: hit.whole, picked: [...hit.picked] };
}

export function writeApplyScope(fieldId: string, scope: ApplyScope): void {
  if (!fieldId) return;
  memory.set(fieldId, { whole: scope.whole, picked: [...scope.picked] });
}

/** Test helper. The session map is not part of the field doc. */
export function clearApplyScope(): void {
  memory.clear();
}
