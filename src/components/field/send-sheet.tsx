import { useState } from "react";
import { type Nutrient } from "@/lib/field/budget";
import { sharesOf } from "@/lib/field/apply-split";
import { formatLedgerAmount } from "@/lib/field/nutrient-ledger";
import { formatShownNumber, scopedNutrient } from "@/lib/field/season-plan";
import { formatGramAmount } from "@/lib/field/caps";
import { STOCK_NUTRIENTS } from "@/lib/field/stock";
import {
  acreFigure,
  clearanceLine,
  intervalText,
  joinedEpa,
  logCredit,
  patchRecord,
  sendRows,
  timeRange,
  usedLines,
  wentToShares,
  stampedSendStage,
  blockStampedStage,
  recordClock,
  rowMatchesSend,
  type RecordPatch,
} from "@/lib/field/send-record";
import type { FertilizerEntry, FieldDoc, Op, Spray } from "@/lib/field/types";
import { formatDay } from "@/lib/field/units";
import { deleteSendOps, sendStockIds } from "@/lib/field/send-delete";
import { withNamedUndo } from "@/lib/field/quiet-toast";
import { userSendNote } from "@/lib/field/send-record";
import { forgetSendStock, restoreSendStock, sendStockMovements, type Movement } from "@/lib/stock/ledger";
import { ElementMark } from "./element-mark";
import { useBackLayer } from "./use-back";

type Draft = {
  time: string;
  endTime: string;
  wind: string;
  dir: string;
  temp: string;
  method: string;
  applicator: string;
  license: string;
  epa: string;
};

function productName(row: Spray | FertilizerEntry, route: "foliar" | "soil"): string {
  return row.bottleName || row.product || (route === "foliar" ? "Spray" : "Fertilizer");
}

function designation(route: "foliar" | "soil", row: Spray | FertilizerEntry): string {
  if (route === "foliar") return "Foliar";
  const method = "method" in row ? String(row.method ?? "") : "";
  if (/fertig/i.test(method)) return "Fertigation";
  if (/broadcast/i.test(method)) return "Broadcast";
  return "Soil";
}

function firstOf(rows: (Spray | FertilizerEntry)[], pick: (row: Spray | FertilizerEntry) => string | undefined): string {
  for (const row of rows) {
    const value = pick(row)?.trim();
    if (value) return value;
  }
  return "";
}

function firstNum(rows: (Spray | FertilizerEntry)[], pick: (row: Spray | FertilizerEntry) => number | null | undefined): number | null {
  for (const row of rows) {
    const value = pick(row);
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}

function draftFrom(rows: (Spray | FertilizerEntry)[]): Draft {
  const wind = firstNum(rows, (row) => row.windMph);
  const temp = firstNum(rows, (row) => row.tempF);
  return {
    time: firstOf(rows, (row) => ("time" in row ? row.time : "")),
    endTime: firstOf(rows, (row) => row.endTime),
    wind: wind == null ? "" : String(wind),
    dir: firstOf(rows, (row) => row.windDir),
    temp: temp == null ? "" : String(temp),
    method: firstOf(rows, (row) => row.method),
    applicator: firstOf(rows, (row) => row.applicator),
    license: firstOf(rows, (row) => row.applicatorLicense),
    epa: joinedEpa(rows),
  };
}

function failed(result: unknown): string | null {
  if (result && typeof result === "object" && "ok" in result && (result as { ok: boolean }).ok === false) {
    return (result as { reason?: string }).reason || "That record was not saved.";
  }
  return null;
}

function windText(wind: number | null, dir: string, temp: number | null): string {
  const speed = wind == null ? "" : `${acreFigure(wind)} mph`;
  const left = [speed, dir.trim()].filter(Boolean).join(" ");
  const right = temp == null ? "" : `${Math.round(temp)}°F`;
  if (!left && !right) return "—";
  return left && right ? `${left} · ${right}` : left || right;
}

export function SendSheet(props: {
  doc: FieldDoc;
  fields?: readonly FieldDoc[];
  route: "foliar" | "soil";
  eventKey: string;
  scopeId: string;
  today: string;
  editor: boolean;
  /** Past seasons and view-only accounts hide Delete. */
  canDelete?: boolean;
  onClose: () => void;
  onCommit?: (op: Op) => unknown;
  onDeleted?: (payload: {
    label: string;
    route: "foliar" | "soil";
    rows: { fieldId: string; row: Spray | FertilizerEntry }[];
    movements: Movement[];
  }) => void;
}) {
  const { doc, route } = props;
  const rows = sendRows(doc, route, props.eventKey);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(rows));
  const [picked, setPicked] = useState(props.scopeId || "field");
  const [message, setMessage] = useState("");
  const [ask, setAsk] = useState(false);
  useBackLayer("sheet", true, props.onClose);
  if (rows.length === 0) return null;
  const head = rows[0]!;
  const went = wentToShares(doc, rows);
  const splitRows = went.shares.filter((share) => share.acres > 0).map((share) => ({
    key: share.varietalId || "open",
    fieldId: doc.id,
    varietalId: share.varietalId,
    name: share.name,
    acres: share.acres,
  }));
  const shares = sharesOf(splitRows);
  const pct = shares.ok ? shares.shares.map((row) => `${Math.round(row.share * 100)}%`).join("/") : "";
  const creditScope = picked === "field" || went.shares.some((row) => row.varietalId === picked) ? picked : "field";
  const credit = logCredit(doc, route, rows, creditScope);
  const headerStage = stampedSendStage(rows);
  const reiHours = Math.max(0, ...rows.map((row) => row.reiHours ?? 0));
  const phiDays = Math.max(0, ...rows.map((row) => row.phiDays ?? 0));
  const fromStock = rows.some((row) => row.reiPhiFromStock === true);
  const fromStation = rows.some((row) => row.weatherFromStation === true);
  const gold = clearanceLine({
    date: head.date,
    time: firstOf(rows, (row) => ("time" in row ? row.time : "")),
    endTime: firstOf(rows, (row) => row.endTime),
    reiHours,
    phiDays,
  }, props.today);
  const interval = intervalText(reiHours, phiDays);
  const unit = route === "foliar" ? "g" : "lb";
  const names = [...new Set(rows.map((row) => productName(row, route)))];
  const typedNote = userSendNote(firstOf(rows, (row) => row.note));
  const recovered = rows.some((row) => /^Recovered\b/.test(row.note ?? ""));
  const clock = recordClock(firstOf(rows, (row) => ("time" in row ? row.time : "")));
  const chips = STOCK_NUTRIENTS.filter((key) => (credit[key] ?? 0) > 0);
  const who = firstOf(rows, (row) => row.applicator);
  const license = firstOf(rows, (row) => row.applicatorLicense);
  const person = who && license ? `${who} · lic. ${license}` : who || (license ? `lic. ${license}` : "—");
  const canEdit = props.editor && !!props.onCommit;
  const canDelete = (props.canDelete ?? props.editor) && !!props.onCommit;

  function liveFields(): FieldDoc[] {
    const list = (props.fields ?? []).map((field) => (field.id === doc.id ? doc : field));
    if (!list.some((field) => field.id === doc.id)) list.unshift(doc);
    return list.length ? list : [doc];
  }

  function remove() {
    const books = liveFields();
    const ids = sendStockIds(books, route, props.eventKey);
    const movements = sendStockMovements(ids);
    const kept: { fieldId: string; row: Spray | FertilizerEntry }[] = [];
    for (const field of books) {
      const source = route === "foliar" ? field.sprays : field.fertilizers;
      for (const row of source) {
        if (!rowMatchesSend(row, props.eventKey)) continue;
        kept.push({ fieldId: field.id, row: { ...row } });
      }
    }
    const ops = deleteSendOps(books, route, props.eventKey);
    for (const op of ops) {
      const reason = failed(props.onCommit?.(withNamedUndo(op)));
      if (reason) {
        setMessage(reason);
        return;
      }
    }
    forgetSendStock(ids);
    const label = `${names.join(" + ") || "Send"} deleted`;
    if (props.onDeleted) props.onDeleted({ label, route, rows: kept, movements });
    else props.onClose();
  }

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function save() {
    const windTextValue = draft.wind.trim();
    const tempText = draft.temp.trim();
    const wind = windTextValue === "" ? null : Number(windTextValue);
    const temp = tempText === "" ? null : Number(tempText);
    if (windTextValue && (wind == null || !Number.isFinite(wind) || wind < 0 || wind > 100)) {
      setMessage("Wind is miles per hour from 0 to 100, or blank.");
      return;
    }
    if (tempText && (temp == null || !Number.isFinite(temp) || temp < -40 || temp > 140)) {
      setMessage("Temperature is Fahrenheit from -40 to 140, or blank.");
      return;
    }
    if (draft.time && !/^\d{2}:\d{2}/.test(draft.time)) {
      setMessage("Pick a real time.");
      return;
    }
    if (draft.endTime && !/^\d{2}:\d{2}/.test(draft.endTime)) {
      setMessage("Pick a real end time.");
      return;
    }
    const patch: RecordPatch = {
      time: draft.time.slice(0, 5),
      endTime: draft.endTime.slice(0, 5),
      windMph: wind,
      windDir: draft.dir,
      tempF: temp,
      method: draft.method,
      applicator: draft.applicator,
      applicatorLicense: draft.license,
      epa: draft.epa,
    };
    for (const row of rows) {
      const next = patchRecord(row, patch);
      const result = route === "foliar"
        ? props.onCommit?.({ id: crypto.randomUUID(), fieldId: doc.id, type: "spray.upsert", spray: next as Spray, baseVersion: doc.version })
        : props.onCommit?.({ id: crypto.randomUUID(), fieldId: doc.id, type: "fert.upsert", entry: next as FertilizerEntry, baseVersion: doc.version });
      const reason = failed(result);
      if (reason) {
        setMessage(reason);
        return;
      }
    }
    setMessage("");
    setEditing(false);
  }

  const windNow = firstNum(rows, (row) => row.windMph);
  const tempNow = firstNum(rows, (row) => row.tempF);

  return (
    <div className="sd-scrim" role="presentation">
      <button type="button" className="sd-back" aria-label="Close" onClick={props.onClose} />
      <div className="sd-sheet" role="dialog" aria-modal="true" aria-label={names.join(" + ") || "Send"}>
        <div className="sd-grab" />
        <header className="sd-head">
          <p>{formatDay(head.date)}{clock ? ` · ${clock}` : ""} · {designation(route, head)}{headerStage ? ` · ${headerStage}` : ""}{recovered ? <em className="sd-recovered">Recovered</em> : null}</p>
          {canEdit ? (
            editing ? (
              <span className="sd-edit">
                <button type="button" onClick={() => { setEditing(false); setDraft(draftFrom(rows)); setMessage(""); }}>Cancel</button>
                <button type="button" onClick={save}>Save</button>
              </span>
            ) : (
              <button type="button" onClick={() => { setDraft(draftFrom(rows)); setEditing(true); }}>Edit</button>
            )
          ) : null}
        </header>
        <h2>{names.join(" + ") || "Send"}</h2>
        {typedNote ? <p className="sd-line"><b>Note</b><span>{typedNote}</span></p> : null}
        <section>
          <div className="sd-label"><span>Used</span><span>From Stock</span></div>
          {usedLines(rows, route).map((line) => (
            <p className="sd-line" key={line.name}><b>{line.name}</b><span>{line.qty}</span></p>
          ))}
        </section>
        <section>
          <div className="sd-label">
            <span>Went to</span>
            <span>{[went.label, pct, `${acreFigure(went.acres)} ac${went.estimated ? " · est. split" : ""}`].filter(Boolean).join(" · ")}</span>
          </div>
          {went.shares.length === 0 ? <p className="sd-line"><b>—</b><span>—</span></p> : (
            <>
              <div className="sd-bar" aria-hidden="true">
                {went.shares.map((share) => <i key={share.varietalId || "open"} style={{ flexGrow: Math.max(share.percent, 0.001), background: share.color }} />)}
              </div>
              <ul className="sd-shares">
                {went.shares.map((share) => {
                  const shareStage = blockStampedStage(rows, share.varietalId);
                  return (
                  <li key={share.varietalId || "open"}>
                    <i style={{ background: share.color }} />
                    <b>{share.name}</b>
                    <span>{acreFigure(share.acres)}{shareStage ? " ac" : ""} · {share.percent}%{shareStage ? ` · ${shareStage}` : ""}</span>
                  </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
        <section>
          <div className="sd-label">
            <span>This log’s credit</span>
            <span>{designation(route, head)} · in Plan once</span>
          </div>
          <div className="sd-credit">
            <div className="sd-chips">
              {chips.length === 0 ? <span className="sd-missing">—</span> : chips.map((key: Nutrient) => (
                <span className="sd-chip" key={key}>
                  <ElementMark nutrient={key} />
                  {route === "foliar"
                    ? `${formatShownNumber(credit[key] ?? 0)} g total · ${formatGramAmount(went.acres > 0 ? (credit[key] ?? 0) / went.acres : 0)} g/ac`
                    : `${formatLedgerAmount(credit[key])} ${unit}`}
                </span>
              ))}
            </div>
            <label className="sd-pick">
              <span className="sr-only">Per varietal</span>
              <select aria-label="Per varietal" value={creditScope} onChange={(event) => setPicked(event.target.value)}>
                <option value="field">Whole field</option>
                {went.shares.filter((share) => share.varietalId).map((share) => (
                  <option key={share.varietalId} value={share.varietalId}>{share.name}</option>
                ))}
              </select>
            </label>
          </div>
          {route === "foliar" ? (
            <ul className="sd-shares">
              {went.shares.filter((share) => share.varietalId).map((share) => {
                const grams = rows.reduce((sum, row) => sum + scopedNutrient(row, share.varietalId, "N", 1), 0);
                const byNutrient = STOCK_NUTRIENTS.map((key) => {
                  const mass = rows.reduce((sum, row) => sum + scopedNutrient(row, share.varietalId, key, 1), 0);
                  return mass > 0 ? `${key} ${formatShownNumber(mass)} g` : "";
                }).filter(Boolean).join(" · ");
                return <li key={share.varietalId}><b>{share.name}</b><span>{acreFigure(share.acres)} ac · {byNutrient || `${formatShownNumber(grams)} g`}</span></li>;
              })}
            </ul>
          ) : null}
        </section>
        <section>
          <div className="sd-label"><span>Record</span>{canEdit ? <span>Auto · edit any</span> : null}</div>
          {gold.rei || gold.phi ? (
            <div className="sd-gold">
              {gold.rei ? <span><i />{gold.rei}</span> : null}
              {gold.phi ? <span>{gold.phi}</span> : null}
            </div>
          ) : null}
          {editing ? (
            <div className="sd-form">
              <label>Time<input type="time" value={draft.time} onChange={(event) => set("time", event.target.value)} /></label>
              <label>End<input type="time" value={draft.endTime} onChange={(event) => set("endTime", event.target.value)} /></label>
              <label>Wind mph<input inputMode="decimal" value={draft.wind} onChange={(event) => set("wind", event.target.value)} /></label>
              <label>Direction<input maxLength={16} value={draft.dir} onChange={(event) => set("dir", event.target.value)} /></label>
              <label>Temp °F<input inputMode="decimal" value={draft.temp} onChange={(event) => set("temp", event.target.value)} /></label>
              <label>Method<input maxLength={80} value={draft.method} onChange={(event) => set("method", event.target.value)} /></label>
              <label>Applicator<input maxLength={80} value={draft.applicator} onChange={(event) => set("applicator", event.target.value)} /></label>
              <label>License<input maxLength={40} value={draft.license} onChange={(event) => set("license", event.target.value)} /></label>
              <label>EPA reg no.<input maxLength={40} value={draft.epa} onChange={(event) => set("epa", event.target.value)} /></label>
            </div>
          ) : (
            <div className="sd-record">
              <p><b>Time</b><span>{timeRange(firstOf(rows, (row) => ("time" in row ? row.time : "")), firstOf(rows, (row) => row.endTime))}</span></p>
              <p>
                <b>Wind · temp</b>
                <span>{windText(windNow, firstOf(rows, (row) => row.windDir), tempNow)}{fromStation && windText(windNow, firstOf(rows, (row) => row.windDir), tempNow) !== "—" ? <em>Station</em> : null}</span>
              </p>
              <p><b>EPA reg no.</b><span>{joinedEpa(rows) || "—"}</span></p>
              <p><b>REI · PHI</b><span>{interval}{fromStock && interval !== "—" ? <em>Stock</em> : null}</span></p>
              <p><b>Method</b><span>{firstOf(rows, (row) => row.method) || "—"}</span></p>
              <p><b>Applicator</b><span>{person}</span></p>
            </div>
          )}
          {message ? <p className="sd-msg">{message}</p> : null}
        </section>
        {canDelete && !editing ? (
          ask ? (
            <div className="sd-delete">
              <p>Delete this send? Stock and Plan credit will be put back.</p>
              <span>
                <button type="button" onClick={() => setAsk(false)}>Cancel</button>
                <button type="button" onClick={remove}>Delete</button>
              </span>
            </div>
          ) : (
            <div className="sd-delete">
              <button type="button" onClick={() => setAsk(true)}>Delete</button>
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}
