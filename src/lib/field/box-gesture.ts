export type BoxGestureMode = "cut" | "add" | "draw";

/** Pure set maths for a box gesture. Keys are cell keys like "r:v".
 * cut = existing minus box (empty result is allowed; caller clears selection)
 * add = union (no duplicates)
 * draw = box only
 */
export function applyBoxGesture(
  mode: BoxGestureMode,
  existingKeys: readonly string[],
  boxKeys: readonly string[],
): string[] {
  if (mode === "draw") return [...boxKeys];
  const base = new Set(existingKeys);
  if (mode === "cut") {
    for (const key of boxKeys) base.delete(key);
  } else {
    // add
    for (const key of boxKeys) base.add(key);
  }
  return [...base];
}
