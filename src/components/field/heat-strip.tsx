import { ELEMENT_COLOR } from "./element-mark";
import { LASH_STAGES, paceBars, type StripModel } from "@/lib/field/season-plan";

function rgba(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function sharesOf(nutrient: StripModel["n"]): number[] {
  const shares = LASH_STAGES.map(() => 0);
  const bars = paceBars(nutrient);
  if (!bars) return shares;
  for (const bar of bars) {
    for (const stage of bar.stages) {
      const index = LASH_STAGES.indexOf(stage);
      if (index >= 0) shares[index] = bar.share;
    }
  }
  return shares;
}

function groups(shares: number[]): { from: number; to: number; share: number }[] {
  const out: { from: number; to: number; share: number }[] = [];
  let index = 0;
  while (index < shares.length) {
    let end = index + 1;
    while (end < shares.length && shares[end] === shares[index]) end += 1;
    out.push({ from: index, to: end, share: shares[index]! });
    index = end;
  }
  return out;
}

/** Quiet window on a dark track. The peak stays well under a solid fill. */
function trackTone(color: string, share: number, max: number): string {
  if (!(share > 0) || !(max > 0)) return "transparent";
  const ratio = share / max;
  return rgba(color, 0.05 + 0.11 * ratio);
}

/** One thin pill. Windows are uptake. Fill is a solid season total. Pending is a lighter reach ahead of the bubble. */
export function HeatStrip(props: { model: StripModel; stage: string | null; height: 8 | 12; caption?: boolean; pending?: number }) {
  const color = ELEMENT_COLOR[props.model.n];
  const shares = sharesOf(props.model.n);
  const max = Math.max(...shares, 0);
  const bands = groups(shares);
  const column = (LASH_STAGES as readonly string[]).indexOf(props.stage ?? "");
  const bubble = "calc(0.72 * (100% / 9 - 2px))";
  const shown = props.model.met ? 1 : props.model.fill;
  const segs = bands.map((band) => (
    <i
      key={`t-${band.from}`}
      className="hs-seg"
      style={{ left: `${(band.from / 9) * 100}%`, width: `${((band.to - band.from) / 9) * 100}%`, background: trackTone(color, band.share, max) }}
    />
  ));
  const blends = bands.slice(1).map((band, index) => {
    const prev = bands[index]!;
    return (
      <i
        key={`tb-${band.from}`}
        className="hs-blend"
        style={{
          left: `${(band.from / 9) * 100}%`,
          background: `linear-gradient(90deg, ${trackTone(color, prev.share, max)}, ${trackTone(color, band.share, max)})`,
        }}
      />
    );
  });
  return (
    <div className={props.caption ? "hs-wrap is-caption" : "hs-wrap"}>
      <div className="hs" style={{ height: props.height }} aria-hidden="true">
        <div className="hs-track">{segs}{blends}</div>
        {shown > 0 ? <div className={shown >= 1 ? "hs-fill is-full" : "hs-fill"} style={{ width: `${shown * 100}%`, background: color, boxShadow: `0 0 8px ${rgba(color, 0.28)}` }} /> : null}
        {props.model.over > 0 ? <i className="hs-over" style={{ width: `${props.model.over * 100}%` }} /> : null}
        {props.pending && props.pending > 0 ? (
          <i className="hs-pend" style={{ left: `${shown * 100}%`, width: `${Math.max(0, Math.min(props.pending, 1 - shown)) * 100}%`, background: rgba(color, 0.45) }} />
        ) : null}
        {props.model.over > 0 ? <i className="hs-glow" /> : null}
        {props.model.hatch && column >= 0 ? (
          <i className="hs-hatch" style={{ left: `calc(${(column / 9) * 100}% + 1px)`, width: `calc(${100 / 9}% - 2px)` }} />
        ) : null}
        <i
          className="hs-bubble"
          style={{
            width: bubble,
            height: `calc(0.72 * (${props.height}px + 2px))`,
            left: `clamp(0px, calc(${shown * 100}% - 0.5 * ${bubble}), calc(100% - ${bubble}))`,
          }}
        />
        {column >= 0 ? (
          <i className="hs-tick" style={{ left: `${((column + 0.5) / 9) * 100}%`, background: props.model.hatch ? "#f3c9a6" : "#e0b84c" }} />
        ) : null}
      </div>
      {props.caption && column >= 0 ? (
        <span className="hs-cap" style={{ left: `${((column + 0.5) / 9) * 100}%`, color: props.model.hatch ? "#f3c9a6" : "#e0b84c" }}>
          {props.stage}
        </span>
      ) : null}
    </div>
  );
}

/** Closed-row read for a met plan: what went on, not what is left. */
export function MetRead(props: { amount: string; place: string; color: string }) {
  return (
    <span className="met-read" style={{ color: props.color }}>
      <b>
        <svg className="met-check" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2.2 6.2 4.8 8.8 9.8 3.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {props.amount}
      </b>
      <small>{props.place}</small>
    </span>
  );
}
