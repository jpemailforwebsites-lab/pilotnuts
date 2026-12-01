import { isMasterOwner } from "./gate.ts";
import { computeMasterTotals, type MasterTotals, type TotalsInput } from "./totals.ts";

export type OwnerAuditRow = { userId: string; action: "view"; path: "/master"; detail: { season: number } };

export type MasterRequest = {
  /** Session user id from the existing auth helper, or null when signed out. Used for audit. */
  userId: string | null;
  /** Session user's verified email, or null when signed out / unavailable. */
  userEmail: string | null;
  now: string;
  /** SELECT-only read of the real tables (Step 0). Never called for a denied request. */
  loadInput: () => Promise<TotalsInput>;
  /** Writes the one audit row. A rejection means 500 and no data. */
  insertAudit: (row: OwnerAuditRow) => Promise<void>;
};

export type MasterResult = { status: 404 } | { status: 200; totals: MasterTotals };

export async function handleMasterRequest(req: MasterRequest): Promise<MasterResult> {
  if (!isMasterOwner(req.userEmail)) return { status: 404 };
  const totals = computeMasterTotals(await req.loadInput(), req.now);
  await req.insertAudit({ userId: (req.userId ?? "").trim(), action: "view", path: "/master", detail: { season: totals.season } });
  return { status: 200, totals };
}

export type MasterFarm = { id: string; name: string; paid: boolean; ownerName: string; fields: number; people: number };

export type PaidFlip = { ok: true; farmId: string; paid: boolean; changed: boolean } | { ok: false; reason: string };

export async function handleMasterFarms(req: { userId: string | null; userEmail: string | null; loadFarms: () => Promise<MasterFarm[]> }): Promise<{ status: 404 } | { status: 200; farms: MasterFarm[] }> {
  if (!isMasterOwner(req.userEmail)) return { status: 404 };
  return { status: 200, farms: await req.loadFarms() };
}

export async function handleSetFarmPaid(req: { userId: string | null; userEmail: string | null; farmId: unknown; paid: unknown; flip: (farmId: string, paid: boolean, userId: string) => Promise<PaidFlip> }): Promise<{ status: 404 } | { status: 200; result: PaidFlip }> {
  if (!isMasterOwner(req.userEmail)) return { status: 404 };
  const farmId = typeof req.farmId === "string" ? req.farmId.trim() : "";
  if (farmId === "" || typeof req.paid !== "boolean") return { status: 200, result: { ok: false, reason: "Bad request." } };
  return { status: 200, result: await req.flip(farmId, req.paid, (req.userId ?? "").trim()) };
}

export function farmSubLine(farm: { ownerName: string; fields: number; people: number }): string {
  const parts: string[] = [];
  const owner = farm.ownerName.trim();
  if (owner) parts.push(owner);
  parts.push(farm.fields + (farm.fields === 1 ? " field" : " fields"));
  parts.push(farm.people + (farm.people === 1 ? " person" : " people"));
  return parts.join(" · ");
}

export function paidOffLine(name: string): string {
  return "Turn off Paid for " + (name.trim() || "this farm") + "? Invites, Apply and Plan stop until it's back on.";
}

/** Entry-point flag for the field app. True only for the owner. No table read, no audit row. */
export function handleMasterAccess(req: { userEmail: string | null }): { master: boolean } {
  return { master: isMasterOwner(req.userEmail) };
}

/** Client rule: show the entry point only on a strict `master: true` from the server. */
export function showMasterEntry(response: unknown): boolean {
  return typeof response === "object" && response !== null && (response as { master?: unknown }).master === true;
}
