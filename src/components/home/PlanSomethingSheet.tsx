import { useEffect, useState } from "react";
import type { FieldDoc } from "@/lib/field/types";
import { formatDay } from "@/lib/field/units";

export type PlanKind = "check" | "spray" | "labor" | "custom";
export type CheckKind = "petiole" | "soil" | "vigor";

export type CalendarPlan = {
  id: string;
  kind: PlanKind;
  check?: CheckKind;
  date: string;
  time?: string;
  varietalId?: string;
  repeatStage?: string;
  note?: string;
  title: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  doc: FieldDoc;
  today: string;
  seed?: { kind?: PlanKind; check?: CheckKind; date?: string };
  onAdd: (plan: CalendarPlan) => void;
};

export function planTitle(plan: { kind: PlanKind; check?: CheckKind; note?: string }): string {
  if (plan.kind === "check") {
    if (plan.check === "soil") return "Soil test";
    if (plan.check === "vigor") return "Vigor check";
    return "Petiole test";
  }
  if (plan.kind === "spray") return "Spray";
  if (plan.kind === "labor") return "Labor";
  const note = plan.note?.trim();
  return note || "Custom";
}

export function PlanSomethingSheet({ open, onClose, doc, today, seed, onAdd }: Props) {
  const [kind, setKind] = useState<PlanKind>(seed?.kind ?? "check");
  const [check, setCheck] = useState<CheckKind>(seed?.check ?? "petiole");
  const [date, setDate] = useState(seed?.date || today);
  const [time, setTime] = useState("");
  const [varietalId, setVarietalId] = useState("");
  const [repeat, setRepeat] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!open) return;
    setKind(seed?.kind ?? "check");
    setCheck(seed?.check ?? "petiole");
    setDate(seed?.date || today);
    setTime("");
    setVarietalId("");
    setRepeat("");
    setNote("");
  }, [open, today, seed?.kind, seed?.check, seed?.date]);

  if (!open) return null;

  const varietals = (doc.varietals ?? []).filter((row) => !row.deletedAt);

  const submit = () => {
    onAdd({
      id: crypto.randomUUID(),
      kind,
      check: kind === "check" ? check : undefined,
      date,
      time: time || undefined,
      varietalId: varietalId || undefined,
      repeatStage: repeat || undefined,
      note: note.trim() || undefined,
      title: planTitle({ kind, check, note }),
    });
  };

  return (
    <div className="plan-sheet-overlay" role="dialog" aria-label="Plan something">
      <div className="plan-sheet">
        <div className="plan-sheet-handle" />
        <h2>Plan something</h2>
        <p className="plan-field">{doc.name}</p>
        <div className="plan-kinds">
          {(["check", "spray", "labor", "custom"] as const).map((value) => (
            <button key={value} type="button" className={kind === value ? "is-on" : ""} onClick={() => setKind(value)}>
              {value[0].toUpperCase() + value.slice(1)}
            </button>
          ))}
        </div>
        {kind === "check" ? (
          <div className="plan-checks">
            {(["petiole", "soil", "vigor"] as const).map((value) => (
              <button key={value} type="button" className={check === value ? "is-on" : ""} onClick={() => setCheck(value)}>
                {value[0].toUpperCase() + value.slice(1)}
              </button>
            ))}
          </div>
        ) : null}
        <label className="plan-row">
          <span>DATE</span>
          <input type="date" value={date} aria-label={formatDay(date)} onChange={(event) => setDate(event.target.value)} />
        </label>
        <label className="plan-row">
          <span>TIME</span>
          <input type="time" value={time} onChange={(event) => setTime(event.target.value)} aria-label="Time, optional" />
        </label>
        <div className="plan-row">
          <span>VARIETAL</span>
          <div className="plan-chips">
            <button type="button" className={!varietalId ? "is-on" : ""} onClick={() => setVarietalId("")}>Whole field</button>
            {varietals.map((row) => (
              <button key={row.id} type="button" className={varietalId === row.id ? "is-on" : ""} onClick={() => setVarietalId(row.id)}>
                {row.name}
              </button>
            ))}
          </div>
        </div>
        <label className="plan-row">
          <span>REPEAT</span>
          <select value={repeat} onChange={(event) => setRepeat(event.target.value)}>
            <option value="">None</option>
            <option value="Bloom">At stage · Bloom</option>
            <option value="Veraison">At stage · Veraison</option>
            <option value="Harvest">At stage · Harvest</option>
          </select>
        </label>
        <label className="plan-row">
          <span>NOTE</span>
          <input type="text" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional" />
        </label>
        <div className="plan-actions">
          <p className="plan-hint">Shows as planned until you log it</p>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" className="is-gold" onClick={submit}>Add to calendar</button>
        </div>
      </div>
    </div>
  );
}
