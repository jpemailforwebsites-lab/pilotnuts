import { reminderDigest, type Reminder } from "./agenda.ts";

const SENT = "fieldview-reminder-sent";
const MAIL = "fieldview-reminder-mail";
const PREFS = "fieldview-reminder-prefs";

export type ReminderPrefs = { email: string; emailOn: boolean };

export type MailReceipt = {
  id: string;
  at: string;
  address: string;
  subject: string;
  body: string;
};

function store(): Storage | null {
  return typeof localStorage === "undefined" ? null : localStorage;
}

function readIds(): string[] {
  try {
    const parsed = JSON.parse(store()?.getItem(SENT) || "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function loadReminderPrefs(): ReminderPrefs {
  try {
    const parsed = JSON.parse(store()?.getItem(PREFS) || "{}") as Partial<ReminderPrefs>;
    const email = typeof parsed.email === "string" ? parsed.email.trim() : "";
    return { email, emailOn: parsed.emailOn === true && email.includes("@") };
  } catch {
    return { email: "", emailOn: false };
  }
}

export function saveReminderPrefs(prefs: ReminderPrefs) {
  store()?.setItem(PREFS, JSON.stringify({ email: prefs.email.trim(), emailOn: prefs.emailOn }));
}

export function unseenReminders(reminders: readonly Reminder[]): Reminder[] {
  const seen = new Set(readIds());
  return reminders.filter((item) => !seen.has(item.id));
}

function markSent(ids: string[]) {
  const next = [...readIds(), ...ids].slice(-300);
  store()?.setItem(SENT, JSON.stringify(next));
}

export function pushReminders(reminders: readonly Reminder[]): number {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return 0;
  let count = 0;
  for (const item of reminders) {
    try {
      const note = new Notification(item.title, { body: item.detail, tag: item.id });
      note.onclick = () => note.close();
      count += 1;
    } catch {
      return count;
    }
  }
  return count;
}

export function queueReminderEmail(address: string, name: string, reminders: readonly Reminder[]): MailReceipt | null {
  const clean = address.trim();
  if (!clean.includes("@") || reminders.length === 0) return null;
  const digest = reminderDigest(name, reminders);
  const receipt: MailReceipt = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    address: clean,
    subject: digest.subject,
    body: digest.body,
  };
  let prior: MailReceipt[] = [];
  try {
    const parsed = JSON.parse(store()?.getItem(MAIL) || "[]") as MailReceipt[];
    if (Array.isArray(parsed)) prior = parsed;
  } catch {
    prior = [];
  }
  store()?.setItem(MAIL, JSON.stringify([receipt, ...prior].slice(0, 20)));
  return receipt;
}

export function latestMail(): MailReceipt | null {
  try {
    const parsed = JSON.parse(store()?.getItem(MAIL) || "[]") as MailReceipt[];
    return Array.isArray(parsed) && parsed[0]?.address ? parsed[0] : null;
  } catch {
    return null;
  }
}

/** Push and email whatever has not already been sent. Returns a short status line. */
export function deliverReminders(name: string, reminders: readonly Reminder[]): string {
  const fresh = unseenReminders(reminders);
  if (fresh.length === 0) return "";
  const prefs = loadReminderPrefs();
  const pushed = pushReminders(fresh);
  const mail = prefs.emailOn ? queueReminderEmail(prefs.email, name, fresh) : null;
  if (!pushed && !mail) return "";
  markSent(fresh.map((item) => item.id));
  if (pushed && mail) return `Push and email sent · ${fresh.length} to ${mail.address}`;
  if (pushed) return `Push sent · ${fresh.length}`;
  if (mail) return `Emailed ${mail.address} · ${fresh.length}`;
  return "";
}
