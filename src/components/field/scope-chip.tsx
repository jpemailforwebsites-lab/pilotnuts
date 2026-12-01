import type { ReactNode } from "react";

function edge(color: string): string {
  return `color-mix(in srgb, ${color} 55%, #3a4034)`;
}

export function ScopeRow(props: { label: string; children: ReactNode }) {
  return (
    <div className="scope-row" role="group" aria-label={props.label}>
      {props.children}
    </div>
  );
}

/** Pill chip. Selected is solid gold. A dot keeps the varietal color. */
export function ScopeChip(props: {
  label: string;
  color?: string;
  pressed: boolean;
  dot?: boolean;
  className?: string;
  onClick: () => void;
}) {
  const color = props.color || "#d7d0c0";
  return (
    <button
      type="button"
      className={props.className ? `scope-chip ${props.className}` : "scope-chip"}
      aria-pressed={props.pressed}
      onClick={props.onClick}
      style={props.pressed ? undefined : { borderColor: edge(color) }}
    >
      {props.dot ? <i style={{ background: props.pressed ? "#1a1408" : color }} /> : null}
      {props.label}
    </button>
  );
}
