import { useEffect, useState } from "react";
import { activeValves, activeVarietals } from "@/lib/field/doc";
import {
  PHENO_LABEL,
  SCALE_LINES,
  brixAxis,
  brixOf,
  daysToTarget,
  defaultTargets,
  freshVarietal,
  hasBrix,
  pestLabel,
  tenthsFromBrix,
} from "@/lib/field/season";
import {
  CAT_COLORS,
  MAP_COLORS,
  PESTS,
  PHENO_KINDS,
  type BerryColor,
  type FertilizerEntry,
  type FieldDoc,
  type KcKey,
  type LogKind,
  type Op,
  type PhenoEntry,
  type PhenoKind,
  type RipenessSample,
  type RipenessTargets,
  type ScoutLog,
  type SoilEntry,
  type Varietal,
  type WineStyle,
} from "@/lib/field/types";
import { displayValveName, formatDay, formatMonthDay, isMonthDay } from "@/lib/field/units";
import { seasonOf } from "@/lib/field/budget";
import { ageFromPlantedYear, effectiveAge, withAge, yearPlantedInRange, type AgeCls } from "@/lib/field/baby-block";
import { AgeSegments } from "./baby-plan";
import { KC_BANDS } from "@/lib/field/water";
import { cellsForRows, firstOpenRun, rowRangeClash, varietalRowSpan } from "@/lib/field/varietal-rows";
import { ChevronRight, ClipboardList, Trash2 } from "lucide-react";
import { Sheet, Confirm, Hint, DateField } from "./panels";

const KC_KEYS: KcKey[] = ["dormant", "bud", "shoot", "bloom", "veraison", "ripening", "post"];
type Send = (op: Op) => { ok: boolean; reason?: string };

function AddVarietalRows({ doc, error, onCancel, onSave }: {
  doc: FieldDoc;
  error: string;
  onCancel: () => void;
  onSave: (name: string, from: number, to: number) => void;
}) {
  const open = firstOpenRun(doc);
  const [name, setName] = useState("");
  const [from, setFrom] = useState(open ? String(open.from) : "");
  const [to, setTo] = useState(open ? String(open.to) : "");
  return (
    <div className="stack">
      {!open ? <p className="note warn">Every row already belongs to a varietal. Free a row before adding another.</p> : null}
      <label className="stack">
        <span className="field-label">Name</span>
        <input className="field-input" aria-label="Varietal name" maxLength={40} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="stack">
        <span className="field-label">First row</span>
        <input className="field-input" aria-label="First row" inputMode="numeric" value={from} onChange={(event) => setFrom(event.target.value)} />
      </label>
      <label className="stack">
        <span className="field-label">Last row</span>
        <input className="field-input" aria-label="Last row" inputMode="numeric" value={to} onChange={(event) => setTo(event.target.value)} />
      </label>
      <p className="t-caption">These rows stay with this varietal. Another varietal cannot use them.</p>
      {error ? <p className="note warn">{error}</p> : null}
      <div className="spread">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!open || !name.trim()} onClick={() => onSave(name.trim(), Number(from), Number(to))}>Save</button>
      </div>
    </div>
  );
}

export function SeasonMenu({ onOpen, onClose }: { onOpen: (id: string) => void; onClose: () => void }) {
  return (
    <Sheet title="Records" onClose={onClose} backOnly>
      <p className="t-caption">One varietal per vine. Changes stay on this phone until they sync.</p>
      {([
        ["varietals", "Varietals"],
        ["phenology", "Phenology"],
        ["ripeness", "Ripeness"],
        ["harvest", "Harvest"],
        ["logs", "Logs"],
      ] as const).map(([id, label]) => (
        <button key={id} type="button" className="card is-nav" onClick={() => onOpen(id)}><strong>{label}</strong></button>
      ))}
    </Sheet>
  );
}

export function VarietalSheet({ doc, editor, canWrite, onClose, onOp }: { doc: FieldDoc; editor: boolean; canWrite?: boolean; onClose: () => void; onOp: Send }) {
  const write = canWrite ?? editor;
  const [edit, setEdit] = useState<Varietal | null>(null);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const rows = activeVarietals(doc);
  if (edit) {
    return (
      <VarietalForm
        doc={doc}
        editor={write}
        varietal={edit}
        error={error}
        onCancel={() => { setEdit(null); setError(""); }}
        onSave={(varietal) => {
          const result = onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "varietal.patch", baseVersion: doc.version, varietal });
          if (!result.ok) setError(result.reason ?? "Not saved");
          else setEdit(null);
        }}
        onDelete={() => {
          const result = onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "entity.delete", kind: "varietal", entityId: edit.id, baseVersion: doc.version });
          if (!result.ok) setError(result.reason ?? "Not saved");
          else setEdit(null);
        }}
      />
    );
  }
  return (
    <Sheet title="Varietals" onClose={onClose} backOnly>
      <p className="t-caption">One varietal per vine. Each varietal takes its own rows. The harvest window stays empty until you set it.</p>
      {write ? (
        <button
          type="button"
          className="card is-nav is-stack"
          onClick={() => { setAdding(true); setError(""); }}
        >
          <strong>+ New varietal</strong>
          <span className="t-caption">Add a varietal</span>
        </button>
      ) : null}
      {adding ? (
        <AddVarietalRows
          doc={doc}
          error={error}
          onCancel={() => { setAdding(false); setError(""); }}
          onSave={(name, from, to) => {
            const clash = rowRangeClash(doc, from, to);
            if (clash) { setError(clash); return; }
            const varietal = freshVarietal({
              id: crypto.randomUUID(),
              name,
              color: CAT_COLORS[rows.length % CAT_COLORS.length],
            });
            const cells = cellsForRows(doc, from, to);
            const result = onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "varietal.create", baseVersion: doc.version, varietal, cells });
            if (!result.ok) setError(result.reason ?? "Not saved");
            else { setAdding(false); setError(""); setEdit(varietal); }
          }}
        />
      ) : null}
      {error ? <p className="note warn">{error}</p> : null}
      {rows.length === 0 ? <p className="note">No varietals yet.</p> : rows.map((varietal) => (
        <article key={varietal.id} className="rowcard">
          <div className="spread">
            <button type="button" className="card is-nav" onClick={() => setEdit(varietal)}>
              <i className="swatch" style={{ background: varietal.color }} />
              <span>
                <strong>{varietal.name}</strong>
                <span className="chip-row">
                  <span className="chip">{varietal.berry === "red" ? "Red" : "White"}</span>
                  <span className="chip">{(() => {
                    const span = varietalRowSpan(doc, varietal.id);
                    if (!span) return "No rows yet";
                    return span.from === span.to ? `Row ${span.from}` : `Rows ${span.from}–${span.to}`;
                  })()}</span>
                </span>
              </span>
              <ChevronRight size={24} strokeWidth={1.75} aria-hidden="true" />
            </button>
            {write ? (
              <button type="button" className="icon-btn" aria-label={`Delete ${varietal.name}`} onClick={() => setAsk(varietal.id)}>
                <Trash2 size={24} strokeWidth={1.75} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <div className="kv">
            <span className="k">Harvest window</span>
            <span className="v">{varietal.harvestFrom ? `${formatMonthDay(varietal.harvestFrom)} to ${formatMonthDay(varietal.harvestTo)}` : "Not set"}</span>
          </div>
        </article>
      ))}
      {ask ? (
        <Confirm
          title="Delete this varietal?"
          body="Vines keep their spots. The varietal name comes off them."
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            const id = ask;
            setAsk(null);
            const result = onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "entity.delete", kind: "varietal", entityId: id, baseVersion: doc.version });
            if (!result.ok) setError(result.reason ?? "Not saved");
          }}
        />
      ) : null}
    </Sheet>
  );
}

function VarietalForm({
  doc, editor, varietal, error, onCancel, onSave, onDelete,
}: {
  doc: FieldDoc;
  editor: boolean;
  varietal: Varietal;
  error: string;
  onCancel: () => void;
  onSave: (varietal: Varietal) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(varietal.name);
  const [berry, setBerry] = useState<BerryColor>(varietal.berry);
  const [style, setStyle] = useState<WineStyle>(varietal.style);
  const [clone, setClone] = useState(varietal.clone);
  const [rootstock, setRootstock] = useState(varietal.rootstock);
  const [year, setYear] = useState(varietal.yearPlanted == null ? "" : String(varietal.yearPlanted));
  const [ageOverride, setAgeOverride] = useState<AgeCls | null>(null);
  const [trellis, setTrellis] = useState(varietal.trellis);
  const [notes, setNotes] = useState(varietal.notes);
  const [color, setColor] = useState(varietal.color);
  const [targets, setTargets] = useState(varietal.targets);
  const [from, setFrom] = useState(varietal.harvestFrom);
  const [to, setTo] = useState(varietal.harvestTo);
  const [harvestDone, setHarvestDone] = useState(varietal.harvestComplete === true);
  const [kc, setKc] = useState<Partial<Record<KcKey, string>>>(() => {
    const next: Partial<Record<KcKey, string>> = {};
    for (const key of KC_KEYS) if (varietal.kc[key] != null) next[key] = String(varietal.kc[key]);
    return next;
  });
  const [askRemove, setAskRemove] = useState(false);
  const [local, setLocal] = useState("");
  const save = () => {
    const parsed = parseTargets(targets);
    if (!parsed) { setLocal("Brix targets are numbers from 0 to 40, low then high."); return; }
    if ((from === "") !== (to === "")) { setLocal("Set both ends of the harvest window, or leave both empty."); return; }
    if (from && (!isMonthDay(from) || !isMonthDay(to))) { setLocal("Harvest window uses MM-DD, such as 08-20."); return; }
    const yearPlanted = year.trim() === "" ? null : Number(year);
    const season = seasonOf(new Date().toISOString().slice(0, 10), doc.lat);
    if (yearPlanted != null && !yearPlantedInRange(yearPlanted, season)) {
      setLocal(`Year planted is a year from 1900 to ${season}, or blank.`);
      return;
    }
    const storedYear = varietal.yearPlanted == null ? "" : String(varietal.yearPlanted);
    const yearChanged = year.trim() !== storedYear;
    const ageShown = ageOverride ?? (yearChanged ? ageFromPlantedYear(yearPlanted, season) : effectiveAge(varietal, season));
    const nextKc: Partial<Record<KcKey, number>> = {};
    for (const key of KC_KEYS) {
      const raw = (kc[key] ?? "").trim();
      if (!raw) continue;
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0 || value > 1.5) {
        setLocal("A Kc override must be from 0 to 1.5, or blank to use the field.");
        return;
      }
      nextKc[key] = value;
    }
    let next: Varietal = { ...varietal, name: name.trim(), berry, style, clone: clone.trim(), rootstock: rootstock.trim(), yearPlanted, trellis: trellis.trim(), notes: notes.trim(), color, targets: parsed, kc: nextKc, harvestFrom: from, harvestTo: to, harvestComplete: harvestDone };
    if (ageOverride || yearChanged) next = withAge(next, ageShown, season);
    setLocal("");
    onSave(next);
  };
  const storedYear = varietal.yearPlanted == null ? "" : String(varietal.yearPlanted);
  const seasonNow = seasonOf(new Date().toISOString().slice(0, 10), doc.lat);
  const typedYear = year.trim() === "" ? null : Number(year.trim());
  const ageShown = ageOverride ?? (year.trim() !== storedYear ? ageFromPlantedYear(typedYear != null && Number.isInteger(typedYear) ? typedYear : null, seasonNow) : effectiveAge(varietal, seasonNow));
  const colors = [...new Set([varietal.color, ...MAP_COLORS, ...CAT_COLORS])];
  return (
    <Sheet
      title={varietal.name || "Varietal"}
      onClose={onCancel}
      readOnly={!editor}
      footer={editor ? (
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={onCancel}>Back</button>
          <button type="button" className="btn btn-primary btn-lg" onClick={save}>Save</button>
        </>
      ) : undefined}
    >
      <label className="stack"><span className="field-label">Variety</span><input className="field-input" value={name} maxLength={40} disabled={!editor} onChange={(event) => setName(event.target.value)} /></label>
      <Choice label="Berry color" value={berry} options={[["red", "Red"], ["white", "White"]]} disabled={!editor} onChange={(value) => setBerry(value as BerryColor)} />
      <Choice label="Style" value={style} options={[["still", "Still"], ["sparkling", "Sparkling"]]} disabled={!editor} onChange={(value) => setStyle(value as WineStyle)} />
      <div className="color-row" role="group" aria-label="Map color">
        {colors.slice(0, 16).map((swatch, index) => (
          <button key={swatch} type="button" className={color === swatch ? "on" : ""} style={{ background: swatch }} aria-pressed={color === swatch} aria-label={`Color ${index + 1}`} disabled={!editor} onClick={() => setColor(swatch)} />
        ))}
      </div>
      <label className="stack"><span className="field-label">Clone</span><input className="field-input" value={clone} maxLength={40} disabled={!editor} onChange={(event) => setClone(event.target.value)} /></label>
      <label className="stack"><span className="field-label">Rootstock</span><input className="field-input" value={rootstock} maxLength={40} disabled={!editor} onChange={(event) => setRootstock(event.target.value)} /></label>
      <label className="stack"><span className="field-label">Year planted</span><input className="field-input" inputMode="numeric" value={year} disabled={!editor} onChange={(event) => { setYear(event.target.value); setAgeOverride(null); }} /></label>
      {editor ? <button type="button" className="btn secondary" onClick={() => setAgeOverride(ageFromPlantedYear(typedYear != null && Number.isInteger(typedYear) ? typedYear : null, seasonNow))}>Use year planted</button> : null}
      <AgeSegments value={ageShown} disabled={!editor} onChange={setAgeOverride} />
      <label className="stack"><span className="field-label">Trellis</span><input className="field-input" value={trellis} maxLength={40} disabled={!editor} onChange={(event) => setTrellis(event.target.value)} /></label>
      <label className="stack"><span className="field-label">Notes</span><textarea className="field-input" value={notes} maxLength={500} disabled={!editor} onChange={(event) => setNotes(event.target.value)} /></label>
      <h3 className="section">Targets</h3>
      {editor ? <button type="button" className="btn secondary" onClick={() => setTargets(defaultTargets(berry, style))}>Use defaults for this style</button> : null}
      <div className="pair">
        <Num label="Brix low" value={targets.brixLo} onChange={(brixLo) => setTargets({ ...targets, brixLo: brixLo ?? Number.NaN })} disabled={!editor} />
        <Num label="Brix high" value={targets.brixHi} onChange={(brixHi) => setTargets({ ...targets, brixHi: brixHi ?? Number.NaN })} disabled={!editor} />
        <Num label="pH low" value={targets.phLo} onChange={(phLo) => setTargets({ ...targets, phLo })} disabled={!editor} />
        <Num label="pH high" value={targets.phHi} onChange={(phHi) => setTargets({ ...targets, phHi })} disabled={!editor} />
        <Num label="TA low g/L" value={targets.taLo} onChange={(taLo) => setTargets({ ...targets, taLo })} disabled={!editor} />
        <Num label="TA high g/L" value={targets.taHi} onChange={(taHi) => setTargets({ ...targets, taHi })} disabled={!editor} />
      </div>
      <h3 className="section">Harvest window</h3>
      <label className="check-row">
        <input type="checkbox" checked={harvestDone} disabled={!editor} onChange={(event) => setHarvestDone(event.target.checked)} />
        Harvest complete
      </label>
      <div className="pair">
        <label className="stack"><span className="field-label">From MM-DD</span><input className="field-input" inputMode="numeric" placeholder="MM-DD" maxLength={5} value={from} disabled={!editor} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="stack"><span className="field-label">To MM-DD</span><input className="field-input" inputMode="numeric" placeholder="MM-DD" maxLength={5} value={to} disabled={!editor} onChange={(event) => setTo(event.target.value)} /></label>
      </div>
      <h3 className="section">Kc overrides</h3>
      {KC_KEYS.map((key) => (
        <label key={key} className="stack">
          <span className="field-label">{KC_BANDS[key].label}</span>
          <input className="field-input" inputMode="decimal" placeholder={String(doc.water.kc[key])} value={kc[key] ?? ""} disabled={!editor} onChange={(event) => setKc({ ...kc, [key]: event.target.value })} />
        </label>
      ))}
      {local || error ? <p className="note warn">{local || error}</p> : null}
      {editor ? <button type="button" className="btn btn-destructive" onClick={() => setAskRemove(true)}><Trash2 size={18} aria-hidden="true" />Remove</button> : null}
      {askRemove ? <Confirm title="Remove this varietal?" body="Vines keep their spots. The name comes off them." confirm="Remove" onCancel={() => setAskRemove(false)} onConfirm={() => { setAskRemove(false); onDelete(); }} /> : null}
    </Sheet>
  );
}

function parseTargets(targets: RipenessTargets): RipenessTargets | null {
  if (!Number.isFinite(targets.brixLo) || !Number.isFinite(targets.brixHi)) return null;
  if (targets.brixLo < 0 || targets.brixHi > 40 || targets.brixLo > targets.brixHi) return null;
  return targets;
}

function Num({ label, value, onChange, disabled }: { label: string; value: number | null; onChange: (value: number | null) => void; disabled: boolean }) {
  const [text, setText] = useState(value == null || !Number.isFinite(value) ? "" : String(value));
  useEffect(() => { setText(value == null || !Number.isFinite(value) ? "" : String(value)); }, [value]);
  return (
    <label className="stack">
      <span className="field-label">{label}</span>
      <input className="field-input" inputMode="decimal" disabled={disabled} value={text} onChange={(event) => {
        setText(event.target.value);
        onChange(event.target.value.trim() === "" ? null : Number(event.target.value));
      }} />
    </label>
  );
}

export function PhenologySheet({ doc, editor, today, onClose, onOp }: { doc: FieldDoc; editor: boolean; today: string; onClose: () => void; onOp: Send }) {
  const rows = activeVarietals(doc);
  const [varietalId, setVarietalId] = useState(rows[0]?.id ?? "");
  const [kind, setKind] = useState<PhenoKind>("budbreak");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<string | null>(null);
  const save = () => {
    const entry: PhenoEntry = { id: crypto.randomUUID(), varietalId, kind, date, note: note.trim() };
    const result = onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "pheno.upsert", baseVersion: doc.version, entry });
    setError(result.ok ? "" : result.reason ?? "Not saved");
    if (result.ok) setNote("");
  };
  return (
    <Sheet title="Phenology" onClose={onClose} readOnly>
      <p className="t-caption">One date per event per varietal each year. Add a date from the gold Add button, then Log, then Phenology.</p>
      {doc.phenology.length === 0 ? <div className="empty"><p>No phenology dates yet.</p></div> : (
      <ul className="plain">
        {doc.phenology.slice().reverse().map((entry) => (
          <li key={entry.id} className="rowcard">
            <strong>{PHENO_LABEL[entry.kind]} · {formatDay(entry.date)}</strong>
            <span className="t-caption">{rows.find((item) => item.id === entry.varietalId)?.name ?? "Varietal"}{entry.note ? ` · ${entry.note}` : ""}</span>
            {editor ? <button type="button" className="icon-btn" aria-label="Delete phenology" onClick={() => setAsk(entry.id)}><Trash2 size={24} strokeWidth={1.75} aria-hidden="true" /></button> : null}
          </li>
        ))}
      </ul>
      )}
      {ask ? <Confirm title="Delete this date?" body="The phenology date comes off this varietal." onCancel={() => setAsk(null)} onConfirm={() => { const id = ask; setAsk(null); onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "pheno.delete", baseVersion: doc.version, entryId: id }); }} /> : null}
    </Sheet>
  );
}

export function RipenessSheet({ doc, editor, today, seedDate, onClose, onOp }: { doc: FieldDoc; editor: boolean; today: string; seedDate?: string; onClose: () => void; onOp: Send }) {
  const rows = activeVarietals(doc);
  const [varietalId, setVarietalId] = useState(rows[0]?.id ?? "");
  const [date, setDate] = useState(seedDate || today);
  const [brix, setBrix] = useState("");
  const [ph, setPh] = useState("");
  const [ta, setTa] = useState("");
  const [berries, setBerries] = useState("");
  const [method, setMethod] = useState("");
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<string | null>(null);
  const values = doc.ripeness.filter(hasBrix).map((sample) => brixOf(sample.brixTenths));
  const axis = brixAxis(values);
  const save = () => {
    const tenths = tenthsFromBrix(Number(brix));
    if (tenths == null) { setError("Brix is 0 to 40."); return; }
    const sample: RipenessSample = {
      id: crypto.randomUUID(),
      date,
      varietalId,
      brixTenths: tenths,
      ph: ph.trim() === "" ? null : Number(ph),
      ta: ta.trim() === "" ? null : Number(ta),
      berries: berries.trim() === "" ? null : Number(berries),
      method: method.trim(),
    };
    const result = onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "ripeness.upsert", baseVersion: doc.version, sample });
    setError(result.ok ? "" : result.reason ?? "Not saved");
    if (result.ok) setBrix("");
  };
  return (
    <Sheet title="Ripeness" onClose={onClose} readOnly={!editor} footer={editor ? (<><button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button><button type="button" className="btn btn-primary btn-lg" onClick={save}>Save</button></>) : undefined}>
      <BrixChart doc={doc} axis={axis} />
      {rows.map((varietal) => {
        const latest = doc.ripeness.filter((sample) => sample.varietalId === varietal.id).filter(hasBrix).slice().sort((a, b) => (a.date < b.date ? 1 : -1))[0];
        const projection = daysToTarget(doc.ripeness, varietal.id, varietal.targets.brixLo, varietal.targets.brixHi, today);
        return (
          <div key={varietal.id} className="rowcard">
            <strong>{varietal.name}</strong>
            <div className="kv"><span className="k">Latest</span><span className="v">{latest ? `${brixOf(latest.brixTenths).toFixed(1)} Bx` : "No sample"}</span></div>
            {latest ? <div className="kv"><span className="k">Date</span><span className="v">{formatDay(latest.date)}</span></div> : null}
            <div className="kv"><span className="k">Target</span><span className="v">{varietal.targets.brixLo} to {varietal.targets.brixHi} Bx{varietal.targets.phLo != null && varietal.targets.phHi != null ? ` · pH ${varietal.targets.phLo} to ${varietal.targets.phHi}` : ""}{varietal.targets.taLo != null && varietal.targets.taHi != null ? ` · TA ${varietal.targets.taLo} to ${varietal.targets.taHi} g/L` : ""}</span></div>
            <p className="t-caption spread">Brix is sugar in the juice. <Hint label="What is Bx?" text="Bx is degrees Brix, the sugar in the juice. The chart uses the same scale as the samples." /></p>
            <p className="t-caption">{projection.kind === "days" ? `${projection.days} days to target, estimate` : projection.kind === "need" ? "Two samples are needed to project days to target." : projection.kind === "in" ? "In the target band." : "The trend is not rising."}</p>
          </div>
        );
      })}
      {editor ? (
        <>
          <Select label="Varietal or block" value={varietalId} onChange={setVarietalId} options={[["", "Whole block"], ...rows.map((item) => [item.id, item.name] as [string, string])]} />
          <label className="stack"><span className="field-label">Date</span><DateField value={date} onChange={setDate} /></label>
          <label className="stack"><span className="field-label">Brix</span><input className="field-input" inputMode="decimal" value={brix} onChange={(event) => setBrix(event.target.value)} /></label>
          <label className="stack"><span className="field-label">pH</span><input className="field-input" inputMode="decimal" value={ph} onChange={(event) => setPh(event.target.value)} /></label>
          <label className="stack"><span className="field-label">TA g/L</span><input className="field-input" inputMode="decimal" value={ta} onChange={(event) => setTa(event.target.value)} /></label>
          <label className="stack"><span className="field-label">Berry count</span><input className="field-input" inputMode="numeric" value={berries} onChange={(event) => setBerries(event.target.value)} /></label>
          <label className="stack"><span className="field-label">Sample method</span><input className="field-input" maxLength={40} value={method} onChange={(event) => setMethod(event.target.value)} /></label>
          {error ? <p className="note warn">{error}</p> : null}
        </>
      ) : null}
    </Sheet>
  );
}

function BrixChart({ doc, axis }: { doc: FieldDoc; axis: { lo: number; hi: number } }) {
  const width = 320;
  const height = 180;
  const points = doc.ripeness.filter(hasBrix).map((sample) => ({ x: sample.date, y: brixOf(sample.brixTenths) }));
  if (points.length === 0) return <p className="note">No ripeness samples yet.</p>;
  const dates = [...points.map((point) => point.x)].sort();
  const xOf = (date: string) => {
    const a = Date.parse(dates[0]);
    const b = Date.parse(dates[dates.length - 1]);
    const t = b === a ? 0.5 : (Date.parse(date) - a) / (b - a);
    return 28 + t * (width - 40);
  };
  const yOf = (value: number) => 12 + (1 - (value - axis.lo) / Math.max(0.1, axis.hi - axis.lo)) * (height - 28);
  const ordered = [...points].sort((a, b) => (a.x < b.x ? -1 : 1));
  const line = ordered.map((point) => `${xOf(point.x)},${yOf(point.y)}`).join(" ");
  const chart = (
    <svg className="brix-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Brix line chart">
      <line x1="28" y1={yOf(axis.hi)} x2={width - 8} y2={yOf(axis.hi)} stroke="currentColor" />
      <line x1="28" y1={yOf(axis.lo)} x2={width - 8} y2={yOf(axis.lo)} stroke="currentColor" />
      <text x="4" y={yOf(axis.hi) + 4}>{axis.hi}</text>
      <text x="4" y={yOf(axis.lo) + 4}>{axis.lo}</text>
      <polyline points={line} fill="none" stroke="var(--gold)" strokeWidth="2" />
      {ordered.map((point) => <circle key={`${point.x}-${point.y}`} cx={xOf(point.x)} cy={yOf(point.y)} r="4" fill="var(--gold)" />)}
    </svg>
  );
  if (points.length === 1) {
    return (
      <div className="stack">
        {chart}
        <p className="note">Add a second sample to see a trend.</p>
      </div>
    );
  }
  return chart;
}

export function HarvestSheet({ doc, onClose }: { doc: FieldDoc; editor?: boolean; today?: string; onClose: () => void; onOp?: Send }) {
  const rows = activeVarietals(doc);
  return (
    <Sheet title="Harvest" onClose={onClose} readOnly>
      <p className="t-caption">Harvest is entered on Plan.</p>
      {doc.harvests.length === 0 ? <p className="note">—</p> : (
        <ul className="plain">
          {doc.harvests.slice().reverse().map((record) => {
            const name = record.varietalId ? rows.find((item) => item.id === record.varietalId)?.name ?? "Varietal" : "Block";
            const brix = record.brixTenths == null ? "—" : `${brixOf(record.brixTenths).toFixed(1)}`;
            return (
              <li key={record.id} className="rowcard">
                <strong>{name} · {formatDay(record.date)}</strong>
                <div className="kv"><span className="k">Tons</span><span className="v">{record.tons} t</span></div>
                <div className="kv"><span className="k">Brix</span><span className="v">{brix}</span></div>
                <div className="kv"><span className="k">Note</span><span className="v">{record.note?.trim() || "—"}</span></div>
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}

export function LogSheet({
  doc, editor, today, seedDate, cells, records = false, onClose, onOp,
}: {
  doc: FieldDoc;
  editor: boolean;
  today: string;
  seedDate?: string;
  cells: { r: number; v: number }[];
  records?: boolean;
  onClose: () => void;
  onOp: Send;
}) {
  const [kind, setKind] = useState<LogKind | "phenology" | "soil" | "fertilizer">("watch");
  const [date, setDate] = useState(seedDate || today);
  const [scope, setScope] = useState<ScoutLog["scope"]>(cells.length ? "vines" : "field");
  const [varietalId, setVarietalId] = useState(activeVarietals(doc)[0]?.id ?? "");
  const [valveId, setValveId] = useState(activeValves(doc)[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [pest, setPest] = useState<string>("powdery");
  const [pestOther, setPestOther] = useState("");
  const [severityMode, setSeverityMode] = useState<ScoutLog["severityMode"]>("scale");
  const [scale, setScale] = useState("1");
  const [incidence, setIncidence] = useState("");
  const [severity, setSeverity] = useState("");
  const [replant, setReplant] = useState<ScoutLog["replant"]>("needed");
  const [photos, setPhotos] = useState<string[]>([]);
  const [phenoKind, setPhenoKind] = useState<PhenoKind>("budbreak");
  const [soilKind, setSoilKind] = useState<SoilEntry["kind"]>("soil");
  const [lab, setLab] = useState("");
  const [product, setProduct] = useState("");
  const [lb, setLb] = useState("");
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<string | null>(null);
  const save = () => {
    if (kind === "phenology") {
      if (!varietalId) { setError("Add a varietal before logging phenology."); return; }
      const entry: PhenoEntry = { id: crypto.randomUUID(), varietalId, kind: phenoKind, date, note: note.trim() };
      const result = onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "pheno.upsert", baseVersion: doc.version, entry });
      setError(result.ok ? "" : result.reason ?? "Not saved");
      if (result.ok) onClose();
      return;
    }
    if (kind === "soil") {
      const entry: SoilEntry = { id: crypto.randomUUID(), date, kind: soilKind, varietalId, lab: lab.trim(), note: note.trim() };
      const result = onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "soil.upsert", baseVersion: doc.version, entry });
      setError(result.ok ? "" : result.reason ?? "Not saved");
      if (result.ok) onClose();
      return;
    }
    if (kind === "fertilizer") {
      const pounds = Number(lb);
      if (!product.trim() || !Number.isFinite(pounds)) { setError("Name the product and the pounds of nitrogen per acre."); return; }
      const entry: FertilizerEntry = { id: crypto.randomUUID(), date, product: product.trim(), lbNPerAcre: pounds, varietalId, note: note.trim() };
      const result = onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "fert.upsert", baseVersion: doc.version, entry });
      setError(result.ok ? "" : result.reason ?? "Not saved");
      if (result.ok) onClose();
      return;
    }
    const log: ScoutLog = {
      id: crypto.randomUUID(),
      kind,
      date,
      scope,
      varietalId: scope === "varietal" ? varietalId : "",
      valveId: scope === "valve" ? valveId : "",
      cells: scope === "vines" ? cells : [],
      note: note.trim(),
      photos,
      pest: kind === "disease" ? pest : "",
      pestOther: pest === "other" ? pestOther.trim() : "",
      severityMode: kind === "disease" ? severityMode : "",
      incidencePct: severityMode === "percent" && incidence.trim() ? Number(incidence) : null,
      severityPct: severityMode === "percent" && severity.trim() ? Number(severity) : null,
      scale: severityMode === "scale" ? Number(scale) : null,
      replant: kind === "replant" ? replant : "",
    };
    const result = onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "scout.upsert", baseVersion: doc.version, log });
    setError(result.ok ? "" : result.reason ?? "Not saved");
    if (result.ok) { setNote(""); setPhotos([]); }
  };
  if (records) {
    return (
      <Sheet title="Logs" onClose={onClose} backOnly>
        {doc.scouts.length === 0 ? (
          <div className="empty">
            <ClipboardList size={48} strokeWidth={1.75} aria-hidden="true" />
            <h3>No logs yet</h3>
            <p>Write a watch, disease, frost, or replant note from Add.</p>
          </div>
        ) : (
          <ul className="plain">
            {doc.scouts.slice().reverse().map((log) => (
              <li key={log.id} className="rowcard">
                <strong>{logTitle(log)} · {formatDay(log.date)}</strong>
                <span className="t-caption">{attachText(doc, log)}{log.note ? ` · ${log.note}` : ""}</span>
                {editor ? <button type="button" className="btn btn-destructive" onClick={() => setAsk(log.id)}><Trash2 size={18} aria-hidden="true" />Delete</button> : null}
              </li>
            ))}
          </ul>
        )}
        {ask ? <Confirm title="Delete this log?" body="The note comes off the field book." onCancel={() => setAsk(null)} onConfirm={() => { const id = ask; setAsk(null); onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "scout.delete", baseVersion: doc.version, logId: id }); }} /> : null}
      </Sheet>
    );
  }
  const title = kind === "phenology" ? "Phenology" : kind === "soil" ? "Soil sample" : kind === "fertilizer" ? "Fertilizer" : "Log";
  return (
    <Sheet title={title} onClose={onClose} readOnly={!editor} footer={editor ? (<><button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button><button type="button" className="btn btn-primary btn-lg" onClick={save}>Save</button></>) : undefined}>
      <Select label="Type" value={kind} onChange={(value) => setKind(value as LogKind | "phenology" | "soil" | "fertilizer")} options={[["watch", "Watch"], ["disease", "Disease"], ["frost", "Frost"], ["replant", "Replant"], ["event", "Event"], ["phenology", "Phenology"]]} />
      {kind === "phenology" ? (
        <>
          <Select label="Varietal" value={varietalId} onChange={setVarietalId} options={activeVarietals(doc).map((item) => [item.id, item.name])} />
          <Select label="Event" value={phenoKind} onChange={(value) => setPhenoKind(value as PhenoKind)} options={PHENO_KINDS.map((item) => [item, PHENO_LABEL[item]])} />
          <label className="stack"><span className="field-label">Date</span><DateField value={date} onChange={setDate} /></label>
          <label className="stack"><span className="field-label">Note</span><input className="field-input" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} /></label>
        </>
      ) : null}
      {kind === "soil" ? (
        <>
          <Choice label="Sample" value={soilKind} options={[["soil", "Soil"], ["petiole", "Petiole"]]} disabled={!editor} onChange={(value) => setSoilKind(value as SoilEntry["kind"])} />
          <label className="stack"><span className="field-label">Date</span><DateField value={date} onChange={setDate} /></label>
          <Select label="Varietal" value={varietalId} onChange={setVarietalId} options={[["", "Whole block"], ...activeVarietals(doc).map((item) => [item.id, item.name] as [string, string])]} />
          <label className="stack"><span className="field-label">Lab reference</span><input className="field-input" value={lab} maxLength={80} onChange={(event) => setLab(event.target.value)} /></label>
          <label className="stack"><span className="field-label">Note</span><input className="field-input" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} /></label>
        </>
      ) : null}
      {kind === "fertilizer" ? (
        <>
          <label className="stack"><span className="field-label">Date</span><DateField value={date} onChange={setDate} /></label>
          <label className="stack"><span className="field-label">Product</span><input className="field-input" maxLength={80} value={product} onChange={(event) => setProduct(event.target.value)} /></label>
          <label className="stack"><span className="field-label">lb N per acre</span><input className="field-input" inputMode="decimal" value={lb} onChange={(event) => setLb(event.target.value)} /></label>
          <Select label="Varietal" value={varietalId} onChange={setVarietalId} options={[["", "Whole block"], ...activeVarietals(doc).map((item) => [item.id, item.name] as [string, string])]} />
          <label className="stack"><span className="field-label">Note</span><input className="field-input" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} /></label>
        </>
      ) : null}
      {kind === "phenology" || kind === "soil" || kind === "fertilizer" ? null : (
      <>
      <label className="stack"><span className="field-label">Date</span><DateField value={date} onChange={setDate} /></label>
      <p className="field-label">Attach to</p>
      <div className="seg">
        {(["field", "varietal", "valve", "vines"] as const).map((item) => (
          <button key={item} type="button" aria-pressed={scope === item} className={scope === item ? "on" : ""} onClick={() => setScope(item)}>{item[0].toUpperCase() + item.slice(1)}</button>
        ))}
      </div>
      {scope === "varietal" ? <Select label="Varietal" value={varietalId} onChange={setVarietalId} options={activeVarietals(doc).map((item) => [item.id, item.name])} /> : null}
      {scope === "valve" ? <Select label="Valve" value={valveId} onChange={setValveId} options={activeValves(doc).map((item) => [item.id, item.name])} /> : null}
      {scope === "vines" ? <p className="t-caption">{cells.length ? `${cells.length} vines attached` : "Box or mark vines on the map first."}</p> : null}
      {kind === "disease" ? (
        <>
          <Select label="Disease or pest" value={pest} onChange={setPest} options={PESTS.map((item) => [item[0], item[1]])} />
          {pest === "other" ? <label className="stack"><span className="field-label">Other</span><input className="field-input" value={pestOther} maxLength={80} onChange={(event) => setPestOther(event.target.value)} /></label> : null}
          <Choice label="Severity" value={severityMode || "scale"} options={[["scale", "0 to 4"], ["percent", "Percent"]]} disabled={!editor} onChange={(value) => setSeverityMode(value as ScoutLog["severityMode"])} />
          {severityMode === "scale" ? (
            <>
              <Select label="Scale" value={scale} onChange={setScale} options={["0", "1", "2", "3", "4"].map((item) => [item, item])} />
              <p className="t-caption">{SCALE_LINES[Number(scale)] ?? SCALE_LINES[0]}</p>
            </>
          ) : (
            <div className="pair">
              <label className="stack"><span className="field-label">Incidence %</span><input className="field-input" inputMode="decimal" value={incidence} onChange={(event) => setIncidence(event.target.value)} /></label>
              <label className="stack"><span className="field-label">Severity %</span><input className="field-input" inputMode="decimal" value={severity} onChange={(event) => setSeverity(event.target.value)} /></label>
            </div>
          )}
        </>
      ) : null}
      {kind === "replant" ? <Choice label="Replant" value={replant || "needed"} options={[["needed", "Needed"], ["done", "Done"]]} disabled={!editor} onChange={(value) => setReplant(value as ScoutLog["replant"])} /> : null}
      <label className="stack"><span className="field-label">Notes</span><textarea className="field-input" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} /></label>
      {editor ? (
        <label className="stack">
          <span className="field-label">Photo</span>
          <input className="field-input" type="file" accept="image/*" onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            void shrinkPhoto(file).then((data) => setPhotos((current) => [...current, data].slice(0, 2))).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "That photo could not be saved."));
          }} />
        </label>
      ) : null}
      </>
      )}
      {error ? <p className="note warn">{error}</p> : null}
      <h3 className="section">Existing logs</h3>
      {doc.scouts.length === 0 ? (
        <div className="empty">
          <ClipboardList size={48} strokeWidth={1.75} aria-hidden="true" />
          <h3>No logs yet</h3>
          <p>Saved notes show up here so you can review them.</p>
        </div>
      ) : (
        <ul className="plain">
          {doc.scouts.slice().reverse().map((log) => (
            <li key={log.id} className="rowcard">
              <strong>{logTitle(log)}</strong>
              <span className="t-caption">{formatDay(log.date)} · {attachText(doc, log)}</span>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

function logTitle(log: ScoutLog): string {
  if (log.kind === "disease") return `Disease · ${pestLabel(log)}`;
  if (log.kind === "replant") return `Replant · ${log.replant || "needed"}`;
  return log.kind[0].toUpperCase() + log.kind.slice(1);
}

function attachText(doc: FieldDoc, log: ScoutLog): string {
  if (log.scope === "varietal") return activeVarietals(doc).find((item) => item.id === log.varietalId)?.name ?? "Varietal";
  if (log.scope === "valve") return displayValveName(activeValves(doc).find((item) => item.id === log.valveId)?.name ?? "Valve");
  if (log.scope === "vines") return `${log.cells.length} vines`;
  return "Field";
}

function shrinkPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("That photo could not be read."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("That photo could not be read."));
      image.onload = () => {
        const scale = Math.min(1, 800 / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) { reject(new Error("This phone could not shrink the photo.")); return; }
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL("image/jpeg", 0.6);
        if (data.length > 180_000) reject(new Error("That photo is still too large."));
        else resolve(data);
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function SoilSheet({ doc, editor, today, onClose, onOp }: { doc: FieldDoc; editor: boolean; today: string; onClose: () => void; onOp: Send }) {
  const rows = activeVarietals(doc);
  const [kind, setKind] = useState<SoilEntry["kind"]>("soil");
  const [entryMode, setEntryMode] = useState<"sample" | "fert">("sample");
  const [date, setDate] = useState(today);
  const [varietalId, setVarietalId] = useState("");
  const [lab, setLab] = useState("");
  const [note, setNote] = useState("");
  const [product, setProduct] = useState("");
  const [lb, setLb] = useState("");
  const [fertDate, setFertDate] = useState(today);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<string | null>(null);
  const saveSample = () => {
    const entry: SoilEntry = { id: crypto.randomUUID(), date, kind, varietalId, lab: lab.trim(), note: note.trim() };
    const result = onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "soil.upsert", baseVersion: doc.version, entry });
    setError(result.ok ? "" : result.reason ?? "Not saved");
  };
  const saveFert = () => {
    const entry: FertilizerEntry = { id: crypto.randomUUID(), date: fertDate, product: product.trim(), lbNPerAcre: Number(lb), varietalId, note: note.trim() };
    const result = onOp({ id: crypto.randomUUID(), fieldId: doc.id, type: "fert.upsert", baseVersion: doc.version, entry });
    setError(result.ok ? "" : result.reason ?? "Not saved");
  };
  return (
    <Sheet
      title="Soil and fertilizer"
      onClose={onClose}
      readOnly={!editor}
      footer={editor ? (
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button>
          <button type="button" className="btn btn-primary btn-lg" onClick={entryMode === "sample" ? saveSample : saveFert}>Save</button>
        </>
      ) : undefined}
    >
      <div className="seg">
        <button type="button" className={entryMode === "sample" ? "on" : ""} onClick={() => setEntryMode("sample")}>Sample</button>
        <button type="button" className={entryMode === "fert" ? "on" : ""} onClick={() => setEntryMode("fert")}>Fertilizer</button>
      </div>
      {entryMode === "fert" ? (
        <>
          <label className="stack"><span className="field-label">Date</span><DateField value={fertDate} onChange={setFertDate} /></label>
          <label className="stack"><span className="field-label">Product</span><input className="field-input" value={product} onChange={(event) => setProduct(event.target.value)} /></label>
          <label className="stack"><span className="field-label">lb N per acre</span><input className="field-input" inputMode="decimal" value={lb} onChange={(event) => setLb(event.target.value)} /></label>
        </>
      ) : (
        <>
          <Choice label="Sample" value={kind} options={[["soil", "Soil"], ["petiole", "Petiole"]]} disabled={!editor} onChange={(value) => setKind(value as SoilEntry["kind"])} />
          <label className="stack"><span className="field-label">Date</span><DateField value={date} onChange={setDate} /></label>
          <label className="stack"><span className="field-label">Lab reference</span><input className="field-input" value={lab} onChange={(event) => setLab(event.target.value)} /></label>
        </>
      )}
      <label className="stack"><span className="field-label">Note</span><input className="field-input" value={note} onChange={(event) => setNote(event.target.value)} /></label>
      {error ? <p className="note warn">{error}</p> : null}
      <h3 className="section">Soil and petiole samples</h3>
      <ul className="plain">
        {doc.soils.slice().reverse().map((entry) => (
          <li key={entry.id} className="rowcard"><strong>{entry.kind === "soil" ? "Soil" : "Petiole"}</strong><span className="t-caption">{formatDay(entry.date)}{entry.lab ? ` · ${entry.lab}` : ""}</span></li>
        ))}
      </ul>
      <h3 className="section">Fertilizer</h3>
      <ul className="plain">
        {doc.fertilizers.slice().reverse().map((entry) => (
          <li key={entry.id} className="rowcard"><strong>{entry.product}</strong><span className="t-caption">{formatDay(entry.date)} · {entry.lbNPerAcre} lb N/ac</span></li>
        ))}
      </ul>
    </Sheet>
  );
}

function Choice({ label, value, options, disabled, onChange }: { label: string; value: string; options: [string, string][]; disabled: boolean; onChange: (value: string) => void }) {
  return (
    <div className="stack">
      <span className="field-label">{label}</span>
      <div className="seg" role="group" aria-label={label}>
        {options.map(([id, name]) => (
          <button key={id} type="button" disabled={disabled} aria-pressed={id === value} className={id === value ? "on" : ""} onClick={() => onChange(id)}>{name}</button>
        ))}
      </div>
    </div>
  );
}

function Select({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return (
    <label className="stack">
      <span className="field-label">{label}</span>
      <select className="field-input" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([id, name]) => <option key={id || "blank"} value={id}>{name}</option>)}
      </select>
    </label>
  );
}
