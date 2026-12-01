import { useEffect, useMemo, useState } from "react";
import { seasonOf } from "@/lib/field/budget";
import type { FieldDoc, NitrateUnits, Op, WaterSourceType, WaterTest } from "@/lib/field/types";
import { NITRATE_UNITS, WATER_SOURCE_TYPES } from "@/lib/field/types";
import { formatDay } from "@/lib/field/units";
import { waterTestIssues } from "@/lib/field/water-test";
import { Confirm, Sheet } from "./panels";

const SOURCE_LABEL: Record<WaterSourceType, string> = {
  well: "Well",
  city: "City",
  surface: "Surface",
  recycled: "Recycled",
  other: "Other",
};

const MORE: { key: MoreKey; label: string }[] = [
  { key: "ph", label: "pH" },
  { key: "ecDsM", label: "EC dS/m" },
  { key: "tdsPpm", label: "TDS ppm" },
  { key: "bicarbonateMeq", label: "Bicarbonate meq" },
  { key: "carbonateMeq", label: "Carbonate meq" },
  { key: "boronPpm", label: "Boron ppm" },
  { key: "chloridePpm", label: "Chloride ppm" },
  { key: "sodiumPpm", label: "Sodium ppm" },
  { key: "sar", label: "SAR" },
  { key: "nh4nPpm", label: "NH4-N ppm" },
];

type MoreKey = "ph" | "ecDsM" | "tdsPpm" | "bicarbonateMeq" | "carbonateMeq" | "boronPpm" | "chloridePpm" | "sodiumPpm" | "sar" | "nh4nPpm";

type Draft = {
  id: string;
  date: string;
  sourceType: WaterSourceType;
  sourceName: string;
  nitrate: string;
  units: NitrateUnits;
  labName: string;
  method: "" | "lab" | "meter";
  note: string;
  picked: boolean;
} & Record<MoreKey, string>;

function blank(date: string): Draft {
  return {
    id: crypto.randomUUID(),
    date,
    sourceType: "well",
    sourceName: "Well",
    nitrate: "",
    units: "NO3-N",
    labName: "",
    method: "",
    note: "",
    picked: false,
    ph: "",
    ecDsM: "",
    tdsPpm: "",
    bicarbonateMeq: "",
    carbonateMeq: "",
    boronPpm: "",
    chloridePpm: "",
    sodiumPpm: "",
    sar: "",
    nh4nPpm: "",
  };
}

function fromTest(test: WaterTest): Draft {
  const draft = blank(test.date);
  draft.id = test.id;
  draft.sourceType = test.sourceType;
  draft.sourceName = test.sourceName;
  draft.nitrate = String(test.nitratePpm);
  draft.units = test.nitrateUnits;
  draft.labName = test.labName ?? "";
  draft.method = test.method ?? "";
  draft.note = test.note ?? "";
  draft.picked = test.picked === true;
  for (const row of MORE) {
    const value = test[row.key];
    draft[row.key] = value == null ? "" : String(value);
  }
  return draft;
}

function optionalNum(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const next = Number(trimmed);
  return Number.isFinite(next) ? next : Number.NaN;
}

function toTest(draft: Draft): WaterTest {
  const test: WaterTest = {
    id: draft.id,
    date: draft.date,
    sourceType: draft.sourceType,
    sourceName: draft.sourceName.trim(),
    nitratePpm: Number(draft.nitrate),
    nitrateUnits: draft.units,
  };
  if (draft.labName.trim()) test.labName = draft.labName.trim();
  if (draft.method) test.method = draft.method;
  if (draft.note.trim()) test.note = draft.note.trim();
  for (const row of MORE) {
    const value = optionalNum(draft[row.key]);
    if (value != null) test[row.key] = value;
  }
  if (draft.picked) test.picked = true;
  return test;
}

export function WaterTests(props: {
  doc: FieldDoc;
  season: number;
  today: string;
  writable: boolean;
  onClose: () => void;
  onCommit?: (op: Op) => unknown;
}) {
  const tests = useMemo(
    () => (props.doc.waterTests ?? [])
      .filter((test) => seasonOf(test.date, props.doc.lat) === props.season)
      .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [props.doc, props.season],
  );
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    setDraft(null);
    setError("");
  }, [props.doc.id, props.season]);

  function edit(test?: WaterTest) {
    if (!props.writable) return;
    const next = test ? fromTest(test) : blank(props.today);
    setDraft(next);
    setError("");
  }

  function save() {
    if (!draft || !props.onCommit) return;
    const test = toTest(draft);
    const reason = waterTestIssues(test);
    if (reason) {
      setError(reason);
      return;
    }
    props.onCommit({
      id: crypto.randomUUID(),
      fieldId: props.doc.id,
      type: "waterTest.upsert",
      baseVersion: props.doc.version,
      test,
    });
    setDraft(null);
  }

  function remove() {
    if (!draft || !props.onCommit) return;
    props.onCommit({
      id: crypto.randomUUID(),
      fieldId: props.doc.id,
      type: "waterTest.delete",
      baseVersion: props.doc.version,
      testId: draft.id,
    });
    setAsk(false);
    setDraft(null);
  }

  const close = () => {
    if (draft) {
      setDraft(null);
      setError("");
      return;
    }
    props.onClose();
  };
  const [focus, setFocus] = useState<string | null>(null);
  const existing = draft ? tests.some((test) => test.id === draft.id) : false;

  return (
    <Sheet title="Water test" onClose={close} className="wt-sheet" backOnly aside={<span className="wt-year">{props.season}</span>}>
      {draft ? (
        <div className="wt-form">
          <div className="wt-methods" role="group" aria-label="How it was measured">
            <button type="button" aria-pressed={draft.method !== "meter"} onClick={() => setDraft({ ...draft, method: "lab" })}>Lab</button>
            <button type="button" aria-pressed={draft.method === "meter"} onClick={() => setDraft({ ...draft, method: "meter" })}>Pen or strip <em className="wt-badge">heads-up</em></button>
          </div>
          <div className="wt-pair">
            <label className="wt-line">
              <span>Date</span>
              <input type="date" value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} />
            </label>
            <label className="wt-line">
              <span>Source</span>
              <select value={draft.sourceType} onChange={(event) => {
                const sourceType = event.target.value as WaterSourceType;
                const label = SOURCE_LABEL[sourceType];
                const keep = draft.sourceName && !Object.values(SOURCE_LABEL).includes(draft.sourceName);
                setDraft({ ...draft, sourceType, sourceName: keep ? draft.sourceName : label });
              }}>
                {WATER_SOURCE_TYPES.map((id) => <option key={id} value={id}>{SOURCE_LABEL[id]}</option>)}
              </select>
            </label>
          </div>
          <div className="wt-nitrate">
            <label>
              <span>Nitrate</span>
              <input inputMode="decimal" value={draft.nitrate} onChange={(event) => setDraft({ ...draft, nitrate: event.target.value })} />
            </label>
            <span>ppm</span>
            <div className="wt-units" role="group" aria-label="Nitrate units">
              {NITRATE_UNITS.map((unit) => (
                <button key={unit} type="button" aria-pressed={draft.units === unit} onClick={() => setDraft({ ...draft, units: unit })}>{unit}</button>
              ))}
            </div>
          </div>
          <p className="wt-opt">Optional · skip any</p>
          <div className="wt-grid">
            <label className="wt-line"><span>pH</span><input inputMode="decimal" value={draft.ph} onChange={(event) => setDraft({ ...draft, ph: event.target.value })} /></label>
            <label className="wt-line"><span>EC</span><input inputMode="decimal" value={draft.ecDsM} onChange={(event) => setDraft({ ...draft, ecDsM: event.target.value })} /></label>
            <label className="wt-line"><span>B</span><input inputMode="decimal" value={draft.boronPpm} onChange={(event) => setDraft({ ...draft, boronPpm: event.target.value })} /></label>
            <label className="wt-line"><span>Cl</span><input inputMode="decimal" value={draft.chloridePpm} onChange={(event) => setDraft({ ...draft, chloridePpm: event.target.value })} /></label>
            <label className="wt-line"><span>Na</span><input inputMode="decimal" value={draft.sodiumPpm} onChange={(event) => setDraft({ ...draft, sodiumPpm: event.target.value })} /></label>
            <label className="wt-line"><span>SAR</span><input inputMode="decimal" value={draft.sar} onChange={(event) => setDraft({ ...draft, sar: event.target.value })} /></label>
            <label className="wt-line"><span>HCO3</span><input inputMode="decimal" value={draft.bicarbonateMeq} onChange={(event) => setDraft({ ...draft, bicarbonateMeq: event.target.value })} /></label>
            <label className="wt-line"><span>Lab</span><input value={draft.labName} onChange={(event) => setDraft({ ...draft, labName: event.target.value })} /></label>
            <label className="wt-line"><span>Note</span><input value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} /></label>
          </div>
          <button type="button" className="wt-pick" aria-pressed={draft.picked} onClick={() => setDraft({ ...draft, picked: !draft.picked })}>
            {draft.picked ? "Using this test" : "Use this test"}
          </button>
          {error ? <p className="wt-error">{error}</p> : null}
          <button type="button" className="wt-save" onClick={save}>Save</button>
          {existing ? <button type="button" className="wt-delete" onClick={() => setAsk(true)}>Delete</button> : null}
        </div>
      ) : (
        <div className="wt-list">
          {tests.length === 0 ? <p className="wt-empty">—</p> : tests.map((test) => {
            const shown = focus === test.id;
            const row = (
              <>
                <b>{test.sourceName}</b>
                <span>{formatDay(test.date)} · {SOURCE_LABEL[test.sourceType]}</span>
                <em>{test.nitratePpm} {test.nitrateUnits}</em>
              </>
            );
            return (
              <div key={test.id}>
                {props.writable ? (
                  <button type="button" className="wt-row" onClick={() => edit(test)}>{row}</button>
                ) : (
                  <button type="button" className="wt-row" aria-expanded={shown} onClick={() => setFocus(shown ? null : test.id)}>{row}</button>
                )}
                {!props.writable && shown ? (
                  <div className="wt-read">
                    <p><span>Lab</span><b>{test.labName || "—"}</b></p>
                    <p><span>Method</span><b>{test.method || "—"}</b></p>
                    <p><span>Note</span><b>{test.note || "—"}</b></p>
                    {MORE.map((item) => (
                      <p key={item.key}><span>{item.label}</span><b>{test[item.key] == null ? "—" : String(test[item.key])}</b></p>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
          {props.writable ? <button type="button" className="wt-add" onClick={() => edit()}>Add water test</button> : null}
        </div>
      )}
      {ask ? <Confirm title="Delete this water test?" body="The irrigation line drops this test." onCancel={() => setAsk(false)} onConfirm={remove} /> : null}
    </Sheet>
  );
}
