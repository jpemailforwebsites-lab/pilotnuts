import { useState } from "react";
import { Check } from "lucide-react";
import { scopeSummary } from "@/lib/field/season-plan";
import { varietalDisplayStage } from "@/lib/field/phenology";
import type { BookSettings, FieldDoc, Op, VigorPrompt, VigorRecord } from "@/lib/field/types";
import { acresToArea, areaSuffix } from "@/lib/field/units";
import { formatFixed } from "@/lib/field/math";
import {
  vigorCardLine,
  vigorFollowSub,
  vigorOpen,
  vigorPromptOf,
  vigorQueueLine,
  vigorRecord,
  vigorStatus,
  type VigorClass,
  type VigorRead,
} from "@/lib/field/vigor";
import { Sheet } from "./panels";

type Send = (op: Op) => unknown;

function rejected(result: unknown): string | null {
  if (result && typeof result === "object" && "ok" in result && (result as { ok: boolean }).ok === false) {
    return (result as { reason?: string }).reason || "Not saved";
  }
  return null;
}

function shrinkVigorPhoto(file: File): Promise<string> {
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
        if (!ctx) {
          reject(new Error("This phone could not shrink the photo."));
          return;
        }
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL("image/jpeg", 0.6);
        if (!data.startsWith("data:image/jpeg") || data.length > 180_000) reject(new Error("That photo is still too large."));
        else resolve(data);
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const CHOICES: { id: VigorClass; name: string; line: string; nLine: string }[] = [
  { id: "weak", name: "Didn't fill it", line: "Pale or small leaves, short shoots.", nLine: "Add 30-40 lb N/acre (drip)." },
  { id: "medium", name: "Filled it, some sun inside", line: "", nLine: "Maintenance 10-25 lb N/acre." },
  { id: "vigorous", name: "Overgrown", line: "Dense shade, more than 3 leaf layers, tips still growing at veraison.", nLine: "Skip N." },
];

export function VigorCaptureSheet(props: {
  doc: FieldDoc;
  varietalId: string;
  season: number;
  today: string;
  settings: BookSettings;
  onClose: () => void;
  onCommit?: Send;
}) {
  const varietal = props.doc.varietals.find((item) => item.id === props.varietalId);
  const open = vigorOpen(props.doc, props.varietalId, props.season, props.settings, props.today);
  const latest = vigorRecord(props.doc, props.varietalId, props.season, "veraison") ?? vigorRecord(props.doc, props.varietalId, props.season, "bloom");
  const read: VigorRead = open?.read ?? latest?.read ?? "bloom";
  const existing = vigorRecord(props.doc, props.varietalId, props.season, read);
  const [picked, setPicked] = useState<VigorClass | null>(existing?.vigor ?? null);
  const [tips, setTips] = useState<VigorRecord["tips"]>(existing?.tips ?? null);
  const [laterals, setLaterals] = useState<VigorRecord["laterals"]>(existing?.laterals ?? null);
  const [canopy, setCanopy] = useState<VigorRecord["canopy"]>(existing?.canopy ?? null);
  const [photos, setPhotos] = useState<string[]>(existing?.photos ?? []);
  const [error, setError] = useState("");
  const summary = scopeSummary(props.doc, props.varietalId);
  const area = acresToArea(summary.acres, props.settings.areaUnit);
  const acres = `${formatFixed(area, area >= 10 ? 1 : 2)} ${areaSuffix(props.settings.areaUnit)}`;
  const stage = varietalDisplayStage(props.doc, props.varietalId);

  const save = () => {
    if (!picked) return;
    if (!props.onCommit) {
      setError("Not saved");
      return;
    }
    const row: VigorRecord = {
      id: existing?.id ?? crypto.randomUUID(),
      varietalId: props.varietalId,
      season: props.season,
      date: existing?.date ?? props.today,
      read,
      vigor: picked,
      tips,
      laterals,
      canopy,
      photos,
      note: existing?.note ?? "",
      savedAt: new Date().toISOString(),
    };
    const reason = rejected(props.onCommit({
      id: crypto.randomUUID(),
      fieldId: props.doc.id,
      type: "vigor.upsert",
      baseVersion: props.doc.version,
      record: row,
    }));
    if (reason) {
      setError(reason);
      return;
    }
    props.onClose();
  };

  const remove = () => {
    if (!existing || !props.onCommit) return;
    const reason = rejected(props.onCommit({
      id: crypto.randomUUID(),
      fieldId: props.doc.id,
      type: "vigor.delete",
      baseVersion: props.doc.version,
      recordId: existing.id,
    }));
    if (reason) {
      setError(reason);
      return;
    }
    props.onClose();
  };

  return (
    <Sheet title="Vigor check" onClose={props.onClose} hug readOnly className="vg-sheet vg-capture">
      <div className="vg-who">
        <i style={{ background: varietal?.color || "#9caf88" }} />
        <b>{varietal?.name || "Varietal"}</b>
        <span>{acres} · {stage}</span>
      </div>
      <h3 className="vg-q">Last season, how well did this block fill the trellis?</h3>
      <div className="vg-choices">
        {CHOICES.map((choice) => (
          <button key={choice.id} type="button" className={picked === choice.id ? "vg-choice is-on" : "vg-choice"} onClick={() => setPicked(choice.id)}>
            <span>
              <b>{choice.name}</b>
              {choice.line ? <small>{choice.line}</small> : null}
              <small className="vg-n">{choice.nLine}</small>
            </span>
            {picked === choice.id ? <Check size={18} aria-hidden="true" /> : null}
          </button>
        ))}
      </div>
      <div className="vg-opt">
        <span>Quick checks</span>
        <span>optional</span>
      </div>
      <CheckRow label="Shoot tips" a="Growing" b="Stopped" value={tips} on="growing" off="stopped" onChange={setTips} />
      <CheckRow label="Laterals" a="Few" b="Many" value={laterals} on="few" off="many" onChange={setLaterals} />
      <CheckRow label="Canopy" a="Open" b="Closed" value={canopy} on="open" off="closed" onChange={setCanopy} />
      <label className="vg-photo">
        <span>Add photo <small>notebook only</small></span>
        <b>+</b>
        <input
          type="file"
          accept="image/*"
          aria-label="Add photo, notebook only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            void shrinkVigorPhoto(file).then((data) => {
              setPhotos((current) => [...current, data].slice(0, 2));
              setError("");
            }).catch((err: Error) => setError(err.message));
          }}
        />
      </label>
      {photos.length > 0 ? <p className="vg-photo-note">{photos.length === 1 ? "1 photo" : `${photos.length} photos`} · not used in the plan</p> : null}
      {error ? <p className="note warn">{error}</p> : null}
      <button type="button" className="vg-save" disabled={picked == null} onClick={save}>Save vigor</button>
      {existing ? <button type="button" className="vg-delete" onClick={remove}>Delete</button> : null}
    </Sheet>
  );
}

function CheckRow<T extends string>(props: {
  label: string;
  a: string;
  b: string;
  value: T | null;
  on: T;
  off: T;
  onChange: (next: T | null) => void;
}) {
  return (
    <div className="vg-check">
      <span>{props.label}</span>
      <span className="vg-pair">
        <button type="button" className={props.value === props.on ? "is-on" : ""} onClick={() => props.onChange(props.value === props.on ? null : props.on)}>{props.a}</button>
        <button type="button" className={props.value === props.off ? "is-on" : ""} onClick={() => props.onChange(props.value === props.off ? null : props.off)}>{props.b}</button>
      </span>
    </div>
  );
}

export function VigorSettingsSheet(props: {
  settings: BookSettings;
  onClose: () => void;
  onSave: (next: BookSettings) => void;
}) {
  const prompt = vigorPromptOf(props.settings);
  const [daysText, setDaysText] = useState(prompt.daysAfterBudbreak == null ? "" : String(prompt.daysAfterBudbreak));
  const [veraison, setVeraison] = useState(prompt.veraisonRead);
  const [error, setError] = useState("");
  const bloomMode = daysText.trim() === "";

  const save = () => {
    const raw = daysText.trim();
    let days: number | null = null;
    if (raw !== "") {
      if (!/^\d+$/.test(raw)) {
        setError("Use a whole number of days, or leave it empty.");
        return;
      }
      const next = Number(raw);
      if (next > 365) {
        setError("Days after budbreak stay at 365 or fewer.");
        return;
      }
      days = next;
    }
    const vigorPrompt: VigorPrompt = { stage: "Bloom", daysAfterBudbreak: days, veraisonRead: veraison };
    props.onSave({ ...props.settings, vigorPrompt });
  };

  return (
    <Sheet title="Vigor check" onClose={props.onClose} hug readOnly className="vg-sheet">
      <button type="button" className={bloomMode ? "vg-mode is-on" : "vg-mode"} onClick={() => { setDaysText(""); setError(""); }}>
        <b>Prompt at Bloom per varietal</b>
        <small>When the stage reaches Bloom</small>
      </button>
      <label className="vg-days">
        <span>Days after budbreak</span>
        <input
          inputMode="numeric"
          aria-label="Days after budbreak"
          value={daysText}
          placeholder=""
          onChange={(event) => { setDaysText(event.target.value); setError(""); }}
        />
      </label>
      <p className="vg-hint">Optional. Empty stays on Bloom. No number is assumed.</p>
      <button type="button" className="vg-switch" role="switch" aria-checked={veraison} onClick={() => setVeraison((value) => !value)}>
        <span>Second read at Veraison</span>
        <i className={veraison ? "is-on" : ""} />
      </button>
      {error ? <p className="note warn">{error}</p> : null}
      <button type="button" className="vg-save" onClick={save}>Save</button>
    </Sheet>
  );
}

export function VigorCheckCard(props: {
  doc: FieldDoc;
  season: number;
  today: string;
  settings: BookSettings;
  selectedId: string;
  onRate: (varietalId: string) => void;
}) {
  if (props.selectedId === "field") return null;
  const status = vigorStatus(props.doc, props.selectedId, props.season, props.settings, props.today);
  if (status.state !== "due") return null;
  const varietal = props.doc.varietals.find((item) => item.id === props.selectedId);
  const queue = props.doc.varietals.flatMap((item) => {
    if (item.deletedAt || item.id === props.selectedId) return [];
    const line = vigorQueueLine(props.doc, item.id, props.season, props.settings, props.today);
    return line ? [{ id: item.id, name: item.name, color: item.color, line }] : [];
  });
  return (
    <article className="vg-card">
      <header>
        <span className="vg-mark" aria-hidden="true"><i /><i /><i /></span>
        <b>Vigor check</b>
        <em>Due now</em>
      </header>
      <p>{vigorCardLine(props.doc, props.selectedId, props.season, props.settings, props.today)}</p>
      <button type="button" className="vg-rate" onClick={() => props.onRate(props.selectedId)}>Rate {varietal?.name || "varietal"} vigor</button>
      {queue.length > 0 ? (
        <ul>
          {queue.map((item) => (
            <li key={item.id}>
              <i style={{ background: item.color }} />
              <span>{item.name}</span>
              <small>{item.line}</small>
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}
