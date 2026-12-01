import { useEffect, useMemo, useState } from "react";
import type { FieldDoc } from "@/lib/field/types";
import type { StockBottle } from "@/lib/field/stock";
import type { Lot } from "@/lib/stock/ledger";
import { computeLedger } from "@/lib/nutrient/ledger";
import { analysesFromBottles, appliedFromBook, costsFromLots, hidePartialCost } from "@/lib/nutrient/from-book";
import { removalFor } from "@/lib/nutrient/harvest";
import type { BudgetTarget, ElementCode, HarvestEntry, LabMapping, LabResult, RemovalRate } from "@/lib/nutrient/types";
import { NutrientLedger } from "./NutrientLedger";
import { HarvestSheet } from "./HarvestSheet";
import { EXPECTED_UNITS, LabImportSheet } from "./LabImportSheet";
import { landLabTest } from "@/lib/soil/tests";

const ELEMENTS: ElementCode[] = ["N", "P", "K", "Ca", "Mg", "S", "Fe", "Mn", "Zn", "Cu", "B", "Mo"];
const KEY = "fieldview.nutrient.v1";

type Store = {
  targets: BudgetTarget[];
  harvests: HarvestEntry[];
  rates: RemovalRate[];
  labs: LabResult[];
  mappings: LabMapping[];
};

const EMPTY: Store = { targets: [], harvests: [], rates: [], labs: [], mappings: [] };

function readStore(): Store {
  if (typeof localStorage === "undefined") return EMPTY;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null") as Partial<Store> | null;
    if (!raw || typeof raw !== "object") return EMPTY;
    return {
      targets: Array.isArray(raw.targets) ? raw.targets : [],
      harvests: Array.isArray(raw.harvests) ? raw.harvests : [],
      rates: Array.isArray(raw.rates) ? raw.rates : [],
      labs: Array.isArray(raw.labs) ? raw.labs : [],
      mappings: Array.isArray(raw.mappings) ? raw.mappings : [],
    };
  } catch {
    return EMPTY;
  }
}

function writeStore(store: Store) {
  try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* private mode keeps the rows in memory */ }
}

export function NutrientBlock(props: { doc: FieldDoc; bottles: StockBottle[]; lots: Lot[]; canWrite: boolean; onReport?: () => void }) {
  const [store, setStore] = useState<Store>(EMPTY);
  const [ready, setReady] = useState(false);
  const [labOpen, setLabOpen] = useState(false);
  const [harvestOpen, setHarvestOpen] = useState(false);
  const [landNote, setLandNote] = useState("");
  const [gateNote, setGateNote] = useState("");

  useEffect(() => {
    setStore(readStore());
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready) writeStore(store);
  }, [store, ready]);

  const appliedPack = useMemo(() => appliedFromBook(props.doc, props.bottles), [props.doc, props.bottles]);
  const analyses = useMemo(() => analysesFromBottles(props.bottles), [props.bottles]);
  const costs = useMemo(() => costsFromLots(props.lots, props.bottles), [props.lots, props.bottles]);
  const rows = useMemo(() => {
    const raw = computeLedger(
      props.doc.id,
      ELEMENTS,
      appliedPack.lines,
      analyses,
      store.targets,
      store.harvests,
      store.rates,
      costs,
    );
    return hidePartialCost(raw, props.doc.id, appliedPack.lines, analyses, costs);
  }, [props.doc.id, appliedPack.lines, analyses, store.targets, store.harvests, store.rates, costs]);

  const blockLabs = store.labs.filter((lab) => lab.blockId === props.doc.id);
  const blockHarvests = store.harvests.filter((entry) => entry.blockId === props.doc.id);

  const setTarget = (element: ElementCode, targetG: number | null) => {
    setStore((prev) => {
      const rest = prev.targets.filter((row) => !(row.blockId === props.doc.id && row.element === element));
      const targets = targetG == null ? rest : [...rest, { blockId: props.doc.id, element, targetG, source: "user" as const }];
      return { ...prev, targets };
    });
  };

  return (
    <section style={{ padding: "8px 12px 24px", display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
        <h2 style={{ margin: 0, fontSize: 15, color: "#c4a574" }}>{props.doc.name}</h2>
        <span className="t-caption">Applied is product grams times the label fraction. Blank stays not set.</span>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn" onClick={() => { if (!props.canWrite) { setGateNote("View only"); return; } setGateNote(""); setHarvestOpen(true); }}>Log harvest</button>
        <button type="button" className="btn" onClick={() => { if (!props.canWrite) { setGateNote("View only"); return; } setGateNote(""); setLabOpen(true); }}>Import lab</button>
        <button type="button" className="btn" onClick={() => props.onReport?.()}>Report</button>
      </div>
      {gateNote ? <p className="t-caption">{gateNote}</p> : null}
      {landNote ? <p className="t-caption">{landNote}</p> : null}
      {appliedPack.skippedNoDensity > 0 ? (
        <p className="t-caption">{appliedPack.skippedNoDensity} liquid send{appliedPack.skippedNoDensity === 1 ? "" : "s"} left out. Add a density on the product before those grams can count.</p>
      ) : null}
      {ready ? <NutrientLedger rows={rows} canWrite={props.canWrite} onTarget={setTarget} /> : null}
      {blockHarvests.length > 0 ? (
        <div>
          <h3 style={{ margin: "0 0 6px", fontSize: 14, color: "#eeece4" }}>Harvest removal</h3>
          {blockHarvests.map((entry) => (
            <p key={entry.id} className="t-caption" style={{ margin: "0 0 4px" }}>
              {entry.date} · {entry.crop} · {entry.yieldAmount} {entry.yieldUnit}
              {" · "}
              {ELEMENTS.map((el) => {
                const grams = removalFor(entry, store.rates, el);
                return `${el} ${grams == null ? "not set" : `${grams.toFixed(0)} g`}`;
              }).join(" · ")}
            </p>
          ))}
        </div>
      ) : null}
      {blockLabs.length > 0 ? (
        <div>
          <h3 style={{ margin: "0 0 6px", fontSize: 14, color: "#eeece4" }}>Lab files</h3>
          {blockLabs.map((lab) => (
            <article key={lab.id} style={{ marginBottom: 8 }}>
              <p style={{ margin: 0 }}>{lab.labName} · {lab.kind}</p>
              <p className="t-caption" style={{ margin: "2px 0 4px" }}>{lab.fileName} · {lab.fileDate}</p>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {lab.values.map((value) => (
                  <li key={`${lab.id}-${value.element}`}>{value.element}: {value.amount} {value.unit || "unit not set"}</li>
                ))}
              </ul>
              <p className="t-caption" style={{ margin: "4px 0 0" }}>Saved as a lab test with the file name and date. ppm and mg/kg go to the budget as the same number. Other units are not converted.</p>
            </article>
          ))}
        </div>
      ) : null}
      {labOpen ? (
        <LabImportSheet
          blockId={props.doc.id}
          existingMappings={store.mappings}
          expectedUnits={EXPECTED_UNITS}
          onSaveMapping={(mapping) => {
            setStore((prev) => ({
              ...prev,
              mappings: [
                ...prev.mappings.filter((item) => item.labName.toLowerCase() !== mapping.labName.toLowerCase()),
                mapping,
              ],
            }));
          }}
          onImport={(result, test) => {
            const landed = landLabTest(test);
            setStore((prev) => ({ ...prev, labs: [...prev.labs, result] }));
            const scored = landed.scored.length ? `${landed.scored.join(", ")} saved as a lab test and sent to the budget as entered.` : "";
            const held = landed.held.length ? `${landed.held.join(", ")} stayed on the test only. No conversion, and Mo is not a budget element.` : "";
            setLandNote([scored, held].filter(Boolean).join(" "));
          }}
          onClose={() => setLabOpen(false)}
        />
      ) : null}
      {harvestOpen ? (
        <HarvestSheet
          blockId={props.doc.id}
          existingRates={store.rates}
          onLog={(entry, rates) => {
            setStore((prev) => ({
              ...prev,
              harvests: [...prev.harvests, entry],
              rates: [...prev.rates.filter((rate) => rate.crop !== entry.crop), ...rates],
            }));
          }}
          onClose={() => setHarvestOpen(false)}
        />
      ) : null}
    </section>
  );
}
