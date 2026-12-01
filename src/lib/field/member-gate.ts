/**
 * G-2 member gate. Pure, no SQL.
 * Access is per farm. No row, or a removed row, is "none".
 * The farm owner is always "owner", even when the stored role is still "admin".
 * A stored "admin" who is not the farm owner reads as "editor".
 * Roles in the field app are Owner, Editor and Viewer. Admin is dropped.
 */
export type MemberAccess = "none" | "viewer" | "editor" | "owner";

export type MemberRow = { role?: string | null; removed_at?: string | null } | null | undefined;

export type MemberAccessOpts = {
  userId?: string | null;
  ownerUserId?: string | null;
};

export function memberAccess(row: MemberRow, opts?: MemberAccessOpts): MemberAccess {
  if (!row || row.removed_at) return "none";
  const userId = opts?.userId ?? null;
  const ownerUserId = opts?.ownerUserId ?? null;
  if (userId && ownerUserId && userId === ownerUserId) return "owner";
  if (row.role === "owner") return "owner";
  if (row.role === "admin") return "editor";
  if (row.role === "editor") return "editor";
  return "viewer";
}

/** Reads (history, export, lab files): any active member of the farm. */
export function memberCanRead(access: MemberAccess): boolean {
  return access !== "none";
}

/** Writes (import, device, send, stock, stage, settings, field edits): editor or owner. */
export function memberCanWrite(access: MemberAccess): boolean {
  return access === "editor" || access === "owner";
}

/** People, invites and share links: the farm owner only. */
export function memberCanManage(access: MemberAccess): boolean {
  return access === "owner";
}
