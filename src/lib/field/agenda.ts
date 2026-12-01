import { brixOf, cleanRecordBits, cleanShares, hasBrix, pestLabel, PHENO_LABEL, sentAcresOf } from "./season.ts";
import type { FieldDoc, ScoutLog, Spray, Varietal, WeatherBook } from "./types.ts";
import { cleanBottleMeta, cleanNutrientVector } from "./types.ts";
import { displayValveName, formatClock, formatDay, isDateOnly, isMonthDay, isTimeHM } from "./units.ts";
import { addDays, scheduleOn, weekdayUTC } from "./water.ts";
import { LABOR_CATEGORY_LABEL, laborCategory } from "./labor.ts";

export type AgendaKind =
  | "plan"
  | "run"
  | "labor"
  | "scout"
  | "disease"
  | "replant"
  | "frost"
  | "event"
  | "spray"
  | "phi"
  | "rei"
  | "ripeness"
  | "harvest"
  | "window"
  | "pheno"
  | "soil"
  | "fert"
  | "maint"
  | "frostnote"
  | "gauge";

export type AgendaItem = {
  id: string;
  date: string;
  time: string;
  kind: AgendaKind;
  title: string;
  detail: string;
};

export type Mark = "water" | "work" | "crop";

const FROST_ALERTS = new Set(["frost-warn", "frost-critical", "bud-injury", "hard-freeze", "season-end"]);
const HEAT_ALERTS = new Set(["sunburn", "shutdown"]);

export type ReminderKind = "scout" | "rei" | "phi" | "skipped" | "sample" | "frost" | "heat" | "bud";

export type Reminder = {
  id: string;
  kind: ReminderKind;
  date: string;
  title: string;
  detail: string;
};

export type ReminderAlert = {
  id: string;
  kind: string;
  date: string;
  title: string;
  detail: string;
};

export function weekBounds(date: string): { start: string; end: string } {
  const dow = weekdayUTC(date);
  return { start: addDays(date, -dow), end: addDays(date, 6 - dow) };
}

export function weekDates(anchor: string): string[] {
  const { start } = weekBounds(anchor);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

export function shiftMonth(iso: string, delta: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1 + delta, 1));
  const dim = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(d, dim);
  const month = String(next.getUTCMonth() + 1).padStart(2, "0");
  return `${next.getUTCFullYear()}-${month}-${String(day).padStart(2, "0")}`;
}

export function sprayClock(spray: Pick<Spray, "time">): string {
  return isTimeHM(spray.time) ? spray.time : "06:00";
}

export function sprayReiEnd(spray: Pick<Spray, "date" | "time" | "reiHours">): { date: string; time: string } {
  const [hh, mm] = sprayClock(spray).split(":").map(Number);
  const total = hh * 60 + mm + Math.max(0, spray.reiHours) * 60;
  const extra = Math.floor(total / (24 * 60));
  const rem = total % (24 * 60);
  const time = `${String(Math.floor(rem / 60)).padStart(2, "0")}:${String(rem % 60).padStart(2, "0")}`;
  return { date: addDays(spray.date, extra), time };
}

export function sprayPhiEnd(spray: Pick<Spray, "date" | "phiDays">): string {
  return addDays(spray.date, Math.max(0, spray.phiDays));
}

export function inHarvestWindow(varietal: Pick<Varietal, "harvestFrom" | "harvestTo">, date: string): boolean {
  const from = varietal.harvestFrom;
  const to = varietal.harvestTo;
  if (!isMonthDay(from) || !isMonthDay(to) || !isDateOnly(date)) return false;
  const md = date.slice(5);
  if (from <= to) return md >= from && md <= to;
  return md >= from || md <= to;
}

function varietalName(doc: FieldDoc, id: string): string {
  if (!id) return "Block";
  return doc.varietals.find((item) => item.id === id)?.name || "Varietal";
}

function valveLabel(doc: FieldDoc, id: string): string {
  const name = doc.valves.find((item) => item.id === id)?.name ?? "";
  return name ? displayValveName(name) : "Valve";
}

function clock(value: string): string {
  return value ? formatClock(value) : "";
}

function push(items: AgendaItem[], item: AgendaItem | null) {
  if (item) items.push(item);
}

function scoutTitle(log: ScoutLog): { kind: AgendaKind; title: string; detail: string } {
  if (log.kind === "disease") {
    return { kind: "disease", title: pestLabel(log) || "Disease", detail: log.note || "Disease" };
  }
  if (log.kind === "replant") return { kind: "replant", title: "Replant", detail: log.replant || log.note || "Replant" };
  if (log.kind === "frost") return { kind: "frost", title: "Frost", detail: log.note || "Frost log" };
  if (log.kind === "event") return { kind: "event", title: log.note || "Event", detail: "Event" };
  return { kind: "scout", title: log.note || "Scout", detail: "Scout" };
}

export function agendaOn(doc: FieldDoc, date: string): AgendaItem[] {
  if (!isDateOnly(date)) return [];
  const items: AgendaItem[] = [];
  for (const schedule of doc.schedules) {
    if (!scheduleOn(schedule, date)) continue;
    push(items, {
      id: `plan:${schedule.id}:${date}`,
      date,
      time: schedule.startTime || "",
      kind: "plan",
      title: valveLabel(doc, schedule.valveId),
      detail: `Planned ${clock(schedule.startTime)} · ${schedule.minutes} min`,
    });
  }
  for (const run of doc.runs) {
    if (run.date !== date) continue;
    push(items, {
      id: `run:${run.id}`,
      date,
      time: run.time || "",
      kind: "run",
      title: valveLabel(doc, run.valveId),
      detail: `${run.status === "skipped" ? "Skipped" : "Ran"} · ${clock(run.time)} · ${run.minutes} min${run.note ? ` · ${run.note}` : ""}`,
    });
  }
  for (const entry of doc.labor) {
    if (entry.deletedAt || entry.date !== date) continue;
    const target = entry.varietalId ? (doc.varietals.find((v) => v.id === entry.varietalId)?.name || "Varietal") : "Whole field";
    const type = LABOR_CATEGORY_LABEL[laborCategory(entry, doc.projects)] || "Labor";
    const hours = `${entry.hours} h`;
    const notes = entry.note?.trim() || "";
    push(items, {
      id: `labor:${entry.id}`,
      date,
      time: "",
      kind: "labor",
      title: target,
      detail: [type, hours, notes].filter(Boolean).join(" · "),
    });
  }
  for (const log of doc.scouts) {
    if (log.date !== date) continue;
    const named = scoutTitle(log);
    push(items, { id: `scout:${log.id}`, date, time: "", kind: named.kind, title: named.title, detail: named.detail });
  }
  for (const spray of doc.sprays ?? []) {
    if (spray.date === date) {
      push(items, {
        id: `spray:${spray.id}`,
        date,
        time: sprayClock(spray),
        kind: "spray",
        title: spray.product,
        detail: `Spray · ${spray.target || "Target not set"} · Pre-harvest wait ${spray.phiDays} days · Restricted entry ${spray.reiHours} h`,
      });
    }
    const phi = sprayPhiEnd(spray);
    if (phi === date) {
      push(items, {
        id: `phi:${spray.id}`,
        date,
        time: "",
        kind: "phi",
        title: spray.product,
        detail: "Pre-harvest wait ends",
      });
    }
    const rei = sprayReiEnd(spray);
    if (rei.date === date) {
      push(items, {
        id: `rei:${spray.id}`,
        date,
        time: rei.time,
        kind: "rei",
        title: spray.product,
        detail: `Restricted entry ends ${clock(rei.time)}`,
      });
    }
  }
  for (const sample of doc.ripeness) {
    if (sample.date !== date || !hasBrix(sample)) continue;
    push(items, {
      id: `brix:${sample.id}`,
      date,
      time: "",
      kind: "ripeness",
      title: varietalName(doc, sample.varietalId),
      detail: `${brixOf(sample.brixTenths).toFixed(1)} Bx`,
    });
  }
  for (const record of doc.harvests) {
    if (record.date !== date) continue;
    push(items, {
      id: `pick:${record.id}`,
      date,
      time: "",
      kind: "harvest",
      title: varietalName(doc, record.varietalId),
      detail: `Pick ${record.tons} t`,
    });
  }
  for (const varietal of doc.varietals) {
    if (varietal.deletedAt || !inHarvestWindow(varietal, date)) continue;
    push(items, {
      id: `window:${varietal.id}:${date}`,
      date,
      time: "",
      kind: "window",
      title: varietal.name,
      detail: "Harvest window",
    });
  }
  for (const entry of doc.phenology) {
    if (entry.date !== date) continue;
    push(items, {
      id: `pheno:${entry.id}`,
      date,
      time: "",
      kind: "pheno",
      title: varietalName(doc, entry.varietalId),
      detail: PHENO_LABEL[entry.kind],
    });
  }
  for (const entry of doc.soils) {
    if (entry.date !== date) continue;
    push(items, {
      id: `soil:${entry.id}`,
      date,
      time: "",
      kind: "soil",
      title: entry.kind === "soil" ? "Soil sample" : "Petiole sample",
      detail: entry.lab || entry.note || varietalName(doc, entry.varietalId),
    });
  }
  for (const entry of doc.fertilizers) {
    if (entry.date !== date) continue;
    push(items, {
      id: `fert:${entry.id}`,
      date,
      time: "",
      kind: "fert",
      title: entry.product,
      detail: `${entry.lbNPerAcre} lb N/ac`,
    });
  }
  for (const entry of doc.maintenance) {
    if (entry.date !== date) continue;
    push(items, {
      id: `maint:${entry.id}`,
      date,
      time: "",
      kind: "maint",
      title: valveLabel(doc, entry.valveId),
      detail: entry.kind === "emitter" ? "Emitter work" : "Line work",
    });
  }
  for (const note of doc.weatherBook?.frostNotes ?? []) {
    if (note.date !== date) continue;
    push(items, {
      id: `frostnote:${note.id}`,
      date,
      time: "",
      kind: "frostnote",
      title: "Frost note",
      detail: note.note || "Frost",
    });
  }
  for (const entry of doc.weatherBook?.manuals ?? []) {
    if (entry.date !== date) continue;
    const bits = [
      entry.rainIn != null ? `${entry.rainIn} in rain` : "",
      entry.lowF != null ? `low ${Math.round(entry.lowF)}°F` : "",
      entry.hail ? "hail" : "",
      entry.note || "",
    ].filter(Boolean);
    push(items, {
      id: `gauge:${entry.date}`,
      date,
      time: "",
      kind: "gauge",
      title: "Gauge",
      detail: bits.join(" · ") || "Gauge reading",
    });
  }
  items.sort((a, b) => a.time.localeCompare(b.time) || a.title.localeCompare(b.title) || a.kind.localeCompare(b.kind));
  return items;
}

export function agendaBetween(doc: FieldDoc, start: string, end: string): AgendaItem[] {
  if (!isDateOnly(start) || !isDateOnly(end) || start > end) return [];
  const out: AgendaItem[] = [];
  let cursor = start;
  let guard = 0;
  while (cursor <= end && guard < 400) {
    out.push(...agendaOn(doc, cursor));
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return out;
}

const UP_NEXT_KINDS = new Set<AgendaKind>(["plan", "phi", "rei", "window"]);

/** Events that belong in UP NEXT: scheduled irrigation and the forward markers only. A whitelist so later record kinds do not leak in. */
export function upNextEvents(events: readonly AgendaItem[]): AgendaItem[] {
  return events.filter((event) => UP_NEXT_KINDS.has(event.kind));
}

export type UpNextPlan = {
  id: string;
  date: string;
  time?: string;
  title: string;
  note?: string;
};

/** The UP NEXT list: user's plan items in the next 14 days, then whitelist events in the same window, capped at 5. */
export function upNextList(doc: FieldDoc, plans: readonly UpNextPlan[], today: string): Array<{ id: string; date: string; time: string; title: string; detail: string }> {
  const real = upNextEvents(agendaBetween(doc, today, addDays(today, 14)).filter((item) => item.date >= today));
  const planned = plans
    .filter((plan) => plan.date >= today && plan.date <= addDays(today, 14))
    .map((plan) => ({ id: plan.id, date: plan.date, time: plan.time || "", title: plan.title, detail: plan.note || "Planned" }));
  return [...planned, ...real].slice(0, 5);
}

/** Count of planned items for the week starting at weekStart (7 days): whitelist events + user plan items. */
export function upNextWeekCount(doc: FieldDoc, plans: readonly UpNextPlan[], weekStart: string): number {
  const weekEnd = addDays(weekStart, 6);
  const weekItems = agendaBetween(doc, weekStart, weekEnd);
  const weekPlanned = plans.filter((plan) => plan.date >= weekStart && plan.date <= weekEnd).length;
  return upNextEvents(weekItems).length + weekPlanned;
}

export function agendaMarks(items: readonly AgendaItem[]): Mark[] {
  const set = new Set<Mark>();
  for (const item of items) {
    if (item.kind === "plan" || item.kind === "run") set.add("water");
    else if (item.kind === "ripeness" || item.kind === "harvest" || item.kind === "window" || item.kind === "pheno") set.add("crop");
    else set.add("work");
  }
  return (["water", "work", "crop"] as const).filter((mark) => set.has(mark));
}

function icsEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

function icsFold(line: string): string {
  const chars = [...line];
  if (chars.length <= 73) return line;
  const parts: string[] = [];
  parts.push(chars.slice(0, 73).join(""));
  for (let i = 73; i < chars.length; i += 72) parts.push(` ${chars.slice(i, i + 72).join("")}`);
  return parts.join("\r\n");
}

export function agendaToIcs(name: string, zone: string, items: readonly AgendaItem[], stamp: string): string {
  const dtStamp = stamp.replace(/[-:]/g, "").replace(/\.\d+/, "").replace("Z", "Z");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//FieldView//Calendar//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${icsEscape(name || "Field")}`,
    `X-WR-TIMEZONE:${icsEscape(zone || "UTC")}`,
  ];
  for (const item of items) {
    const day = item.date.replace(/-/g, "");
    const start = item.time && isTimeHM(item.time) ? `${day}T${item.time.replace(":", "")}00` : day;
    const summary = item.detail ? `${item.title} · ${item.detail}` : item.title;
    lines.push("BEGIN:VEVENT");
    lines.push(icsFold(`UID:${icsEscape(item.id)}@fieldview`));
    lines.push(`DTSTAMP:${dtStamp.includes("T") ? dtStamp : `${dtStamp}T000000Z`}`);
    lines.push(item.time && isTimeHM(item.time) ? `DTSTART:${start}` : `DTSTART;VALUE=DATE:${day}`);
    lines.push(icsFold(`SUMMARY:${icsEscape(summary)}`));
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export function latestSample(doc: FieldDoc, varietalId: string, today: string) {
  return doc.ripeness
    .filter((sample) => sample.varietalId === varietalId && sample.date <= today)
    .filter(hasBrix)
    .sort((a, b) => (a.date < b.date ? 1 : -1))[0] ?? null;
}

function sampleSeason(doc: FieldDoc, varietal: Varietal, today: string): boolean {
  if (inHarvestWindow(varietal, today)) return true;
  const month = Number(today.slice(5, 7));
  if (month < 7 || month > 10) return false;
  const year = today.slice(0, 4);
  const logged = doc.phenology.some(
    (entry) => entry.varietalId === varietal.id && entry.date <= today && entry.date.slice(0, 4) === year && (entry.kind === "veraison" || entry.kind === "harvest"),
  );
  return logged || month >= 8;
}

/** Today rows that repeat a banner already on Home. */
export function coveredByAlert(item: { kind: string; title: string; detail: string }, reminders: readonly { kind: string; detail: string }[]): boolean {
  return reminders.some((reminder) => {
    const title = item.title.toLowerCase();
    const detail = reminder.detail.toLowerCase();
    if (item.kind === "rei" && reminder.kind === "rei") return detail.includes(title);
    if (item.kind === "phi" && reminder.kind === "phi") return detail.includes(title);
    if (item.kind === "run" && reminder.kind === "skipped" && item.detail.startsWith("Skipped")) return true;
    return false;
  });
}

export function buildReminders(input: { doc: FieldDoc; today: string; alerts?: readonly ReminderAlert[] }): Reminder[] {
  const { doc, today } = input;
  if (!isDateOnly(today)) return [];
  const alerts = input.alerts ?? [];
  const out: Reminder[] = [];
  const month = Number(today.slice(5, 7));
  const growing = month >= 3 && month <= 10;
  if (growing) {
    const recent = addDays(today, -7);
    const scouted = doc.scouts.some(
      (log) => log.date <= today && log.date >= recent && (log.kind === "watch" || log.kind === "disease" || log.kind === "frost"),
    );
    if (!scouted) {
      out.push({
        id: `scout:${today}`,
        kind: "scout",
        date: today,
        title: "Scout is due",
        detail: "No scout, disease, or frost log in the last 7 days.",
      });
    }
  }
  if ((month === 3 || month === 4) && !doc.phenology.some((entry) => entry.kind === "budbreak" && entry.date <= today && entry.date.slice(0, 4) === today.slice(0, 4))) {
    out.push({
      id: `bud:${today}`,
      kind: "bud",
      date: today,
      title: "Log bud break",
      detail: "March and April. No bud break is logged for this year yet.",
    });
  }
  const yesterday = addDays(today, -1);
  for (const spray of doc.sprays ?? []) {
    const rei = sprayReiEnd(spray);
    if (rei.date === today || (spray.date <= today && today < rei.date) || (spray.date === today && rei.date === today)) {
      const open = rei.date > today || (rei.date === today && rei.time > "00:00");
      out.push({
        id: `rei:${spray.id}:${rei.date}`,
        kind: "rei",
        date: rei.date,
        title: open && rei.date >= today ? `Re-entry ends ${rei.date === today ? clock(rei.time) : formatDay(rei.date)}` : "Re-entry ends",
        detail: `${spray.product}${spray.target ? ` · ${spray.target}` : ""} · Restricted entry ${spray.reiHours} h`,
      });
    }
    const phi = sprayPhiEnd(spray);
    if (spray.date <= today && today <= phi) {
      out.push({
        id: `phi:${spray.id}:${phi}`,
        kind: "phi",
        date: phi,
        title: `Pre-harvest wait ends ${formatDay(phi)}`,
        detail: `${spray.product} · ${spray.phiDays} day pre-harvest wait`,
      });
    }
  }
  for (const run of doc.runs) {
    if (run.status !== "skipped") continue;
    if (run.date !== today && run.date !== yesterday) continue;
    out.push({
      id: `skipped:${run.id}`,
      kind: "skipped",
      date: run.date,
      title: "Skipped run",
      detail: `${valveLabel(doc, run.valveId)} · ${formatDay(run.date)} ${clock(run.time)} · ${run.minutes} min${run.note ? ` · ${run.note}` : ""}`,
    });
  }
  for (const varietal of doc.varietals) {
    if (varietal.deletedAt || !sampleSeason(doc, varietal, today)) continue;
    const latest = latestSample(doc, varietal.id, today);
    if (latest && latest.date >= addDays(today, -7)) continue;
    out.push({
      id: `sample:${varietal.id}:${today}`,
      kind: "sample",
      date: today,
      title: `Sample due · ${varietal.name}`,
      detail: latest ? `Last ${brixOf(latest.brixTenths).toFixed(1)} Bx on ${formatDay(latest.date)}` : "No Brix sample yet.",
    });
  }
  const soon = addDays(today, 1);
  for (const alert of alerts) {
    if (alert.date < yesterday || alert.date > soon) continue;
    if (FROST_ALERTS.has(alert.kind)) {
      out.push({
        id: `frost:${alert.id}`,
        kind: "frost",
        date: alert.date,
        title: alert.title,
        detail: alert.detail,
      });
    } else if (HEAT_ALERTS.has(alert.kind)) {
      out.push({
        id: `heat:${alert.id}`,
        kind: "heat",
        date: alert.date,
        title: alert.title,
        detail: alert.detail,
      });
    }
  }
  return out;
}

export function reminderDigest(name: string, reminders: readonly Reminder[]): { subject: string; body: string } {
  const subject = `${name || "Field"} reminders`;
  const body = reminders.map((item) => `${item.title}\n${item.detail}`).join("\n\n");
  return { subject, body: body || "Nothing is due." };
}

export function normalizeSprays(raw: unknown): Spray[] {
  if (!Array.isArray(raw)) return [];
  const out: Spray[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Partial<Spray>;
    const id = typeof row.id === "string" ? row.id : "";
    const date = typeof row.date === "string" ? row.date : "";
    const phi = Number(row.phiDays);
    const rei = Number(row.reiHours);
    const product = typeof row.product === "string" ? row.product.trim().slice(0, 80) : "";
    if (!id || !isDateOnly(date) || !product) continue;
    if (!Number.isInteger(phi) || phi < 0 || phi > 120) continue;
    if (!Number.isInteger(rei) || rei < 0 || rei > 720) continue;
    const time = typeof row.time === "string" && isTimeHM(row.time) ? row.time : "06:00";
    const cells = Array.isArray(row.cells)
      ? row.cells.flatMap((cell) => {
          if (!cell || typeof cell !== "object") return [];
          const point = cell as { r?: unknown; v?: unknown };
          return Number.isInteger(point.r) && Number.isInteger(point.v) ? [{ r: Number(point.r), v: Number(point.v) }] : [];
        }).slice(0, 400)
      : [];
    const volume = typeof row.volumeGal === "number" && Number.isFinite(row.volumeGal) ? row.volumeGal : null;
    const wind = typeof row.windMph === "number" && Number.isFinite(row.windMph) ? row.windMph : null;
    const temp = typeof row.tempF === "number" && Number.isFinite(row.tempF) ? row.tempF : null;
    const nutrients = cleanNutrientVector(row.nutrients);
    const bottle = cleanBottleMeta(row);
    const allocations = cleanShares(row.allocations);
    const eventId = typeof row.eventId === "string" && row.eventId.trim() ? row.eventId.trim().slice(0, 80) : undefined;
    out.push({
      id: id.slice(0, 80),
      date,
      time,
      product,
      target: typeof row.target === "string" ? row.target.trim().slice(0, 80) : "",
      phiDays: phi,
      reiHours: rei,
      varietalId: typeof row.varietalId === "string" ? row.varietalId : "",
      note: typeof row.note === "string" ? row.note.trim().slice(0, 200) : "",
      epa: typeof row.epa === "string" ? row.epa.trim().slice(0, 40) : "",
      rate: typeof row.rate === "string" ? row.rate.trim().slice(0, 40) : "",
      volumeGal: volume,
      windMph: wind,
      tempF: temp,
      applicator: typeof row.applicator === "string" ? row.applicator.trim().slice(0, 80) : "",
      nearby24d: row.nearby24d === true,
      cells,
      ...(nutrients ? { nutrients } : {}),
      ...bottle,
      ...(allocations ? { allocations } : {}),
      ...(eventId ? { eventId } : {}),
      ...(sentAcresOf(row.sentAcres) != null ? { sentAcres: sentAcresOf(row.sentAcres) } : {}),
      ...cleanRecordBits(row),
    });
  }
  return out;
}

export function weekHours(doc: FieldDoc, today: string): number {
  const { start, end } = weekBounds(today);
  return doc.labor.reduce((sum, entry) => (entry.deletedAt || entry.date < start || entry.date > end ? sum : sum + entry.hours), 0);
}

export function rainInches(book: WeatherBook, days: readonly { date: string; precipIn: number | null }[], start: string, end: string): number | null {
  let total = 0;
  let any = false;
  for (const day of days) {
    if (day.date < start || day.date > end || day.precipIn == null) continue;
    total += day.precipIn;
    any = true;
  }
  for (const manual of book.manuals) {
    if (manual.date < start || manual.date > end || manual.rainIn == null) continue;
    if (days.some((day) => day.date === manual.date && day.precipIn != null)) continue;
    total += manual.rainIn;
    any = true;
  }
  return any ? total : null;
}
