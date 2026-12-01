import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ChevronRight } from "lucide-react";
import type { Finding } from "@/lib/field/warn";
import { warnIcon } from "./warn-sheet";
export type LabelAction = { label: string; onClick: () => void; stay?: boolean };
/** Tapped pill: centre and size in .map-stage pixels. */
export type LabelAnchor = { x: number; y: number; w: number; h: number };
/** Compact card anchored to a tapped map label. No scrim: the map stays visible. */
export function LabelPopover({ name, color, at, actions, onClose, note, picking }: {
  name: string; color: string; at: LabelAnchor; actions: LabelAction[]; onClose: () => void;
  note?: { finding: Finding; onOpen: () => void };
  picking?: boolean;
}) {
  const [card, first] = [useRef<HTMLDivElement>(null), useRef<HTMLButtonElement>(null)];
  const [pos, setPos] = useState<{ left: number; top: number; arrow: number; below: boolean; maxHeight: number } | null>(null);
  /** qa-G: window size when the card opened; a small height-only change (phone URL bar) re-places instead of closing. */
  const opened = useRef({ w: window.innerWidth, h: window.innerHeight });
  const [reflow, setReflow] = useState(0);
  const stage = () => document.querySelector(".map-stage")?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  const s = stage();
  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const m = stage();
    const margin = 8;
    const navTop = document.querySelector("nav.tabs")?.getBoundingClientRect().top ?? window.innerHeight;
    const limitBottom = Math.min(window.innerHeight, navTop) - margin;
    const limitTop = margin;
    const maxHeight = Math.max(160, limitBottom - limitTop);
    el.style.maxHeight = `${maxHeight}px`;
    const w = el.offsetWidth;
    const h = Math.min(el.scrollHeight, maxHeight);
    const pillTop = m.top + at.y - at.h / 2;
    const pillBottom = m.top + at.y + at.h / 2;
    let top = pillTop - 12 - h;
    if (top < limitTop) top = pillBottom + 12;
    if (top + h > limitBottom) top = limitBottom - h;
    if (top < limitTop) top = limitTop;
    const cx = m.left + at.x;
    const left = Math.max(margin, Math.min(cx - w / 2, window.innerWidth - margin - w));
    const below = top >= pillBottom - 1;
    setPos({ left, top, arrow: Math.max(18, Math.min(cx - left, w - 18)), below, maxHeight });
  }, [at.x, at.y, at.w, at.h, reflow, actions.length, name, note]);
  useEffect(() => { if (pos) first.current?.focus({ preventScroll: true }); }, [pos]);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t || card.current?.contains(t)) return;
      if (t.closest(".map-stage") && !t.closest("button")) return; // map-canvas closes it (and swallows the tap)
      onClose();
    };
    const onResize = () => {
      if (window.innerWidth === opened.current.w && Math.abs(window.innerHeight - opened.current.h) < 120) setReflow((n) => n + 1);
      else onClose();
    };
    const onWheel = (e: WheelEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (t && card.current?.contains(t)) return;
      onClose();
    };
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("resize", onResize); document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", onResize); document.removeEventListener("pointerdown", onDown, true);
    };
  }, [onClose]);
  const ring: CSSProperties = { position: "fixed", zIndex: 35, left: s.left + at.x - at.w / 2 - 3, top: s.top + at.y - at.h / 2 - 3, width: at.w + 6, height: at.h + 6 };
  const place = {
    position: "fixed",
    zIndex: 36,
    left: pos ? pos.left : -9999,
    top: pos ? pos.top : 0,
    maxHeight: pos?.maxHeight,
    overflowY: "auto",
    visibility: pos ? "visible" : "hidden",
    ...(pos ? { "--arrow": `${pos.arrow}px` } : {}),
  } as CSSProperties;
  return createPortal(
    <>
      <div className="lbl-ring" style={ring} aria-hidden="true" />
      <div ref={card} className={pos?.below ? `lbl-pop is-below${picking ? " is-pick" : ""}` : `lbl-pop${picking ? " is-pick" : ""}`} role="dialog" aria-label={name} style={place}>
        <header className="lbl-pop-head">
          <i className="swatch" style={{ background: color }} />
          <b>{name}</b>
          <button type="button" className="lbl-pop-x" aria-label="Close" onClick={onClose}>✕</button>
        </header>
        {note ? (() => {
          const Icon = warnIcon(note.finding);
          const f = note.finding;
          return (
            <button type="button" className={`lbl-pop-note is-sev${f.severity}`} onClick={note.onOpen}>
              <Icon size={16} aria-hidden="true" /><span><b>{f.title}</b> · {f.when} {f.value}</span><ChevronRight size={14} aria-hidden="true" />
            </button>
          );
        })() : null}
        <div className="lbl-pop-acts">
          {actions.map((a, i) => (
            <button key={a.label} ref={i === 0 ? first : undefined} type="button" className="btn secondary" onClick={() => { if (!a.stay) onClose(); a.onClick(); }}>{a.label}</button>
          ))}
        </div>
      </div>
    </>,
    document.body,
  );
}
