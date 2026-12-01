import React, { useState } from "react";
import { StartTestSheet } from "./StartTestSheet";
import { ICONS } from "./TestIcons";
export interface TestTile {
  id: string;
  name: string;
  goodFor: string;
  group: "Home" | "Lab" | "AI" | "Plant";
  stale?: boolean;
  due?: boolean;
  stage?: string;
  feedsFoliar?: boolean;
}
const TILES: TestTile[] = [
  { id: "jar", name: "Jar texture", goodFor: "Sand, silt, clay", group: "Home" },
  { id: "ecph", name: "EC + pH", goodFor: "Salinity and acidity", group: "Home" },
  { id: "infil", name: "Infiltration", goodFor: "Soak-in speed", group: "Home" },
  { id: "slake", name: "Slake", goodFor: "Aggregate stability", group: "Home" },
  { id: "fizz", name: "Fizz", goodFor: "Free lime", group: "Home" },
  { id: "kit", name: "Soil kit", goodFor: "Rough N-P-K", group: "Home" },
  { id: "worm", name: "Earthworm count", goodFor: "Soil life", group: "Home" },
  { id: "color", name: "Soil color photo", goodFor: "Organic matter hint", group: "Home" },
  { id: "labtex", name: "Lab texture", goodFor: "Clay loam class", group: "Lab" },
  { id: "labrep", name: "Lab report", goodFor: "Locked bar source", group: "Lab" },
  { id: "aiphoto", name: "Soil photo", goodFor: "Texture + color", group: "AI" },
  { id: "bloom", name: "Bloom petiole", goodFor: "Tissue at bloom", group: "Plant", stage: "Bloom", feedsFoliar: true },
  { id: "petiole", name: "Petiole or blades", goodFor: "Leaf tissue", group: "Plant", stage: "Bloom", feedsFoliar: true },
  { id: "nitrate", name: "Nitrate meter", goodFor: "NO₃ and sap K", group: "Plant", stage: "Bloom", feedsFoliar: true },
  { id: "prune", name: "Pruning weight", goodFor: "Cane pounds", group: "Plant", stage: "Bloom", feedsFoliar: true },
  { id: "vigor", name: "Vigor", goodFor: "Canopy class", group: "Plant", stage: "Bloom", feedsFoliar: true },
  { id: "yield", name: "Weighed yield", goodFor: "Pounds picked", group: "Plant", stage: "Bloom", feedsFoliar: true },
];
interface Props {
  selectedZone: string;
  onStart: (tile: TestTile) => void;
}
export function SoilTests({ selectedZone, onStart }: Props) {
  const [open, setOpen] = useState<TestTile | null>(null);
  const groups = ["Home", "Lab", "AI", "Plant"] as const;
  return (
    <section className="page" aria-label="Soil tests" style={{ padding: "12px 16px", color: "#eeece4" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
        <span style={{ fontSize: 11, color: "#9caf88" }}>◆ FIELDVIEW</span>
        <span style={{ fontSize: 11, border: "1px solid #C4A035", borderRadius: 14, padding: "4px 10px", color: "#C4A035" }}>Local · on device</span>
      </header>
      <h1 style={{ margin: "4px 0", fontSize: 32, color: "#C4A035" }}>
        Soil <span style={{ fontSize: 14, color: "#9caf88" }}>Tests · sample</span>
      </h1>
      <p style={{ fontSize: 12, color: "#9caf88" }}>Tap a tile · starts for the selected zone</p>
      {groups.map((g) => {
        const tiles = TILES.filter((t) => t.group === g);
        return (
          <div key={g} style={{ marginTop: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <h2 style={{ margin: 0, fontSize: 13, letterSpacing: 1, color: "#C4A035" }}>{g.toUpperCase()}</h2>
              {g === "Plant" ? (
                <span style={{ fontSize: 11, background: "#C4A035", color: "#000", borderRadius: 10, padding: "2px 8px" }}>BLOOM</span>
              ) : null}
              <span style={{ fontSize: 12, color: "#9caf88" }}>{tiles.length}</span>
            </div>
            {g === "Plant" ? <p style={{ fontSize: 11, color: "#9caf88", margin: "0 0 8px" }}>Keyed to stage · feeds foliar</p> : null}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {tiles.map((t) => {
                const Icon = ICONS[t.id];
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setOpen(t)}
                    style={{
                      textAlign: "left",
                      background: "#0E0D0B",
                      border: "1px solid #2a2a28",
                      borderRadius: 14,
                      padding: 12,
                      color: "inherit",
                      opacity: t.stale ? 0.5 : 1,
                      position: "relative",
                    }}
                  >
                    {t.due ? (
                      <span style={{ position: "absolute", top: 8, right: 8, width: 8, height: 8, borderRadius: "50%", background: "#C4A035" }} />
                    ) : null}
                    <div style={{ marginBottom: 6 }}>{Icon ? <Icon /> : null}</div>
                    <strong style={{ display: "block", fontSize: 14 }}>{t.name}</strong>
                    <span style={{ fontSize: 12, color: "#9caf88" }}>{t.goodFor}</span>
                    {t.stage ? (
                      <span style={{ display: "inline-block", marginTop: 4, fontSize: 10, background: "#C4A035", color: "#000", borderRadius: 8, padding: "1px 6px" }}>
                        {t.stage}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      {open ? (
        <StartTestSheet
          tile={open}
          zone={selectedZone}
          onBegin={() => {
            onStart(open);
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </section>
  );
}
