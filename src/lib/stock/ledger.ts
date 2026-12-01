import { clearStorageFull, markStorageFull } from "../sync/storage-full.ts";

export type MovementType = "Received" | "Used" | "Adjusted" | "Counted";

export interface Movement {
  id: string;
  productId: string;
  type: MovementType;
  quantity: number;
  unit: string;
  date: string;
  reason?: string;
  sourceId?: string;
  sourceLabel?: string;
  lotId?: string;
  /** Newest stamp wins when the same id is merged. Older rows simply have none. */
  updatedAt?: string;
  /** A delete. The row stays so a later merge cannot bring it back as a missing hole. */
  deletedAt?: string | null;
}

export interface Lot {
  id: string;
  productId: string;
  lotNumber: string;
  expiry: string | null;
  supplierId: string | null;
  locationId: string | null;
  costTotal: number | null;
  costPerUnit: number | null;
  receivedQty: number;
  unit: string;
  receivedDate: string;
  /** Newest stamp wins when the same lot id is merged. */
  updatedAt?: string;
}

export interface Supplier {
  id: string;
  name: string;
}

export interface StorageLocation {
  id: string;
  name: string;
}

export function onHand(movements: Movement[], productId: string): number {
  return movements
    .filter((m) => m.productId === productId && !m.deletedAt)
    .reduce((sum, m) => sum + m.quantity, 0);
}

export function onHandByLot(movements: Movement[], lotId: string): number {
  return movements
    .filter((m) => m.lotId === lotId && !m.deletedAt)
    .reduce((sum, m) => sum + m.quantity, 0);
}

export function openingCounted(productId: string, amount: number, unit: string): Movement {
  return {
    id: crypto.randomUUID(),
    productId,
    type: "Counted",
    quantity: amount,
    unit,
    date: new Date().toISOString().slice(0, 10),
    reason: "Opening count · migrated",
    sourceLabel: "Migration",
  };
}

export function migrateOnHand(items: { productId: string; amount: number; unit: string }[]): Movement[] {
  return items.map((item) => openingCounted(item.productId, item.amount, item.unit));
}

export function recordReceived(
  productId: string,
  qty: number,
  unit: string,
  lotId?: string,
  sourceLabel?: string,
): Movement {
  return {
    id: crypto.randomUUID(),
    productId,
    type: "Received",
    quantity: qty,
    unit,
    date: new Date().toISOString().slice(0, 10),
    ...(lotId ? { lotId } : {}),
    sourceLabel: sourceLabel || "Receive",
  };
}

export function recordUsed(
  productId: string,
  qty: number,
  unit: string,
  sendId: string,
  lotId?: string,
): Movement {
  return {
    id: crypto.randomUUID(),
    productId,
    type: "Used",
    quantity: -Math.abs(qty),
    unit,
    date: new Date().toISOString().slice(0, 10),
    sourceId: sendId,
    ...(lotId ? { lotId } : {}),
    sourceLabel: `Apply send ${sendId.slice(0, 6)}`,
  };
}

export function recordAdjusted(productId: string, qty: number, unit: string, reason: string, lotId?: string): Movement {
  return {
    id: crypto.randomUUID(),
    productId,
    type: "Adjusted",
    quantity: qty,
    unit,
    date: new Date().toISOString().slice(0, 10),
    reason,
    sourceLabel: "Adjust",
    ...(lotId ? { lotId } : {}),
  };
}

export function recordCounted(productId: string, newOnHand: number, unit: string, prior: number): Movement {
  return {
    id: crypto.randomUUID(),
    productId,
    type: "Counted",
    quantity: newOnHand - prior,
    unit,
    date: new Date().toISOString().slice(0, 10),
    reason: `Physical count · was ${prior}`,
    sourceLabel: "Count",
  };
}

/** Same book Apply writes when a send is recorded. */
export const LEDGER_STORAGE_KEY = "fieldview.stock.ledger.v1";

/** A failed write keeps the rows here so a full phone does not drop a stock move. */
let heldLedger: Movement[] | null = null;

export function readStoredLedger(): Movement[] {
  if (heldLedger) return heldLedger.map((row) => ({ ...row }));
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(LEDGER_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) as Movement[] : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeStoredLedger(rows: Movement[]) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(rows));
    heldLedger = null;
    clearStorageFull();
  } catch {
    heldLedger = rows.map((row) => ({ ...row }));
    markStorageFull();
  }
}

/** Same-tab listeners and other tabs. A storage write already wakes other tabs. */
export function notifyStockLedger(key = LEDGER_STORAGE_KEY) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("fv-stock-ledger"));
  try {
    const channel = new BroadcastChannel("fv-stock");
    channel.postMessage({ key });
    channel.close();
  } catch { /* a browser without BroadcastChannel still has the storage event */ }
}

/** Drop Used rows whose sourceId is this send. The lot stays. On hand is the sum of what remains. */
export function dropSendEntries(movements: Movement[], ids: readonly string[]): Movement[] {
  const keys = new Set(ids.map((id) => id.trim()).filter(Boolean));
  if (keys.size === 0) return movements.slice();
  return movements.filter((row) => !(row.sourceId && keys.has(row.sourceId)));
}

/** Remove this send's ledger rows and tell Stock to read them again. The dropped Used rows are kept so Undo can charge the same amounts. */
export function forgetSendStock(ids: readonly string[]): Movement[] {
  const dropped = sendStockMovements(ids).filter((row) => !row.deletedAt);
  const stored = readStoredLedger();
  const keys = new Set(ids.map((id) => id.trim()).filter(Boolean));
  const now = new Date().toISOString();
  const next = keys.size === 0 ? stored : stored.map((row) => (
    row.sourceId && keys.has(row.sourceId) ? { ...row, deletedAt: now, updatedAt: now } : row
  ));
  writeStoredLedger(next);
  rememberDeletedStock(ids, dropped);
  notifyStockLedger();
  return next.filter((row) => !(row.deletedAt || (row.sourceId && keys.has(row.sourceId))));
}

/** The Used rows this send deducted. Does not write. */
export function sendStockMovements(ids: readonly string[]): Movement[] {
  const keys = new Set(ids.map((id) => id.trim()).filter(Boolean));
  if (keys.size === 0) return [];
  return readStoredLedger().filter((row) => row.sourceId && keys.has(row.sourceId));
}

/** Put the same deducted rows back, so Undo of a delete charges the same amounts again. */
export function restoreSendStock(rows: readonly Movement[]): void {
  if (rows.length === 0) return;
  const current = readStoredLedger();
  const now = new Date().toISOString();
  const incoming = new Map(rows.filter((row) => row.id).map((row) => [row.id, { ...row, deletedAt: null, updatedAt: now }]));
  const kept = current.filter((row) => !incoming.has(row.id));
  writeStoredLedger([...kept, ...incoming.values()]);
  notifyStockLedger();
}

const UNDO_STOCK_KEY = "fieldview.stock.undo.v1";

function readUndoStock(): Record<string, Movement[]> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(UNDO_STOCK_KEY);
    const parsed = raw ? JSON.parse(raw) as Record<string, Movement[]> : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeUndoStock(stash: Record<string, Movement[]>) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(UNDO_STOCK_KEY, JSON.stringify(stash));
  } catch { /* private mode keeps the rows in memory */ }
}

/** Remember the exact Used rows under every id a later Undo might know (event, row, source). */
export function rememberDeletedStock(ids: readonly string[], rows: readonly Movement[]): void {
  if (rows.length === 0) return;
  const stash = readUndoStock();
  const copy = rows.map((row) => ({ ...row }));
  const keys = new Set(ids.map((id) => id.trim()).filter(Boolean));
  for (const row of rows) if (row.sourceId) keys.add(row.sourceId);
  for (const id of keys) stash[id] = copy;
  writeUndoStock(stash);
}

/**
 * Put back the Used rows forgotten for this id. A second call is a no-op,
 * so the named undo and book undo cannot deduct twice.
 */
export function restoreRememberedStock(id: string): Movement[] {
  const key = id.trim();
  if (!key) return [];
  const stash = readUndoStock();
  const rows = stash[key];
  if (!rows?.length) return [];
  restoreSendStock(rows);
  const sig = rows.map((row) => row.id).join("\0");
  for (const name of Object.keys(stash)) {
    const got = stash[name];
    if (got && got.map((row) => row.id).join("\0") === sig) delete stash[name];
  }
  writeUndoStock(stash);
  return rows;
}
