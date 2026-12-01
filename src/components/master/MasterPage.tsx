import { useState } from "react";
import type { MasterTotals } from "@/lib/master/totals";
import { setFarmPaid } from "@/lib/master/master-fns";
import { farmSubLine, paidOffLine, type MasterFarm } from "@/lib/master/handler";
import "./master.css";

const TYPES: { key: keyof MasterTotals["byType"]; label: string; color: string }[] = [
  { key: "applies", label: "Applies", color: "#C9A227" },
  { key: "water", label: "Water", color: "#3EC4D8" },
  { key: "labor", label: "Labor", color: "#C8D0C4" },
  { key: "stages", label: "Stages", color: "#5FA85A" },
  { key: "labs", label: "Labs", color: "#7D9A6A" },
  { key: "harvest", label: "Harvest", color: "#A58BFF" },
  { key: "scouts", label: "Scouts", color: "#FF8A3D" },
  { key: "stock", label: "Stock", color: "#e0b84c" },
];

const count = (n: number) => n.toLocaleString("en-US");

function lastSyncText(iso: string | null): string {
  if (!iso) return "No synced writes yet";
  const at = new Date(iso);
  return "Last sync " + at.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function MasterPage({ totals, farms }: { totals: MasterTotals; farms: MasterFarm[] }) {
  const [rows, setRows] = useState(farms);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<MasterFarm | null>(null);
  const [note, setNote] = useState("");

  async function save(farm: MasterFarm, paid: boolean) {
    setBusy(farm.id);
    setNote("");
    try {
      const result = await setFarmPaid({ data: { farmId: farm.id, paid } });
      if (result.ok) {
        setRows((current) => current.map((row) => (row.id === farm.id ? { ...row, paid: result.paid } : row)));
        try {
          localStorage.setItem("fv.paid." + farm.id, result.paid ? "1" : "0");
          window.dispatchEvent(new CustomEvent("fv-paid-change", { detail: { farmId: farm.id, paid: result.paid } }));
        } catch { /* private mode */ }
      } else {
        setNote(result.reason);
      }
    } catch {
      setNote("Could not save. Try again.");
    } finally {
      setBusy(null);
    }
  }

  function tap(farm: MasterFarm) {
    if (farm.paid) setConfirm(farm);
    else void save(farm, true);
  }

  const kpis = [
    { label: "Accounts", value: totals.accounts },
    { label: "Active · 30 days", value: totals.active30 },
    { label: "Fields", value: totals.fields },
    { label: "Records · " + totals.season, value: totals.recordsThisSeason },
  ];
  return (
    <main className="mp-page">
      <header className="mp-top">
        <div className="mp-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="#1b1507" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 21c0-6 0-9 0-12" />
            <path d="M12 12c-4 0-6-2.5-6-6 4 0 6 2.5 6 6z" fill="#1b1507" fillOpacity=".18" />
            <path d="M12 9c3.5 0 5.5-2 5.5-5.5C14 3.5 12 5.5 12 9z" fill="#1b1507" fillOpacity=".18" />
          </svg>
        </div>
        <div>
          <h1 className="mp-title">Master</h1>
          <div className="mp-sub">
            <span className="mp-lock">
              <svg width="10" height="11" viewBox="0 0 10 11" aria-hidden="true">
                <rect x="1" y="5" width="8" height="5.5" rx="1.5" fill="currentColor" />
                <path d="M3 5V3.5a2 2 0 0 1 4 0V5" stroke="currentColor" strokeWidth="1.4" fill="none" />
              </svg>
              Owner only
            </span>
            Paid farms
          </div>
        </div>
      </header>
      <section className="mp-kpis">
        {kpis.map((kpi) => (
          <div className="mp-card mp-kpi" key={kpi.label}>
            <div className="mp-eyebrow">{kpi.label}</div>
            <div className="mp-value">{count(kpi.value)}</div>
          </div>
        ))}
      </section>
      <section className="mp-types">
        {TYPES.map((type) => (
          <span className="mp-chip" key={type.key}>
            <i style={{ background: type.color }} />
            {type.label}
            <b>{count(totals.byType[type.key])}</b>
          </span>
        ))}
      </section>
      <section className="mp-farms">
        <div className="mp-eyebrow">Farms</div>
        {rows.length === 0 ? (
          <span className="mp-farm-sub">No farms yet</span>
        ) : (
          rows.map((row) => (
            <div className="mp-card mp-farm" key={row.id}>
              <div>
                <b className="mp-farm-name">{row.name}</b>
                <span className="mp-farm-sub">{farmSubLine(row)}</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={row.paid}
                aria-label={"Paid for " + row.name}
                className={row.paid ? "mp-toggle is-on" : "mp-toggle"}
                disabled={busy === row.id}
                onClick={() => tap(row)}
              >
                <i className="mp-knob" />
              </button>
            </div>
          ))
        )}
        {note ? <p className="mp-farm-note">{note}</p> : null}
      </section>
      <footer className="mp-foot">
        <span>{lastSyncText(totals.lastSync)}</span>
        <span>Every view and Paid change is logged to the owner audit · signed-out users aren’t included</span>
      </footer>
      {confirm ? (
        <div className="mp-scrim" role="presentation" onClick={() => setConfirm(null)}>
          <div className="mp-sheet" role="dialog" aria-label="Turn off Paid" onClick={(event) => event.stopPropagation()}>
            <span className="mp-grab" aria-hidden="true" />
            <p className="mp-confirm">{paidOffLine(confirm.name)}</p>
            <div className="mp-confirm-row">
              <button type="button" className="mp-textbtn" onClick={() => setConfirm(null)}>Cancel</button>
              <button type="button" className="mp-textbtn is-danger" onClick={() => { const farm = confirm; setConfirm(null); void save(farm, false); }}>Turn off</button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
