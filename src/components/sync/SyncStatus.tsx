import React, { useEffect, useState } from "react";
import { currentStatus, subscribe, type SyncStatus as Status } from "../../lib/sync/client";
import { useSignedIn } from "../../lib/auth/safe-server";
import { loadConflicts } from "../../lib/sync/queue";
import { SyncStatusSheet } from "./SyncStatusSheet";
export function SyncStatus() {
  const signedIn = useSignedIn();
  const [s, setS] = useState<Status>(() => currentStatus(signedIn));
  const [open, setOpen] = useState(false);
  const [conflictCount, setConflictCount] = useState(0);
  useEffect(() => {
    setS(currentStatus(signedIn));
    return subscribe((next) => setS(signedIn ? next : currentStatus(false)));
  }, [signedIn]);
  useEffect(() => {
    const read = () => setConflictCount(loadConflicts().length);
    read();
    window.addEventListener("fv-outbox-conflict", read);
    return () => window.removeEventListener("fv-outbox-conflict", read);
  }, []);
  const color = s.state === "synced" ? "#3D9A55" : s.state === "syncing" ? "#C4A035" : "#9caf88";
  const label = s.state === "synced" ? "Synced" : s.state === "syncing" ? "Syncing" : `Offline · ${s.pending} pending`;
  return (
    <>
      <button type="button" aria-label={label} onClick={() => setOpen(true)} style={{ background: "none", border: "none", padding: 0 }}>
        <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", background: color }} />
      </button>
      {open ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(8,10,8,0.72)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div style={{ width: "100%", maxWidth: 520, maxHeight: "92dvh", overflow: "auto" }}>
            <SyncStatusSheet
              state={s.state}
              pending={s.pending}
              conflictCount={conflictCount}
              onOpenConflicts={() => {
                setOpen(false);
                window.dispatchEvent(new Event("fv-outbox-conflict"));
              }}
              onClose={() => setOpen(false)}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
