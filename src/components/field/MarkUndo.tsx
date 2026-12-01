import React, { useEffect } from "react";
import { Undo2 } from "lucide-react";
export interface MarkEntry {
  keys: string[];
  before: string[];
}
interface Props {
  stack: MarkEntry[];
  onUndo: () => void;
}
export function MarkUndo({ stack, onUndo }: Props) {
  const enabled = stack.length > 0;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "z" && enabled) {
        e.preventDefault();
        onUndo();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, onUndo]);
  return (
    <button type="button" className="dock-icon" disabled={!enabled} onClick={onUndo} aria-label="Undo">
      <Undo2 size={18} />
    </button>
  );
}