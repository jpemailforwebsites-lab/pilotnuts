import React from "react";
interface Props {
  name: string;
  live: number;
  dead: number;
  onNewSite: () => void;
  onOpenField: () => void;
  showCounts?: boolean;
}
export function FieldHeader({ name, live, dead, onNewSite, onOpenField, showCounts = true }: Props) {
  return (
    <header style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, padding: "8px 12px" }}>
      <button
        type="button"
        onClick={onOpenField}
        style={{
          flex: "0 1 auto",
          minWidth: 0,
          maxWidth: "46%",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          background: "#0E0D0B",
          border: "1px solid #2a2a28",
          borderRadius: 16,
          padding: "6px 12px",
          color: "#C4A035",
        }}
      >
        {name} ⌄
      </button>
      {showCounts ? (
      <span style={{ flex: "0 0 auto", display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
        <span style={{ color: "#3D9A55" }}>● {live.toLocaleString("en-US")}</span>
        <span style={{ color: "#c45c4a" }}>● {dead.toLocaleString("en-US")}</span>
      </span>
      ) : null}
      <span style={{ flex: 1 }} />
      <button
        type="button"
        aria-label="New field"
        onClick={onNewSite}
        style={{
          width: 36,
          height: 36,
          borderRadius: 12,
          border: "1px solid #C4A035",
          color: "#C4A035",
          background: "transparent",
          flex: "0 0 auto",
        }}
      >
        +
      </button>
    </header>
  );
}
