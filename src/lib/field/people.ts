import type { BookRole } from "./types";

export type PersonActivity = { at: string; summary: string };

export const ROLE_LINES: { id: BookRole; label: string; line: string }[] = [
  { id: "editor", label: "Editor", line: "Logs work and changes records." },
  { id: "viewer", label: "Viewer", line: "Sees the farm. Changes nothing." },
];
export function notEmailedLine(email: string, host: string): string {
  const mail = email.trim();
  const site = host.trim() || "goldnuts.grok.me";
  return "Saved, not emailed. Tell them to sign in at " + site + " with " + mail + ".";
}
export function inviteRole(role: string | null | undefined): BookRole {
  return role === "viewer" ? "viewer" : "editor";
}

const AVATAR = ["#3d5c45", "#4a4030", "#3a4a38", "#4a3830", "#304048", "#3d4a32"];

export function avatarColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR[hash % AVATAR.length] ?? AVATAR[0]!;
}

export function memberChip(owner: boolean, role: string): string {
  if (owner) return "Owner";
  if (role === "admin") return "Admin";
  if (role === "editor") return "Editor";
  return "Viewer";
}

export function peopleMenuLine(people: number, requests: number): string {
  const base = people === 1 ? "1 person" : `${people} people`;
  if (!(requests > 0)) return base;
  return `${base} · ${requests} ${requests === 1 ? "request" : "requests"}`;
}

/** Account email under a person's name. Blank when it is missing, hidden, or already the name. */
export function personEmailLine(name: string, email: string | null | undefined): string {
  const mail = (email ?? "").trim();
  if (!mail.includes("@") || /@viewer\.grok\.invalid$/i.test(mail)) return "";
  if (mail.toLowerCase() === name.trim().toLowerCase()) return "";
  return mail;
}

function dayStamp(at: Date): string {
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function activityLine(activity: PersonActivity | null | undefined, now = new Date()): string {
  if (!activity?.at) return "";
  const at = new Date(activity.at);
  if (Number.isNaN(at.getTime())) return "";
  const minutes = (now.getTime() - at.getTime()) / 60000;
  if (minutes >= 0 && minutes <= 5) return "Active now";
  const summary = activity.summary?.trim() ?? "";
  if (sameDay(at, now)) return summary ? `Today · ${summary}` : "Today";
  return dayStamp(at);
}

export function activeToday(activity: PersonActivity | null | undefined, now = new Date()): boolean {
  if (!activity?.at) return false;
  const at = new Date(activity.at);
  return !Number.isNaN(at.getTime()) && sameDay(at, now);
}

export function requestWhen(at: string | null | undefined, now = new Date()): string {
  if (!at) return "";
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  if (sameDay(date, now)) return "today";
  return dayStamp(date);
}

export function sentLine(at: string | null | undefined, _now = new Date()): string {
  if (!at) return "Sent";
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "Sent";
  return `Sent ${dayStamp(date)}`;
}

export function nextRequest(status: string, action: string, role: string): "pending" | "approved" | "declined" | null {
  if (action === "ask" && role === "viewer" && (status === "none" || status === "declined")) return "pending";
  if (status !== "pending" || role !== "admin") return null;
  if (action === "approve") return "approved";
  if (action === "decline") return "declined";
  return null;
}
