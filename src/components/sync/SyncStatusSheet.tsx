import React, { useState } from "react";
interface Props {
  state: "synced" | "syncing" | "offline" | "local";
  pending: number;
  conflictCount: number;
  onOpenConflicts: () => void;
  onClose: () => void;
}
export function SyncStatusSheet({ state, pending, conflictCount, onOpenConflicts, onClose }: Props) {
  const [showEmpty, setShowEmpty] = useState(false);
  const label = state === "synced" ? "Synced" : state === "syncing" ? (pending > 0 ? "Syncing" : "Syncing") : state === "local" ? "Local" : `Offline · ${pending} pending`;
  function openConflicts() {
    if (conflictCount > 0) {
      onOpenConflicts();
    } else {
      setShowEmpty(true);
    }
  }
  if (showEmpty) {
    return (
      <div className="sheet" role="dialog" aria-modal="true" style={{ background: "#0c100d", padding: 16, color: "#eeece4" }}>
        <h3>Conflicts</h3>
        <p className="t-caption">No conflicts</p>
        <button type="button" onClick={() => setShowEmpty(false)}>
          Back
        </button>
      </div>
    );
  }
  return (
    <div className="sheet" role="dialog" aria-modal="true" style={{ background: "#0c100d", padding: 16, color: "#eeece4" }}>
      <h3>{label}</h3>
      <p className="t-caption">Pending changes · {pending}</p>
      <button
        type="button"
        onClick={openConflicts}
        style={{
          display: "block",
          width: "100%",
          textAlign: "left",
          padding: 12,
          marginTop: 8,
          borderRadius: 10,
          border: "1px solid #C4A035",
          background: "transparent",
          color: "#C4A035",
        }}
      >
        Conflicts ({conflictCount})
      </button>
      <button type="button" onClick={onClose} style={{ marginTop: 12 }}>
        Close
      </button>
    </div>
  );
}
