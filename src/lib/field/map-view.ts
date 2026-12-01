export type FirstFitKey = {
  id: string;
  rows: number;
  cols: number;
  width: number;
  height: number;
};

/** Identity of the one opening fit: field, grid, and the box it was fitted into. */
export function firstFitKey(
  field: { id: string; rows: number; cols: number },
  box: { width: number; height: number },
): FirstFitKey {
  return { id: field.id, rows: field.rows, cols: field.cols, width: box.width, height: box.height };
}

/**
 * The opening fit runs once per field grid. A different id, row count, or
 * column count fits again, into whatever box is on screen. The same field
 * does not. Later zoom and pan stay with shouldAutoFit.
 */
export function shouldFirstFit(prev: FirstFitKey | null, next: FirstFitKey): boolean {
  if (!(next.width >= 40) || !(next.height >= 40)) return false;
  if (!prev) return true;
  return prev.id !== next.id || prev.rows !== next.rows || prev.cols !== next.cols;
}

/** Map camera math that the vine tray must not disturb. Height changes never refit. */

export const MAP_BASE = 28;
const FIT_TOP = 96;
const FIT_BOTTOM = 76;
const FIT_PAD_X = 28;
export const MAP_MIN_SCALE = 0.012;
export const MAP_MAX_SCALE = 16;

export type MapView = { scale: number; x: number; y: number };
export type Lod = "heat" | "mid" | "near";

export function fitScale(width: number, height: number, cols: number, rows: number): number {
  const availW = Math.max(8, width - FIT_PAD_X - 8);
  const availH = Math.max(8, height - FIT_TOP - FIT_BOTTOM);
  const raw = Math.min(
    availW / (Math.max(1, cols) * MAP_BASE),
    availH / (Math.max(1, rows) * MAP_BASE),
  );
  return Math.max(1e-4, Math.min(MAP_MAX_SCALE, raw));
}

/** Lowest scale the camera allows. Matches the canvas clamp. */
export function minMapScale(fit: number): number {
  return Math.min(Math.max(fit, 1e-4), MAP_MIN_SCALE);
}

/**
 * Where the grid sits for a scale. The canvas fit uses the same origin, so a
 * render-path test and the live map count the same vines.
 */
export function gridOrigin(width: number, cols: number, scale: number): { x: number; y: number } {
  const padX = 28;
  const availW = Math.max(8, width - padX - 8);
  const gridW = Math.max(1, cols) * MAP_BASE * scale;
  return { x: padX + Math.max(0, (availW - gridW) / 2), y: FIT_TOP };
}

export function chooseLod(zoomX: number, visible: number, total: number): Lod {
  // "heat" is only a hint for posts and labels. It must not paint a solid fill.
  if (visible > 4500 || (zoomX < 4 && total > 8000)) return "heat";
  if (zoomX >= 12) return "near";
  return "mid";
}

export type VinePaint = {
  /** One status-colored dot per vine in view. Never a rectangle. */
  mode: "dots";
  dots: number;
  fills: number;
  radius: number;
  lod: Lod;
};

/**
 * Vine layer for a camera. The old heat shortcut (visible > 4500, or zoom under
 * 4x on a field over 8,000 vines) stretched a 1-pixel-per-cell bitmap into one
 * solid block. Dots stay at min zoom, fit, and max, up to 120 × 120.
 */
export function planVinePaint(args: {
  rows: number;
  cols: number;
  scale: number;
  fit: number;
  x: number;
  y: number;
  width: number;
  height: number;
}): VinePaint {
  const size = MAP_BASE * args.scale;
  const empty: VinePaint = { mode: "dots", dots: 0, fills: 0, radius: 0, lod: "mid" };
  if (!(size > 0) || !(args.width > 0) || !(args.height > 0)) return empty;
  const zoomX = reportedZoom(args.scale, args.fit);
  const v0 = Math.max(1, Math.floor((0 - args.x) / size) + 1);
  const v1 = Math.min(args.cols, Math.ceil((args.width - args.x) / size));
  const r0 = Math.max(1, Math.floor((0 - args.y) / size) + 1);
  const r1 = Math.min(args.rows, Math.ceil((args.height - args.y) / size));
  const visible = Math.max(0, v1 - v0 + 1) * Math.max(0, r1 - r0 + 1);
  const total = Math.max(0, args.rows) * Math.max(0, args.cols);
  const lod = chooseLod(zoomX, visible, total);
  return {
    mode: "dots",
    dots: visible,
    fills: 0,
    radius: vineDotRadius(size, zoomX, lod),
    lod,
  };
}

/** Dot radius in px. Never wider than the cell, so a bad zoom readout cannot smear vines into blobs. */
export function vineDotRadius(size: number, zoomX: number, lod: Lod): number {
  if (!(size > 0)) return 0;
  const raw = lod === "near"
    ? Math.min(8.5, Math.max(6, size * 0.4))
    : zoomX >= 3
      ? Math.max(2.5, size * 0.32)
      : Math.max(1.4, size * 0.28);
  return Math.min(raw, size * 0.42);
}

export function dotsOverlap(size: number, radius: number): boolean {
  return size > 0 && radius * 2 > size * 0.92;
}

/**
 * Auto-zoom runs when the canvas width changes (first layout, rotation)
 * or when a thumbnail first measure (under 160px tall) grows into the real map.
 * A height change from a real map — tray, panel, or keyboard — must not fit or frame.
 */
export function shouldAutoFit(args: {
  prevW: number;
  prevH?: number;
  width: number;
  height?: number;
  userAdjusted: boolean;
  walking: boolean;
}): "keep" | "fit" | "frame-walk" {
  if (args.userAdjusted) return "keep";
  // Offline reload can measure the map before layout. That short box is not a tray.
  if (
    args.prevH != null &&
    args.height != null &&
    args.prevH < 160 &&
    args.height - args.prevH >= 80
  ) {
    return args.walking ? "frame-walk" : "fit";
  }
  const widthChanged = args.prevW === 0 || args.prevW !== args.width;
  if (!widthChanged) return "keep";
  if (args.prevW !== 0 && args.prevH != null && args.height != null) {
    const dw = Math.abs(args.width - args.prevW);
    // Tray, keyboard, scrollbar, and visual-viewport jitter. Rotation is far wider.
    if (dw < 64) return "keep";
  }
  return args.walking ? "frame-walk" : "fit";
}

/** A kept camera must not adopt a jittered width, or the next nudge looks like a real resize. */
export function lockedFitSize(
  prev: { w: number; h: number },
  width: number,
  height: number,
  decision: "keep" | "fit" | "frame-walk",
): { w: number; h: number } {
  if (decision !== "keep" || prev.w === 0) return { w: width, h: height };
  return { w: prev.w, h: height };
}

/**
 * Zoom-chip denominator. Only the scale captured at the last real fit counts.
 * A shorter canvas (tray, keyboard) must not become the baseline — that is
 * what turned a 60×60 fit into a fake 2.3x badge while the dots stayed put.
 */
export function reportedZoom(viewScale: number, lockedFit: number): number {
  if (!(lockedFit > 0)) return 1;
  return viewScale / lockedFit;
}

/**
 * The tray overlays the map. It must not pan. On a width-fitted field the grid
 * sits at the top, and sliding it up to clear a tall tray covers the header
 * and the column labels (the 60×60 Issue / Water / Flag shots).
 */
export function panAboveCover(view: MapView, args: { height: number; cover: number; row: number }): MapView {
  void args;
  return view;
}

/** Row numbers have a band when the canvas is full height. The tray must not shrink that canvas. */
export function rowLabelsFit(height: number, dockPad = 78): boolean {
  const top = 52;
  const bottom = height - Math.max(72, dockPad);
  return bottom > top + 24;
}
