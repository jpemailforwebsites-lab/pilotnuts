import React, { useEffect, useState } from "react";
interface Props {
  projectId: string;
  label?: string;
  tone?: "finish" | "bar";
  onUndo: (id: string) => void;
  onExpire: (id: string) => void;
}
export function FinishToast({ projectId, label, tone = "finish", onUndo, onExpire }: Props) {
  const [left, setLeft] = useState(6);
  useEffect(() => {
    const t = setInterval(() => {
      setLeft((n) => {
        if (n <= 1) {
          clearInterval(t);
          onExpire(projectId);
          return 0;
        }
        return n - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [projectId, onExpire]);
  if (tone === "bar") {
    return (
      <div className="hb-undo" role="status">
        <span>{label}</span>
        <button type="button" onClick={() => onUndo(projectId)}>UNDO</button>
      </div>
    );
  }
  return (
    <div role="status" style={{ position: "fixed", bottom: 80, left: 16, right: 16, background: "#0E0D0B", border: "1px solid #C4A035", borderRadius: 12, padding: 12, color: "#eeece4" }}>
      Finished · tap + to add another
      <button type="button" onClick={() => onUndo(projectId)} style={{ marginLeft: 12, color: "#C4A035", background: "none", border: "none" }}>
        Undo ({left}s)
      </button>
    </div>
  );
}