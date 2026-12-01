import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { FieldDoc } from "@/lib/field/types";
import type { JarDraft, LabReport } from "@/lib/field/plan-evidence";
import { NUTRIENT_KEYS } from "@/lib/field/types";
import { NO_TESTS, testHistory, type TestHistoryRow } from "@/lib/field/test-history";
import type { Nutrient } from "@/lib/field/budget";
import { ElementMark } from "./element-mark";

function isNutrient(code: string): code is Nutrient {
  return (NUTRIENT_KEYS as readonly string[]).includes(code);
}

function Trend(props: { points: number[] }) {
  const points = props.points;
  const w = 68;
  const h = 22;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const coords = points.map((value, index) => {
    const x = 2 + (index / (points.length - 1)) * (w - 8);
    const y = 3 + (1 - (value - min) / span) * (h - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const last = coords[coords.length - 1]!.split(",");
  return (
    <svg className="th-trend" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <polyline points={coords.join(" ")} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="2.2" fill="currentColor" />
    </svg>
  );
}

function RowBody(props: { row: TestHistoryRow }) {
  const row = props.row;
  return (
    <>
      <span className="th-copy">
        <b><span className="th-says">{row.label}</span> {row.text}</b>
        <small>{row.sub}</small>
      </span>
      {row.trend ? <Trend points={row.trend} /> : <span />}
    </>
  );
}

export function TestsHistory(props: {
  doc: FieldDoc;
  scopeId: string;
  season: number;
  reports: readonly LabReport[];
  jars: readonly JarDraft[];
  areaUnit: "acres" | "ha";
}) {
  const cards = useMemo(
    () => testHistory(props.doc, props.scopeId, props.season, { reports: props.reports, jars: props.jars, areaUnit: props.areaUnit }),
    [props.doc, props.scopeId, props.season, props.reports, props.jars, props.areaUnit],
  );
  const [openId, setOpenId] = useState<string | null | false>(null);
  const [rowKey, setRowKey] = useState<string | null>(null);
  const [methodOn, setMethodOn] = useState(false);
  useEffect(() => {
    setOpenId(null);
    setRowKey(null);
    setMethodOn(false);
  }, [props.doc.id, props.scopeId, props.season]);
  const shown = openId === null ? (cards[0]?.id ?? null) : openId === false ? null : openId;

  return (
    <div className="th-list">
      {cards.map((item) => {
        const open = shown === item.id;
        return (
          <article key={item.id || "field"} className="th-card">
            <button
              type="button"
              className="th-head"
              aria-expanded={open}
              onClick={() => {
                setRowKey(null);
                setMethodOn(false);
                setOpenId(open ? false : item.id);
              }}
            >
              <span className="th-top">
                <i style={{ background: item.color }} />
                <b>{item.name}</b>
                {open ? <span className="th-acres">{item.acres}</span> : null}
                <ChevronDown size={16} className={open ? "is-up" : ""} />
              </span>
              {open ? null : <span className="th-sum">{item.empty ? NO_TESTS : item.line}</span>}
            </button>
            {open ? (
              item.empty ? <p className="th-empty">{NO_TESTS}</p> : item.rows.map((row) => {
                const key = `${item.id}:${row.kind}`;
                const canOpen = row.kind === "soil" || row.kind === "petiole";
                const rowOpen = rowKey === key;
                const body = <RowBody row={row} />;
                return (
                  <div key={row.kind}>
                    {canOpen ? (
                      <button
                        type="button"
                        className="th-row"
                        aria-expanded={rowOpen}
                        onClick={() => {
                          setMethodOn(false);
                          setRowKey(rowOpen ? null : key);
                        }}
                      >
                        {body}
                        <ChevronDown size={15} className={rowOpen ? "is-up" : ""} />
                      </button>
                    ) : <div className="th-row">{body}</div>}
                    {rowOpen && row.method ? (
                      <div className="th-panel">
                        {row.elements.length ? (
                          <div className="th-grid" style={{ gridTemplateColumns: `auto repeat(${row.seasons.length}, minmax(0, 1fr))` }}>
                            <span />
                            {row.seasons.map((year) => <b key={year}>{year}</b>)}
                            {row.elements.map((element) => (
                              <Fragment key={element.code}>
                                {isNutrient(element.code) ? <ElementMark nutrient={element.code} /> : <i className="th-code">{element.code}</i>}
                                {element.cells.map((cell, index) => <span key={`${element.code}-${row.seasons[index]}`}>{cell}</span>)}
                              </Fragment>
                            ))}
                          </div>
                        ) : null}
                        <button type="button" className="th-method" aria-expanded={methodOn} onClick={() => setMethodOn((value) => !value)}>
                          <span>Lab method</span>
                          <ChevronDown size={15} className={methodOn ? "is-up" : ""} />
                        </button>
                        {methodOn ? (
                          <div className="th-method-body">
                            <p>Lab · {row.method.lab}</p>
                            <p>Method · {row.method.method}</p>
                            <p>Depth · {row.method.depth}</p>
                            <p>{row.method.date}</p>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
