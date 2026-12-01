import { formatMonthDay } from "./units.ts";

export function initials(name: string): string {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/** Owner wins. Otherwise the book role. */
export function roleChip(owner: boolean, role: string | null | undefined): string {
  if (owner) return "Owner";
  if (role === "admin") return "Admin";
  if (role === "editor") return "Editor";
  return "Viewer";
}

export type SyncFace = {
  tone: "ok" | "wait" | "bad";
  label: string;
  action: "Changes" | "Fix";
  dest: "changes" | "pending";
};

/** Red beats gold. Gold when something is queued or the phone is offline. */
export function syncFace(input: { rejected: number; queued: number; offline: boolean }): SyncFace {
  const rejected = Number.isFinite(input.rejected) && input.rejected > 0 ? Math.floor(input.rejected) : 0;
  if (rejected > 0) {
    return {
      tone: "bad",
      label: rejected === 1 ? "1 change needs a look" : `${rejected} changes need a look`,
      action: "Fix",
      dest: "pending",
    };
  }
  const queued = Number.isFinite(input.queued) && input.queued > 0 ? Math.floor(input.queued) : 0;
  if (queued > 0 || input.offline) {
    return { tone: "wait", label: `${queued} waiting`, action: "Changes", dest: "changes" };
  }
  return { tone: "ok", label: "All saved", action: "Changes", dest: "changes" };
}

export function peopleLine(count: number): string {
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return n === 1 ? "1 person" : `${n} people`;
}

/** America/Phoenix → Phoenix. */
export function zoneCity(zone: string): string {
  const city = String(zone || "").split("/").pop() || zone || "";
  return city.replace(/_/g, " ");
}

/** One month-day when water and hours match, otherwise both. */
export function seasonStartLabel(water: string, labor: string): string {
  const w = formatMonthDay(water);
  const h = formatMonthDay(labor);
  if (water === labor || w === h) return w;
  return `Water ${w} · Hours ${h}`;
}

export function reminderFace(permission: string | null | undefined, prefs: { emailOn?: boolean } | null | undefined): string {
  const phone = permission === "granted";
  const email = prefs?.emailOn === true;
  if (phone && email) return "Phone · email";
  if (phone) return "Phone";
  if (email) return "Email";
  return "Off";
}

export function waitingTitle(count: number): string {
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return n === 1 ? "1 change is waiting" : `${n} changes are waiting`;
}
