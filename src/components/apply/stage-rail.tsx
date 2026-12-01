import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { stageIconSrc } from "@/lib/field/phenology";
import { RAIL_CHIP, railCountsAsTap, railFrame, railGesture, railMove, railTap, railWheelStep } from "@/lib/field/stage-rail";

function Stack(props: { side: "left" | "right"; count: number; gold: boolean; onTap: () => void }) {
  if (props.count <= 0) return null;
  const depth = Math.min(3, props.count);
  return (
    <button
      type="button"
      className={`fb-stack is-${props.side}${props.gold ? " is-now" : ""}`}
      aria-label={props.side === "left" ? "Earlier stages" : "Later stages"}
      onClick={props.onTap}
    >
      {Array.from({ length: depth }, (_, index) => (
        <i key={index} style={props.side === "left" ? { left: index * 3 } : { right: index * 3 }} />
      ))}
    </button>
  );
}

function chipPitch(node: HTMLElement): number {
  const chip = node.querySelector<HTMLElement>(".fb-stage");
  if (!chip) return RAIL_CHIP + 6;
  const row = node.querySelector<HTMLElement>(".fb-rail-row");
  const gap = row ? Number.parseFloat(getComputedStyle(row).columnGap || getComputedStyle(row).gap || "6") : 6;
  const width = chip.getBoundingClientRect().width;
  return width > 0 ? width + (Number.isFinite(gap) ? gap : 6) : 82;
}

/** Stage chips. Flat when every chip fits, otherwise five centered on the preview. A drag is not a tap. */
export function StageRail(props: {
  stages: readonly string[];
  now: string;
  viewed: string;
  onView: (stage: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const drag = useRef<{ x: number; y: number; lastX: number; lastY: number; held: boolean } | null>(null);
  const suppress = useRef(false);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => setWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const frame = railFrame(props.stages, props.now, props.viewed, width > 0 ? width : undefined);
  const flat = frame.left.length === 0 && frame.right.length === 0 && props.stages.length > 5;
  const go = (stage: string) => {
    if (stage !== props.viewed) props.onView(stage);
  };
  const endDrag = (x: number, y: number) => {
    const start = drag.current;
    drag.current = null;
    const node = ref.current;
    if (!start || !node) return;
    const gesture = railGesture(x - start.x, y - start.y, chipPitch(node));
    if (!gesture.drag || railCountsAsTap(gesture.drag)) return;
    suppress.current = true;
    go(railMove(props.stages, props.viewed, gesture.steps));
  };
  const viewedRef = useRef(props.viewed);
  const onViewRef = useRef(props.onView);
  const stagesRef = useRef(props.stages);
  viewedRef.current = props.viewed;
  onViewRef.current = props.onView;
  stagesRef.current = props.stages;
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      const step = railWheelStep(event.deltaX, event.deltaY);
      if (!step) return;
      event.preventDefault();
      const next = railMove(stagesRef.current, viewedRef.current, step);
      if (next !== viewedRef.current) onViewRef.current(next);
    };
    node.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => node.removeEventListener("wheel", onWheel, { capture: true });
  }, []);
  return (
    <div
      ref={ref}
      className={["fb-rail", props.stages.length <= 4 ? "is-baby" : "", flat ? "is-flat" : ""].filter(Boolean).join(" ")}
      role="group"
      aria-label="Stage preview"
      onPointerDown={(event) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        suppress.current = false;
        drag.current = { x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, held: false };
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start) return;
        start.lastX = event.clientX;
        start.lastY = event.clientY;
        if (start.held) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
          start.held = true;
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer already left */ }
        }
      }}
      onPointerUp={(event) => endDrag(event.clientX, event.clientY)}
      onPointerCancel={() => {
        const start = drag.current;
        endDrag(start ? start.lastX : 0, start ? start.lastY : 0);
      }}
      onDragStart={(event) => event.preventDefault()}
      onClickCapture={(event) => {
        if (railCountsAsTap(suppress.current)) return;
        event.preventDefault();
        event.stopPropagation();
        suppress.current = false;
      }}
    >
      <Stack side="left" count={frame.left.length} gold={frame.nowSide === "left"} onTap={() => go(railTap(props.stages, props.now, props.viewed, "left"))} />
      <div className="fb-rail-row">
        {frame.visible.map((name) => {
          const isNow = name === props.now;
          const preview = name === props.viewed && name !== props.now;
          const cls = ["fb-stage", isNow ? "is-now" : "", preview ? "is-preview" : ""].filter(Boolean).join(" ");
          return (
            <button
              key={name}
              type="button"
              className={cls}
              aria-pressed={name === props.viewed}
              aria-current={isNow ? "true" : undefined}
              onClick={() => go(railTap(props.stages, props.now, props.viewed, name))}
            >
              {isNow ? <em className="fb-now">Now</em> : null}
              {preview ? <em className="fb-preview">Preview</em> : null}
              <img src={stageIconSrc(name)} alt="" draggable={false} />
              <small>{name}</small>
            </button>
          );
        })}
      </div>
      <Stack side="right" count={frame.right.length} gold={frame.nowSide === "right"} onTap={() => go(railTap(props.stages, props.now, props.viewed, "right"))} />
    </div>
  );
}
