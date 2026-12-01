import { useEffect, useRef, useState } from "react";
import type { Lot, Movement } from "../../lib/stock/ledger";
import { lotsForProduct } from "../../lib/stock/lots";
import { onHand } from "../../lib/stock/ledger";
import { isBelowReorder } from "../../lib/stock/reorder";
import { formatAmount, formatAmountFixed } from "../../lib/units";
import type { StockItem as StockHomeItem } from "./StockHome";
import { ELEMENT_COLOR, ElementMark } from "../field/element-mark";
import { formatDay } from "@/lib/field/units";
import { parseRainFree, rainFreeTyping } from "@/lib/field/rei-phi";
import { enteredDensityToLbPerGal, lbPerGalToEntry, weightUnitLabel } from "@/lib/field/liquid-density";
import { useBackLayer } from "@/components/field/use-back";
import { draftFromBottle, readBottle, basisForProduct, type StockBottle } from "@/lib/field/stock";
import { readJson, writeJson } from "@/lib/stock/cabinets";
import { LOTS_STORAGE_KEY } from "@/lib/stock/merge";
import { applyMce, readMceCu } from "@/lib/field/caps";
import {
  coverageRows,
  coverLine,
  coverRowText,
  fieldLeft,
  latestSends,
  photoData,
  storedNutrientText,
  supplyLineShown,
  usualRoute,
} from "@/lib/field/stock-cover";
import { activeVarietals } from "@/lib/field/doc";
import type { FieldDoc } from "@/lib/field/types";
import "@/stock-cabinets.css";

function joinBits(...parts: string[]): string {
  return parts.map((part) => part.trim()).filter((part) => part && part !== "—" && part !== "-").join(" · ");
}

interface Props {
  item: StockHomeItem;
  formLabel: string;
  locationName: string;
  movements: Movement[];
  lots: Lot[];
  today: string;
  example?: boolean;
  bottle?: StockBottle | null;
  doc?: FieldDoc | null;
  season?: number | null;
  fields?: FieldDoc[];
  startOnBasis?: boolean;
  startOnMce?: boolean;
  reiHours?: number | null;
  phiDays?: number | null;
  rainFreeHours?: number | null;
  epaRegNo?: string;
  densityLbPerGal?: number | null;
  metric?: boolean;
  onSetReorder?: (productId: string, level: number | null) => void;
  onSetReiPhi?: (productId: string, rei: number | null, phi: number | null, rainFreeHours?: number | null) => void;
  onSetEpa?: (productId: string, epa: string) => void;
  onSaveBottle?: (bottle: StockBottle) => void;
  onOpenLog?: () => void;
  onMove?: () => void;
  onApply?: () => void;
  onAdjust?: (amount: number, reason: string) => void;
  onDelete?: () => void;
  onClose: () => void;
}

function roundNutrient(text: string): string {
  return text.replace(/-?\d+(?:\.\d+)?/g, (match) => Number(match).toFixed(2));
}

function parseOptional(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}

function shrinkPhoto(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 280 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve("");
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      };
      img.onerror = () => resolve("");
      img.src = String(reader.result || "");
    };
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

export function ProductLotsSheet({
  item, formLabel, locationName, movements, lots, today, example, bottle = null, doc = null, season = null, fields = [],
  startOnBasis = false, startOnMce = false, reiHours, phiDays, rainFreeHours, epaRegNo, densityLbPerGal, metric = false,
  onSetReorder, onSetReiPhi, onSetEpa, onSaveBottle, onOpenLog, onMove, onApply, onAdjust, onDelete, onClose,
}: Props) {
  useBackLayer("sheet", true, onClose);
  const itemLots = lotsForProduct(lots, item.productId, movements, today);
  const total = onHand(movements, item.productId);
  const next = itemLots[0];
  const [editing, setEditing] = useState(startOnBasis || startOnMce);
  const [askDelete, setAskDelete] = useState(false);
  const [adjust, setAdjust] = useState(false);
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [focusBasis, setFocusBasis] = useState(startOnBasis);
  const [focusMce, setFocusMce] = useState(startOnMce);
  useBackLayer("sheet", editing, () => setEditing(false));
  useBackLayer("sheet", adjust, () => setAdjust(false));
  const [nameText, setNameText] = useState(bottle?.name || item.name);
  const [reorderText, setReorderText] = useState(item.reorderLevel == null ? "" : String(item.reorderLevel));
  const [pkBasis, setPkBasis] = useState<"elemental" | "oxide" | "unknown">(bottle?.pkBasis === "elemental" || bottle?.pkBasis === "oxide" ? bottle.pkBasis : "unknown");
  const [mceText, setMceText] = useState(() => {
    const n = readMceCu(bottle);
    return n != null ? String(n) : "";
  });
  const [nText, setNText] = useState(bottle?.analysis.N ? String(bottle.analysis.N) : "");
  const [pText, setPText] = useState(bottle?.analysis.P ? String(bottle.analysis.P) : "");
  const [kText, setKText] = useState(bottle?.analysis.K ? String(bottle.analysis.K) : "");
  const [unitText, setUnitText] = useState(bottle?.unit || item.unit);
  const [reiText, setReiText] = useState(reiHours == null ? "" : String(reiHours));
  const [phiText, setPhiText] = useState(phiDays == null ? "" : String(phiDays));
  const [weightText, setWeightText] = useState(lbPerGalToEntry(densityLbPerGal, metric));
  const [epaText, setEpaText] = useState(epaRegNo ?? "");
  const [rainText, setRainText] = useState(rainFreeHours == null ? "" : String(rainFreeHours));
  const [photoDraft, setPhotoDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const rainFocus = useRef(false);
  const basisRef = useRef<HTMLDivElement>(null);
  const mceRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const editFileRef = useRef<HTMLInputElement>(null);
  const photo = photoData(photoDraft) ?? photoData(bottle?.photo);
  useEffect(() => {
    if (editing && (startOnBasis || focusBasis)) basisRef.current?.scrollIntoView({ block: "center" });
    if (editing && (startOnMce || focusMce)) mceRef.current?.focus();
  }, [editing, startOnBasis, focusBasis, startOnMce, focusMce]);
  const usual = usualRoute(bottle?.notes);
  const line = bottle ? supplyLineShown(bottle) : null;
  const cover = bottle && doc && season != null ? coverageRows(bottle, total, fieldLeft(doc, season), usual) : null;
  const needsBasis = !!bottle && basisForProduct(bottle.pkBasis) === "unknown" && !((bottle.analysis.P ?? 0) > 0 || (bottle.analysis.K ?? 0) > 0);
  const sends = latestSends(fields, item.productId);
  const low = item.reorderLevel != null && isBelowReorder(item.productId, movements, item.reorderLevel);
  const year = Number(today.slice(0, 4)) || new Date().getFullYear();

  function varietalFace(id: string): { name: string; color: string | null } {
    if (!id) return { name: "Whole field", color: null };
    for (const field of fields) {
      const found = activeVarietals(field).find((row) => row.id === id);
      if (found) return { name: found.name || "Varietal", color: found.color || null };
    }
    return { name: "Varietal", color: null };
  }

  async function takePhoto(file: File | undefined, intoEdit: boolean) {
    if (!file) return;
    const raw = await shrinkPhoto(file);
    const next = photoData(raw);
    if (!next) return;
    if (intoEdit) {
      setPhotoDraft(next);
      return;
    }
    if (bottle && onSaveBottle) onSaveBottle({ ...bottle, photo: next });
  }

  function saveEdit() {
    if (bottle && onSaveBottle) {
      const draft = draftFromBottle(bottle);
      draft.name = nameText.trim();
      draft.pkBasis = pkBasis;
      if (bottle.form === "liquid") {
        if (!weightText.trim()) draft.density = "";
        else {
          const lb = enteredDensityToLbPerGal(weightText, metric);
          if (lb == null) {
            setError("Density is pounds per gallon.");
            return;
          }
          draft.density = String(lb);
        }
      }
      const result = readBottle(draft, bottle.id, new Date().toISOString(), bottle.sample);
      if (!result.ok) {
        setError(result.reason);
        return;
      }
      const stamped = applyMce(result.bottle, mceText);
      if (!stamped.ok) {
        setError(stamped.reason);
        return;
      }
      const kept = photoData(photoDraft) ?? bottle.photo;
      const picked = (["lb", "gal", "oz", "g", "kg"] as const).find((unit) => unit === unitText);
      const nextUnit = picked ?? bottle.unit;
      if (unitText !== item.unit) {
        const stored = readJson<Lot[]>(LOTS_STORAGE_KEY, lots);
        const nextLots = stored.map((lot) => lot.productId === item.productId ? { ...lot, unit: unitText } : lot);
        writeJson(LOTS_STORAGE_KEY, nextLots);
        window.dispatchEvent(new Event("fv-device-stores"));
      }
      onSaveBottle({
        ...stamped.bottle,
        onHand: bottle.onHand,
        photo: kept,
        runsOut: bottle.runsOut,
        unit: nextUnit,
        form: picked ? (picked === "gal" ? "liquid" : "dry") : bottle.form,
        analysis: { ...stamped.bottle.analysis, N: Number(nText) || 0, P: Number(pText) || 0, K: Number(kText) || 0 },
      });
    }
    onSetReorder?.(item.productId, parseOptional(reorderText));
    onSetReiPhi?.(item.productId, parseOptional(reiText), parseOptional(phiText), parseRainFree(rainText));
    onSetEpa?.(item.productId, epaText);
    setError("");
    setEditing(false);
  }

  const field = {
    background: "#0c100d",
    color: "#eeece4",
    border: "1px solid #3a4f3f",
    borderRadius: 8,
    padding: "8px 10px",
    fontSize: 14,
  };
  return (
    <div role="dialog" aria-modal="true" aria-label={item.name} className="sheet-clear" onClick={onClose}>
      <div onClick={(event) => event.stopPropagation()} style={{ width: "100%", maxWidth: 520, maxHeight: "calc(100dvh - var(--tabbar-h, 64px) - var(--safe-bottom, 0px) - 12px)", overflow: "auto", scrollbarWidth: "none", background: "#0c100d", borderRadius: "16px 16px 0 0", padding: 16, marginBottom: "calc(var(--tabbar-h, 64px) + var(--safe-bottom, 0px))", color: "#eeece4" }}>
        <div style={{ width: 36, height: 4, borderRadius: 2, background: "#3a4034", margin: "0 auto 12px" }} />
        <div className="item-head">
          <button type="button" className="item-photo" aria-label="Photo" onClick={() => fileRef.current?.click()}>
            {photo ? <img src={photo} alt="" /> : (
              <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                <circle cx="8.5" cy="9.5" r="1.3" fill="currentColor" />
                <path d="M4.2 16.2 8.4 12.8l2.7 2.1 3.3-2.8L19.8 16.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
              </svg>
            )}
          </button>
          <input ref={fileRef} className="item-file" type="file" accept="image/*" aria-label="Grower photo" onChange={(event) => { void takePhoto(event.target.files?.[0], false); event.target.value = ""; }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 22, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, flex: 1 }}>{item.name}</h2>
              <button type="button" aria-label="Close" onClick={onClose} style={{ background: "none", border: "none", color: "#eeece4", fontSize: 20, flex: "none" }}>×</button>
            </div>
            <p style={{ fontSize: 13, color: "#9caf88", margin: "4px 0 0", overflowWrap: "anywhere" }}>
              {joinBits(formLabel, locationName, `${formatAmountFixed(total, item.unit)} on hand`, example ? "ex." : "")}
            </p>
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, margin: "12px 0", flexWrap: "wrap", alignItems: "center" }}>
          {(["N", "P", "K"] as const).map((element) => {
            const found = item.analysis?.find((a) => a.element === element);
            return (
              <span key={element} style={{ fontSize: 12, padding: "4px 10px", borderRadius: 12, background: "#1a1f1a", color: "#9caf88", display: "inline-flex", gap: 4, alignItems: "center" }}>
                <ElementMark nutrient={element} />
                {found ? `${found.pct}%` : "0%"}
              </span>
            );
          })}
          <span style={{ fontSize: 12, padding: "4px 10px", borderRadius: 12, background: "#1a3a3a", color: "#5ec8c8" }}>Guaranteed analysis</span>
        </div>
        {!editing ? (
          <div className="item-mce">
            <span>Metallic copper %</span>
            <button type="button" onClick={() => { setFocusMce(true); setEditing(true); }}>{readMceCu(bottle) != null ? `${readMceCu(bottle)}%` : "Not set"}</button>
            <small>On the label as Metallic Copper Equivalent.</small>
          </div>
        ) : null}
        {needsBasis ? (
          <button type="button" className="item-set-pk" onClick={() => { setFocusBasis(true); setEditing(true); }}>Set P and K</button>
        ) : null}
        {line ? <p style={{ margin: "0 0 10px", fontWeight: 650 }}>{line}</p> : null}
        {cover && cover.length === 1 ? (
          <div className="item-cover">
            <p>{coverLine(cover[0]!)}</p>
            <div className="item-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (cover[0]!.shown / cover[0]!.left) * 100)}%`, background: ELEMENT_COLOR[cover[0]!.nutrient] }} /></div>
          </div>
        ) : null}
        {cover && cover.length > 1 ? (
          <div className="item-cover">
            <p>Covers, of what's left on the field</p>
            {cover.map((row) => (
              <div key={row.nutrient} className="item-cover-row">
                <ElementMark nutrient={row.nutrient} />
                <div className="item-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (row.shown / row.left) * 100)}%`, background: ELEMENT_COLOR[row.nutrient] }} /></div>
                <span style={{ fontSize: 13, whiteSpace: "nowrap" }}>{coverRowText(row)}</span>
              </div>
            ))}
          </div>
        ) : null}
        {itemLots.length > 0 ? (
          <>
            <p style={{ fontSize: 11, letterSpacing: "0.06em", color: "#9caf88", margin: "8px 0" }}>LOTS</p>
            <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
              {itemLots.map((l) => (
                <li key={l.id} style={{ border: next && l.id === next.id ? "1px solid #C4A035" : "1px solid #2a2a28", borderRadius: 12, padding: 12, marginBottom: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                    <strong style={{ overflowWrap: "anywhere", minWidth: 0 }}>{l.lotNumber}</strong>
                    <span style={{ whiteSpace: "nowrap" }}>{formatAmountFixed(l.onHand, l.unit)}</span>
                  </div>
                  <div style={{ fontSize: 12, color: "#9caf88", marginTop: 4, overflowWrap: "anywhere" }}>
                    {joinBits(l.expiry ? `Exp ${formatDay(l.expiry, year)}` : "", l.costPerUnit != null ? `$${l.costPerUnit.toFixed(2)} / ${l.unit}` : "")}
                    {next && l.id === next.id ? <span style={{ color: "#C4A035" }}> Used next</span> : null}
                  </div>
                  {l.status === "expired" ? <div style={{ fontSize: 12, color: "#c45c4a" }}>Expired</div> : null}
                  {l.status === "expiring" ? <div style={{ fontSize: 12, color: "#C4A035" }}>Expiring soon</div> : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {item.reorderLevel != null ? (
          <button type="button" className="item-reorder" onClick={() => setEditing(true)}>
            <span>Reorder at</span>
            <span>
              {low ? <><i className="cab-dot" style={{ background: "#e0b84c" }} /> low </> : null}
              {formatAmount(item.reorderLevel, item.unit)} ›
            </span>
          </button>
        ) : null}
        {sends.length > 0 ? (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginTop: 8 }}>
              <p style={{ fontSize: 11, letterSpacing: "0.06em", color: "#9caf88", margin: "8px 0" }}>USED</p>
              <button type="button" onClick={onOpenLog} style={{ background: "none", border: 0, color: "#e0b84c", padding: 0 }}>Log ›</button>
            </div>
            <ul className="item-used">
              {sends.map((send) => {
                const who = varietalFace(send.varietalId);
                const nutrients = roundNutrient(storedNutrientText(send.nutrients, send.route));
                return (
                  <li key={send.id}>
                    <span style={{ color: "#9caf88", fontSize: 13 }}>{formatDay(send.date, year)}</span>
                    <span style={{ minWidth: 0 }}>
                      {who.color ? <i className="item-dot" style={{ background: who.color }} /> : null}
                      <b>{who.name}</b>
                    </span>
                    <span style={{ textAlign: "right" }}>
                      {send.amountLabel !== "—" ? <b style={{ display: "block" }}>{roundNutrient(send.amountLabel)}</b> : null}
                      {nutrients ? <small style={{ color: "#9caf88" }}>{roundNutrient(nutrients)}</small> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
        {reiHours != null ? <p style={{ fontSize: 13, color: "#9caf88" }}>REI {reiHours} hours</p> : null}
        {phiDays != null ? <p style={{ fontSize: 13, color: "#9caf88" }}>PHI {phiDays} days</p> : null}
        {rainFreeHours != null ? <p style={{ fontSize: 13, color: "#9caf88" }}>Rain-free {rainFreeHours} hours</p> : null}
        {epaRegNo ? <p style={{ fontSize: 13, color: "#9caf88" }}>EPA {epaRegNo}</p> : null}
        {formLabel === "Liquid" && densityLbPerGal != null ? <p style={{ fontSize: 13, color: "#9caf88" }}>Weight per gallon {lbPerGalToEntry(densityLbPerGal, metric)} {weightUnitLabel(metric)}</p> : null}
        <div className="item-foot">
          <button type="button" className="is-apply" onClick={onApply}>Apply this</button>
          <button type="button" onClick={() => { setQty(""); setReason(""); setAdjust(true); }}>Adjust qty</button>
          <button type="button" onClick={() => { onMove?.(); onClose(); }}>Move</button>
          <button type="button" onClick={() => setEditing(true)}>Edit</button>
        </div>
        {onDelete ? (
          askDelete ? (
            <div style={{ marginTop: 16, textAlign: "center" }}>
              <p style={{ color: "#f3efe4", fontSize: 14, margin: "0 0 8px" }}>Delete this product? Past applications that used it keep their records.</p>
              <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
                <button type="button" onClick={() => setAskDelete(false)} style={{ background: "none", border: 0, color: "#e0b84c" }}>Cancel</button>
                <button type="button" onClick={() => { onDelete(); onClose(); }} style={{ background: "none", border: 0, color: "#e0b84c" }}>Delete</button>
              </div>
            </div>
          ) : (
            <div style={{ marginTop: 16, textAlign: "center" }}>
              <button type="button" onClick={() => setAskDelete(true)} style={{ background: "none", border: 0, color: "#c45c4a", fontSize: 14 }}>Delete product</button>
            </div>
          )
        ) : null}
      </div>
      {adjust ? (
        <div role="dialog" aria-label="Adjust quantity" className="sheet-clear" onClick={() => setAdjust(false)}>
          <div onClick={(event) => event.stopPropagation()} className="sheet-panel" style={{ padding: 16 }}>
            <h2 style={{ margin: "0 0 12px", color: "#e0b84c" }}>Adjust qty</h2>
            <label style={{ display: "block", marginBottom: 12 }}>New on-hand amount
              <input inputMode="decimal" value={qty} onChange={(event) => setQty(event.target.value)} style={{ display: "block", width: "100%", marginTop: 6, minHeight: 44, borderRadius: 12, border: "1px solid #3a4f3f", background: "#0b100c", color: "#eeece4", padding: "0 12px" }} />
            </label>
            <label style={{ display: "block", marginBottom: 12 }}>Reason
              <input value={reason} onChange={(event) => setReason(event.target.value)} style={{ display: "block", width: "100%", marginTop: 6, minHeight: 44, borderRadius: 12, border: "1px solid #3a4f3f", background: "#0b100c", color: "#eeece4", padding: "0 12px" }} />
            </label>
            <button type="button" className="is-apply" onClick={() => {
              const next = Number(qty);
              if (!Number.isFinite(next) || next < 0) return;
              onAdjust?.(next, reason.trim());
              setAdjust(false);
            }}>Save</button>
          </div>
        </div>
      ) : null}
      {editing ? (
        <div role="dialog" aria-modal="true" aria-label={`Edit ${item.name}`} className="sheet-clear" onClick={(event) => { event.stopPropagation(); setEditing(false); }}>
          <div onClick={(event) => event.stopPropagation()} className="sheet-panel">
            <div className="sheet-scroll">
            <div style={{ width: 36, height: 4, borderRadius: 2, background: "#3a4034", margin: "0 auto 12px" }} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ margin: 0, color: "#e0b84c" }}>Edit</h2>
              <button type="button" aria-label="Close" onClick={() => setEditing(false)} style={{ background: "none", border: 0, color: "#eeece4", fontSize: 20 }}>×</button>
            </div>
            <button type="button" className="item-photo item-photo-line" aria-label="Photo" style={{ marginTop: 12 }} onClick={() => editFileRef.current?.click()}>
              {photo ? <img src={photo} alt="" /> : (
                <span>
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                    <rect x="3" y="5" width="18" height="14" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                    <circle cx="8.5" cy="9.5" r="1.3" fill="currentColor" />
                    <path d="M4.2 16.2 8.4 12.8l2.7 2.1 3.3-2.8L19.8 16.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                  </svg>
                  Photo
                </span>
              )}
            </button>
            <input ref={editFileRef} className="item-file" type="file" accept="image/*" aria-label="Edit grower photo" onChange={(event) => { void takePhoto(event.target.files?.[0], true); event.target.value = ""; }} />
            <label style={{ display: "block", fontSize: 12, color: "#9caf88", marginTop: 12 }}>Name
              <input aria-label={`Name for ${item.name}`} maxLength={80} value={nameText} onChange={(event) => setNameText(event.target.value)} style={{ ...field, width: "100%", marginTop: 4, boxSizing: "border-box" }} />
            </label>
            <label style={{ display: "block", fontSize: 12, color: "#9caf88", marginTop: 8 }}>Reorder level ({item.unit}) · blank is off
              <input aria-label={`Reorder level for ${item.name}`} inputMode="decimal" value={reorderText} onChange={(event) => setReorderText(event.target.value)} style={{ ...field, width: "100%", marginTop: 4, boxSizing: "border-box" }} />
            </label>
            <label style={{ display: "block", fontSize: 12, color: "#9caf88", marginTop: 8 }}>N %<input inputMode="decimal" value={nText} onChange={(e) => setNText(e.target.value)} style={{ ...field, width: "100%", marginTop: 4, boxSizing: "border-box" }} /></label>
            <label style={{ display: "block", fontSize: 12, color: "#9caf88", marginTop: 8 }}>P %<input inputMode="decimal" value={pText} onChange={(e) => setPText(e.target.value)} style={{ ...field, width: "100%", marginTop: 4, boxSizing: "border-box" }} /></label>
            <label style={{ display: "block", fontSize: 12, color: "#9caf88", marginTop: 8 }}>K %<input inputMode="decimal" value={kText} onChange={(e) => setKText(e.target.value)} style={{ ...field, width: "100%", marginTop: 4, boxSizing: "border-box" }} /></label>
            <label style={{ display: "block", fontSize: 12, color: "#9caf88", marginTop: 8 }}>Unit
              <select value={unitText} onChange={(e) => setUnitText(e.target.value as typeof unitText)} style={{ ...field, width: "100%", marginTop: 4, boxSizing: "border-box" }}>
                {["lb", "gal", "oz", "g", "kg"].map((u) => <option key={u}>{u}</option>)}
              </select>
            </label>
            <div id="pk-basis" ref={basisRef} style={{ marginTop: 12 }}>
              <span style={{ fontSize: 12, color: "#9caf88" }}>P and K on the label</span>
              <div className="rcv-basis" role="group" aria-label="Phosphorus and potassium basis">
                <button type="button" aria-pressed={pkBasis === "oxide"} onClick={() => setPkBasis("oxide")}>P₂O₅ and K₂O</button>
                <button type="button" aria-pressed={pkBasis === "elemental"} onClick={() => setPkBasis("elemental")}>Elemental</button>
                <button type="button" aria-pressed={pkBasis === "unknown"} onClick={() => setPkBasis("unknown")}>Not set</button>
              </div>
            </div>
            <label style={{ display: "block", fontSize: 12, color: "#9caf88", marginTop: 12 }}>Metallic copper %
              <input ref={mceRef} aria-label="Metallic copper %" inputMode="decimal" value={mceText} onChange={(event) => setMceText(event.target.value)} style={{ ...field, width: "100%", marginTop: 4, boxSizing: "border-box" }} />
              <small style={{ display: "block", marginTop: 4 }}>On the label as Metallic Copper Equivalent.</small>
            </label>
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <label style={{ flex: 1, minWidth: 0, fontSize: 12, color: "#9caf88" }}>REI hours
                <input aria-label={`REI hours for ${item.name}`} inputMode="decimal" value={reiText} onChange={(event) => setReiText(event.target.value)} style={{ ...field, width: "100%", marginTop: 4, boxSizing: "border-box" }} />
              </label>
              <label style={{ flex: 1, minWidth: 0, fontSize: 12, color: "#9caf88" }}>PHI days
                <input aria-label={`PHI days for ${item.name}`} inputMode="decimal" value={phiText} onChange={(event) => setPhiText(event.target.value)} style={{ ...field, width: "100%", marginTop: 4, boxSizing: "border-box" }} />
              </label>
              <label style={{ flex: 1, minWidth: 0, fontSize: 12, color: "#9caf88" }}>Rain-free hours
                <input
                  aria-label={`Rain-free hours for ${item.name}`}
                  inputMode="decimal"
                  value={rainText}
                  onFocus={() => { rainFocus.current = true; }}
                  onChange={(event) => {
                    rainFocus.current = true;
                    if (!rainFreeTyping(event.target.value)) return;
                    setRainText(event.target.value);
                  }}
                  onBlur={() => {
                    rainFocus.current = false;
                    const parsed = parseRainFree(rainText);
                    setRainText(parsed == null ? "" : String(parsed));
                  }}
                  style={{ ...field, width: "100%", marginTop: 4, boxSizing: "border-box" }}
                />
              </label>
            </div>
            <label style={{ display: "block", fontSize: 12, color: "#9caf88", marginTop: 8 }}>EPA reg no.
              <input aria-label={`EPA reg no. for ${item.name}`} maxLength={40} value={epaText} onChange={(event) => setEpaText(event.target.value)} style={{ ...field, width: "100%", marginTop: 4, boxSizing: "border-box" }} />
            </label>
            {formLabel === "Liquid" ? (
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#9caf88", marginTop: 8 }}>
                Weight per gallon ({weightUnitLabel(metric)}) · blank stays unset
                <input aria-label={`Weight per gallon for ${item.name}`} inputMode="decimal" placeholder={weightUnitLabel(metric)} value={weightText} onChange={(event) => setWeightText(event.target.value)} style={field} />
              </label>
            ) : null}
            {error ? <p role="alert" style={{ color: "#c45c4a" }}>{error}</p> : null}
            </div>
            <div className="sheet-foot">
              <button type="button" onClick={() => setEditing(false)}>Back</button>
              <button type="button" onClick={saveEdit}>Save</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
