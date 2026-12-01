import type { CSSProperties } from "react";

export function ZeroSafeBar({
  parts,
}: {
  parts: { key: string; value: number; className: string; style?: CSSProperties }[];
}) {
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0);
  if (total <= 0) {
    return <span className="strip" aria-hidden="true" />;
  }
  return (
    <span className="strip" aria-hidden="true">
      {parts.map((p) => {
        const pct = (Math.max(0, p.value) / total) * 100;
        if (pct <= 0) return null;
        return <i key={p.key} className={p.className} style={{ width: `${pct}%`, ...p.style }} />;
      })}
    </span>
  );
}
