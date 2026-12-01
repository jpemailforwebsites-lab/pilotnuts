import { type CSSProperties } from "react";

const RAINBOW = ["#e74c3c", "#e67e22", "#f1c40f", "#2ecc71", "#3498db", "#9b59b6"];

export function TerraVineLogo({ insight = false, className = "" }: { insight?: boolean; className?: string }) {
  return (
    <span className={`tv-logo ${className}`} style={{ display: "inline-flex", alignItems: "baseline", gap: "0.35em", fontFamily: "ui-serif, Georgia, 'Times New Roman', serif", fontWeight: 600, lineHeight: 1, letterSpacing: "-0.02em" }}>
      <span
        className="tv-word"
        style={{
          background: "linear-gradient(90deg, #d4af37 0%, #c9a227 30%, #9caf88 70%, #3d9a55 100%)",
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          color: "transparent",
          fontSize: "1.15em",
        } as CSSProperties}
      >
        TerraVine
      </span>
      {insight ? (
        <span className="tv-insight" style={{ fontSize: "0.62em", letterSpacing: "0.12em", fontWeight: 700, display: "inline-flex" }}>
          {"INSIGHT".split("").map((ch, i) => (
            <span key={i} style={{ color: RAINBOW[i % RAINBOW.length] }}>
              {ch}
            </span>
          ))}
        </span>
      ) : null}
    </span>
  );
}
