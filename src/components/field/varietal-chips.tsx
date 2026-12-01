import { useCallback, useLayoutEffect, useState } from "react";
import { activeVarietals } from "@/lib/field/doc";
import type { FieldDoc } from "@/lib/field/types";
import { ScopeChip } from "./scope-chip";

/** Keeps a chip row inside the screen. The selected chip stays in view. `more` is the right-edge fade. */
export function useChipScroller(selected: string) {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => setNode(el), []);
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    if (!node) return;
    const measure = () => {
      const overflow = node.scrollWidth - node.clientWidth > 2;
      const atEnd = node.scrollLeft + node.clientWidth >= node.scrollWidth - 2;
      setMore(overflow && !atEnd);
    };
    measure();
    const raf = requestAnimationFrame(measure);
    node.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    const watch = new ResizeObserver(measure);
    watch.observe(node);
    for (const child of node.children) watch.observe(child);
    const fonts = document.fonts?.ready.then(measure);
    return () => {
      cancelAnimationFrame(raf);
      node.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      watch.disconnect();
      void fonts;
    };
  }, [node, selected]);
  useLayoutEffect(() => {
    if (!node) return;
    const chip = node.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!chip) return;
    const pin = () => {
      const left = chip.offsetLeft;
      const right = left + chip.offsetWidth;
      const viewRight = node.scrollLeft + node.clientWidth;
      if (left < node.scrollLeft + 4) node.scrollLeft = Math.max(0, left - 12);
      else if (right > viewRight - 4) node.scrollLeft = right - node.clientWidth + 12;
    };
    pin();
    const raf = requestAnimationFrame(pin);
    return () => cancelAnimationFrame(raf);
  }, [node, selected]);
  return { ref, more };
}

/** Varietals for Plan and Apply, with Whole field last. Data puts Whole field first. Setup omits it. */
export function VarietalChips(props: {
  doc: FieldDoc;
  /** "field", one varietal id, or several varietal ids. */
  selected: string | readonly string[];
  onSelect: (id: string) => void;
  mode: "single" | "multi";
  /** "end" is Plan/Apply. "start" is Data: Whole field first. "none" is varietal setup. */
  whole?: "end" | "start" | "none";
}) {
  const picked = new Set(typeof props.selected === "string" ? [props.selected] : props.selected);
  const key = typeof props.selected === "string" ? props.selected : props.selected.join(" ");
  const { ref, more } = useChipScroller(key);
  const varietals = activeVarietals(props.doc);
  const whole = props.whole ?? "end";
  if (varietals.length === 0) return null;
  if (whole === "end" && varietals.length <= 1) return null;
  const field = whole === "none" ? null : (
    <ScopeChip
      label="Whole field"
      pressed={picked.has("field")}
      onClick={() => props.onSelect("field")}
      className={whole === "end" ? "is-quiet" : undefined}
    />
  );
  return (
    <div className={more ? "vc-wrap is-more" : "vc-wrap"}>
      <style>{`.vc-row .is-quiet { border-style: dashed; opacity: 0.75; } .dt-page .vc-row, .fx-labor .vc-row, .vs-setup .vc-row, .vp-page .vc-row { flex-wrap: nowrap; overflow-x: auto; padding-right: 24px; } .dt-page .vc-wrap.is-more:after, .fx-labor .vc-wrap.is-more:after, .vs-setup .vc-wrap.is-more:after { display: block; opacity: 1; }`}</style>
      <div className="vc-row" role="group" aria-label={props.mode === "multi" ? "Recipients" : "Scope"} ref={ref}>
        {whole === "start" ? field : null}
        {varietals.map((item) => (
          <ScopeChip
            key={item.id}
            label={item.name}
            color={item.color}
            dot
            pressed={picked.has(item.id)}
            onClick={() => props.onSelect(item.id)}
          />
        ))}
        {whole === "end" ? field : null}
      </div>
    </div>
  );
}
