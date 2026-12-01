import { useState } from "react";
import { ElementMark } from "./element-mark";
import { MetRead } from "./heat-strip";
import { appliedRead } from "@/lib/field/nutrient-ledger";
import { formatFixed } from "@/lib/field/math";
import {
  BABY_N_OZ,
  BABY_N_TOP,
  BABY_STAGES,
  ageFromPlantedYear,
  ageLabel,
  babyLb,
  babyMemo,
  babyOz,
  babyYear,
  effectiveAge,
  growAnswerLine,
  growthNo,
  growthOf,
  growthOpen,
  isBaby,
  oneDecimal,
  ozFromLb,
  ozVineText,
  withAge,
  withGrowth,
  withOz,
  yearPlantedInRange,
  type AgeCls,
  type BabyStage,
  type GrowthCheck,
} from "@/lib/field/baby-block";
import { formattedExceeds } from "@/lib/field/season-plan";
import type { FieldDoc, Op, Varietal } from "@/lib/field/types";

function patch(doc: FieldDoc, varietal: Varietal): Op {
  return { id: crypto.randomUUID(), fieldId: doc.id, type: "varietal.patch", varietal, baseVersion: doc.version };
}

export function AgeHeader(props: {
  doc: FieldDoc;
  varietal: Varietal;
  season: number;
  cls: AgeCls;
  vines: number;
  acres: number;
  onCommit?: (op: Op) => unknown;
}) {
  const [open, setOpen] = useState(false);
  const [askYear1, setAskYear1] = useState(false);
  const [pick, setPick] = useState<AgeCls>(props.cls);
  const [year, setYear] = useState(props.varietal.yearPlanted == null ? "" : String(props.varietal.yearPlanted));
  const [yearErr, setYearErr] = useState("");
  const baby = isBaby(props.cls);
  const acres = formatFixed(props.acres, props.acres >= 10 ? 1 : 2);
  function openAge() {
    setPick(props.cls);
    setYear(props.varietal.yearPlanted == null ? "" : String(props.varietal.yearPlanted));
    setYearErr("");
    setOpen(true);
  }
  function onYear(raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 4);
    setYear(digits);
    setYearErr("");
    if (digits.length === 0) {
      setPick(ageFromPlantedYear(null, props.season));
      return;
    }
    if (digits.length < 4) return;
    const planted = Number(digits);
    if (!yearPlantedInRange(planted, props.season)) {
      setYearErr(`Year planted is a year from 1900 to ${props.season}, or blank.`);
      return;
    }
    setPick(ageFromPlantedYear(planted, props.season));
  }
  function save() {
    const trimmed = year.trim();
    let yearPlanted: number | null;
    if (!trimmed) yearPlanted = null;
    else {
      const planted = Number(trimmed);
      if (!Number.isInteger(planted) || trimmed.length !== 4 || !yearPlantedInRange(planted, props.season)) {
        setYearErr(`Year planted is a year from 1900 to ${props.season}, or blank.`);
        return;
      }
      yearPlanted = planted;
    }
    props.onCommit?.(patch(props.doc, withAge({ ...props.varietal, yearPlanted }, pick, props.season)));
    setOpen(false);
  }
  return (
    <>
      <div className={baby ? "bb-head" : "bb-head is-mature"}>
        <span>
          {baby ? <b className="bb-tag">BABY</b> : null}
          <b>{baby ? `${props.varietal.name} · ${props.vines} vines` : `${props.varietal.name} · ${props.vines} vines · ${acres} ac`}</b>
        </span>
        <button type="button" className="bb-pill" onClick={openAge}>{ageLabel(props.cls)} ▾</button>
      </div>
      {open ? (
        <div className="scrim is-open" onClick={() => setOpen(false)} role="presentation">
          <div className="dialog bb-card" role="dialog" aria-label={`${props.varietal.name} age`} onClick={(event) => event.stopPropagation()}>
            <h2>{props.varietal.name} age</h2>
            <p>Sets this block’s plan from this season on</p>
            <label className="bb-year">
              <span>Year planted</span>
              <input aria-label="Year planted" inputMode="numeric" autoComplete="off" placeholder="Year" value={year} onChange={(event) => onYear(event.target.value)} />
            </label>
            {yearErr ? <p className="bb-year-err">{yearErr}</p> : null}
            <button type="button" className="fx-link" onClick={() => {
              const trimmed = year.trim();
              const planted = trimmed ? Number(trimmed) : null;
              setPick(ageFromPlantedYear(planted != null && Number.isInteger(planted) ? planted : null, props.season));
              setYearErr("");
            }}>Use year planted</button>
            <div className="bb-segs" role="group" aria-label="Block age">
              {(["baby1", "baby2", "mature"] as const).map((cls) => (
                <button key={cls} type="button" aria-pressed={pick === cls} className={pick === cls ? "is-on" : ""} onClick={() => {
                  if (cls === "baby1" && props.cls !== "baby1") {
                    setAskYear1(true);
                    return;
                  }
                  setPick(cls);
                }}>
                  {ageLabel(cls)}
                </button>
              ))}
            </div>
            {askYear1 ? (
              <div className="scrim is-open" onClick={() => setAskYear1(false)} role="presentation">
                <div className="dialog" role="alertdialog" aria-label="Change to Year 1" onClick={(e) => e.stopPropagation()}>
                  <h2>Change {props.varietal.name} to Year 1?</h2>
                  <div className="sp-foot">
                    <button type="button" className="sp-link" onClick={() => setAskYear1(false)}>Cancel</button>
                    <button type="button" className="sp-primary" onClick={() => { setPick("baby1"); setAskYear1(false); }}>Change</button>
                  </div>
                </div>
              </div>
            ) : null}
            <button type="button" className="bb-done" onClick={save}>Done</button>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function BabyRows(props: {
  doc: FieldDoc;
  varietal: Varietal;
  cls: "baby1" | "baby2";
  season: number;
  stage: BabyStage;
  vines: number;
  lowN: boolean;
}) {
  const oz = babyOz(props.varietal, props.season, props.cls);
  const sentLb = appliedRead(props.doc, "soil", props.varietal.id, "N", props.season).amount;
  const sentOz = ozFromLb(sentLb, props.vines);
  const leftOz = Math.max(0, oz - sentOz);
  const overOz = Math.max(0, sentOz - oz);
  const planText = ozVineText(oz);
  const sentText = ozVineText(sentOz);
  const leftFace = ozVineText(leftOz);
  const met = oz > 1e-9 && leftFace === "0" && !formattedExceeds(sentText, planText);
  const overLook = !met && oz > 1e-9 && formattedExceeds(sentText, planText);
  const fill = met || overLook ? 1 : oz > 0 ? Math.min(1, sentOz / oz) : 0;
  const lb = babyLb(oz, props.vines);
  const memo = babyMemo("n", props.stage);
  const tick = Math.max(0, BABY_STAGES.indexOf(props.stage));
  return (
    <>
      <div className="sp-label bb-label">
        <span>Season · N oz/vine</span>
        <span>Plan</span>
        <span>Sent</span>
        <span>Left</span>
        <span />
      </div>
      <div className="sp-row bb-row">
        <span className="sp-name">
          <ElementMark nutrient="N" />
          <span>
            <span className="sp-title"><b>Nitrogen</b>{props.lowN ? <em className="sp-low">Low</em> : null}</span>
            {met ? <small className="is-met">Met</small> : memo ? <small>Baby · <em className="bb-good">Good time</em></small> : null}
            <small className="bb-math">{planText} oz × {props.vines} vines = {oneDecimal(lb)} lb N</small>
          </span>
        </span>
        <span className="sp-num is-plan">{planText}</span>
        <span className="sp-num">{sentText}</span>
        <span className="sp-left">{met ? (
          <span className="met-stack">
            <MetRead amount={`${sentText} oz/vine`} place={`on ${props.vines} vines`} color="#3E9A62" />
          </span>
        ) : overLook ? (
          <small className="sp-over">+{ozVineText(overOz)} over</small>
        ) : <span className="sp-num is-left">{leftFace}</span>}</span>
        <span />
        <BabyStrip fill={fill} tick={tick} over={overLook} />
      </div>
      <SkipRow mark="P" name="Phosphorus" text={babyMemo("pk", props.stage)} />
      <SkipRow mark="K" name="Potassium" text={babyMemo("pk", props.stage)} />
      <SkipRow mark="…" name="Others" text={babyMemo("other", props.stage)} />
    </>
  );
}

function SkipRow(props: { mark: string; name: string; text: string }) {
  return (
    <div className="sp-row bb-row">
      <span className="sp-name">
        <i className="el-mark">{props.mark}</i>
        <span>
          <span className="sp-title"><b>{props.name}</b></span>
          <small className="is-skip">{props.text}</small>
        </span>
      </span>
      <span className="sp-num is-unset">—</span>
      <span className="sp-num is-unset">—</span>
      <span className="sp-num is-unset">—</span>
      <span />
    </div>
  );
}

function BabyStrip(props: { fill: number; tick: number; over: boolean }) {
  const tick = `${((props.tick + 0.5) / 4) * 100}%`;
  return (
    <span className="bb-strip" aria-hidden="true">
      <i className="bb-fill" style={{ width: `${props.fill * 100}%` }} />
      {props.over ? <i className="bb-glow" /> : null}
      <i className="bb-tick" style={{ left: tick }} />
      <i className="bb-bubble" style={{ left: `clamp(0px, calc(${props.fill * 100}% - 7px), calc(100% - 14px))` }} />
    </span>
  );
}

export function QuietLines(props: { doc: FieldDoc; varietal: Varietal | null; season: number; stage: string }) {
  const lines: string[] = [];
  const add = (varietal: Varietal) => {
    if (effectiveAge(varietal, props.season) === "baby2" && props.stage === "Post") lines.push("Year 2 done · producing plan from Dormant");
    const turned = varietal.turnedLive;
    if (turned && turned.season === props.season) lines.push(`${turned.n} replants turned Live`);
  };
  if (props.varietal) add(props.varietal);
  else {
    for (const varietal of props.doc.varietals) {
      if (varietal.deletedAt) continue;
      const turned = varietal.turnedLive;
      if (turned && turned.season === props.season) lines.push(`${turned.n} replants turned Live`);
    }
  }
  if (!lines.length) return null;
  return <>{lines.map((line) => <p key={line} className="bb-quiet">{line}</p>)}</>;
}

export function GrowLine(props: {
  varietal: Varietal;
  cls: "baby1" | "baby2";
  season: number;
  stage: BabyStage;
  vines: number;
  onAnswer: () => void;
  onCommit?: (op: Op) => unknown;
  doc: FieldDoc;
}) {
  const reached = props.stage === "Grow" || props.stage === "Post";
  const check = growthOf(props.varietal, props.season);
  if (!reached) return null;
  const answered = growAnswerLine(check, babyOz(props.varietal, props.season, props.cls));
  if (answered) {
    return (
      <button type="button" className="sp-next" onClick={props.onAnswer}>
        <span>{answered}</span>
      </button>
    );
  }
  return (
    <button type="button" className="sp-next" onClick={props.onAnswer}>
      <span><em>Grow check</em> · growth not answered</span>
      <b>Answer</b>
    </button>
  );
}

const EMPTY: GrowthCheck = { clustersDropped: false, green: null, internodes: null, wire: null };

export function GrowCheck(props: {
  doc: FieldDoc;
  varietal: Varietal;
  cls: "baby1" | "baby2";
  season: number;
  vines: number;
  onClose: () => void;
  onCommit?: (op: Op) => unknown;
}) {
  const saved = growthOf(props.varietal, props.season) ?? EMPTY;
  const [check, setCheck] = useState<GrowthCheck>(saved);
  const base = BABY_N_OZ[props.cls];
  const top = BABY_N_TOP[props.cls];
  const open = growthOpen(check);
  const no = !open && growthNo(check);
  function save(choice?: "keep" | "raise") {
    const next: GrowthCheck = {
      clustersDropped: check.clustersDropped,
      green: check.green,
      internodes: check.internodes,
      wire: check.wire,
      ...(choice ? { choice } : {}),
    };
    let grown = withGrowth(props.varietal, props.season, next);
    if (choice === "keep") grown = withOz(grown, props.season, base);
    if (choice === "raise") grown = withOz(grown, props.season, top);
    props.onCommit?.(patch(props.doc, grown));
    props.onClose();
  }
  return (
    <div className="scrim is-open" onClick={props.onClose} role="presentation">
      <div className="dialog bb-card" role="dialog" aria-label="Grow check" onClick={(event) => event.stopPropagation()}>
        <h2>Grow check</h2>
        <p>{props.varietal.name} · baby · year {babyYear(props.cls)}</p>
        <label className="bb-check">
          <span><b>Drop the clusters</b><small>Pinch them off while they’re small</small></span>
          <input type="checkbox" checked={check.clustersDropped} onChange={(event) => setCheck({ ...check, clustersDropped: event.target.checked })} />
        </label>
        <p className="bb-kicker">Growth</p>
        <Yn label="Leaves evenly green?" value={check.green} onChange={(green) => setCheck({ ...check, green })} />
        <Yn label="Internodes 4–6 in?" value={check.internodes} onChange={(internodes) => setCheck({ ...check, internodes })} />
        <Yn label="On track to reach the wire?" value={check.wire} onChange={(wire) => setCheck({ ...check, wire })} />
        {no ? (
          <div className="bb-offer">
            <b>More N · {oneDecimal(base)} to {oneDecimal(top)} oz per vine</b>
            <p>+{oneDecimal(top - base)} oz × {props.vines} vines = {oneDecimal(babyLb(top - base, props.vines))} lb N</p>
            <p>Soil dry? Water first. Dry vines look the same.</p>
            <div className="bb-offer-row">
              <button type="button" aria-pressed={check.choice === "keep"} onClick={() => save("keep")}>Keep {oneDecimal(base)} oz</button>
              <button type="button" className="is-gold" aria-pressed={check.choice === "raise"} onClick={() => save("raise")}>Raise to {oneDecimal(top)} oz</button>
            </div>
            <div className="bb-offer-row">
              <button type="button" onClick={props.onClose}>Later</button>
            </div>
          </div>
        ) : (
          <div className="bb-offer-row">
            <button type="button" onClick={props.onClose}>Later</button>
            <button type="button" className="is-gold" disabled={open} onClick={() => save()}>Save</button>
          </div>
        )}
      </div>
    </div>
  );
}

function Yn(props: { label: string; value: "y" | "n" | null; onChange: (value: "y" | "n") => void }) {
  return (
    <div className="bb-yn">
      <span>{props.label}</span>
      <button type="button" aria-pressed={props.value === "y"} className={props.value === "y" ? "is-yes" : ""} onClick={() => props.onChange("y")}>Yes</button>
      <button type="button" aria-pressed={props.value === "n"} className={props.value === "n" ? "is-no" : ""} onClick={() => props.onChange("n")}>No</button>
    </div>
  );
}

export function AgeSegments(props: {
  value: AgeCls;
  disabled?: boolean;
  onChange: (cls: AgeCls) => void;
}) {
  return (
    <div className="bb-segs" role="group" aria-label="Block age">
      {(["baby1", "baby2", "mature"] as const).map((cls) => (
        <button key={cls} type="button" disabled={props.disabled} aria-pressed={props.value === cls} className={props.value === cls ? "is-on" : ""} onClick={() => props.onChange(cls)}>
          {ageLabel(cls)}
        </button>
      ))}
    </div>
  );
}
