import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { FieldDoc, LaborEntry } from "@/lib/field/types";
import { seasonCompare, type CompareLine, type CompareNutrient, type CompareSide } from "@/lib/field/season-compare";
import { formatShownNumber } from "@/lib/field/season-plan";
import { ElementMark } from "./element-mark";

function Nums(props: { left: string; right: string; change: string; now?: boolean }) {
  return (
    <>
      <span className={props.now === false ? "sc-num" : "sc-num is-now"}>{props.left}</span>
      <span className="sc-num">{props.right}</span>
      <span className="sc-num">{props.change}</span>
    </>
  );
}

function NutrientRow(props: { row: CompareNutrient }) {
  const row = props.row;
  return (
    <div className="sc-row">
      <span className="sc-name"><ElementMark nutrient={row.nutrient} /><b>{row.name}</b></span>
      <Nums left={row.left.text} right={row.right.text} change={row.change} />
    </div>
  );
}

function LineRow(props: { line: CompareLine; name?: ReactNode }) {
  return (
    <div className="sc-row">
      <span className="sc-name">{props.name ?? <b>{props.line.label}</b>}</span>
      <Nums left={props.line.left} right={props.line.right} change={props.line.change} />
    </div>
  );
}

function withFoliar(soil: CompareNutrient, foliar: CompareNutrient | undefined): CompareNutrient {
  if (!foliar) return soil;
  return {
    ...soil,
    left: paint(soil.left, foliar.left.amount),
    right: paint(soil.right, foliar.right.amount),
  };
}

function foliarOnly(foliar: CompareNutrient): CompareNutrient {
  return {
    ...foliar,
    left: gramsOnly(foliar.left.amount),
    right: gramsOnly(foliar.right.amount),
    change: "—",
  };
}

function gramsOnly(grams: number | null): CompareSide {
  if (grams == null || !(grams > 0)) return { text: "—", amount: null };
  return { text: `+${formatShownNumber(grams)} g foliar`, amount: grams };
}

function paint(side: CompareSide, grams: number | null): CompareSide {
  if (grams == null || !(grams > 0)) return side;
  const extra = `+${formatShownNumber(grams)} g foliar`;
  if (side.text === "—" || side.amount == null) return { ...side, text: extra };
  return { ...side, text: `${side.text} · ${extra}` };
}

export function SeasonCompareView(props: {
  doc: FieldDoc;
  labor?: readonly LaborEntry[];
  scopeId: string;
  season: number;
  other: number;
  volumeUnit: "gal" | "L";
}) {
  const view = useMemo(
    () => seasonCompare({ doc: props.doc, labor: props.labor, scopeId: props.scopeId, season: props.season, other: props.other, volumeUnit: props.volumeUnit }),
    [props.doc, props.labor, props.scopeId, props.season, props.other, props.volumeUnit],
  );
  const [yieldOpen, setYieldOpen] = useState(true);
  const nutrients = view.soil.map((row) => withFoliar(row, view.foliar.find((item) => item.nutrient === row.nutrient)));
  for (const foliar of view.foliar) {
    if (!nutrients.some((row) => row.nutrient === foliar.nutrient)) nutrients.push(foliarOnly(foliar));
  }
  const groups = nutrients.length ? [{ title: "Nutrients", rows: nutrients }] : [];
  const heads = (show: boolean) => show ? (
    <>
      <b className="is-now">{view.season}</b>
      <b>{view.other}</b>
      <b>Change</b>
    </>
  ) : null;

  return (
    <div className="sc-table">
      {groups.map((group, index) => (
        <section key={group.title}>
          <div className="sc-head">
            <span className="sc-kicker">{group.title}</span>
            {heads(index === 0)}
          </div>
          {group.rows.map((row) => <NutrientRow key={row.nutrient} row={row} />)}
        </section>
      ))}
      <section>
        <div className="sc-head">
          <span className="sc-kicker">Work and water</span>
          {heads(groups.length === 0)}
        </div>
        {view.work.map((line) => <LineRow key={line.label} line={line} />)}
      </section>
      <section>
        <div className="sc-head"><span className="sc-kicker">Harvest</span></div>
        {view.yield.parts.length ? (
          <button type="button" className="sc-row" aria-expanded={yieldOpen} onClick={() => setYieldOpen((value) => !value)}>
            <span className="sc-name"><b>Yield</b><ChevronDown size={14} className={yieldOpen ? "" : "is-up"} /></span>
            <Nums left={view.yield.left} right={view.yield.right} change={view.yield.change} />
          </button>
        ) : <LineRow line={view.yield} />}
        {yieldOpen ? view.yield.parts.map((part) => (
          <div key={part.id} className="sc-row is-part">
            <span className="sc-name"><i className="sc-dot" style={{ background: part.color }} /><b>{part.name}</b></span>
            <Nums left={part.left} right={part.right} change={part.change} now={false} />
          </div>
        )) : null}
        {view.brix ? <LineRow line={view.brix} /> : null}
      </section>
    </div>
  );
}
