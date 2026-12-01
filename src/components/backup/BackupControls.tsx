import { useRef, useState, type ChangeEvent } from "react";
import { DEVICE_KEY_LIST } from "@/lib/field/device-records";
import { WX_MODULE_KEY } from "@/lib/field/wx-module";
import { NOT_A_BACKUP, previewBackup, previewLine, type BackupPreview } from "@/lib/backup/restore-local";

interface Props {
  book: unknown;
  onRestore: (data: unknown) => void;
  exportLabel?: string;
  restoreLabel?: string;
  restore?: boolean;
  bare?: boolean;
}

export function downloadFarmBackup(book: unknown): string {
  const name = `farm-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const blob = new Blob([JSON.stringify(book, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
  return name;
}

function withDevice(book: unknown): unknown {
  const base = book && typeof book === "object" ? { ...(book as Record<string, unknown>) } : {};
  if (typeof localStorage === "undefined") return base;
  const device: Record<string, string> = {};
  for (const key of DEVICE_KEY_LIST) {
    const raw = localStorage.getItem(key);
    if (raw != null) device[key] = raw;
  }
  const wx = localStorage.getItem(WX_MODULE_KEY);
  return { ...base, device, ...(wx ? { wx } : {}) };
}

export function BackupControls({
  book,
  onRestore,
  exportLabel = "Export backup",
  restoreLabel = "Restore backup",
  restore = true,
  bare = false,
}: Props) {
  const [pending, setPending] = useState<unknown | null>(null);
  const [preview, setPreview] = useState<Extract<BackupPreview, { ok: true }> | null>(null);
  const [bad, setBad] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  function exportBackup() {
    downloadFarmBackup(book);
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        const looked = previewBackup(data, withDevice(book));
        if (!looked.ok) {
          setPending(null);
          setPreview(null);
          setBad(looked.reason);
          return;
        }
        setBad("");
        setPending(data);
        setPreview(looked);
      } catch {
        setPending(null);
        setPreview(null);
        setBad(NOT_A_BACKUP);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  function doRestore() {
    if (!pending || !preview) return;
    onRestore(pending);
    setPending(null);
    setPreview(null);
  }

  return (
    <div className={bare ? "backup-controls am-backup" : "backup-controls stack"} style={bare ? undefined : { marginTop: 16 }}>
      {bare ? null : <h3 className="section">Backup</h3>}
      <button type="button" className={bare ? "am-row" : "btn secondary"} onClick={exportBackup}>
        {exportLabel}
      </button>
      {restore ? (
        <button type="button" className={bare ? "am-row" : "btn secondary"} onClick={() => fileRef.current?.click()}>
          {restoreLabel}
        </button>
      ) : null}
      <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={onFile} />
      {bad ? <p className="bk-bad">{bad}</p> : null}
      {preview ? (
        <div role="dialog" aria-label="Restore backup" className="bk-preview">
          <p>Existing data is merged; nothing is deleted.</p>
          <p>{previewLine("Fields", preview.fields)}</p>
          <p>{previewLine("Sends", preview.sends)}</p>
          <p>{previewLine("Stock", preview.stock)}</p>
          <p>{previewLine("Reports", preview.reports)}</p>
          <div className="bk-actions">
            <button type="button" className="btn btn-primary" onClick={doRestore}>Restore</button>
            <button type="button" className="btn secondary" onClick={() => { setPending(null); setPreview(null); }}>Cancel</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}