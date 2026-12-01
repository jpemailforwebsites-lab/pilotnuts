import { useState } from "react";
import { Grape, Sprout } from "lucide-react";
import { seasonOf } from "@/lib/field/budget";
import {
  advanceWithoutDate,
  budbreakPlan,
  harvestPlan,
  heavyPickHint,
  seasonHarvest,
  seasonPheno,
} from "@/lib/field/advance-mark";
import { activeVarietals } from "@/lib/field/doc";
import { harvestIssues, phenoIssues, plantedSnapshot, tenthsFromBrix } from "@/lib/field/season";
import type { BookSettings, FieldDoc, Op } from "@/lib/field/types";
import { formatDay, isDateOnly } from "@/lib/field/units";
import { vigorFollowSub } from "@/lib/field/vigor";
import { VigorSettingsSheet } from "./vigor-sheet";
import { Sheet, Confirm } from "./panels";

type Send = (op: Op) => unknown;

function rejected(result: unknown): string | null {
  if (result && typeof result === "object" && "ok" in result && (result as { ok: boolean }).ok === false) {
    return (result as { reason?: string }).reason || "Not saved";
  }
  return null;
}

function sendAll(onCommit: Send, ops: Op[]): string | null {
  for (const op of ops) {
    const reason = rejected(onCommit(op));
    if (reason) return reason;
  }
  return null;
}

export function BudbreakAdvanceSheet(props: {
  doc: FieldDoc;
  today: string;
  settings: BookSettings;
  advancedId: string;
  onClose: () => void;
  onCommit: Send;
  onAdvance: () => boolean;
  onSettings?: (next: BookSettings) => void;
}) {
  const { doc, today, advancedId } = props;
  const season = seasonOf(today, doc.lat);
  const varietals = activeVarietals(doc);
  const [rows, setRows] = useState<Record<string, { date: string; editing: boolean } | null>>(() => {
    const next: Record<string, { date: string; editing: boolean } | null> = {};
    for (const item of varietals) {
      const saved = seasonPheno(doc, item.id, "budbreak", season);
      if (saved) next[item.id] = { date: saved.date, editing: false };
      else if (item.id === advancedId) next[item.id] = { date: today, editing: false };
      else next[item.id] = null;
    }
    return next;
  });
  const [error, setError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);

  const save = () => {
    const marks: { varietalId: string; date: string }[] = [];
    for (const item of varietals) {
      const row = rows[item.id];
      if (!row) continue;
      if (!isDateOnly(row.date)) {
        setError("Pick a real date.");
        return;
      }
      marks.push({ varietalId: item.id, date: row.date });
    }
    const plan = budbreakPlan(doc, advancedId, marks, season, marks.map(() => crypto.randomUUID()));
    for (const entry of plan.entries) {
      const reason = phenoIssues(doc, entry);
      if (reason) {
        setError(reason);
        return;
      }
    }
    const failed = sendAll(props.onCommit, plan.entries.map((entry) => ({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "pheno.upsert" as const,
      baseVersion: doc.version,
      entry,
    })));
    if (failed) {
      setError(failed);
      return;
    }
    if (!props.onAdvance()) setError("Not saved");
  };

  const skipDate = () => {
    const plan = advanceWithoutDate(advancedId);
    if (plan.entries.length !== 0 || plan.stageVarietalId !== advancedId) return;
    if (!props.onAdvance()) setError("Not saved");
  };

  return (
    <Sheet title={`Budbreak · ${season}`} onClose={props.onClose} hug readOnly className="adv-sheet">
      <p className="adv-lead">Mark each varietal when about half its buds have opened.</p>
      <div>
        {varietals.map((item) => {
          const row = rows[item.id];
          return (
            <div key={item.id} className="adv-row">
              <i className="adv-dot" style={{ background: item.color }} />
              <span className="adv-name">{item.name}</span>
              {row == null ? (
                <button type="button" className="adv-seen" onClick={() => setRows((current) => ({ ...current, [item.id]: { date: today, editing: false } }))}>Seen today</button>
              ) : row.editing ? (
                <input className="adv-date-input" type="date" aria-label={`${item.name} budbreak`} value={row.date} onChange={(event) => setRows((current) => ({ ...current, [item.id]: { date: event.target.value, editing: true } }))} />
              ) : (
                <>
                  <span className="adv-date">{formatDay(row.date)}</span>
                  <button type="button" className="adv-edit" onClick={() => setRows((current) => ({ ...current, [item.id]: row ? { ...row, editing: true } : row }))}>Edit</button>
                </>
              )}
            </div>
          );
        })}
      </div>
      <aside className="adv-note is-set">
        <Sprout size={16} aria-hidden="true" />
        <span>
          <b>Vigor check follows</b>
          <small>{vigorFollowSub(props.settings)}</small>
        </span>
        <button type="button" className="adv-set" onClick={() => setSettingsOpen(true)}>Set</button>
      </aside>
      {settingsOpen ? (
        <VigorSettingsSheet
          settings={props.settings}
          onClose={() => setSettingsOpen(false)}
          onSave={(next) => {
            props.onSettings?.(next);
            setSettingsOpen(false);
          }}
        />
      ) : null}
      {error ? <p className="note warn">{error}</p> : null}
      <div className="adv-actions">
        <button type="button" className="adv-save" onClick={save}>Save and advance to Budbreak</button>
        <button type="button" className="adv-plain" onClick={skipDate}>Advance without a date</button>
      </div>
    </Sheet>
  );
}

type HarvestRow =
  | { mode: "saved"; tons: number; date: string; brix: string; note: string }
  | { mode: "edit"; tons: string; date: string; brix: string; note: string }
  | { mode: "idle" }
  | { mode: "skip" };

function brixField(tenths: number | null | undefined): string {
  return tenths == null ? "" : (tenths / 10).toFixed(1);
}

export function HarvestAdvanceSheet(props: {
  doc: FieldDoc;
  today: string;
  advancedId: string;
  onClose: () => void;
  onCommit: Send;
  onAdvance: () => boolean;
}) {
  const { doc, today, advancedId } = props;
  const season = seasonOf(today, doc.lat);
  const varietals = activeVarietals(doc);
  const [rows, setRows] = useState<Record<string, HarvestRow>>(() => {
    const next: Record<string, HarvestRow> = {};
    for (const item of varietals) {
      const saved = seasonHarvest(doc, item.id, season);
      next[item.id] = saved
        ? { mode: "saved", tons: saved.tons, date: saved.date, brix: brixField(saved.brixTenths), note: saved.note ?? "" }
        : { mode: "idle" };
    }
    return next;
  });
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<string | null>(null);

  const save = () => {
    const marks: { varietalId: string; date: string; tons: number; brixTenths: number | null; note: string }[] = [];
    for (const item of varietals) {
      const row = rows[item.id];
      if (!row || row.mode !== "edit") continue;
      const tons = Number(row.tons);
      if (!row.tons.trim() || !Number.isFinite(tons) || tons <= 0 || tons > 10000) {
        setError(tons > 10000 ? "Tons must be above 0 and at most 10,000." : "Tons must be above 0.");
        return;
      }
      if (!isDateOnly(row.date)) {
        setError("Pick a real date.");
        return;
      }
      let brixTenths: number | null = null;
      if (row.brix.trim()) {
        const parsed = tenthsFromBrix(Number(row.brix));
        if (parsed == null) {
          setError("Brix is 0 to 40, stored to a tenth.");
          return;
        }
        brixTenths = parsed;
      }
      marks.push({ varietalId: item.id, date: row.date, tons, brixTenths, note: row.note.trim() });
    }
    const plan = harvestPlan(doc, advancedId, marks, season, marks.map(() => crypto.randomUUID()));
    if (plan.stageVarietalId !== advancedId) return;
    for (const record of plan.records) {
      const reason = harvestIssues(doc, record);
      if (reason) {
        setError(reason);
        return;
      }
    }
    const failed = sendAll(props.onCommit, plan.records.map((record) => ({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "harvest.upsert" as const,
      baseVersion: doc.version,
      record,
    })));
    if (failed) {
      setError(failed);
      return;
    }
    if (!props.onAdvance()) setError("Not saved");
  };

  return (
    <Sheet title={`Harvest · ${season}`} onClose={props.onClose} hug readOnly className="adv-sheet">
      <p className="adv-lead">Tons picked per varietal. Carried into next season's plan.</p>
      <div>
        {varietals.map((item) => {
          const row = rows[item.id] ?? { mode: "idle" as const };
          const snap = plantedSnapshot(doc, item.id);
          const hint = row.mode === "saved"
            ? heavyPickHint({ tons: row.tons, plantedAcres: snap.acres, plantedVines: snap.vines })
            : row.mode === "edit" && Number(row.tons) > 0
              ? heavyPickHint({ tons: Number(row.tons), plantedAcres: snap.acres, plantedVines: snap.vines })
              : "";
          return (
            <div key={item.id} className="adv-row">
              <i className="adv-dot" style={{ background: item.color }} />
              <span className="adv-name">{item.name}</span>
              {row.mode === "saved" ? (
                <>
                  <span className="adv-date">{String(row.tons)} t{row.brix ? ` · ${row.brix}` : ""}</span>
                  {hint ? <span className="adv-hint">{hint}</span> : null}
                  <button type="button" className="adv-edit" onClick={() => setRows((current) => ({ ...current, [item.id]: { mode: "edit", tons: String(row.tons), date: row.date, brix: row.brix, note: row.note } }))}>Edit</button>
                  <button type="button" className="adv-skip" onClick={() => setAsk(item.id)}>Delete</button>
                </>
              ) : row.mode === "edit" ? (
                <>
                  <input className="adv-date-input" type="date" aria-label={`${item.name} pick date`} value={row.date} onChange={(event) => setRows((current) => ({ ...current, [item.id]: { mode: "edit", tons: row.tons, date: event.target.value, brix: row.brix, note: row.note } }))} />
                  <input className="adv-input" inputMode="decimal" aria-label={`${item.name} tons`} value={row.tons} onChange={(event) => setRows((current) => ({ ...current, [item.id]: { mode: "edit", tons: event.target.value, date: row.date, brix: row.brix, note: row.note } }))} />
                  <span className="adv-unit">t</span>
                  <input className="adv-input" inputMode="decimal" aria-label={`${item.name} brix`} placeholder="Brix" value={row.brix} onChange={(event) => setRows((current) => ({ ...current, [item.id]: { mode: "edit", tons: row.tons, date: row.date, brix: event.target.value, note: row.note } }))} />
                  <input className="adv-input adv-pick-note" aria-label={`${item.name} note`} placeholder="Note" maxLength={500} value={row.note} onChange={(event) => setRows((current) => ({ ...current, [item.id]: { mode: "edit", tons: row.tons, date: row.date, brix: row.brix, note: event.target.value } }))} />
                  {hint ? <span className="adv-hint">{hint}</span> : null}
                  <button type="button" className="adv-skip" onClick={() => setRows((current) => ({ ...current, [item.id]: { mode: "skip" } }))}>Skip</button>
                </>
              ) : row.mode === "skip" ? (
                <>
                  <span className="adv-unit">Skipped</span>
                  <button type="button" className="adv-add" onClick={() => setRows((current) => ({ ...current, [item.id]: { mode: "edit", tons: "", date: today, brix: "", note: "" } }))}>Add tons</button>
                </>
              ) : (
                <>
                  <button type="button" className="adv-skip" onClick={() => setRows((current) => ({ ...current, [item.id]: { mode: "skip" } }))}>Skip</button>
                  <button type="button" className="adv-add" onClick={() => setRows((current) => ({ ...current, [item.id]: { mode: "edit", tons: "", date: today, brix: "", note: "" } }))}>Add tons</button>
                </>
              )}
            </div>
          );
        })}
      </div>
      <aside className="adv-note">
        <Grape size={16} aria-hidden="true" />
        <span>
          <b>Shows on {season + 1} Plan as Yield {season}</b>
          <small>Skipped varietals stay on Crop says</small>
        </span>
      </aside>
      {error ? <p className="note warn">{error}</p> : null}
      <div className="adv-actions">
        <button type="button" className="adv-save" onClick={save}>Save and advance to Harvest</button>
      </div>
      {ask ? (
        <Confirm
          title="Delete this pick?"
          body="The tons come off the harvest list."
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            const varietalId = ask;
            setAsk(null);
            const saved = seasonHarvest(doc, varietalId, season);
            if (!saved) {
              setRows((current) => ({ ...current, [varietalId]: { mode: "idle" } }));
              return;
            }
            const failed = rejected(props.onCommit({
              id: crypto.randomUUID(),
              fieldId: doc.id,
              type: "harvest.delete",
              baseVersion: doc.version,
              recordId: saved.id,
            }));
            if (failed) {
              setError(failed);
              return;
            }
            setRows((current) => ({ ...current, [varietalId]: { mode: "idle" } }));
          }}
        />
      ) : null}
    </Sheet>
  );
}
