// Soil texture module (texture-r2)
// Texture tests stay separate from other field tests. Only a real sand/silt/clay
// reading plots a point. A class name alone never invents percentages.

import { useState } from "react";
import { TextureTriangle } from "@/components/soil/TextureTriangle";
import type { TextureResult } from "@/lib/field/soil-texture";

const GOLD = "#C9A227";
const BG = "#0c0e0c";
const TEXT = "#eeece4";
const MUTED = "#9aa496";
const GREEN = "#3D9A55";

export type VarietalMeaning = {
  headline: string;
  sub: string;
};

export const IMPROVEMENT_TIPS = [
  { id: "om", rank: 1, name: "Organic matter", cost: "CHEAP" as const },
  { id: "cover", rank: 2, name: "Cover crops", cost: "CHEAP" as const },
  { id: "berms", rank: 3, name: "Berms / raised rows", cost: "MID" as const },
  { id: "drain", rank: 4, name: "Drainage", cost: "COSTLY" as const },
  { id: "rootstock", rank: 5, name: "Rootstock · new plantings", cost: "COSTLY" as const },
];

export type TextureTip = (typeof IMPROVEMENT_TIPS)[number];

function measuredPoint(texture: TextureResult | null): { sand: number; silt: number; clay: number } | null {
  if (!texture) return null;
  if (typeof texture.sand !== "number" || typeof texture.silt !== "number" || typeof texture.clay !== "number") return null;
  return { sand: texture.sand, silt: texture.silt, clay: texture.clay };
}

function ternaryToXY(sand: number, silt: number, clay: number, size = 280): { x: number; y: number } {
  const side = size;
  const height = (Math.sqrt(3) / 2) * side;
  const x = (silt * side + (clay * side) / 2) / 100;
  const y = height - (clay * height) / 100;
  return { x, y };
}

function classPolygon(className: string, size = 280): string | null {
  if (className.toLowerCase().includes("clay loam") && !className.toLowerCase().includes("sandy") && !className.toLowerCase().includes("silty")) {
    const pts = [
      ternaryToXY(30, 30, 40, size),
      ternaryToXY(20, 40, 40, size),
      ternaryToXY(20, 53, 27, size),
      ternaryToXY(45, 28, 27, size),
    ];
    return pts.map((p) => `${p.x},${p.y}`).join(" ");
  }
  return null;
}

function centroid(points: string): { x: number; y: number } | null {
  const pts = points.split(" ").map((pair) => pair.split(",").map(Number));
  if (!pts.length || pts.some((pair) => pair.length < 2 || pair.some((n) => !Number.isFinite(n)))) return null;
  const x = pts.reduce((sum, pair) => sum + pair[0], 0) / pts.length;
  const y = pts.reduce((sum, pair) => sum + pair[1], 0) / pts.length;
  return { x, y };
}

export function SoilTextureCard({
  texture,
  onOpen,
}: {
  texture?: TextureResult | null;
  onOpen: () => void;
}) {
  const classLabel = texture?.className || "Not tested";
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full flex items-center gap-3 p-4 rounded-2xl border bg-[#161814] active:opacity-90"
      style={{ minHeight: 72, borderColor: "#3a3a32", textAlign: "left", display: "flex", alignItems: "center", gap: 12, width: "100%", padding: 16, borderRadius: 16, background: "#161814" }}
    >
      <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ border: `1px solid ${GOLD}` }}>
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <path d="M9 2 L16 15 H2 Z" stroke={GOLD} strokeWidth="1.4" fill="none" />
        </svg>
      </div>
      <div className="flex-1 text-left">
        <div className="text-[15px] font-semibold" style={{ color: TEXT }}>Soil texture</div>
        <div className="text-[13px] mt-0.5" style={{ color: MUTED }}>
          {texture ? classLabel : "Not tested"}
        </div>
      </div>
      <div className="text-[13px] font-medium flex items-center gap-1" style={{ color: GOLD }}>
        Open <span aria-hidden="true">▸</span>
      </div>
    </button>
  );
}

export function TextureEmpty({ onStart }: { onStart: () => void }) {
  return (
    <div className="rounded-2xl border-2 border-dashed p-8 text-center" style={{ borderColor: "#3a3a32" }}>
      <div className="mx-auto mb-4 w-16 h-14 opacity-40">
        <svg width="64" height="56" viewBox="0 0 64 56" aria-hidden="true">
          <path d="M32 4 L60 52 H4 Z" stroke={GOLD} strokeWidth="1.5" strokeDasharray="4 3" fill="none" />
        </svg>
      </div>
      <div className="text-[18px] font-semibold mb-2" style={{ color: GOLD }}>Soil texture</div>
      <p className="text-[13px] leading-snug mb-5" style={{ color: MUTED }}>
        Texture leads the table. Run a jar or feel test to unlock your spectrum and path tips.
      </p>
      <button
        type="button"
        onClick={onStart}
        className="px-8 py-3 rounded-xl text-[15px] font-semibold"
        style={{ background: GOLD, color: "#111" }}
      >
        Start texture test
      </button>
      <p className="text-[11px] mt-3" style={{ color: MUTED }}>Treated apart from other field tests</p>
    </div>
  );
}

export function SoilTextureModule({
  texture,
  varietal = "Cabernet",
  meaning,
  sourceNote = "jar / feel",
  sample = false,
  planned,
  onAdd,
  onTestAgain,
  onOpenPlan,
  onBack,
}: {
  texture: TextureResult | null;
  varietal?: string;
  meaning?: VarietalMeaning;
  sourceNote?: string;
  sample?: boolean;
  planned?: Record<string, boolean>;
  onAdd?: (tip: TextureTip) => void;
  onTestAgain: () => void;
  onOpenPlan: () => void;
  onBack: () => void;
}) {
  const [localPlan, setLocalPlan] = useState<Record<string, boolean>>({});
  const point = texture ? measuredPoint(texture) : null;

  const meaningText = meaning || {
    headline: texture
      ? texture.className.toLowerCase().includes("clay")
        ? `Clay holds water · ${varietal} wants drain`
        : `${texture.className} · ${varietal}`
      : "",
    sub: "What it means for this varietal · sample case",
  };

  return (
    <div className="min-h-full pb-8" style={{ background: BG, color: TEXT }}>
      <header className="flex items-center gap-3 px-4 pt-3 pb-2" style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px 8px" }}>
        <button type="button" onClick={onBack} className="w-8 h-8 flex items-center justify-center text-[18px]" aria-label="Back" style={{ color: TEXT, background: "transparent", border: 0 }}>
          ‹
        </button>
        <h1 className="text-[20px] font-semibold flex-1 text-center -ml-8" style={{ color: GOLD }}>
          Soil texture
        </h1>
      </header>

      <div className="px-4">
        {texture ? (
          <>
            <div className="rounded-2xl border p-4 mb-3" style={{ borderColor: "#2a2c28", background: "#121410" }}>
              <div className="flex items-baseline gap-2 mb-3">
                <span className="text-[22px] font-semibold">{texture.className}</span>
                <span className="text-[13px]" style={{ color: MUTED }}>Class · {sourceNote}</span>
              </div>

              <TextureTriangle
                point={point ? {
                  sand: point.sand,
                  silt: point.silt,
                  clay: point.clay,
                  label: texture.className,
                } : null}
                classOnly={texture.className}
              />
            </div>

            {meaningText.headline ? (
              <div className="rounded-2xl p-3 mb-4 flex gap-3" style={{ border: "1px solid #3a3420", background: "#1a1814" }}>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ border: `1px solid ${GOLD}` }}>
                  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1 L13 12 H1 Z" stroke={GOLD} fill="none" strokeWidth="1.2" /></svg>
                </div>
                <div>
                  <div className="text-[14px] font-medium">{meaningText.headline}</div>
                  <div className="text-[12px] mt-0.5" style={{ color: MUTED }}>{meaningText.sub}</div>
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-between mb-2 px-1">
              <span className="text-[11px] tracking-widest" style={{ color: MUTED }}>IMPROVE TEXTURE PATH</span>
              <span className="text-[11px]" style={{ color: MUTED }}>Cheap → costly</span>
            </div>

            <div className="space-y-2 mb-4">
              {IMPROVEMENT_TIPS.map((tip) => {
                const added = planned ? planned[tip.id] === true : localPlan[tip.id] === true;
                return (
                  <div key={tip.id} className="flex items-center gap-3 p-3 rounded-2xl border" style={{ borderColor: "#2a2c28", background: "#121410", display: "flex", alignItems: "center", gap: 12, padding: 12, borderRadius: 16 }}>
                    <div className="w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-semibold" style={{ border: `1px solid ${GOLD}`, color: GOLD }}>
                      {tip.rank}
                    </div>
                    <div className="flex-1 text-[15px]">{tip.name}</div>
                    <span className="text-[11px] tracking-wide mr-2" style={{ color: MUTED }}>{tip.cost}</span>
                    {added ? (
                      <span className="px-3 py-1 rounded-full text-[12px] font-medium" style={{ background: GREEN, color: "#fff" }}>
                        In plan
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (onAdd) onAdd(tip);
                          else setLocalPlan((state) => ({ ...state, [tip.id]: true }));
                        }}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-[18px]"
                        style={{ border: `1px solid ${GOLD}`, color: GOLD, background: "transparent" }}
                        aria-label={`Add ${tip.name} to plan`}
                      >
                        +
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <TextureEmpty onStart={onTestAgain} />
        )}

        {texture ? (
          <div className="flex gap-3 mt-2" style={{ display: "flex", gap: 12, marginTop: 8 }}>
            <button
              type="button"
              onClick={onTestAgain}
              className="flex-1 py-3 rounded-xl text-[15px] font-medium"
              style={{ border: `1px solid ${GOLD}`, color: GOLD, background: "transparent" }}
            >
              Test again
            </button>
            <button
              type="button"
              onClick={onOpenPlan}
              className="flex-1 py-3 rounded-xl text-[15px] font-semibold"
              style={{ background: GOLD, color: "#111", border: 0 }}
            >
              Open plan
            </button>
          </div>
        ) : null}

        {sample ? (
          <div className="mt-4 text-center">
            <span className="inline-block px-3 py-1 text-[11px] rounded-full border border-dashed" style={{ color: MUTED, borderColor: "#444" }}>
              Sample data · example only
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
