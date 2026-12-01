/** Apply stage rail. Five chips when the row is narrow, every chip flat once they fit. */

const WINDOW = 5;

/** Full chip width, and the gap between chips. Nine fit at 9×76 + 8×6. */
export const RAIL_CHIP = 76;
export const RAIL_GAP = 6;

export function railSpan(count: number): number {
  if (count <= 0) return 0;
  return count * RAIL_CHIP + (count - 1) * RAIL_GAP;
}

export type RailFrame = {
  visible: string[];
  left: string[];
  right: string[];
  /** Where the current stage sits: center when it fits, otherwise an edge. */
  nowPlace: "center" | "edge" | "stack";
  viewedPlace: "center" | "edge";
  nowSide: "visible" | "left" | "right";
};

export function railFrame(stages: readonly string[], now: string, viewed: string, width?: number): RailFrame {
  const list = stages.length ? stages : ["Dormant"];
  const viewAt = Math.max(0, list.indexOf(viewed));
  const n = list.length;
  const flat = width != null && width >= railSpan(n);
  let start = 0;
  let end = n - 1;
  if (!flat && n > WINDOW) {
    start = viewAt - 2;
    end = viewAt + 2;
    if (start < 0) {
      end -= start;
      start = 0;
    }
    if (end > n - 1) {
      start -= end - (n - 1);
      end = n - 1;
    }
    start = Math.max(0, start);
  }
  const visible = list.slice(start, end + 1);
  const left = list.slice(0, start);
  const right = list.slice(end + 1);
  const nowAt = Math.max(0, list.indexOf(now));
  const nowSide = nowAt < start ? "left" : nowAt > end ? "right" : "visible";
  const place = (name: string): "center" | "edge" => {
    const at = visible.indexOf(name);
    if (at <= 0 || at === visible.length - 1) return "edge";
    if (visible.length >= WINDOW && at === 2) return "center";
    if (visible.length < WINDOW && at === Math.floor((visible.length - 1) / 2)) return "center";
    return "edge";
  };
  return {
    visible: [...visible],
    left: [...left],
    right: [...right],
    nowPlace: nowSide === "visible" ? place(now) : "stack",
    viewedPlace: place(viewed),
    nowSide,
  };
}

/** dir +1 moves toward Post (cards stack on the left). dir -1 moves back. Stops at the ends. */
export function railSwipe(stages: readonly string[], viewed: string, dir: -1 | 1): string {
  return railMove(stages, viewed, dir);
}

/** Steps from a drag. Negative dx (toward the left) moves toward Post. A short move is not a drag. */
export function railGesture(dx: number, dy: number, chip: number): { drag: boolean; steps: number } {
  if (!(chip > 0) || Math.abs(dy) > Math.abs(dx) || Math.abs(dx) < 28) return { drag: false, steps: 0 };
  const steps = Math.round(-dx / chip);
  if (steps === 0) return { drag: false, steps: 0 };
  return { drag: true, steps };
}

/** A drag must not also count as a tap. */
export function railCountsAsTap(drag: boolean): boolean {
  return !drag;
}

/** Horizontal wheel moves one chip. Positive deltaX moves toward Post. Vertical wheel does not. */
export function railWheelStep(deltaX: number, deltaY: number): -1 | 0 | 1 {
  if (Math.abs(deltaX) < 1 || Math.abs(deltaX) < Math.abs(deltaY)) return 0;
  return deltaX > 0 ? 1 : -1;
}

export function railMove(stages: readonly string[], viewed: string, steps: number): string {
  if (!stages.length || !Number.isFinite(steps) || steps === 0) return viewed;
  const at = stages.indexOf(viewed);
  const from = at < 0 ? 0 : at;
  const next = Math.min(stages.length - 1, Math.max(0, from + Math.trunc(steps)));
  return stages[next] ?? viewed;
}

/**
 * Tap a chip, or "left" / "right" for a stack.
 * Tapping the previewed chip (or Now) returns to Now. A stack reveals the next stage out of it.
 */
export function railTap(stages: readonly string[], now: string, viewed: string, target: string): string {
  const frame = railFrame(stages, now, viewed);
  if (target === "left") return frame.left.length ? frame.left[frame.left.length - 1]! : viewed;
  if (target === "right") return frame.right.length ? frame.right[0]! : viewed;
  if (!stages.includes(target)) return viewed;
  if (target === viewed && viewed !== now) return now;
  if (target === now) return now;
  return target;
}
