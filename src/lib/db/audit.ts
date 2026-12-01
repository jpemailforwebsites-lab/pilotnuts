export interface AuditEntry {
  id: string;
  tableName: string;
  recordId: string;
  action: "insert" | "update" | "delete";
  actor: string;
  at: string;
  before: unknown;
  after: unknown;
}
export function makeAudit(
  tableName: string,
  recordId: string,
  action: AuditEntry["action"],
  actor: string,
  before: unknown,
  after: unknown,
): AuditEntry {
  return {
    id: crypto.randomUUID(),
    tableName,
    recordId,
    action,
    actor,
    at: new Date().toISOString(),
    before,
    after,
  };
}
