import React from "react";
export interface ConflictVersion {
  value: unknown;
  updatedAt: string;
  author: string;
}
interface Props {
  recordId: string;
  collection: string;
  local: ConflictVersion;
  remote: ConflictVersion;
  onPick: (choice: "local" | "remote", recordId: string) => void;
  onClose: () => void;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return value;
  return "—";
}

function rowsFor(collection: string, value: unknown): { label: string; value: string }[] {
  const row = asRecord(value);
  if (!row) return [{ label: "Value", value: text(value) }];
  if (collection === "stock-bottle") {
    return [
      { label: "Name", value: text(row.name) },
      { label: "Form", value: text(row.form) },
      { label: "On hand", value: text(row.onHand) },
      { label: "Unit", value: text(row.unit) },
      { label: "Notes", value: text(row.notes) },
    ];
  }
  if (collection === "stock-movement") {
    return [
      { label: "Type", value: text(row.type) },
      { label: "Quantity", value: text(row.quantity) },
      { label: "Date", value: text(row.date) },
    ];
  }
  if (collection === "stock-lot") {
    return [
      { label: "Lot", value: text(row.lotNumber ?? row.number) },
      { label: "Expiry", value: text(row.expiry ?? row.expires) },
      { label: "Received", value: text(row.receivedQty ?? row.quantity) },
    ];
  }
  const lines: { label: string; value: string }[] = [];
  for (const [key, item] of Object.entries(row)) {
    if (key === "updatedAt" || key === "id") continue;
    if (item == null || typeof item === "object") continue;
    lines.push({ label: key, value: text(item) });
    if (lines.length >= 6) break;
  }
  return lines.length ? lines : [{ label: "Record", value: text(row.name) }];
}

function conflictTitle(collection: string, local: unknown, remote: unknown): string {
  const name = text(asRecord(local)?.name);
  const other = text(asRecord(remote)?.name);
  const label = name !== "—" ? name : other;
  if (collection === "stock-bottle") return label !== "—" ? `Stock conflict · ${label}` : "Stock conflict";
  if (collection === "stock-movement") return "Stock movement conflict";
  if (collection === "stock-lot") return "Lot conflict";
  if (collection === "fields") return "Field conflict";
  return "Needs a look";
}

function when(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toLocaleString();
}

function Side({ title, version, rows, onKeep }: { title: string; version: ConflictVersion; rows: { label: string; value: string }[]; onKeep: () => void }) {
  return (
    <div style={{ border: "1px solid #2a2a28", borderRadius: 10, padding: 10 }}>
      <strong>{title}</strong>
      <div style={{ fontSize: 12, color: "#9caf88" }}>{version.author}{when(version.updatedAt) ? ` · ${when(version.updatedAt)}` : ""}</div>
      <dl style={{ margin: "8px 0 0", display: "grid", gap: 4 }}>
        {rows.map((row) => (
          <div key={row.label}>
            <dt style={{ fontSize: 11, color: "#9caf88" }}>{row.label}</dt>
            <dd style={{ margin: 0, fontSize: 14 }}>{row.value}</dd>
          </div>
        ))}
      </dl>
      <button type="button" onClick={onKeep} style={{ marginTop: 8, width: "100%", padding: 8, borderRadius: 8, background: "#C4A035", color: "#000", border: "none" }}>Keep this</button>
    </div>
  );
}

export function ConflictMerge({ recordId, collection, local, remote, onPick, onClose }: Props) {
  return (
    <div className="sheet" role="dialog" aria-modal="true" style={{ background: "#0c100d", padding: 16, color: "#eeece4" }}>
      <h3>{conflictTitle(collection, local.value, remote.value)}</h3>
      <p style={{ fontSize: 13, color: "#9caf88" }}>Same record edited on two devices. Pick one.</p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, margin: "12px 0" }}>
        <Side title="This device" version={local} rows={rowsFor(collection, local.value)} onKeep={() => onPick("local", recordId)} />
        <Side title="Other device" version={remote} rows={rowsFor(collection, remote.value)} onKeep={() => onPick("remote", recordId)} />
      </div>
      <button type="button" onClick={onClose}>Cancel</button>
    </div>
  );
}
