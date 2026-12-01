import { useEffect, useRef, useState } from "react";
import { Camera, ChevronRight, Plus, ScanLine, Search } from "lucide-react";
import { Sheet } from "./panels";
import { STOCK_TIPS, TipsButton } from "./tips-sheet";
import {
  DRY_UNITS,
  LIQUID_UNITS,
  STOCK_NUTRIENTS,
  catalogMatches,
  draftFromBottle,
  emptyDraft,
  readBottle,
  shelfFill,
  shelfLine,
  type BottleDraft,
  type BottleForm,
  type CatalogProduct,
  type SizeUnit,
  type StockBottle,
} from "@/lib/field/stock";
import type { Nutrient } from "@/lib/field/budget";
import { drawsForBottle, type BottleDraw } from "@/lib/field/nutrient-ledger";
import type { FieldDoc } from "@/lib/field/types";

type AddStep = "paths" | "scan";
type Filter = "all" | "liquid" | "dry";

const PILL = [
  { key: "N" as const, label: "N", color: "#3E9A62" },
  { key: "P" as const, label: "P₂O₅", color: "#E07A3A" },
  { key: "K" as const, label: "K₂O", color: "#7B61C9" },
];

export function StockScreen({ bottles, onChange, fields = [], openId = null, onOpened }: { bottles: StockBottle[]; onChange: (next: StockBottle[]) => void; fields?: FieldDoc[]; openId?: string | null; onOpened?: () => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<CatalogProduct | null>(null);
  const [custom, setCustom] = useState(false);
  const [detail, setDetail] = useState<StockBottle | null>(null);
  const [editing, setEditing] = useState<StockBottle | null>(null);
  useEffect(() => {
    if (!openId) return;
    const bottle = bottles.find((item) => item.id === openId);
    if (!bottle) return;
    setAdding(false);
    setPicked(null);
    setCustom(false);
    setDetail(bottle);
    setEditing(bottle);
    onOpened?.();
  }, [openId]);

  const shown = bottles.filter((bottle) => {
    if (filter === "liquid" && bottle.form !== "liquid") return false;
    if (filter === "dry" && bottle.form !== "dry") return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return bottle.name.toLowerCase().includes(q) || shelfLine(bottle).toLowerCase().includes(q);
  });
  const sampleCount = bottles.filter((bottle) => bottle.sample).length;
  const allSample = bottles.length > 0 && sampleCount === bottles.length;

  const saveNew = (bottle: StockBottle) => {
    onChange([bottle, ...bottles.filter((item) => item.id !== bottle.id)]);
    setAdding(false);
    setPicked(null);
    setCustom(false);
    setEditing(null);
  };

  const saveEdit = (bottle: StockBottle) => {
    const next = bottles.map((item) => {
      if (item.id !== bottle.id) return item;
      const saved: StockBottle = { ...item, ...bottle, photo: bottle.photo ?? item.photo, runsOut: item.runsOut };
      if (!bottle.pkBasis) delete saved.pkBasis;
      return saved;
    });
    onChange(next);
    setEditing(null);
    setDetail(next.find((item) => item.id === bottle.id) ?? bottle);
  };

  if (detail && !editing) {
    return (
      <BottleDetail
        bottle={detail}
        onBack={() => setDetail(null)}
        onEdit={() => setEditing(detail)}
        onAdjust={(onHand) => {
          const next = { ...detail, onHand, updatedAt: new Date().toISOString() };
          onChange(bottles.map((item) => (item.id === detail.id ? next : item)));
          setDetail(next);
        }}
        draws={drawsForBottle(fields, detail.id)}
      />
    );
  }

  return (
    <section className="fx-page sk-page" aria-label="Stock">
      <header className="sk-top">
        <h1>Stock</h1>
        <TipsButton tab="Stock" tips={STOCK_TIPS} />
        <span>{bottles.length} {bottles.length === 1 ? "bottle" : "bottles"}{allSample ? " · sample" : ""}</span>
      </header>
      <div className="fx-body">
        <button type="button" className="sk-add" onClick={() => { setAdding(true); setPicked(null); setCustom(false); }}>+ Add bottle</button>
        <div className="sk-filters" role="group" aria-label="Form">
          {(["all", "liquid", "dry"] as const).map((id) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {id === "all" ? "All" : id === "liquid" ? "Liquid" : "Dry"}
            </button>
          ))}
        </div>
        <label className="sk-search">
          <Search size={18} aria-hidden="true" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search stock" aria-label="Search stock" />
        </label>
        {shown.length === 0 ? <p className="sk-empty">No bottles match</p> : null}
        {shown.map((bottle) => {
          const fill = shelfFill(bottle);
          return (
            <button key={bottle.id} type="button" className="sk-card" onClick={() => setDetail(bottle)}>
              <Thumb bottle={bottle} />
              <span className="sk-card-copy">
                <span className="sk-name">
                  <b>{bottle.name}</b>
                  {bottle.sample ? <em>Sample</em> : null}
                </span>
                <span className="sk-line">{shelfLine(bottle)}</span>
                <span className="sk-amt">
                  <span>{fill.label}</span>
                  <span className={fill.low ? "sk-bar is-low" : "sk-bar"} aria-hidden="true"><i style={{ width: `${fill.pct}%` }} /></span>
                </span>
                {fill.hint ? <span className="sk-hint">{fill.hint}</span> : null}
              </span>
            </button>
          );
        })}
        {allSample ? <p className="sk-pill">Sample data</p> : null}
      </div>
      {adding && !picked && !custom ? (
        <AddSheet
          onClose={() => setAdding(false)}
          onPick={(product) => setPicked(product)}
          onCustom={() => setCustom(true)}
        />
      ) : null}
      {picked ? (
        <ConfirmSheet
          product={picked}
          onBack={() => setPicked(null)}
          onClose={() => { setPicked(null); setAdding(false); }}
          onSave={saveNew}
        />
      ) : null}
      {custom || editing ? (
        <CustomSheet
          bottle={editing}
          onBack={() => { setCustom(false); setEditing(null); }}
          onClose={() => { setCustom(false); setEditing(null); setAdding(false); }}
          onSave={editing ? saveEdit : saveNew}
        />
      ) : null}
    </section>
  );
}

function Thumb({ bottle }: { bottle: StockBottle }) {
  if (bottle.photo) return <img className="sk-thumb" src={bottle.photo} alt="" />;
  return <PhotoPlaceholder />;
}

function PhotoPlaceholder({ large = false }: { large?: boolean }) {
  return (
    <span className={large ? "sk-thumb sk-photo lg" : "sk-thumb sk-photo"} aria-hidden="true">
      <svg viewBox="0 0 24 24" width={large ? 28 : 22} height={large ? 28 : 22}>
        <rect x="3" y="5" width="18" height="14" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="8.5" cy="9.5" r="1.3" fill="currentColor" />
        <path d="M4.2 16.2 8.4 12.8l2.7 2.1 3.3-2.8L19.8 16.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

function AddSheet({ onClose, onPick, onCustom }: { onClose: () => void; onPick: (product: CatalogProduct) => void; onCustom: () => void }) {
  const [step, setStep] = useState<AddStep>("paths");
  const [q, setQ] = useState("");
  const [upc, setUpc] = useState("");
  const matches = catalogMatches(step === "scan" ? upc : q);
  return (
    <Sheet title="Add bottle" gold onClose={onClose} readOnly>
      <div className="sk-paths">
        <button type="button" className={step === "paths" ? "sk-path is-primary" : "sk-path"} onClick={() => setStep("paths")}>
          <i><Search size={18} /></i>
          <span><b>Search</b><small>Catalog · ~120 products + yours</small></span>
          <ChevronRight size={18} />
        </button>
        <button type="button" className={step === "scan" ? "sk-path is-primary" : "sk-path"} onClick={() => setStep("scan")}>
          <i><ScanLine size={18} /></i>
          <span><b>Scan barcode</b><small>Match a catalog UPC</small></span>
          <ChevronRight size={18} />
        </button>
        <button type="button" className="sk-path" onClick={onCustom}>
          <i><Plus size={18} /></i>
          <span><b>Custom</b><small>Name + analysis by hand</small></span>
          <ChevronRight size={18} />
        </button>
      </div>
      {step === "paths" ? (
        <label className="sk-search">
          <Search size={18} aria-hidden="true" />
          <input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search the catalog" aria-label="Search the catalog" />
        </label>
      ) : (
        <label className="sk-search">
          <ScanLine size={18} aria-hidden="true" />
          <input value={upc} onChange={(event) => setUpc(event.target.value)} placeholder="Catalog UPC" aria-label="Catalog UPC" inputMode="numeric" />
        </label>
      )}
      <p className="sk-kicker">{step === "scan" ? "UPC MATCHES · SAMPLE" : "CATALOG MATCHES · SAMPLE"}</p>
      <div className="sk-matches">
        {(step === "scan" && upc.trim() === "" ? [] : matches).map((item) => (
          <button key={item.id} type="button" className="sk-match" onClick={() => onPick(item)}>
            <span className="sk-swatch" aria-hidden="true" />
            <span>
              <b>{item.name}</b>
              <small>{item.form === "liquid" ? "Liquid" : "Dry"} · {item.brand}</small>
            </span>
          </button>
        ))}
        {step === "scan" && upc.trim() === "" ? <p className="sk-note">Type a sample UPC. This preview does not open the camera.</p> : null}
        {step === "scan" && upc.trim() !== "" && matches.length === 0 ? <p className="sk-note">No catalog UPC matches that.</p> : null}
      </div>
      <p className="sk-note">Search is primary — scan and custom stay one tap away. Sample catalog only.</p>
    </Sheet>
  );
}

function ConfirmSheet({ product, onBack, onClose, onSave }: { product: CatalogProduct; onBack: () => void; onClose: () => void; onSave: (bottle: StockBottle) => void }) {
  const units = product.form === "liquid" ? (["gal", "L"] as const) : (["lb", "kg"] as const);
  const [size, setSize] = useState(String(product.size));
  const [unit, setUnit] = useState<SizeUnit>(product.unit);
  const [qty, setQty] = useState("1");
  const [photo, setPhoto] = useState("");
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const save = () => {
    const draft = emptyDraft();
    draft.name = product.name.replace(/\s+\d.*$/, "").replace(/\s+\d+(?:\.\d+)?-\d.*$/, "").trim() || product.name;
    if (product.id === "cat-fish-hydro") draft.name = "Fish hydrolysate";
    draft.brand = "Sample";
    draft.form = product.form;
    draft.size = size;
    draft.unit = (units as readonly string[]).includes(unit) ? unit : units[0];
    draft.onHand = qty;
    draft.analysis = analysisDraftFrom(product.analysis);
    const result = readBottle(draft, crypto.randomUUID(), new Date().toISOString(), true);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    onSave(photo ? { ...result.bottle, photo } : result.bottle);
  };
  return (
    <Sheet
      title="Confirm"
      gold
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={onBack}>Back</button>
          <button type="button" className="btn btn-primary btn-lg" onClick={save}>Add to stock</button>
        </>
      }
    >
      <div className="sk-confirm-head">
        <PhotoPlaceholder large />
        <span>
          <b>{product.name.replace(/\s+\d+(?:\.\d+)?-\d.*$/, "")}</b>
          <small>{shelfLine({ analysis: { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, S: 0, Zn: 0, B: 0, Mn: 0, Fe: 0, Cu: 0, ...product.analysis } })} · {product.form} · sample</small>
        </span>
      </div>
      {error ? <p className="sk-note is-warn">{error}</p> : null}
      <div className="sk-split">
        <label>
          <span>Size</span>
          <input inputMode="decimal" value={size} onChange={(event) => setSize(event.target.value)} />
        </label>
        <div>
          <span>Unit</span>
          <div className="sk-units" role="group" aria-label="Unit">
            {units.map((item) => (
              <button key={item} type="button" aria-pressed={unit === item} onClick={() => setUnit(item)}>{item}</button>
            ))}
          </div>
        </div>
      </div>
      <label className="sk-field">
        <span>Quantity on hand</span>
        <input inputMode="decimal" value={qty} onChange={(event) => setQty(event.target.value)} />
      </label>
      <button type="button" className="sk-snap" onClick={() => fileRef.current?.click()}>
        <i>{photo ? <img src={photo} alt="" /> : <Camera size={18} />}</i>
        <span><b>Snap your bottle</b><small>Grower’s photo · not the label art</small></span>
      </button>
      <input ref={fileRef} className="sk-file" type="file" accept="image/*" capture="environment" aria-label="Grower photo" onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void shrinkPhoto(file).then(setPhoto);
      }} />
      <p className="sk-note">Photo is optional — used as your shelf thumbnail. Sample product.</p>
    </Sheet>
  );
}

function CustomSheet({ bottle, onBack, onClose, onSave }: { bottle: StockBottle | null; onBack: () => void; onClose: () => void; onSave: (bottle: StockBottle) => void }) {
  const [draft, setDraft] = useState<BottleDraft>(() => (bottle ? draftFromBottle(bottle) : emptyDraft()));
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const [micros, setMicros] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const units = draft.form === "liquid" ? (["gal", "L"] as const) : (["lb", "kg"] as const);
  const rim = (key: string) => (checked.has(key) ? " is-check" : "");
  const clear = (key: string) => setChecked((current) => {
    if (!current.has(key)) return current;
    const next = new Set(current);
    next.delete(key);
    return next;
  });
  const setForm = (form: BottleForm) => {
    const nextUnits = form === "liquid" ? LIQUID_UNITS : DRY_UNITS;
    setDraft((current) => ({
      ...current,
      form,
      unit: (nextUnits as readonly string[]).includes(current.unit) ? current.unit : nextUnits[0],
    }));
  };
  const readLabel = () => {
    const next = emptyDraft();
    next.name = "Seaweed meal";
    next.form = "dry";
    next.unit = "lb";
    next.size = "50";
    next.onHand = bottle ? String(bottle.onHand) : "1";
    next.analysis = { ...next.analysis, N: "1.5", P: "0.5", K: "2.0" };
    setDraft(next);
    setChecked(new Set(["name", "N", "P", "K"]));
    setMicros(false);
  };
  const save = () => {
    const result = readBottle(draft, bottle?.id ?? crypto.randomUUID(), new Date().toISOString(), bottle?.sample === true || !bottle);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    onSave({ ...result.bottle, photo: bottle?.photo, runsOut: bottle?.runsOut });
  };
  return (
    <Sheet
      title={bottle ? "Edit bottle" : "Custom"}
      gold
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={onBack}>Back</button>
          <button type="submit" form="custom-bottle" className="btn btn-primary btn-lg">{bottle ? "Save bottle" : "Save bottle"}</button>
        </>
      }
    >
      <form id="custom-bottle" className="sk-form" aria-label="Custom bottle" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <button type="button" className="sk-snap" onClick={() => fileRef.current?.click()}>
        <i><Camera size={18} /></i>
        <span><b>Read label from photo</b><small>Prefills fields · confirm gold highlights</small></span>
      </button>
      <input ref={fileRef} className="sk-file" type="file" accept="image/*" aria-label="Label photo" onChange={(event) => { if (event.target.files?.[0]) readLabel(); }} />
      {error ? <p className="sk-note is-warn">{error}</p> : null}
      <label className={`sk-field${rim("name")}`}>
        <span>Name{checked.has("name") ? " · check" : ""}</span>
        <input value={draft.name} maxLength={80} onFocus={() => clear("name")} onChange={(event) => { clear("name"); setDraft({ ...draft, name: event.target.value }); }} />
      </label>
      <div className="sk-split">
        <label className={`sk-field${rim("N")}`}>
          <span>N{checked.has("N") ? " · check" : ""}</span>
          <input inputMode="decimal" value={draft.analysis.N} onFocus={() => clear("N")} onChange={(event) => { clear("N"); setAnalysis(setDraft, draft, "N", event.target.value); }} />
        </label>
        <label className={`sk-field${rim("P")}`}>
          <span>{draft.pkBasis === "elemental" ? "P" : "P₂O₅"}{checked.has("P") ? " · check" : ""}</span>
          <input inputMode="decimal" value={draft.analysis.P} onFocus={() => clear("P")} onChange={(event) => { clear("P"); setAnalysis(setDraft, draft, "P", event.target.value); }} />
        </label>
      </div>
      <div className="sk-split">
        <label className={`sk-field${rim("K")}`}>
          <span>{draft.pkBasis === "elemental" ? "K" : "K₂O"}{checked.has("K") ? " · check" : ""}</span>
          <input inputMode="decimal" value={draft.analysis.K} onFocus={() => clear("K")} onChange={(event) => { clear("K"); setAnalysis(setDraft, draft, "K", event.target.value); }} />
        </label>
        <div className="sk-field">
          <span>Form</span>
          <div className="sk-units" role="group" aria-label="Form">
            <button type="button" aria-pressed={draft.form === "liquid"} onClick={() => setForm("liquid")}>Liquid</button>
            <button type="button" aria-pressed={draft.form === "dry"} onClick={() => setForm("dry")}>Dry</button>
          </div>
        </div>
      </div>
      <button type="button" className="sk-micros" aria-expanded={micros} onClick={() => setMicros((open) => !open)}>
        Micros <ChevronRight size={16} />
      </button>
      {micros ? (
        <div className="sk-micros-grid">
          {STOCK_NUTRIENTS.filter((key) => key !== "N" && key !== "P" && key !== "K").map((key) => (
            <label key={key} className="sk-field">
              <span>{key}</span>
              <input inputMode="decimal" value={draft.analysis[key]} onChange={(event) => setAnalysis(setDraft, draft, key, event.target.value)} />
            </label>
          ))}
        </div>
      ) : null}
      <div className="sk-field">
        <span>P and K on the label</span>
        <div className="sk-units" role="group" aria-label="Phosphorus and potassium basis">
          <button type="button" aria-pressed={draft.pkBasis === "oxide"} onClick={() => setDraft({ ...draft, pkBasis: "oxide" })}>P₂O₅ and K₂O</button>
          <button type="button" aria-pressed={draft.pkBasis === "elemental"} onClick={() => setDraft({ ...draft, pkBasis: "elemental" })}>Elemental</button>
          <button type="button" aria-pressed={draft.pkBasis === "unknown"} onClick={() => setDraft({ ...draft, pkBasis: "unknown" })}>Not set</button>
        </div>
      </div>
      <div className="sk-split">
        <label className="sk-field">
          <span>Size</span>
          <input inputMode="decimal" value={draft.size} onChange={(event) => setDraft({ ...draft, size: event.target.value })} />
        </label>
        <div className="sk-field">
          <span>Unit</span>
          <div className="sk-units" role="group" aria-label="Unit">
            {units.map((item) => (
              <button key={item} type="button" aria-pressed={draft.unit === item} onClick={() => setDraft({ ...draft, unit: item })}>{item}</button>
            ))}
          </div>
        </div>
      </div>
      {draft.form === "liquid" ? (
        <label className="sk-field">
          <span>Density (lb/gal)</span>
          <input inputMode="decimal" value={draft.density} onChange={(event) => setDraft({ ...draft, density: event.target.value })} />
        </label>
      ) : null}
      <p className="sk-note">Gold rim = read from photo — tap to confirm or edit. Density only when liquid. Sample.</p>
      </form>
    </Sheet>
  );
}

function BottleDetail({ bottle, onBack, onEdit, onAdjust, draws }: { bottle: StockBottle; onBack: () => void; onEdit: () => void; onAdjust: (onHand: number) => void; draws: BottleDraw[] }) {
  const fill = shelfFill(bottle);
  const left = bottle.onHand < 1 ? Math.round(bottle.onHand * bottle.size * 100) / 100 : bottle.onHand * bottle.size;
  const [adjust, setAdjust] = useState(false);
  const [count, setCount] = useState(String(bottle.onHand));
  const log = draws;
  return (
    <section className="fx-page sk-page" aria-label={bottle.name}>
      <header className="sk-detail-bar">
        <button type="button" onClick={onBack} aria-label="Back"><span aria-hidden="true">‹</span> Bottle</button>
        <button type="button" className="sk-edit" onClick={onEdit}>Edit</button>
      </header>
      <div className="fx-body">
        <div className="sk-hero">
          <Thumb bottle={bottle} />
          <div>
            <h1>{bottle.name}</h1>
            <p>{bottle.form === "liquid" ? "Liquid" : "Dry"} · {trim(bottle.size)} {bottle.unit} {bottle.form === "liquid" ? "jugs" : "bags"}{bottle.sample ? " · sample" : ""}</p>
            <div className="sk-pills">
              {PILL.map((item) => (
                <span key={item.key}><i style={{ background: item.color }} /> {item.label} {trim(bottle.analysis[item.key])}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="sk-remain">
          <div>
            <b>{trim(left)} {bottle.unit} left</b>
            <span>of {trim(bottle.size)} {bottle.unit} · {fill.pct}%</span>
          </div>
          <span className={fill.low ? "sk-bar is-low" : "sk-bar"} aria-hidden="true"><i style={{ width: `${fill.pct}%` }} /></span>
          {fill.hint ? <em>{fill.hint}{bottle.sample ? " · sample pace" : ""}</em> : null}
        </div>
        <h2>Drawn by Apply</h2>
        {log.length === 0 ? <p className="sk-note">No sends from this bottle yet.</p> : (
          <ul className="sk-log">
            {log.map((row) => (
              <li key={row.id}>
                <span>{row.date}</span>
                <span><b>{row.title}</b><small>{row.meta}</small></span>
                <em>{row.delta}</em>
              </li>
            ))}
          </ul>
        )}
        <div className="sk-actions">
          <button type="button" onClick={() => setAdjust((open) => !open)}>Adjust count</button>
          <button type="button" className="is-gold" onClick={onEdit}>Edit bottle</button>
        </div>
        {adjust ? (
          <form className="sk-adjust" onSubmit={(event) => {
            event.preventDefault();
            const n = Number(count);
            if (!Number.isFinite(n) || n < 0) return;
            onAdjust(n);
            setAdjust(false);
          }}>
            <label>
              <span>Containers on hand</span>
              <input inputMode="decimal" value={count} onChange={(event) => setCount(event.target.value)} />
            </label>
            <button type="submit">Save count</button>
          </form>
        ) : null}
        <p className="sk-note">Sends pull from this bottle and deduct.</p>
        {bottle.sample ? <p className="sk-pill">Sample data</p> : null}
      </div>
    </section>
  );
}

function setAnalysis(setDraft: (next: BottleDraft) => void, draft: BottleDraft, key: Nutrient, value: string) {
  setDraft({ ...draft, analysis: { ...draft.analysis, [key]: value } });
}

function analysisDraftFrom(partial: Partial<Record<Nutrient, number>>): Record<Nutrient, string> {
  const draft = emptyDraft().analysis;
  for (const key of STOCK_NUTRIENTS) {
    const n = partial[key];
    if (n && n > 0) draft[key] = String(n);
  }
  return draft;
}

function trim(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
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
