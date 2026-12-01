import { useState } from "react";
import { pickId, pickOn } from "@/lib/field/harvest-picks";
import { seasonOf } from "@/lib/field/budget";
import { activeVarietals } from "@/lib/field/doc";
import { harvestIssues, plantedSnapshot, tenthsFromBrix } from "@/lib/field/season";
import type { FieldDoc, HarvestRecord as PickRecord, Op, RipenessSample } from "@/lib/field/types";
import { formatDay } from "@/lib/field/units";
import { Confirm } from "./panels";

type Unit = "tons" | "tpa";

function latestPick(doc: FieldDoc, scope: string, season: number): PickRecord | undefined {
  return doc.harvests
    .filter((row) => (row.varietalId || "") === scope && row.date && seasonOf(row.date, doc.lat) === season)
    .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
}

function brixField(tenths: number | null | undefined): string {
  return tenths == null ? "" : (tenths / 10).toFixed(1);
}

function linkedSample(doc: FieldDoc, harvestId: string, date: string, varietalId: string): RipenessSample | undefined {
  const byId = doc.ripeness.find((s) => s.id === `ripe-${harvestId}`);
  if (byId) return byId;
  return doc.ripeness.find(
    (s) => s.date === date && (s.varietalId || "") === varietalId && s.method === "harvest"
  );
}

function qualityOpen(sample: RipenessSample | undefined): boolean {
  if (!sample) return false;
  return sample.yan != null || sample.ph != null || sample.ta != null;
}

/** Record this season's pick for the field or one varietal. Stored as tons on the harvest record. */
export function HarvestRecord(props: {
  doc: FieldDoc;
  season: number;
  today: string;
  onCommit?: (op: Op) => unknown;
}) {
  const varietals = activeVarietals(props.doc);
  const current = seasonOf(props.today, props.doc.lat);
  const writable = props.season === current && !!props.onCommit;
  const [scope, setScope] = useState("");
  const seeded = latestPick(props.doc, "", props.season);
  const seededSample = seeded ? linkedSample(props.doc, seeded.id, seeded.date, seeded.varietalId) : undefined;
  const [date, setDate] = useState(seeded?.date ?? props.today);
  const [unit, setUnit] = useState<Unit>("tons");
  const [amount, setAmount] = useState(seeded ? String(seeded.tons) : "");
  const [brix, setBrix] = useState(brixField(seeded?.brixTenths));
  const [yan, setYan] = useState(seededSample?.yan != null ? String(seededSample.yan) : "");
  const [ph, setPh] = useState(seededSample?.ph != null ? String(seededSample.ph) : "");
  const [ta, setTa] = useState(seededSample?.ta != null ? String(seededSample.ta) : "");
  const [note, setNote] = useState(seeded?.note ?? "");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [ask, setAsk] = useState<string | null>(null);
  const [qualityOpenState, setQualityOpen] = useState(qualityOpen(seededSample));
  const snap = plantedSnapshot(props.doc, scope);
  const acres = snap.acres;
  const picks = props.doc.harvests
    .filter((row) => row.date && seasonOf(row.date, props.doc.lat) === props.season)
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  function load(nextScope: string) {
    const existing = latestPick(props.doc, nextScope, props.season);
    const sample = existing ? linkedSample(props.doc, existing.id, existing.date, existing.varietalId) : undefined;
    setDate(existing?.date ?? props.today);
    setAmount(existing ? String(existing.tons) : "");
    setUnit("tons");
    setBrix(brixField(existing?.brixTenths));
    setYan(sample?.yan != null ? String(sample.yan) : "");
    setPh(sample?.ph != null ? String(sample.ph) : "");
    setTa(sample?.ta != null ? String(sample.ta) : "");
    setNote(existing?.note ?? "");
    setQualityOpen(qualityOpen(sample));
    setSaved("");
    setError("");
  }

  function save() {
    if (!writable || !props.onCommit) return;
    const raw = Number(amount);
    if (!amount.trim() || !Number.isFinite(raw) || raw <= 0) {
      setError(unit === "tpa" ? "Enter tons per acre above 0." : "Enter tons above 0.");
      return;
    }
    if (unit === "tpa" && !(acres > 0)) {
      setError("This scope has no planted acres, so tons per acre cannot be converted.");
      return;
    }
    const tons = unit === "tpa" ? raw * acres : raw;
    if (tons > 10000) {
      setError("Tons must be above 0 and at most 10,000.");
      return;
    }
    let yanValue: number | null = null;
    if (yan.trim()) {
      const parsed = Number(yan);
      if (!Number.isFinite(parsed)) {
        setError("YAN must be a number, or blank.");
        return;
      }
      yanValue = parsed;
    }
    let phValue: number | null = null;
    if (ph.trim()) {
      const parsed = Number(ph);
      if (!Number.isFinite(parsed) || parsed < 2 || parsed > 5) {
        setError("pH must be from 2 to 5, or blank.");
        return;
      }
      phValue = parsed;
    }
    let taValue: number | null = null;
    if (ta.trim()) {
      const parsed = Number(ta);
      if (!Number.isFinite(parsed)) {
        setError("TA must be a number, or blank.");
        return;
      }
      taValue = parsed;
    }
    let brixTenths: number | null = null;
    if (brix.trim()) {
      const parsed = tenthsFromBrix(Number(brix));
      if (parsed == null) {
        setError("Brix is 0 to 40, stored to a tenth.");
        return;
      }
      brixTenths = parsed;
    }
    const existing = pickOn(props.doc, scope, date);
    const record: PickRecord = {
      id: existing?.id ?? pickId(scope, date),
      date,
      varietalId: scope,
      tons,
      plantedAcres: existing ? existing.plantedAcres : snap.acres,
      plantedVines: existing ? existing.plantedVines : snap.vines,
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(brixTenths != null ? { brixTenths } : {}),
    };
    const reason = harvestIssues(props.doc, record);
    if (reason) {
      setError(reason);
      return;
    }
    const result = props.onCommit({
      id: crypto.randomUUID(),
      fieldId: props.doc.id,
      type: "harvest.upsert",
      baseVersion: props.doc.version,
      record,
    });
    if (result && typeof result === "object" && "ok" in result && (result as { ok: boolean }).ok === false) {
      setError((result as { reason?: string }).reason || "The harvest was not saved.");
      return;
    }
    const hasQuality = brixTenths != null || yanValue != null || phValue != null || taValue != null;
    const linkedId = `ripe-${record.id}`;
    const existingSample = linkedSample(props.doc, record.id, date, scope);
    if (hasQuality) {
      const sample: RipenessSample = {
        id: linkedId,
        date,
        varietalId: scope,
        brixTenths,
        ph: phValue,
        ta: taValue,
        berries: existingSample?.berries ?? null,
        method: "harvest",
        ...(yanValue != null ? { yan: yanValue } : {}),
      };
      const ripe = props.onCommit({
        id: crypto.randomUUID(),
        fieldId: props.doc.id,
        type: "ripeness.upsert",
        baseVersion: props.doc.version,
        sample,
      });
      if (ripe && typeof ripe === "object" && "ok" in ripe && (ripe as { ok: boolean }).ok === false) {
        setError((ripe as { reason?: string }).reason || "Juice quality was not saved.");
        return;
      }
    } else if (existingSample) {
      const del = props.onCommit({
        id: crypto.randomUUID(),
        fieldId: props.doc.id,
        type: "ripeness.delete",
        baseVersion: props.doc.version,
        sampleId: linkedId,
      });
      if (del && typeof del === "object" && "ok" in del && (del as { ok: boolean }).ok === false) {
        setError((del as { reason?: string }).reason || "Could not clear juice quality.");
        return;
      }
    }
    setError("");
    setSaved(scope ? (varietals.find((item) => item.id === scope)?.name || "Varietal") : "Whole field");
  }

  function remove(id: string) {
    if (!writable || !props.onCommit) return;
    const result = props.onCommit({
      id: crypto.randomUUID(),
      fieldId: props.doc.id,
      type: "harvest.delete",
      baseVersion: props.doc.version,
      recordId: id,
    });
    if (result && typeof result === "object" && "ok" in result && (result as { ok: boolean }).ok === false) {
      setError((result as { reason?: string }).reason || "The harvest was not deleted.");
      return;
    }
    const linkedId = `ripe-${id}`;
    if (props.doc.ripeness.some((s) => s.id === linkedId)) {
      props.onCommit({
        id: crypto.randomUUID(),
        fieldId: props.doc.id,
        type: "ripeness.delete",
        baseVersion: props.doc.version,
        sampleId: linkedId,
      });
    }
    setError("");
    if (latestPick(props.doc, scope, props.season)?.id === id) {
      setDate(props.today);
      setAmount("");
      setBrix("");
      setYan("");
      setPh("");
      setTa("");
      setNote("");
      setQualityOpen(false);
      setSaved("");
    }
  }

  return (
    <form className="sp-card" aria-label="Record harvest" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <header className="sp-card-head"><b>Harvest {props.season}</b></header>
      {writable ? (
        <>
          <p className="sp-meta">Date, tons, optional Brix. Juice quality stays tucked away until you want it.</p>
          <label className="sp-meta">Scope
            <select className="sp-select" aria-label="Harvest scope" value={scope} onChange={(event) => { setScope(event.target.value); load(event.target.value); }}>
              <option value="">Whole field</option>
              {varietals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="sp-meta">Date
            <input className="sp-input" type="date" aria-label="Harvest date" value={date} onChange={(event) => {
              const next = event.target.value;
              setDate(next);
              const existing = pickOn(props.doc, scope, next);
              if (existing) {
                const sample = linkedSample(props.doc, existing.id, existing.date, existing.varietalId);
                setAmount(String(existing.tons));
                setUnit("tons");
                setBrix(brixField(existing.brixTenths));
                setYan(sample?.yan != null ? String(sample.yan) : "");
                setPh(sample?.ph != null ? String(sample.ph) : "");
                setTa(sample?.ta != null ? String(sample.ta) : "");
                setNote(existing.note ?? "");
                setQualityOpen(qualityOpen(sample));
              } else {
                setAmount("");
                setBrix("");
                setYan("");
                setPh("");
                setTa("");
                setNote("");
                setQualityOpen(false);
              }
              setSaved("");
              setError("");
            }} />
          </label>
          <div className="sp-harvest-row">
            <select className="sp-select" aria-label="Harvest unit" value={unit} onChange={(event) => setUnit(event.target.value as Unit)}>
              <option value="tons">Tons</option>
              <option value="tpa">Tons per acre</option>
            </select>
          </div>
          {unit === "tpa" ? <p className="sp-meta">{acres > 0 ? `${acres.toFixed(2)} ac planted in this scope` : "No planted acres in this scope"}</p> : null}
          <div className="sp-tons-brix">
            <label className="sp-meta">TONS
              <input className="sp-input" inputMode="decimal" aria-label="Harvest amount" placeholder={unit === "tpa" ? "t/ac" : "Tons"} value={amount} onChange={(event) => setAmount(event.target.value)} />
            </label>
            <label className="sp-meta">BRIX
              <input className="sp-input" inputMode="decimal" aria-label="Harvest brix" placeholder="Optional" value={brix} onChange={(event) => setBrix(event.target.value)} />
            </label>
          </div>
          <button
            type="button"
            className="sp-quality-toggle"
            aria-expanded={qualityOpenState}
            onClick={() => setQualityOpen(!qualityOpenState)}
          >
            <span className="sp-plus">{qualityOpenState ? "−" : "+"}</span>
            YAN · pH · TA
          </button>
          {qualityOpenState ? (
            <div className="sp-quality-row">
              <label className="sp-meta">YAN <span className="sp-unit">mg N/L</span>
                <input className="sp-input" inputMode="decimal" aria-label="Harvest YAN" placeholder="Optional" value={yan} onChange={(event) => setYan(event.target.value)} />
              </label>
              <label className="sp-meta">Juice pH
                <input className="sp-input" inputMode="decimal" aria-label="Harvest pH" placeholder="Optional" value={ph} onChange={(event) => setPh(event.target.value)} />
              </label>
              <label className="sp-meta">TA <span className="sp-unit">g/L</span>
                <input className="sp-input" inputMode="decimal" aria-label="Harvest TA" placeholder="Optional" value={ta} onChange={(event) => setTa(event.target.value)} />
              </label>
            </div>
          ) : null}
          <label className="sp-meta">Note
            <input className="sp-input" aria-label="Harvest notes" maxLength={500} placeholder="Optional" value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          {error ? <p className="note warn">{error}</p> : null}
          {saved ? <p className="sp-meta">Saved {saved}. Plan shows Yield {props.season}.</p> : null}
          <button type="submit" className="sp-primary">Save harvest</button>
        </>
      ) : (
        <p className="sp-meta">Harvest is entered on the current season.</p>
      )}
      {picks.length ? picks.map((record) => {
        const name = record.varietalId ? varietals.find((item) => item.id === record.varietalId)?.name || "Varietal" : "Whole field";
        const bx = record.brixTenths == null ? "—" : (record.brixTenths / 10).toFixed(1);
        const sample = linkedSample(props.doc, record.id, record.date, record.varietalId);
        const quality = [
          sample?.yan != null ? `YAN ${sample.yan}` : null,
          sample?.ph != null ? `pH ${sample.ph}` : null,
          sample?.ta != null ? `TA ${sample.ta}` : null,
        ].filter(Boolean).join(" · ");
        return (
          <div key={record.id} className="sp-meta">
            <b>{name}</b> · {formatDay(record.date)} · {record.tons} t · {bx}
            {quality ? ` · ${quality}` : ""}
            {record.note?.trim() ? ` · ${record.note.trim()}` : ""}
            {writable ? <button type="button" className="sp-link" onClick={() => setAsk(record.id)}>Delete</button> : null}
          </div>
        );
      }) : null}
      {ask ? (
        <Confirm
          title="Delete this pick?"
          body="The tons come off the harvest list."
          onCancel={() => setAsk(null)}
          onConfirm={() => { const id = ask; setAsk(null); remove(id); }}
        />
      ) : null}
    </form>
  );
}
