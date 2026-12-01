import { useState } from "react";
import { ElementMark } from "./element-mark";
import { HeatStrip } from "./heat-strip";
import { ELEMENT_NAME } from "@/lib/field/soil-status";
import type { CardRow, StageCard } from "@/lib/field/season-plan";
import { stageIconSrc } from "@/lib/field/phenology";

function Memo({ row }: { row: CardRow }) {
  if (row.memo === "over plan" || row.lead === "over plan") {
    return <span className="sc-memo"><span className="is-overplan">over plan</span></span>;
  }
  if (row.lead === "Met" || row.memo === "Met") return <span className="sc-memo"><span className="is-good">Met</span></span>;
  if (row.own || row.lead === "nothing due") return <span className="sc-memo"><span className="is-rest">{row.memo}</span></span>;
  if (row.accent) {
    const word = row.accent === "good" ? "Good time" : "Spray now";
    const mark = ` · ${word}`;
    const at = row.memo.indexOf(mark);
    const after = at >= 0 ? row.memo.slice(at + mark.length) : "";
    return (
      <span className="sc-memo">
        <span className="is-rest">{row.lead} · </span>
        <span className="is-good">{word}</span>
        {after ? <span className="is-rest">{after}</span> : null}
      </span>
    );
  }
  const tone = row.lead === "Early" ? "is-early" : row.lead === "Late" || row.lead === "Leaves off" ? "is-late" : row.lead === "Needed" ? "is-next" : "is-skip";
  const rest = row.memo.startsWith(row.lead) ? row.memo.slice(row.lead.length) : "";
  return (
    <span className="sc-memo">
      <span className={tone}>{row.lead}</span>
      {rest ? <span className="is-rest">{rest}</span> : null}
    </span>
  );
}

function Rows({ card, stage }: { card: StageCard; stage: string }) {
  const [open, setOpen] = useState<string | null>(null);
  let sawFocus = false;
  let split = false;
  return (
    <div className="sc-rows">
      {card.rows.map((row) => {
        const gap = sawFocus && !split && row.priority > 2;
        if (row.priority <= 2) sawFocus = true;
        if (gap) split = true;
        const detail = row.tip || row.source ? [row.tip, row.source].filter(Boolean).join(" · ") : "";
        return (
          <div key={row.key} className={gap ? "sc-block is-split" : "sc-block"}>
            <button
              type="button"
              className={row.priority >= 4 ? "sc-row is-dim" : "sc-row"}
              onClick={() => detail && setOpen(open === row.key ? null : row.key)}
            >
              {row.nutrient ? <ElementMark nutrient={row.nutrient} /> : <i className="el-mark sc-micro" aria-hidden="true">·</i>}
              <span className="sc-name">
                <b>{row.nutrient ? ELEMENT_NAME[row.nutrient] : "Micros"}</b>
                {row.micros.length ? <small>{row.micros.join(" · ")}</small> : null}
              </span>
              <span className="sc-lines">
                <Memo row={row} />
                {row.foliar != null ? <span className="sc-foliar">Foliar · <b>{row.lead === "Skip" || row.memo.startsWith("Skip") ? "Skip" : row.accent === "good" ? "Good time" : "Spray now"}</b>{row.lead === "Skip" || row.memo.startsWith("Skip") ? "" : row.foliar ? ` · ${row.foliar}` : ""}</span> : null}
              </span>
            </button>
            {row.strip ? (
              <div className="sc-heat">
                <HeatStrip model={row.strip} stage={stage} height={8} />
              </div>
            ) : null}
            {open === row.key && detail ? <p className="sc-detail">{detail}</p> : null}
          </div>
        );
      })}
    </div>
  );
}

export function StageCheckBody({ card, stage }: { card: StageCard; stage: string }) {
  return (
    <div className="sc-check">
      {card.header ? <p className="sc-head">{card.header}</p> : null}
      <Rows card={card} stage={stage} />
    </div>
  );
}

export function StageCheckDialog(props: { stage: string; season: number; scope: string; card: StageCard; onClose: () => void }) {
  return (
    <div className="scrim is-open" onClick={props.onClose} role="presentation">
      <div className="dialog sc-dialog" role="dialog" aria-label={`${props.stage} check`} onClick={(event) => event.stopPropagation()}>
        <div className="sc-title">
          <img src={stageIconSrc(props.stage)} alt="" />
          <div>
            <h2>{props.stage} check</h2>
            <p className="sc-sub">{props.scope} · {props.season}</p>
          </div>
        </div>
        <StageCheckBody card={props.card} stage={props.stage} />
        <button type="button" className="btn btn-primary btn-lg sc-got" onClick={props.onClose}>Got it</button>
      </div>
    </div>
  );
}

export function StageCheckDock(props: { stage: string; card: StageCard }) {
  const [open, setOpen] = useState(false);
  const label = props.card.focus > 0 ? `${props.stage} check · ${props.card.focus} to focus` : `${props.stage} check`;
  return (
    <div className="sc-dock">
      <button type="button" className="sc-dock-line" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <span><img className="sp-stage-ico" alt="" src={stageIconSrc(props.stage)} />{label}</span>
        <svg className={open ? "is-open" : ""} viewBox="0 0 12 12" aria-hidden="true"><path d="M2.2 4.2 6 8l3.8-3.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
      </button>
      {open ? <StageCheckBody card={props.card} stage={props.stage} /> : null}
    </div>
  );
}
