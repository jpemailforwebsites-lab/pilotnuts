import type { PendingOp } from "./queue";

export type SyncRecord = {
  kind: string;
  id: string;
  updatedAt: string;
  author: string;
  value: Record<string, unknown>;
};

const RECORD_KEYS = ["note", "title", "name", "date", "season", "resolvedAt", "product", "kind", "pestOther"] as const;

function stamp(kind: string, raw: unknown): SyncRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id : "";
  if (!id) return null;
  const updatedAt = typeof row.updatedAt === "string" && row.updatedAt
    ? row.updatedAt
    : typeof row.date === "string" ? row.date : "";
  const author = typeof row.author === "string" ? row.author : typeof row.savedBy === "string" ? row.savedBy : "";
  const value: Record<string, unknown> = { id };
  if (updatedAt) value.updatedAt = updatedAt;
  for (const key of RECORD_KEYS) {
    const item = row[key];
    if (typeof item === "string" || typeof item === "number" || item == null) value[key] = item;
  }
  return { kind, id, updatedAt, author, value };
}

/** Sends, flag walks, and issues only. Vine grids stay on the device so the post cannot 502. */
export function bookRecords(payload: unknown): SyncRecord[] {
  if (!payload || typeof payload !== "object") return [];
  const book = payload as { fields?: unknown; records?: unknown };
  const out: SyncRecord[] = [];
  const push = (record: SyncRecord | null) => {
    if (record && out.length < 200) out.push(record);
  };
  if (Array.isArray(book.records)) {
    for (const row of book.records) {
      if (!row || typeof row !== "object") continue;
      const kind = typeof (row as { kind?: unknown }).kind === "string" ? (row as { kind: string }).kind : "record";
      const value = (row as { value?: unknown }).value;
      push(stamp(kind, value && typeof value === "object" ? value : row));
    }
  }
  const fields = Array.isArray(book.fields) ? book.fields : [];
  for (const field of fields) {
    if (!field || typeof field !== "object") continue;
    const doc = field as { fertilizers?: unknown; scouts?: unknown; projects?: unknown };
    for (const row of Array.isArray(doc.fertilizers) ? doc.fertilizers : []) push(stamp("send", row));
    for (const row of Array.isArray(doc.scouts) ? doc.scouts : []) push(stamp("scout", row));
    for (const row of Array.isArray(doc.projects) ? doc.projects : []) push(stamp("issue", row));
  }
  return out;
}

/** A book ack small enough for the queue and for /api/sync. The vine grid stays on the phone. */
export function slimBookPayload(payload: unknown): unknown {
  if (!payload || typeof payload !== "object") return { activeId: "", fields: [], opIds: [], records: [] };
  const book = payload as { activeId?: unknown; fields?: unknown; ops?: unknown };
  const fields = Array.isArray(book.fields) ? book.fields : [];
  const ops = Array.isArray(book.ops) ? book.ops : [];
  return {
    activeId: typeof book.activeId === "string" ? book.activeId : "",
    fields: fields.slice(0, 80).flatMap((field) => {
      if (!field || typeof field !== "object") return [];
      const row = field as { id?: unknown; name?: unknown; version?: unknown };
      return [{
        id: typeof row.id === "string" ? row.id : "",
        name: typeof row.name === "string" ? row.name.slice(0, 60) : "",
        version: typeof row.version === "number" ? row.version : 0,
      }];
    }),
    opIds: ops.slice(0, 200).flatMap((op) => {
      if (!op || typeof op !== "object" || typeof (op as { id?: unknown }).id !== "string") return [];
      return [(op as { id: string }).id];
    }),
    records: bookRecords(payload).map((record) => ({
      kind: record.kind,
      id: record.id,
      updatedAt: record.updatedAt,
      value: record.value,
    })),
  };
}

/** What /api/sync receives. Book posts are the slim ack so a full snapshot cannot 502 the host. */
export function bodyForPost(op: PendingOp): PendingOp {
  if (op.collection !== "book" && op.collection !== "backup.restore") return op;
  return { ...op, payload: slimBookPayload(op.payload) };
}
