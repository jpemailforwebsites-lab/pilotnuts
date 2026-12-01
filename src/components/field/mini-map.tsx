import { useEffect, useRef } from "react";
import { cellsFromKeys, insetLoop, traceContours } from "@/lib/field/contour";
import { cellIndex, inField } from "@/lib/field/math";
import type { FieldDoc } from "@/lib/field/types";

/** Read-only field thumbnail: grey dots, this group's dots, one outline. `select` uses the map's gold row strips. */
export function MiniMap({
  doc,
  keys,
  color,
  zig = false,
  select = false,
  height = 170,
}: {
  doc: FieldDoc;
  keys: string[];
  color: string;
  zig?: boolean;
  select?: boolean;
  height?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = keys.join("|");
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const width = canvas.clientWidth || 358;
      const boxH = height === 170 ? 170 : (canvas.clientHeight || height);
      if (width < 8 || boxH < 8) return;
      const scale = 2;
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(boxH * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, width, boxH);
      const pad = 10;
      const cell = Math.min((width - pad * 2) / doc.vinesPerRow, (boxH - pad * 2) / doc.rows);
      const gridW = cell * doc.vinesPerRow;
      const gridH = cell * doc.rows;
      const ox = (width - gridW) / 2;
      const oy = (boxH - gridH) / 2;
      const mine = cellsFromKeys(doc, keys);
      const on = new Set(mine.map((item) => `${item.r}:${item.v}`));
      const total = doc.rows * doc.vinesPerRow;
      const step = total > 8000 ? Math.max(1, Math.ceil(Math.sqrt(total / 6000))) : 1;
      const dot = Math.max(0.7, cell * 0.22 * step);
      const paint = (r: number, v: number, hot: boolean) => {
        const edge = doc.edges[r - 1];
        if (!edge || !inField(edge, v)) return;
        const state = doc.states[cellIndex(doc.vinesPerRow, r, v)] ?? "vacant";
        if (state === "black") return;
        ctx.beginPath();
        ctx.arc(ox + (v - 0.5) * cell, oy + (r - 0.5) * cell, hot ? Math.max(dot, cell * 0.3) : dot, 0, Math.PI * 2);
        ctx.fillStyle = hot && !select ? color : "rgba(154,164,156,0.38)";
        ctx.fill();
      };
      for (let r = 1; r <= doc.rows; r += step) {
        for (let v = 1; v <= doc.vinesPerRow; v += step) paint(r, v, on.has(`${r}:${v}`));
      }
      if (step > 1 && mine.length <= 2500) {
        for (const item of mine) paint(item.r, item.v, true);
      }
      if (select) {
        const byRow = new Map<number, number[]>();
        for (const item of mine) {
          const list = byRow.get(item.r) ?? [];
          list.push(item.v);
          byRow.set(item.r, list);
        }
        ctx.fillStyle = "rgba(224,184,76,0.28)";
        ctx.strokeStyle = "#E0B84C";
        ctx.lineWidth = 1.5;
        for (const [r, vines] of byRow) {
          const ordered = [...vines].sort((a, b) => a - b);
          let start = ordered[0];
          let prev = ordered[0];
          const strip = (a: number, b: number) => {
            const x = ox + (a - 1) * cell;
            const y = oy + (r - 1) * cell + 1;
            const w = (b - a + 1) * cell;
            const h = Math.max(1, cell - 2);
            ctx.beginPath();
            ctx.roundRect(x, y, w, h, Math.min(6, cell / 2));
            ctx.fill();
            if (cell >= 4) ctx.stroke();
          };
          for (let i = 1; i <= ordered.length; i += 1) {
            if (i < ordered.length && ordered[i] === prev + 1) {
              prev = ordered[i];
              continue;
            }
            if (start != null && prev != null) strip(start, prev);
            if (i < ordered.length) {
              start = ordered[i];
              prev = ordered[i];
            }
          }
        }
      }
      const loops = select ? [] : traceContours(mine);
      const inset = Math.min(2, cell * 0.45);
      ctx.lineWidth = 1.75;
      ctx.lineJoin = "miter";
      ctx.miterLimit = 2;
      ctx.lineCap = "butt";
      ctx.strokeStyle = color;
      for (const loop of loops) {
        const screen = loop.map((pt) => ({ x: ox + pt.x * cell, y: oy + pt.y * cell }));
        const pts = insetLoop(screen, inset).map((pt) => ({ x: Math.round(pt.x), y: Math.round(pt.y) }));
        if (pts.length < 3) continue;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.setLineDash(zig ? [8, 4] : []);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    };
    draw();
    const obs = new ResizeObserver(draw);
    obs.observe(canvas);
    return () => obs.disconnect();
  }, [doc, key, color, zig, keys, select, height]);
  return <canvas ref={ref} className="fx-minimap" style={height === 170 ? undefined : { height }} aria-hidden="true" />;
}
