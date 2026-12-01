import { buildHeader, buildSettings, buildTotals } from "@/lib/field/build";
import { activeValves, activeVarietals, cellIds } from "@/lib/field/doc";
import { countCells, cellKey, displayAcres, formatFixed, isFieldSpace, keysInRect, parseCellKey, statusShares } from "@/lib/field/math";
import "@/info-count.css";
import { regionAcres } from "@/lib/field/budget";
import { postSettings, rowSpan } from "@/lib/field/posts";
import type { BookSettings, FieldDoc } from "@/lib/field/types";
import { acresToArea, areaSuffix } from "@/lib/field/units";
import { flowOf, gpm1, perVineLines, valveGalHr } from "@/lib/field/water";
import { Sheet } from "./panels";

const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const dur = (m: number) => (m % 60 === 0 ? `${m / 60} h` : `${m} min`);
const clock = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}` : hm;
};

function rowLines(doc: FieldDoc, keys: readonly string[]) {
  const by = new Map<number, number[]>();
  for (const key of keys) {
    const cell = parseCellKey(key);
    if (!cell || cell.r < 1 || cell.r > doc.rows) continue;
    const span = rowSpan(doc.edges[cell.r - 1], doc.vinesPerRow);
    if (!span || cell.v < span.start || cell.v > span.end) continue;
    const list = by.get(cell.r) ?? [];
    list.push(cell.v);
    by.set(cell.r, list);
  }
  return [...by.keys()].sort((a, b) => a - b).map((r) => {
    const vines = by.get(r) ?? [];
    const a = Math.min(...vines);
    const b = Math.max(...vines);
    const spaces = countCells(doc, vines.map((v) => cellKey(r, v))).spaces;
    return { r, a, b, spaces };
  });
}

/** Box (or whole-field) info. Read-only: reads the doc, writes nothing. Flow is the Build math. */
export type InfoScope = { kind: "valve" | "varietal"; id: string; name: string };
export function InfoSheet({ doc, keys: boxKeys, today, settings, onClose, only }: {
  doc: FieldDoc; keys: string[]; today: string; settings: BookSettings; onClose: () => void; only?: InfoScope;
}) {
  const keys = only
    ? keysInRect(1, doc.rows, 1, doc.vinesPerRow).filter((k) => {
        const c = parseCellKey(k);
        const ids = c ? cellIds(doc, c.r, c.v) : null;
        return !!ids && (only.kind === "valve" ? ids.valveId : ids.varietalId) === only.id;
      })
    : boxKeys;
  const box = !!only || keys.length > 0;
  const scope = box ? keys : keysInRect(1, doc.rows, 1, doc.vinesPerRow);
  const c = countCells(doc, box ? keys : undefined);
  const shares = statusShares(c);
  const totals = buildTotals(doc, scope, buildSettings(doc), today, postSettings(doc));
  const flow = flowOf(doc, today, scope);
  const shown = displayAcres(doc);
  const acres = acresToArea(box ? regionAcres(doc, keys) : shown.acres, settings.areaUnit);
  const valveCount = new Map<string, number>();
  const varCount = new Map<string, number>();
  for (const key of scope) {
    const c = parseCellKey(key);
    if (!c || c.r < 1 || c.r > doc.rows || c.v < 1 || c.v > doc.vinesPerRow) continue;
    if (!isFieldSpace(doc, c.r, c.v)) continue;
    const ids = cellIds(doc, c.r, c.v);
    if (ids.valveId) valveCount.set(ids.valveId, (valveCount.get(ids.valveId) ?? 0) + 1);
    if (ids.varietalId) varCount.set(ids.varietalId, (varCount.get(ids.varietalId) ?? 0) + 1);
  }
  const varietals = activeVarietals(doc).filter((v) => varCount.has(v.id));
  const valves = activeValves(doc).filter((v) => valveCount.has(v.id));
  const labor = (doc.labor ?? [])
    .filter((e) => !e.deletedAt && (!box || !e.varietalId || varCount.has(e.varietalId)))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
  const laborWhere = labor?.varietalId ? doc.varietals.find((v) => v.id === labor.varietalId)?.name ?? "Varietal" : "Whole field";
  const runs = valves.map((v) => ({
    v,
    run: (doc.runs ?? []).filter((r) => r.valveId === v.id && r.status === "ran")
      .sort((a, b) => (`${a.date} ${a.time}` < `${b.date} ${b.time}` ? 1 : -1))[0],
  }));
  const where = only ? only.kind : box ? "box" : "field";
  const title = only ? `Info · ${doc.name} · ${only.name}` : box && totals.rows > 0 ? `Info · ${buildHeader(doc.name, totals)}` : `Info · ${doc.name}${box ? "" : " · whole field"}`;
  const varVines = (id: string) => countCells(doc, scope.filter((k) => { const p = parseCellKey(k); return !!p && cellIds(doc, p.r, p.v).varietalId === id; })).vines;
  const line = (label: string, value: string, note?: string, key?: string) => (
    <p className="bld-line" key={key}><span><b>{label}</b>{note ? <small>{note}</small> : null}</span><em>{value}</em></p>
  );
  return (
    <Sheet title={title} onClose={onClose} readOnly>
      <div className="bld-body info-body">
        <p className="bld-sec">Count</p>
        <div className="map-count info-count">
          <div className="map-count-totals">
            <div className="map-count-hero"><span>Spaces</span><b>{c.spaces.toLocaleString("en-US")}</b></div>
            <div className="map-count-sub"><span>Vines (Live+Weak+Dead+Young)</span><b>{c.vines.toLocaleString("en-US")}</b></div>
          </div>
          <div className="map-count-list" role="list" aria-label="Count by category">
            {([
              ["live", "Live", c.live, shares.live.text],
              ["stunted", "Weak", c.stunted, shares.stunted.text],
              ["dead", "Dead", c.dead, shares.dead.text],
              ["baby", "Young", c.young, shares.young.text],
            ] as const).map(([k, label, n, text]) => (
              <p role="listitem" key={k}><i className={`swatch swatch-${k}`} /><span>{label}</span><em>{text}%</em><b>{n.toLocaleString("en-US")}</b></p>
            ))}
            <p role="listitem"><i className="swatch swatch-vacant" /><span>Empty</span><em>{shares.empty.text}%</em><b>{c.empty.toLocaleString("en-US")}</b></p>
            <p className="is-planted" role="listitem">
              <span>Planted</span>
              <small>Live+Weak+Young</small>
              <em>{shares.planted.text}%</em>
              <span>{(c.live + c.stunted + c.young).toLocaleString("en-US")}</span>
            </p>
            {c.outside > 0 ? <p role="listitem" className="is-muted"><i className="swatch swatch-black" /><span>Outside row edges</span><em>—</em><b>{c.outside.toLocaleString("en-US")}</b></p> : null}
          </div>
        </div>
        {!only && boxKeys.length > 0 ? (
          <>
            <p className="bld-sec">Rows</p>
            {rowLines(doc, boxKeys).map((row) => (
              <p className="bld-line" key={row.r}><span><b>{`Row ${row.r} · V${row.a}\u2013${row.b} · ${row.spaces.toLocaleString("en-US")} spaces`}</b></span></p>
            ))}
          </>
        ) : null}
        <p className="bld-sec">Flow</p>
        {line(only ? `${only.name} total` : box ? "Box total" : "Field total", flow.valves.length > 0 ? `${flow.valveGpm.toFixed(1)} gpm` : "—")}
        {only?.kind === "valve" ? null : flow.valves.map((f) => (
          <p className="info-vline" key={f.id}>
            {f.name}: <b>{f.gpm.toFixed(1)} gpm</b>{box && !only ? <> in this box · {gpm1(valveGalHr(doc, f.id, today)).toFixed(1)} gpm whole valve</> : null}
          </p>
        ))}
        {only?.kind === "valve" || !flow.noValve ? null : <p className="info-vline">No valve: {flow.noValve.spaces.toLocaleString("en-US")} spaces</p>}
        {perVineLines(flow.rates.filter((x) => x.valveId)).map((t) => <p className="info-vline" key={t}>{t}</p>)}
        <p className="bld-sec">In this {where}</p>
        {line(shown.override ? "Acres" : "Est. acres", `${formatFixed(acres, 2)} ${areaSuffix(settings.areaUnit)}`)}
        {only?.kind === "varietal" ? null : <p className="bld-sec">Varietals in this {where}</p>}
        {only?.kind === "varietal" ? null : varietals.length === 0 ? line("—", "") : (
          <div className="map-count info-count"><div className="map-count-list">
            {varietals.map((v) => (
              <p key={v.id}><i className="swatch" style={{ background: v.color }} /><span>{v.name}</span><b>{varVines(v.id).toLocaleString("en-US")}</b></p>
            ))}
          </div></div>
        )}
        <p className="bld-sec">Last labor</p>
        {labor ? line(labor.task || "Labor", `${labor.hours} h`, `${day(labor.date)} · ${laborWhere}`) : line("—", "")}
        <p className="bld-sec">Last irrigation</p>
        {runs.length === 0 ? line("—", "") : runs.map(({ v, run }) =>
          line(v.name, run ? dur(run.minutes) : "—", run ? `${day(run.date)} · ${clock(run.time)}` : "No run logged", v.id))}
      </div>
    </Sheet>
  );
}
