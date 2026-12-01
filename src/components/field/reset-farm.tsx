import { useEffect, useState } from "react";
import { Check, ChevronRight, RefreshCw, X } from "lucide-react";
import { downloadFarmBackup } from "@/components/backup/BackupControls";
import { cleanFarmName } from "@/lib/field/farm-name";
import { nameMatches, resetCandidates, resetCountLine, resetDeleteOps, type ResetField } from "@/lib/field/reset-farm";
import type { BookSettings, Op } from "@/lib/field/types";
import { useBackLayer } from "./use-back";

type Commit = (op: Op) => { ok: boolean; reason?: string };

export function ResetFarm({
  fields,
  settings,
  onSettings,
  onBackup,
  onCommit,
  onMoved,
}: {
  fields: ResetField[];
  settings: BookSettings;
  onSettings: (next: BookSettings) => void;
  onBackup?: () => unknown;
  onCommit: Commit;
  onMoved: (ids: string[]) => void;
}) {
  const live = resetCandidates(fields);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState("");
  const [failed, setFailed] = useState(false);
  const [typed, setTyped] = useState("");
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const farmName = settings.farmName ?? "";
  const named = farmName.trim().length > 0;
  useBackLayer("pop", open, () => setOpen(false));

  const saveBackup = () => {
    try {
      const saved = downloadFarmBackup(onBackup ? onBackup() : {});
      setFile(saved);
      setFailed(false);
    } catch {
      setFile("");
      setFailed(true);
    }
  };

  useEffect(() => {
    if (!open) return;
    saveBackup();
  }, [open]);

  if (live.length === 0) return null;

  const ready = !failed && file.length > 0 && nameMatches(typed, farmName);
  const reset = () => {
    const ops = resetDeleteOps(live, () => crypto.randomUUID());
    const done: string[] = [];
    for (const op of ops) {
      if (op.type !== "field.delete") continue;
      const result = onCommit(op);
      if (!result.ok) {
        setNote(result.reason || "Not saved");
        return;
      }
      done.push(op.fieldId);
    }
    onMoved(done);
    setOpen(false);
    setTyped("");
    setNote("");
  };
  const saveName = () => {
    const farmName = cleanFarmName(draft);
    if (!farmName) return;
    onSettings({ ...settings, farmName });
    setDraft("");
  };

  return (
    <>
      <button type="button" className="am-reset" onClick={() => { setNote(""); setOpen(true); }}>
        <RefreshCw size={18} />
        <b>Reset farm data</b>
        <ChevronRight size={16} />
      </button>
      {open ? (
        <div className="pp-scrim" onClick={() => setOpen(false)} role="presentation">
          <div className="pp-sheet rf-sheet" role="dialog" aria-label="Reset farm data" onClick={(event) => event.stopPropagation()}>
            <span className="am-grab" aria-hidden="true" />
            <header className="pp-sheet-head">
              <h2>Reset farm data</h2>
              <button type="button" className="pp-x" aria-label="Close" onClick={() => setOpen(false)}><X size={18} /></button>
            </header>
            <p className="rf-line">{resetCountLine(live.length)}</p>
            <button type="button" className="rf-backup" onClick={saveBackup}>
              {failed ? (
                <span>Backup failed. Tap to try again.</span>
              ) : file ? (
                <>
                  <span className="rf-check" aria-hidden="true"><Check size={16} /></span>
                  <span>
                    <b>Backup saved</b>
                    <small>{file}</small>
                  </span>
                </>
              ) : (
                <span>Saving backup…</span>
              )}
            </button>
            {named ? (
              <>
                <p className="rf-type">TYPE <b>{farmName}</b></p>
                <input className="rf-name" aria-label={`Type ${farmName}`} value={typed} onChange={(event) => setTyped(event.target.value)} />
              </>
            ) : (
              <>
                <p className="am-k">Name your farm</p>
                <input className="rf-name" aria-label="Name your farm" value={draft} maxLength={60} onChange={(event) => setDraft(event.target.value)} />
                <button type="button" className="rf-save" disabled={!cleanFarmName(draft)} onClick={saveName}>Save</button>
              </>
            )}
            {note ? <p className="pp-note">{note}</p> : null}
            <button type="button" className="rf-go" disabled={!ready} onClick={reset}>Reset</button>
          </div>
        </div>
      ) : null}
    </>
  );
}
