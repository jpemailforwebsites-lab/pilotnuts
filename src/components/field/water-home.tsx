import { useMemo, useState } from "react";
import { fieldStage, stageLabel } from "@/lib/field/phenology";
import type { BookSettings, FieldDoc, Op } from "@/lib/field/types";
import { formatClock, formatDay, timeInZone } from "@/lib/field/units";
import { activeValves, activeVarietals } from "@/lib/field/doc";
import { SQ_FT_PER_ACRE } from "@/lib/field/math";
import { comingRuns, dripRateText, valveAreaFt2, vinesOnValve, vinesOnValveAndVarietal, waterNeedLine, weekGalText, weekRainLine } from "@/lib/field/water";
import { fieldWeek } from "@/lib/field/water-kc";
import { toWaterDays, type ResolvedDay } from "@/lib/field/weather";
import { dripLines, gallonsText, waterUse } from "@/lib/field/water-landing";
import {
  G_PER_PPM_ACRE_INCH,
  irrigationCredit,
  irrigationValveParts,
  seasonBoron,
  WATER_N_FORMULA,
  WATER_N_NO3,
  WATER_N_VOLUME,
} from "@/lib/field/water-credit";
import { formatPlanLb } from "@/lib/field/season-plan";
import { formatGramAmount } from "@/lib/field/caps";
import { waterSuitability } from "@/lib/field/water-suitability";
import { labelShareAcres, seasonOf } from "@/lib/field/budget";
import { WaterSheet } from "./water-panel";
import { WaterTests } from "./water-tests";
import "../../water-landing.css";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function weekday(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay()] ?? "";
}

function clock(time: string): string {
  if (time.startsWith("12:00")) return "noon";
  if (time.startsWith("00:00")) return "midnight";
  return formatClock(time).replace(" AM", "am").replace(" PM", "pm");
}

function hourText(minutes: number): string {
  const rounded = Math.round((minutes / 60) * 10) / 10;
  return `${rounded.toFixed(1)} h`;
}

function Drop(props: { color: string }) {
  return (
    <svg className="wl-drop" viewBox="0 0 16 16" aria-hidden="true">
      <path fill={props.color} d="M8 1.4c2.4 2.8 4.4 5.2 4.4 7.6A4.4 4.4 0 1 1 3.6 9C3.6 6.6 5.6 4.2 8 1.4z" />
    </svg>
  );
}

function Spark(props: { months: number[] }) {
  const used = props.months.map((n, i) => ({ n, i })).filter((row) => row.n > 0);
  const max = Math.max(1, ...used.map((row) => row.n));
  const pts = (used.length >= 2 ? used : [{ n: max * 0.45, i: 0 }, { n: max, i: 1 }]).map((row, index, all) => {
    const x = 4 + (index / Math.max(1, all.length - 1)) * 64;
    const y = 24 - (row.n / max) * 16;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  return (
    <svg className="wl-spark" viewBox="0 0 72 28" aria-hidden="true">
      <polyline points={pts} />
    </svg>
  );
}

export function WaterHome(props: {
  doc: FieldDoc;
  settings: BookSettings;
  today: string;
  season: number;
  days: ResolvedDay[];
  editor: boolean;
  signedIn?: boolean;
  onCommit?: (op: Op) => unknown;
  onOpenValve: (id: string) => void;
  onOpenVarietal?: (id: string) => void;
  onShowNutrients?: () => void;
}) {
  const nowTime = timeInZone(props.settings.timezone || "UTC");
  const week = useMemo(
    () => fieldWeek(props.doc, props.days, props.today, nowTime),
    [props.doc, props.days, props.today, nowTime],
  );
  const valves = activeValves(props.doc);
  const varietals = activeVarietals(props.doc);
  const [valveId, setValveId] = useState<string | null>(null);
  const [varietalId, setVarietalId] = useState<string | null>(null);
  const [open, setOpen] = useState<"varietals" | "schedule" | "usage" | "test" | "credits" | null>("schedule");
  const [basis, setBasis] = useState(false);
  const [record, setRecord] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [sources, setSources] = useState(false);
  const stage = stageLabel(fieldStage(props.doc, props.season) ?? "Dormant");
  const valve = valves.find((item) => item.id === valveId) ?? null;
  const onValve = (id: string | null) => {
    setValveId(id);
    setVarietalId(null);
    setOpen(id ? "varietals" : "schedule");
  };
  const choices = varietals.filter((item) => {
    if (!valve) return valves.some((row) => vinesOnValveAndVarietal(props.doc, row.id, item.id) > 0) || valves.length === 0;
    return vinesOnValveAndVarietal(props.doc, valve.id, item.id) > 0;
  });
  const picked = choices.find((item) => item.id === varietalId) ?? null;
  const shownValves = valves.filter((item) => !valve || item.id === valve.id).filter((item) => !picked || vinesOnValveAndVarietal(props.doc, item.id, picked.id) > 0);
  const scopeId = picked?.id ?? "field";
  const creditAcres = valve
    ? (picked ? (vinesOnValveAndVarietal(props.doc, valve.id, picked.id) * props.doc.vineFt * props.doc.rowFt) / SQ_FT_PER_ACRE : valveAreaFt2(props.doc, valve.id) / SQ_FT_PER_ACRE)
    : labelShareAcres(props.doc, scopeId);
  const use = useMemo(
    () => waterUse(props.doc, props.season, picked?.id ?? null, valve?.id ?? null),
    [props.doc, props.season, picked?.id, valve?.id],
  );
  const credit = irrigationCredit(props.doc, scopeId, props.season, creditAcres, valve?.id ?? "");
  const parts = irrigationValveParts(props.doc, scopeId, props.season).filter((part) => shownValves.some((item) => item.id === part.id));
  const boron = seasonBoron(props.doc, scopeId, creditAcres, props.season, valve?.id ?? "");
  const tests = (props.doc.waterTests ?? []).filter((item) => item.date && seasonOf(item.date, props.doc.lat) === props.season);
  const latest = [...tests].sort((a, b) => (a.date < b.date ? 1 : -1))[0] ?? null;
  const suit = latest ? waterSuitability(latest) : null;
  const send = (op: Op) => {
    const result = props.onCommit?.(op) as { ok?: boolean; reason?: string } | void;
    if (result && result.ok === false) return { ok: false, reason: result.reason };
    return { ok: true };
  };

  if (valves.length === 0) {
    return (
      <div className="wl">
        <article className="wl-card wl-setup">
          <div className="wl-setup-row">
            <span className="wl-mark"><Drop color="#7eb6d8" /></span>
            <span>
              <b>Set up water</b>
              <small>Valves, a schedule from your weather, and usage.</small>
            </span>
            <button type="button" className="wl-gold" onClick={() => setRecord(true)}>Set up</button>
          </div>
          <button type="button" className="wl-test-link" onClick={() => setTestOpen(true)}>+ Water test <em>works without valves</em></button>
        </article>
        <p className="wl-tip">Draw a valve on the map and group it</p>
        {record ? (
          <WaterSheet doc={props.doc} editor={props.editor} signedIn={props.signedIn} settings={props.settings} focusValveId={null} days={toWaterDays(props.days)} weatherNote="" planSeason={props.season} onClose={() => setRecord(false)} onOp={send} />
        ) : null}
        {testOpen ? <WaterTests doc={props.doc} season={props.season} today={props.today} writable={props.editor} onClose={() => setTestOpen(false)} onCommit={props.onCommit} /> : null}
      </div>
    );
  }

  const need = scopedNeed(week, valve?.id ?? null, picked?.id ?? null);
  const needLine = waterNeedLine(week, valve?.id ?? null, picked?.id ?? null, fieldStage(props.doc, props.season) ?? "Dormant");
  const vines = shownValves.reduce((sum, item) => sum + (picked ? vinesOnValveAndVarietal(props.doc, item.id, picked.id) : vinesOnValve(props.doc, item.id).planted), 0);
  const flow = valve ? valveFlowGal(props.doc, valve.id, props.today, picked?.id ?? null) : 0;
  const who = picked?.name ?? valve?.name ?? "Whole field";
  const next = soonest(props.doc, shownValves.map((item) => item.id), props.today, nowTime);
  const scheduleSub = valve
    ? `${comingRuns(props.doc.schedules, valve.id, props.today, nowTime, 2).map((run) => `${weekday(run.date)} ${clock(run.time)}`).join(" · ") || "No run set"} · weather and drippers`
    : `${shownValves.length} valves${next ? ` · next ${weekday(next.date)} ${clock(next.time)} ${valves.find((item) => item.id === next.valveId)?.name ?? ""}` : ""}`;
  const split = valve ? dripLines(props.doc, valve, props.today, needMap(week, valve.id), next && next.valveId === valve.id ? next.minutes / 60 : null) : null;
  const missingRate = !!split && split.lines.some((line) => line.missing) && !(split.galHr > 0);
  const meta = valve
    ? `${vines.toLocaleString("en-US")} vines · ${missingRate ? "Set emitters" : `${Math.round(flow).toLocaleString("en-US")} gal/hr`}`
    : `${shownValves.length} valves · ${vines.toLocaleString("en-US")} vines`;
  const toggle = (key: typeof open) => setOpen(open === key ? null : key);

  return (
    <div className="wl">
      <div className="wl-valves" role="tablist" aria-label="Valves">
        <button type="button" role="tab" aria-selected={!valve} className={!valve ? "wl-chip is-all is-on" : "wl-chip is-all"} onClick={() => onValve(null)}>All</button>
        {valves.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={item.id === valve?.id}
            className={item.id === valve?.id ? "wl-chip is-on" : "wl-chip"}
            style={{ ["--wl" as string]: item.color, borderColor: item.color, background: item.id === valve?.id ? `${item.color}22` : "transparent" }}
            onClick={() => onValve(item.id)}
          >
            <Drop color={item.color} />
            {item.name}
          </button>
        ))}
      </div>
      <div className="wl-filter">
        <label className="wl-select">
          {picked ? <i style={{ background: picked.color }} /> : null}
          <select aria-label="Varietal" value={picked?.id ?? ""} onChange={(event) => setVarietalId(event.target.value || null)}>
            <option value="">{valve ? `All varietals on ${valve.name}` : "All varietals"}</option>
            {choices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <span>{meta}</span>
      </div>

      <article className="wl-card">
        <header><span>This week · {who}</span><span>Mon–Sun</span></header>
        <button type="button" className="wl-need" onClick={() => setBasis(true)}>
          {need == null ? <b className="is-state">{needLine}</b> : <><b>{needLine}</b> <span>gal/vine needed</span></>}
        </button>
        <p>{weekRainLine(stage, week.rainIn, week.rainCounts, week.area)}</p>
      </article>

      {split && split.lines.length ? (
        <article className="wl-card">
          <button type="button" className="wl-card-head" aria-expanded={open === "varietals"} onClick={() => toggle("varietals")}>
            <span className="wl-mark"><Drop color="#c4a574" /></span>
            <span><b>Varietals</b><small>{split.lines.length} on this valve · {split.galHr > 0 ? `${Math.round(split.galHr).toLocaleString("en-US")} gal/hr` : "Set emitters"}</small></span>
            <em>{open === "varietals" ? "⌄" : "›"}</em>
          </button>
          {open === "varietals" ? (
            <div className="wl-body">
              <div className="wl-bar" aria-hidden="true">
                {split.lines.map((line) => <i key={line.id} style={{ width: `${line.share * 100}%`, background: line.color }} />)}
              </div>
              <p className="wl-bar-key">
                {split.lines.map((line) => <span key={line.id}>{line.missing ? `${line.name} Set emitters` : `${line.name} ${Math.round(line.galHr).toLocaleString("en-US")} gal/hr · ${Math.round(line.share * 100)}%`}</span>)}
              </p>
              {split.lines.filter((line) => !picked || line.id === picked.id).map((line) => (
                line.missing ? (
                  <button key={line.id} type="button" className="wl-var" onClick={() => props.onOpenVarietal?.(line.id)}>
                    <span><i style={{ background: line.color }} /><b>{line.name}</b><small>{line.vines.toLocaleString("en-US")} vines</small></span>
                    <span><b className="wl-set">Set emitters</b></span>
                  </button>
                ) : (
                  <div key={line.id} className="wl-var">
                    <span><i style={{ background: line.color }} /><b>{line.name}</b><small>{line.vines.toLocaleString("en-US")} vines · {dripRateText(line.emitters, line.gph).replace(" gal/hr", " gph")}</small></span>
                    <span><b>{line.needGal == null ? "—" : `${weekGalText(line.needGal)} gal/vine`}</b>{line.needHoursText ? <small>needs {line.needHoursText}</small> : null}</span>
                  </div>
                )
              ))}
              {next && next.valveId === valve?.id && split.lines.some((line) => !line.missing) ? (
                <p className="wl-note">One {hourText(next.minutes).replace(" h", "")} h run gives {split.lines.filter((line) => !line.missing).map((line) => `${line.name} ${line.runGal == null ? "—" : weekGalText(line.runGal)}`).join(" · ")} gal/vine</p>
              ) : null}
              <p className="wl-foot">Split by vines × each varietal’s drippers <button type="button" onClick={() => valve && props.onOpenValve(valve.id)}>›</button></p>
            </div>
          ) : null}
        </article>
      ) : null}

      <article className="wl-card">
        <button type="button" className="wl-card-head" aria-expanded={open === "schedule"} onClick={() => toggle("schedule")}>
          <span className="wl-mark"><Drop color="#e0b84c" /></span>
          <span>
            <b>Schedule</b>
            <small>{scheduleSub}</small>
          </span>
          <span className="wl-dots">{valve ? null : shownValves.map((item) => <i key={item.id} style={{ background: item.color }} />)}</span>
          {valve && next && next.valveId === valve.id ? <b className="wl-hours">{hourText(next.minutes)}</b> : null}
          <em>{open === "schedule" ? "⌄" : "›"}</em>
        </button>
        {open === "schedule" && !valve ? (
          <div className="wl-body">
            {shownValves.map((item) => {
              const run = comingRuns(props.doc.schedules, item.id, props.today, nowTime, 1)[0];
              const names = itemGroups(week, item.id, picked?.id ?? null);
              return (
                <button key={item.id} type="button" className="wl-run" onClick={() => props.onOpenValve(item.id)}>
                  <span className="wl-pill" style={{ borderColor: item.color, color: item.color }}><Drop color={item.color} />{item.name}</span>
                  <span><b>{run ? `${weekday(run.date)} ${clock(run.time)}` : "No run set"}</b><small>{names}</small></span>
                  <em>{run ? hourText(run.minutes) : ""}</em>
                </button>
              );
            })}
          </div>
        ) : null}
      </article>

      <article className="wl-card">
        <button type="button" className="wl-card-head" aria-expanded={open === "usage"} onClick={() => toggle("usage")}>
          <span className="wl-mark"><Drop color="#7eb6e8" /></span>
          <span><b>Usage</b><small>{usageLine(use, valve != null && !picked, split)}</small></span>
          <Spark months={use.months} />
          <em>{open === "usage" ? "⌄" : "›"}</em>
        </button>
        {open === "usage" ? (
          <div className="wl-body">
            <div className="wl-years">
              <span>Season</span><span>This year<b>{trimNum(use.inches)} in</b><small>{gallonsText(use.gallons)}</small></span>
              <span>Last year<b>{use.lastGallons > 0 ? `${trimNum(use.lastInches)} in` : "—"}</b><small>{use.lastGallons > 0 ? gallonsText(use.lastGallons) : "—"}</small></span>
            </div>
            {use.valves.map((row) => (
              <div key={row.id} className="wl-use">
                <span className="wl-pill" style={{ borderColor: row.color, color: row.color }}><Drop color={row.color} />{row.name}</span>
                <small>{row.whole ? "whole valve" : `${picked?.name ?? "Share"} ${Math.round(row.share * 100)}%`}</small>
                <b>{gallonsText(row.gallons)}</b>
                <em>{trimNum(row.inches)} in</em>
              </div>
            ))}
          </div>
        ) : null}
      </article>

      <article className="wl-card">
        <button type="button" className="wl-card-head" aria-expanded={open === "test"} onClick={() => toggle("test")}>
          <span className="wl-mark"><Drop color="#d7a15a" /></span>
          <span>
            <b>Water test</b>
            <small>{latest && suit ? `${suit.summary} · ${formatDay(latest.date)}` : "No water test this season"}</small>
          </span>
          {suit ? <span className="wl-chips">{suit.chips.map((chip) => <i key={chip}>{chip}</i>)}</span> : null}
          <em>{open === "test" ? "⌄" : "›"}</em>
        </button>
        {open === "test" ? (
          <div className="wl-body">
            <div className="wl-test-head">
              <span>{latest ? `${latest.method === "meter" ? "Pen" : "Lab"} · ${latest.sourceName} · ${formatDay(latest.date)}${/,/.test(formatDay(latest.date)) ? "" : `, ${latest.date.slice(0, 4)}`}` : "No test yet"}</span>
              {props.editor ? <button type="button" onClick={() => setTestOpen(true)}>+ Water test</button> : null}
            </div>
            {suit?.rows.map((row) => (
              <div key={row.id} className="wl-watch">
                <i>{row.mark}</i>
                <span><b>{row.title}</b>{row.detail ? <small>{row.detail}</small> : null}{row.tip ? <small className="is-tip">{row.tip}</small> : null}</span>
                <em>{row.value}<small>{row.word}</small></em>
              </div>
            ))}
            {suit?.clearLine ? <p className="wl-clear">✓ {suit.clearLine}</p> : null}
            {latest ? <button type="button" className="wl-source" onClick={() => setSources(true)}>UC · Wine Australia · AWRI sources ›</button> : null}
          </div>
        ) : null}
      </article>

      <article className="wl-card">
        <button type="button" className="wl-card-head" aria-expanded={open === "credits"} onClick={() => toggle("credits")}>
          <span className="wl-mark"><Drop color="#7eb6d8" /></span>
          <span>
            <b>Credits</b>
            <small>{creditNote(valve?.name ?? null, picked?.name ?? null, split?.lines.map((line) => line.name) ?? [])}</small>
          </span>
          <span className="wl-chips">{credit.status === "credit" ? <i className="is-n">N</i> : null}{boron.line || boron.after ? <i className="is-b">B</i> : null}</span>
          <em>{open === "credits" ? "⌄" : "›"}</em>
        </button>
        {open === "credits" ? (
          <div className="wl-body">
            {credit.status === "credit" && credit.lbPerAc != null ? (
              <div className="wl-credit">
                <i className="is-n">N</i>
                <span>
                  <b>Water gave {formatPlanLb(credit.lbPerAc)} lb N/ac</b>
                  <small>{latest ? `${formatPlanLb(latest.nitrateUnits === "NO3" ? latest.nitratePpm * 0.226 : latest.nitratePpm)} ppm NO3-N` : ""}{parts.length ? ` · ${parts.map((part) => `${part.name} ${lbText(part.lb)} lb`).join(" · ")}` : ""}</small>
                </span>
                <button type="button" className="wl-pill-btn" onClick={props.onShowNutrients}>in Plan</button>
              </div>
            ) : <p className="wl-note">{credit.status === "needs-test" ? "Add a water test to count nitrogen." : "Log a run to count the nitrogen."}</p>}
            {boron.line ? (
              <div className="wl-credit">
                <i className="is-b">B</i>
                <span>
                  <b>Water gave {formatGramAmount(boron.line.gPerAc)} g B/ac</b>
                  <small>{trimNum(boron.line.ppm)} ppm · counts toward the boron limit</small>
                </span>
                <span className="wl-pill-btn">in cap</span>
              </div>
            ) : boron.after ? (
              <div className="wl-credit">
                <i className="is-b">B</i>
                <span>
                  <b>From runs after {formatDay(boron.after)}</b>
                  <small>counts toward the boron limit</small>
                </span>
              </div>
            ) : null}
            <button type="button" className="wl-source" onClick={() => setSources(true)}>UC · WSU sources ›</button>
          </div>
        ) : null}
      </article>

      {basis || sources ? (
        <div className="scrim is-open" onClick={() => { setBasis(false); setSources(false); }} role="presentation">
          <div className="dialog wh-basis" role="dialog" aria-label="Water sources" onClick={(event) => event.stopPropagation()}>
            <p>{WATER_N_FORMULA}</p>
            <p>{WATER_N_NO3}</p>
            <p>{WATER_N_VOLUME}</p>
            <p>{`g B/ac = ppm B × acre-inches × ${G_PER_PPM_ACRE_INCH.toFixed(2)} ÷ acres`}</p>
            <div className="dialog-foot">
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => { setBasis(false); setSources(false); }}>Back</button>
            </div>
          </div>
        </div>
      ) : null}
      {testOpen ? <WaterTests doc={props.doc} season={props.season} today={props.today} writable={props.editor} onClose={() => setTestOpen(false)} onCommit={props.onCommit} /> : null}
    </div>
  );
}

function scopedNeed(week: ReturnType<typeof fieldWeek>, valveId: string | null, varietalId: string | null): number | null {
  const valves = week.valves.filter((item) => !valveId || item.id === valveId);
  if (!varietalId) return valveId ? valves[0]?.gal ?? null : week.gal;
  let vines = 0;
  let sum = 0;
  for (const item of valves) {
    const group = item.groups.find((row) => row.id === varietalId);
    if (!group || group.gal == null || !(group.vines > 0)) continue;
    sum += group.gal * group.vines;
    vines += group.vines;
  }
  return vines > 0 ? sum / vines : null;
}

function needMap(week: ReturnType<typeof fieldWeek>, valveId: string): Map<string, number | null> {
  const map = new Map<string, number | null>();
  const valve = week.valves.find((item) => item.id === valveId);
  for (const group of valve?.groups ?? []) map.set(group.id, group.gal);
  return map;
}

function itemGroups(week: ReturnType<typeof fieldWeek>, valveId: string, varietalId: string | null): string {
  const names = (week.valves.find((item) => item.id === valveId)?.groups ?? []).filter((group) => !varietalId || group.id === varietalId).map((group) => group.name);
  return names.join(" · ");
}

function soonest(doc: FieldDoc, ids: string[], today: string, nowTime: string): { valveId: string; date: string; time: string; minutes: number } | null {
  let best: { valveId: string; date: string; time: string; minutes: number } | null = null;
  for (const id of ids) {
    const run = comingRuns(doc.schedules, id, today, nowTime, 1)[0];
    if (!run) continue;
    if (!best || run.date < best.date || (run.date === best.date && run.time < best.time)) best = { valveId: id, ...run };
  }
  return best;
}

function valveFlowGal(doc: FieldDoc, valveId: string, date: string, varietalId: string | null): number {
  const valve = doc.valves.find((item) => item.id === valveId);
  if (!valve) return 0;
  const lines = dripLines(doc, valve, date, new Map(), null);
  if (!varietalId) return lines.galHr;
  return lines.lines.find((line) => line.id === varietalId)?.galHr ?? 0;
}

function usageLine(use: ReturnType<typeof waterUse>, valveOnly: boolean, split: ReturnType<typeof dripLines> | null): string {
  if (!(use.gallons > 0)) return valveOnly ? "No runs logged on this valve" : "No runs logged yet";
  if (valveOnly) {
    const shares = (split?.lines ?? []).map((line) => Math.round(line.share * 100));
    return shares.length > 1 ? `${gallonsText(use.gallons)} so far · split ${shares.join(" / ")}` : `${gallonsText(use.gallons)} so far`;
  }
  return `${trimNum(use.inches)} in so far · ${use.phrase}`;
}

function creditNote(valve: string | null, varietal: string | null, names: string[]): string {
  if (varietal) return `${varietal}’s share of the water`;
  if (valve) return names.length ? `From ${valve}’s gallons · ${names.join(" and ")}` : `From ${valve}’s gallons`;
  return "Water fed N and B this season";
}

function trimNum(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
  return String(rounded);
}

function lbText(n: number): string {
  return formatPlanLb(Math.round((n + Number.EPSILON) * 100) / 100);
}
