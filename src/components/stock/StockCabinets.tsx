import { useEffect, useMemo, useRef, useState } from "react";
import { onHand, type Lot, type Movement } from "@/lib/stock/ledger";
import { lotsForProduct } from "@/lib/stock/lots";
import { isBelowReorder } from "@/lib/stock/reorder";
import { formatAmountFixed } from "@/lib/units";
import {
  CABINET_COLORS,
  CABINET_PLACE_KEY,
  CABINETS_KEY,
  EXAMPLE_CABINETS,
  placedCabinetId,
  readCabinets,
  readOrder,
  readPlacement,
  writeJson,
  type Cabinet,
} from "@/lib/stock/cabinets";
import "@/stock-cabinets.css";
import { useBackLayer } from "@/components/field/use-back";
import { STOCK_TIPS, TipsButton } from "@/components/field/tips-sheet";
import { PageTitle } from "@/components/field/page-title";
import { countItems } from "@/lib/field/stock-cover";

export interface CabinetItem {
  id: string;
  name: string;
  kind: "mass" | "volume";
  unit: string;
  productId: string;
  reorderLevel?: number | null;
}

type Row = CabinetItem & { raw: number; lots: { status: string }[]; low: boolean; expiring: boolean };

export function StockCabinets(props: {
  items: CabinetItem[];
  movements: Movement[];
  lots: Lot[];
  today: string;
  example: boolean;
  askMove?: string | null;
  onAskMoveDone?: () => void;
  onOpenProduct: (item: CabinetItem) => void;
  onReceive: (cabinetId: string | null) => void;
  onOpenLog: () => void;
}) {
  const [saved, setSaved] = useState<Cabinet[]>(() => readCabinets());
  const [placement, setPlacement] = useState<Record<string, string>>(() => readPlacement());
  const [order, setOrder] = useState<string[]>(() => readOrder());
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<string | null>(CABINET_COLORS[0]);
  const [moving, setMoving] = useState<string[]>([]);
  const asked = useRef<string | null>(null);
  useBackLayer("page", openId != null, () => setOpenId(null));
  useBackLayer("sheet", creating, () => setCreating(false));
  useBackLayer("sheet", moving.length > 0, () => setMoving([]));
  useEffect(() => {
    if (!props.askMove) {
      asked.current = null;
      return;
    }
    if (props.askMove === asked.current) return;
    asked.current = props.askMove;
    setMoving([props.askMove]);
    props.onAskMoveDone?.();
  }, [props.askMove]);
  useEffect(() => {
    const pull = () => {
      setSaved(readCabinets());
      setPlacement(readPlacement());
      setOrder(readOrder());
    };
    window.addEventListener("fv-device-stores", pull);
    return () => window.removeEventListener("fv-device-stores", pull);
  }, []);

  const exampleMode = props.example && saved.length === 0;
  const rows = useMemo<Row[]>(() => props.items.map((item) => {
    const itemLots = lotsForProduct(props.lots, item.productId, props.movements, props.today);
    return {
      ...item,
      raw: onHand(props.movements, item.productId),
      lots: itemLots,
      low: item.reorderLevel != null && isBelowReorder(item.productId, props.movements, item.reorderLevel),
      expiring: itemLots.some((lot) => lot.status === "expiring" || lot.status === "expired"),
    };
  }), [props.items, props.lots, props.movements, props.today]);

  const where = (item: Row) => placedCabinetId(item.productId, item.name, placement, exampleMode);
  const cabinets: Cabinet[] = exampleMode
    ? EXAMPLE_CABINETS.map((cabinet) => ({ id: cabinet.id, name: cabinet.name, place: cabinet.place, color: cabinet.color }))
    : saved;
  const needle = query.trim().toLowerCase();
  const visibleCabinets = cabinets.filter((cabinet) => !needle || cabinet.name.toLowerCase().includes(needle) || rows.some((row) => where(row) === cabinet.id && row.name.toLowerCase().includes(needle)));
  const unsorted = rows.filter((row) => where(row) === "unsorted" && (!needle || row.name.toLowerCase().includes(needle)));
  const open = cabinets.find((cabinet) => cabinet.id === openId) ?? (openId === "unsorted" ? { id: "unsorted", name: "Unsorted", place: "Sort into a cabinet", color: null } : null);
  const inside = (open ? rows.filter((row) => (open.id === "unsorted" ? where(row) === "unsorted" : where(row) === open.id)) : [])
    .sort((a, b) => {
      const ai = order.indexOf(a.productId);
      const bi = order.indexOf(b.productId);
      return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
    });

  function createCabinet() {
    const trimmed = name.trim();
    if (!trimmed) return;
    const next = [...saved, { id: `cab-${Date.now()}`, name: trimmed, color, place: "" }];
    setSaved(next);
    writeJson(CABINETS_KEY, next);
    setCreating(false);
    setName("");
  }

  function moveProduct(productIds: string[], cabinetId: string) {
    const next = { ...placement };
    for (const productId of productIds) next[productId] = cabinetId;
    setPlacement(next);
    writeJson(CABINET_PLACE_KEY, next);
    setMoving([]);
  }

  function removeCabinet(id: string) {
    const base = exampleMode
      ? EXAMPLE_CABINETS.map((cabinet) => ({ id: cabinet.id, name: cabinet.name, place: cabinet.place, color: cabinet.color }))
      : saved;
    const next = base.filter((cabinet) => cabinet.id !== id);
    const place = { ...placement };
    for (const row of rows) if (where(row) === id) place[row.productId] = "unsorted";
    setSaved(next);
    writeJson(CABINETS_KEY, next);
    setPlacement(place);
    writeJson(CABINET_PLACE_KEY, place);
    setOpenId(null);
  }

  return (
    <section className="page stock-page" aria-label="Stock">
      <style>{`.cab-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; } .cab-card { min-width: 0; overflow: hidden; } .cab-card b { display: block; overflow: visible; text-overflow: unset; white-space: normal; word-break: break-word; } .cab-count { display: block; margin-bottom: 2px; } .cab-card small { display: block; } .cab-title { overflow: visible; text-overflow: unset; max-width: none; white-space: normal; }`}</style>
      {exampleMode && !open ? (
        <div className="cab-topbar">
          <span className="cab-example">Example data</span>
        </div>
      ) : null}
      <div className="cab-head">
        <div className="cab-actions">
          {open ? (
            <button type="button" onClick={() => setOpenId(null)} style={{ height: 36, padding: "0 14px", borderRadius: 18, border: "1px solid #3a4f3f", background: "transparent", color: "#eeece4" }}>‹ Stock</button>
          ) : null}
          <button type="button" onClick={props.onOpenLog} style={{ height: 36, padding: "0 14px", borderRadius: 18, border: "1px solid #3a4f3f", background: "transparent", color: "#eeece4" }}>Log</button>
          <button type="button" onClick={() => props.onReceive(open?.id && open.id !== "unsorted" ? open.id : null)} style={{ height: 36, padding: "0 16px", borderRadius: 18, background: "#e0b84c", color: "#0b100c", border: "none", fontWeight: 700 }}>+ Receive</button>
        </div>
        <div className="cab-nameblock">
          <div className="cab-name">
            <PageTitle>{open ? open.name : "Stock"}</PageTitle>
            {open ? null : <TipsButton tab="Stock" tips={STOCK_TIPS} />}
          </div>
          <p className="cab-place">
            {open
              ? `${countItems(inside.length)}${open.place ? ` · ${open.place}` : ""}${exampleMode ? " · ex." : ""}`
              : `${props.items.length} ${props.items.length === 1 ? "product" : "products"} · ${cabinets.length} cabinets${exampleMode ? " · ex." : ""}`}
          </p>
        </div>
      </div>
      <label className="cab-search">
        <span aria-hidden="true">⌕</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search all products" aria-label="Search products" />
      </label>
      {needle ? (
        <div className="sp-list">
          {rows.filter((row) => row.name.toLowerCase().includes(needle)).map((row) => (
            <button key={row.productId} type="button" className="cab-product" onClick={() => props.onOpenProduct(row)}>
              <span style={{ flex: 1, textAlign: "left" }}>
                <b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "block", maxWidth: "100%" }}>{row.name}</b>
                <small>{cabinets.find((cabinet) => cabinet.id === where(row))?.name ?? "Unsorted"}</small>
              </span>
              <em>{formatAmountFixed(row.raw, row.unit)}</em>
            </button>
          ))}
        </div>
      ) : null}
      {open && !needle ? (
        inside.length === 0 ? (
          <div className="cab-empty-card">
            <h2>{open.name} is empty</h2>
            <p>No products in this cabinet yet. Receive new stock or move items from Unsorted.</p>
          </div>
        ) : (
          inside.map((row) => (
            <div key={row.productId} className="cab-product">
              <button type="button" onClick={() => props.onOpenProduct(row)} style={{ flex: 1, textAlign: "left", background: "none", border: 0, color: "inherit", padding: 0 }}>
                <b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "block", maxWidth: "100%" }}>{row.name}</b>
                {row.low ? <span className="cab-low">Low</span> : null}
                <small>{row.lots.length} lot{row.lots.length === 1 ? "" : "s"}</small>
              </button>
              <em>{formatAmountFixed(row.raw, row.unit)}</em>
              <button type="button" onClick={() => setMoving([row.productId])}>Move ›</button>
            </div>
          ))
        )
      ) : null}
      {open && !needle && open.id !== "unsorted" ? <button type="button" className="cab-shelf" onClick={() => removeCabinet(open.id)}>Remove cabinet · products go to Unsorted</button> : null}
      {rows.length === 0 && !open ? (
        <div className="cab-empty-home">
          <span className="cab-empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="36" height="36"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          </span>
          <h2>Start your stock</h2>
          <p>Track products on hand, organize them into cabinets, and keep usage logs.</p>
          <button type="button" className="cab-receive" onClick={() => props.onReceive(null)}>+ Receive a product</button>
        </div>
      ) : null}
      {!open && rows.length > 0 && !needle ? (
        <>
          <div className="cab-grid">
            <button type="button" className="cab-card" onClick={() => setOpenId("unsorted")}>
              <b>Unsorted</b>
              <span className="cab-count">{unsorted.length} new</span>
              <small>Sort into a cabinet</small>
            </button>
            {visibleCabinets.map((cabinet) => {
              const members = rows.filter((row) => where(row) === cabinet.id);
              return (
                <button key={cabinet.id} type="button" className="cab-card" onClick={() => setOpenId(cabinet.id)}>
                  <b>{cabinet.name}</b>
                  <span className="cab-count">{countItems(members.length)}</span>
                </button>
              );
            })}
          </div>
          <button type="button" className="cab-add" onClick={() => setCreating(true)}>+ Cabinet</button>
        </>
      ) : null}
      {creating ? (
        <div className="cab-sheet" role="dialog" aria-label="New cabinet">
          <i className="tank-grab" aria-hidden="true" />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3 style={{ color: "#e0b84c", margin: 0 }}>New cabinet</h3>
            <button type="button" onClick={() => setCreating(false)} style={{ background: "none", border: 0, color: "#9caf88" }}>Cancel</button>
          </div>
          <label style={{ display: "block", marginTop: 12 }}>
            Name
            <input type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="Sprays — Block 2" />
          </label>
          <p className="cab-meta">Color · optional</p>
          <div className="swatch-pick">
            {CABINET_COLORS.map((swatch) => (
              <button key={swatch} type="button" className={color === swatch ? "on" : ""} style={{ background: swatch }} aria-label={swatch} onClick={() => setColor(color === swatch ? null : swatch)} />
            ))}
          </div>
          <button type="button" className="tank-send-btn" onClick={createCabinet}>Create cabinet</button>
          {exampleMode ? <p className="cab-meta">Example data</p> : null}
        </div>
      ) : null}
      {moving.length > 0 ? (
        <div className="cab-sheet" role="dialog" aria-label="Move product">
          <h3 style={{ color: "#e0b84c" }}>Move</h3>
          {cabinets.map((cabinet) => (
            <button key={cabinet.id} type="button" className="cab-card cab-move" onClick={() => moveProduct(moving, cabinet.id)}>{cabinet.name}</button>
          ))}
          <button type="button" className="cab-wide" onClick={() => moveProduct(moving, "unsorted")}>Unsorted</button>
          <button type="button" className="cab-shelf" onClick={() => setMoving([])} style={{ marginTop: 8 }}>Cancel</button>
        </div>
      ) : null}
    </section>
  );
}
