import { makeAudit, type AuditEntry } from "../db/audit.ts";
import { validateApplication, validateSoilTest, validateStockMovement } from "../db/validate.ts";
import { bookRecords } from "./book-payload.ts";

export type SyncBody = {
  id?: string;
  collection?: string;
  kind?: string;
  payload?: unknown;
  createdAt?: string;
  resolve?: boolean;
};

export type SeenRow = { value: unknown; updatedAt: string; author: string };

const STORE_CAP = 80;
const AUDIT_CAP = 40;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object") return null;
  return value as Record<string, unknown>;
}

function timeOf(value: string): number | null {
  if (!value) return null;
  const n = Date.parse(value);
  return Number.isFinite(n) ? n : null;
}

/** Strictly newer stamp wins. A missing or equal stamp does not overwrite. */
export function newerEditWins(storedAt: string, incomingAt: string): boolean {
  const incoming = timeOf(incomingAt);
  const stored = timeOf(storedAt);
  if (incoming == null) return false;
  if (stored == null) return true;
  return incoming > stored;
}

function check(collection: string, payload: unknown): string | null {
  const row = asRecord(payload);
  if (!row) return null;
  if ((collection === "stock" || collection === "stock_movements") && "quantity" in row) return validateStockMovement(row);
  if (collection === "applications" && "lines" in row) return validateApplication(row);
  if ((collection === "soilSamples" || collection === "soil_tests") && "values" in row) return validateSoilTest(row);
  return null;
}

function remember(store: Map<string, SeenRow>, key: string, row: SeenRow): void {
  if (store.has(key)) store.delete(key);
  store.set(key, row);
  while (store.size > STORE_CAP) {
    const first = store.keys().next().value;
    if (first === undefined) break;
    store.delete(first);
  }
}

function keepIfNewer(store: Map<string, SeenRow>, key: string, row: SeenRow): boolean {
  const prior = store.get(key);
  if (prior && !newerEditWins(prior.updatedAt, row.updatedAt)) return false;
  remember(store, key, {
    ...row,
    updatedAt: row.updatedAt || prior?.updatedAt || new Date().toISOString(),
  });
  return true;
}

/**
 * Ack a device book without keeping the snapshot.
 * Full books were retained in memory until the host returned 502 and the queue never drained.
 * Records inside the book merge one by one: a newer updatedAt wins, an older one does not.
 */
export function acceptSync(
  body: SyncBody,
  store: Map<string, SeenRow>,
  audit: AuditEntry[],
): { status: number; body: Record<string, unknown> } {
  const collection = typeof body.collection === "string" ? body.collection : "";
  if (collection === "book" || collection === "backup.restore") {
    for (const record of bookRecords(body.payload)) {
      const key = `${record.kind}:${record.id}`;
      keepIfNewer(store, key, {
        value: record.value,
        updatedAt: record.updatedAt,
        author: record.author || "This device",
      });
    }
    return { status: 200, body: { ok: true } };
  }
  const invalid = check(collection, body.payload);
  if (invalid) return { status: 400, body: { ok: false, reason: invalid } };
  const payload = asRecord(body.payload);
  const recordId = payload && typeof payload.id === "string" ? payload.id : (typeof body.id === "string" ? body.id : "");
  const updatedAt = payload && typeof payload.updatedAt === "string" ? payload.updatedAt : "";
  const author = payload && typeof payload.author === "string" ? payload.author : "This device";
  const key = recordId ? `${collection}:${recordId}` : "";
  const prior = key ? store.get(key) : undefined;
  if (key && prior && !body.resolve && !newerEditWins(prior.updatedAt, updatedAt)) {
    return { status: 200, body: { ok: true, stale: true } };
  }
  if (key) {
    remember(store, key, {
      value: body.payload,
      updatedAt: updatedAt || new Date().toISOString(),
      author,
    });
  }
  const action = body.kind === "delete" ? "delete" : prior ? "update" : "insert";
  audit.push(makeAudit(collection || "sync", recordId || body.id || "unknown", action, author, prior?.value ?? null, body.payload));
  if (audit.length > AUDIT_CAP) audit.splice(0, audit.length - AUDIT_CAP);
  return { status: 200, body: { ok: true } };
}
