import type { Edge, FieldDoc, PostSettings } from "./types.ts";

export const POST_EVERY_MIN = 2;
export const POST_EVERY_MAX = 12;
export const POST_DEFAULTS: PostSettings = { show: true, every: 4, primary: true };
/** Map zoom (zoomX = view.scale / fit scale) below which T posts hide and end posts fade. */
export const POST_MIN_ZOOM = 2;

/** Valid settings or null. The field.posts op only saves what passes this. */
export function cleanPosts(raw: unknown): PostSettings | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as { show?: unknown; every?: unknown; primary?: unknown };
  if (typeof p.show !== "boolean" || typeof p.primary !== "boolean") return null;
  if (typeof p.every !== "number" || !Number.isInteger(p.every) || p.every < POST_EVERY_MIN || p.every > POST_EVERY_MAX) return null;
  return { show: p.show, every: p.every, primary: p.primary };
}

/** Settings in use. Absent or unreadable = defaults. Read-only: never writes the doc. */
export function postSettings(doc: Pick<FieldDoc, "posts">): PostSettings {
  return cleanPosts(doc.posts) ?? POST_DEFAULTS;
}

/** In-field span of a row: its Edge (end posts) if set, else the grid. Same bounds as walk.ts isWalkable. */
export function rowSpan(edge: Edge | undefined, vinesPerRow: number): { start: number; end: number } | null {
  if (vinesPerRow < 1) return null;
  if (!edge) return { start: 1, end: vinesPerRow };
  if (edge.end < edge.start) return null;
  const start = Math.max(1, edge.start);
  const end = Math.min(vinesPerRow, edge.end);
  return end >= start ? { start, end } : null;
}

/**
 * T posts of one row as gap numbers: a post at gap g stands between vine g and vine g+1.
 * Counted from the row's start end post. Primary on: Post 1 right after the start end post (gap start-1),
 * then one every `every` vines, and a far primary right before the far end post (gap end).
 * A regular post on the far primary's gap is dropped, so no two posts share a gap; a regular post
 * one gap before it stays (the last bay may be a single vine). Primary off: Post 1 after the first
 * `every` vines, no primaries. Never a T post at the end post itself. Sorted; index 0 = Post 1.
 */
export function rowPosts(span: { start: number; end: number }, s: PostSettings): number[] {
  const len = span.end - span.start + 1;
  const gaps: number[] = [];
  for (let a = s.primary ? 0 : s.every; a < len; a += s.every) {
    const g = span.start - 1 + a;
    if (s.primary && a > 0 && g === span.end) continue;
    gaps.push(g);
  }
  if (s.primary) gaps.push(span.end);
  return gaps;
}

/** post: Post number, or null = the end post. vine: 1-based count since that post, in the walking direction. */
export type PostHint = { post: number | null; vine: number };

/**
 * Post just behind the walker on this cell. Null when posts are off or the cell is outside the posts.
 * Walking right: last post with gap < v. Walking left: first post with gap >= v (the far primary, when on,
 * is the first post passed). "End post" only when no T post has been passed yet (primary off).
 */
export function postHint(doc: Pick<FieldDoc, "posts" | "edges" | "vinesPerRow">, cell: { r: number; v: number }, dir: 1 | -1): PostHint | null {
  const s = postSettings(doc);
  if (!s.show) return null;
  const span = rowSpan(doc.edges[cell.r - 1], doc.vinesPerRow);
  if (!span || cell.v < span.start || cell.v > span.end) return null;
  const gaps = rowPosts(span, s);
  if (dir > 0) {
    for (let i = gaps.length - 1; i >= 0; i -= 1) if (gaps[i] < cell.v) return { post: i + 1, vine: cell.v - gaps[i] };
    return { post: null, vine: cell.v - span.start + 1 };
  }
  for (let i = 0; i < gaps.length; i += 1) if (gaps[i] >= cell.v) return { post: i + 1, vine: gaps[i] - cell.v + 1 };
  return { post: null, vine: span.end - cell.v + 1 };
}

export function postHintLabel(hint: PostHint): string {
  return hint.post == null ? "End post" : `Post ${hint.post}`;
}
