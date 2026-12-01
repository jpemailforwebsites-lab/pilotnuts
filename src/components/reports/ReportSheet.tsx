import { useMemo, useState } from "react";
import type { FieldDoc } from "@/lib/field/types";
import type { StockBottle } from "@/lib/field/stock";
import type { Lot, Movement } from "@/lib/stock/ledger";
import { computeLedger } from "@/lib/nutrient/ledger";
import { analysesFromBottles, appliedFromBook, costsFromLots, hidePartialCost } from "@/lib/nutrient/from-book";
import type { BudgetTarget, ElementCode, HarvestEntry, LabResult, RemovalRate } from "@/lib/nutrient/types";
import { testsForChart } from "@/lib/soil/tests";
import { ElementMark } from "../field/element-mark";
import type { Nutrient } from "@/lib/field/budget";

const ELEMENTS: ElementCode[] = ["N", "P", "K", "Ca", "Mg", "S", "Fe", "Mn", "Zn", "Cu", "B", "Mo"];
const MARKS = new Set<string>(["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"]);
const NUTRIENT_KEY = "fieldview.nutrient.v1";

export interface ReportData {
  applications: { date: string; product: string; amount: string; block: string }[];
  ledger: { element: string; applied: string; removed: string; balance: string }[];
  stockUsed: { product: string; qty: string; unit: string }[];
  labor: { date: string; hours: number; notes: string }[];
  issues: { date: string; title: string; status: string }[];
  tests: { date: string; element: string; amount: string; source: string }[];
}

function inRange(date: string, from: string, to: string): boolean {
  const day = date.slice(0, 10);
  if (!day) return false;
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

function readNutrient(): { targets: BudgetTarget[]; harvests: HarvestEntry[]; rates: RemovalRate[]; labs: LabResult[] } {
  const empty = { targets: [] as BudgetTarget[], harvests: [] as HarvestEntry[], rates: [] as RemovalRate[], labs: [] as LabResult[] };
  if (typeof localStorage === "undefined") return empty;
  try {
    const raw = JSON.parse(localStorage.getItem(NUTRIENT_KEY) || "null") as Partial<typeof empty> | null;
    if (!raw || typeof raw !== "object") return empty;
    return {
      targets: Array.isArray(raw.targets) ? raw.targets : [],
      harvests: Array.isArray(raw.harvests) ? raw.harvests : [],
      rates: Array.isArray(raw.rates) ? raw.rates : [],
      labs: Array.isArray(raw.labs) ? raw.labs : [],
    };
  } catch {
    return empty;
  }
}

function amountText(containers: number | undefined): string {
  if (containers == null || !Number.isFinite(containers) || containers <= 0) return "not set";
  return `${containers} containers`;
}

export function buildReportData(input: {
  doc: FieldDoc;
  bottles: StockBottle[];
  lots: Lot[];
  movements: Movement[];
  from: string;
  to: string;
}): ReportData {
  const { doc, from, to } = input;
  const applications = [
    ...doc.sprays.filter((row) => inRange(row.date, from, to)).map((row) => ({
      date: row.date,
      product: row.product || "Spray",
      amount: amountText(row.containers),
      block: doc.name,
    })),
    ...doc.fertilizers.filter((row) => inRange(row.date, from, to)).map((row) => ({
      date: row.date,
      product: row.product || "Fertilizer",
      amount: amountText(row.containers),
      block: doc.name,
    })),
  ];
  const nutrient = readNutrient();
  const applied = appliedFromBook(doc, input.bottles);
  const rows = hidePartialCost(
    computeLedger(doc.id, ELEMENTS, applied.lines, analysesFromBottles(input.bottles), nutrient.targets, nutrient.harvests, nutrient.rates, costsFromLots(input.lots, input.bottles)),
    doc.id,
    applied.lines,
    analysesFromBottles(input.bottles),
    costsFromLots(input.lots, input.bottles),
  );
  const ledger = rows.map((row) => ({
    element: row.element,
    applied: `${row.appliedG.toFixed(0)} g`,
    removed: row.removedG > 0 ? `${row.removedG.toFixed(0)} g` : "not set",
    balance: `${row.balanceG.toFixed(0)} g`,
  }));
  const stockUsed = input.movements
    .filter((row) => row.type === "Used" && inRange(row.date, from, to))
    .map((row) => {
      const bottle = input.bottles.find((item) => item.id === row.productId);
      return {
        product: bottle?.name || row.productId,
        qty: String(Math.abs(row.quantity)),
        unit: row.unit,
      };
    });
  const labor = doc.labor
    .filter((row) => !row.deletedAt && inRange(row.date, from, to))
    .map((row) => ({
      date: row.date,
      hours: row.hours,
      notes: [row.task, row.note].filter(Boolean).join(" · "),
    }));
  const issues = doc.scouts
    .filter((row) => inRange(row.date, from, to))
    .map((row) => ({
      date: row.date,
      title: row.title || row.kind,
      status: row.resolvedAt ? "resolved" : "open",
    }));
  const tests = testsForChart(doc.id)
    .filter((test) => inRange(test.date, from, to))
    .flatMap((test) => test.values.map((value) => ({
      date: test.date,
      element: value.element,
      amount: `${value.amount}${value.unit ? ` ${value.unit}` : ""}`,
      source: test.source,
    })));
  return { applications, ledger, stockUsed, labor, issues, tests };
}

interface Props {
  title: string;
  range: { from: string; to: string };
  build: (from: string, to: string) => ReportData;
  onClose: () => void;
}

function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
}

export function ReportSheet({ title, range, build, onClose }: Props) {
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const data = useMemo(() => build(from, to), [build, from, to]);
  const csv = useMemo(() => {
    const sections: string[][] = [
      ["Applications"],
      ["Date", "Product", "Amount", "Block"],
      ...data.applications.map((a) => [a.date, a.product, a.amount, a.block]),
      [],
      ["Nutrient ledger"],
      ["Element", "Applied", "Removed", "Balance"],
      ...data.ledger.map((l) => [l.element, l.applied, l.removed, l.balance]),
      [],
      ["Stock used"],
      ["Product", "Qty", "Unit"],
      ...data.stockUsed.map((s) => [s.product, s.qty, s.unit]),
      [],
      ["Labor"],
      ["Date", "Hours", "Notes"],
      ...data.labor.map((l) => [l.date, String(l.hours), l.notes]),
      [],
      ["Issues"],
      ["Date", "Title", "Status"],
      ...data.issues.map((i) => [i.date, i.title, i.status]),
      [],
      ["Tests"],
      ["Date", "Element", "Amount", "Source"],
      ...data.tests.map((t) => [t.date, t.element, t.amount, t.source]),
    ];
    return toCsv(sections);
  }, [data]);

  function downloadCsv() {
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `report-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function printPdf() {
    window.print();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        background: "rgba(8,10,8,0.72)",
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "center",
      }}
    >
      <style>{`@media print { body * { visibility: hidden; } .report-print, .report-print * { visibility: visible; } .report-print { position: absolute; inset: 0; background: #fff; color: #111; } }`}</style>
      <div
        className="report-print"
        style={{
          width: "100%",
          maxWidth: 560,
          maxHeight: "92dvh",
          overflow: "auto",
          background: "#121614",
          color: "#eeece4",
          borderTop: "1px solid #3a4f3f",
          borderRadius: "16px 16px 0 0",
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}
      >
        <h3 style={{ margin: 0, color: "#C4A035" }}>{title}</h3>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
          From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
          To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <div style={{ maxHeight: 400, overflow: "auto" }}>
          <h4>Applications</h4>
          {data.applications.length === 0 ? <p className="t-caption">None in this range.</p> : (
            <ul>{data.applications.map((a, i) => <li key={i}>{a.date} · {a.product} · {a.amount} · {a.block}</li>)}</ul>
          )}
          <h4>Nutrient ledger</h4>
          <p className="t-caption">Current block ledger. Not narrowed by the dates.</p>
          <ul>{data.ledger.map((l, i) => (
            <li key={i}>
              {MARKS.has(l.element) ? <ElementMark nutrient={l.element as Nutrient} /> : l.element}
              {": "}{l.applied} applied · {l.removed} removed · {l.balance}
            </li>
          ))}</ul>
          <h4>Stock used</h4>
          {data.stockUsed.length === 0 ? <p className="t-caption">None in this range.</p> : (
            <ul>{data.stockUsed.map((s, i) => <li key={i}>{s.product}: {s.qty} {s.unit}</li>)}</ul>
          )}
          <h4>Labor</h4>
          {data.labor.length === 0 ? <p className="t-caption">None in this range.</p> : (
            <ul>{data.labor.map((l, i) => <li key={i}>{l.date}: {l.hours} h · {l.notes}</li>)}</ul>
          )}
          <h4>Issues</h4>
          {data.issues.length === 0 ? <p className="t-caption">None in this range.</p> : (
            <ul>{data.issues.map((i, idx) => <li key={idx}>{i.date}: {i.title} · {i.status}</li>)}</ul>
          )}
          <h4>Tests</h4>
          {data.tests.length === 0 ? <p className="t-caption">None in this range.</p> : (
            <ul>{data.tests.map((t, i) => <li key={i}>{t.date} · {t.element} {t.amount} · {t.source}</li>)}</ul>
          )}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" onClick={downloadCsv}>Export CSV</button>
          <button type="button" onClick={printPdf}>Print / PDF</button>
          <button type="button" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
