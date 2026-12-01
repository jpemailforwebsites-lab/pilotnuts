import { useCallback, useId, useRef, useState } from "react";
import { nameFarm } from "@/lib/field/server";
import { readActiveFarmId } from "@/lib/field/account-scope";
import { readSkipIds, writeSkipIds } from "@/lib/field/account-scope";
import { useBackLayer } from "./use-back";
import "./name-farm.css";

type NameFarmResult = { ok: true; name: string; settings: unknown } | { ok: false; reason: string };

type Props = {
  farmId: string;
  uid: string;
  onClose: () => void;
  onNamed: (settings: unknown) => void;
};

function clean(name: string): string {
  return name.trim().slice(0, 60);
}

export function NameFarmSheet({ farmId, uid, onClose, onNamed }: Props) {
  const titleId = useId();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const startY = useRef<number | null>(null);

  const enabled = clean(value).length > 0 && !busy;

  const recordSkipAndClose = useCallback(() => {
    const skipped = readSkipIds(uid);
    if (!skipped.includes(farmId)) writeSkipIds(uid, [...skipped, farmId]);
    onClose();
  }, [farmId, uid, onClose]);

  useBackLayer("sheet", true, recordSkipAndClose);

  const onPointerDown = (e: React.PointerEvent) => {
    startY.current = e.clientY;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (startY.current != null && e.clientY - startY.current > 120) recordSkipAndClose();
    startY.current = null;
  };

  const submit = async () => {
    const name = clean(value);
    if (!name || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = (await nameFarm({ data: { name, farmId: readActiveFarmId(localStorage.getItem("fv.liveOwner") || "") } })) as NameFarmResult;
      if (res.ok) {
        const skipped = readSkipIds(uid);
        if (!skipped.includes(farmId)) writeSkipIds(uid, [...skipped, farmId]);
        onNamed(res.settings);
        onClose();
      } else {
        setError(res.reason === "View only" || res.reason === "Not saved" ? res.reason : "Not saved");
      }
    } catch {
      setError("Not saved");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={layerRef}
      className="name-farm-layer"
      role="presentation"
      onClick={(e) => { if (e.target === layerRef.current) recordSkipAndClose(); }}
    >
      <div
        className="name-farm-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="name-farm-handle" onPointerDown={onPointerDown} onPointerUp={onPointerUp} aria-hidden />
        <h2 id={titleId} className="name-farm-title">Name your farm</h2>
        <input
          className="name-farm-input"
          placeholder="Farm name"
          aria-label="Farm name"
          maxLength={60}
          autoCapitalize="words"
          autoComplete="off"
          enterKeyHint="done"
          value={value}
          disabled={busy}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && enabled) { e.preventDefault(); void submit(); } }}
        />
        <button type="button" className="name-farm-btn" disabled={!enabled} onClick={() => void submit()}>Create</button>
        {error && <p className="name-farm-error">{error}</p>}
      </div>
    </div>
  );
}
