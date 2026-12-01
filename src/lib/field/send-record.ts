/**
 * Spray record copied onto a send. Shares and nutrient mass stay where season-plan put them.
 * Wind direction is copied only when the station reading has one. The station snapshot does not.
 */
import { type Nutrient } from "./budget.ts";
import { activeVarietals } from "./doc.ts";
import { sprayPhiEnd, sprayReiEnd } from "./agenda.ts";
import { STOCK_NUTRIENTS } from "./stock.ts";
import { acreShares, creditOf, scopedNutrient, scopeSummary } from "./season-plan.ts";
import type { FertilizerEntry, FieldDoc, NutrientShare, NutrientVector, Spray } from "./types.ts";
import { formatDay, isTimeHM } from "./units.ts";

export type StationReading = {
  windMph?: number | null;
  windDir?: string | null;
  tempF?: number | null;
};

export type StampProduct = {
  epaRegNo?: string | null;
  reiHours?: number | null;
  phiDays?: number | null;
};

export type SendStamp = {
  time: string;
  method?: string;
  applicator?: string;
  applicatorLicense?: string;
  epa?: string;
  windMph?: number;
  windDir?: string;
  tempF?: number;
  weatherFromStation?: true;
  reiHours?: number;
  phiDays?: number;
  reiPhiFromStock?: true;
};

export type RecordPatch = {
  time?: string;
  endTime?: string | null;
  windMph?: number | null;
  windDir?: string | null;
  tempF?: number | null;
  method?: string | null;
  applicator?: string | null;
  applicatorLicense?: string | null;
  epa?: string | null;
};

type ShareRow = {
  id?: string;
  eventId?: string;
  varietalId?: string;
  allocations?: NutrientShare[];
  date?: string;
  nutrients?: NutrientVector;
  sentAcres?: number;
  planStages?: Record<string, string>;
};

const RECORD_KEYS = ["time", "endTime", "windMph", "windDir", "tempF", "method", "applicator", "applicatorLicense", "epa"] as const;

function clip(value: string | null | undefined, max: number): string {
  return (value ?? "").trim().slice(0, max);
}

function finiteIn(value: number | null | undefined, lo: number, hi: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < lo || value > hi) return undefined;
  return value;
}

/** Clock on the new record, plus Stock REI/PHI and station weather when those values exist. */
export function stampSendRecord(input: {
  time: string;
  method?: string;
  applicator?: string;
  license?: string;
  products: readonly StampProduct[];
  station?: StationReading | null;
}): SendStamp {
  const stamp: SendStamp = { time: isTimeHM(input.time) ? input.time : "" };
  const method = clip(input.method, 80);
  const applicator = clip(input.applicator, 80);
  const license = clip(input.license, 40);
  if (method) stamp.method = method;
  if (applicator) stamp.applicator = applicator;
  if (license) stamp.applicatorLicense = license;
  const epas = input.products.map((row) => clip(row.epaRegNo, 40)).filter(Boolean);
  if (epas.length) {
    const joined = epas.join(" · ").slice(0, 40).trim();
    if (joined) stamp.epa = joined;
  }
  const reis = input.products.flatMap((row) => (typeof row.reiHours === "number" && Number.isFinite(row.reiHours) && row.reiHours >= 0 ? [row.reiHours] : []));
  const phis = input.products.flatMap((row) => (typeof row.phiDays === "number" && Number.isFinite(row.phiDays) && row.phiDays >= 0 ? [row.phiDays] : []));
  if (reis.length || phis.length) {
    stamp.reiPhiFromStock = true;
    stamp.reiHours = Math.max(0, Math.min(720, Math.round(reis.length ? Math.max(...reis) : 0)));
    stamp.phiDays = Math.max(0, Math.min(120, Math.round(phis.length ? Math.max(...phis) : 0)));
  }
  const station = input.station;
  if (station) {
    const wind = finiteIn(station.windMph, 0, 100);
    const temp = finiteIn(station.tempF, -40, 140);
    const dir = clip(station.windDir, 16);
    if (wind != null) stamp.windMph = wind;
    if (temp != null) stamp.tempF = temp;
    if (dir) stamp.windDir = dir;
    if (wind != null || temp != null || dir) stamp.weatherFromStation = true;
  }
  return stamp;
}

/** Newest license saved with this applicator name on the field. Empty when none. */
export function lastLicense(rows: readonly { date?: string; applicator?: string; applicatorLicense?: string }[], name: string): string {
  const who = name.trim();
  if (!who) return "";
  let license = "";
  let date = "";
  rows.forEach((row, index) => {
    if ((row.applicator ?? "").trim() !== who) return;
    const next = (row.applicatorLicense ?? "").trim();
    if (!next) return;
    const when = `${row.date ?? ""}:${String(index).padStart(6, "0")}`;
    if (!license || when >= date) {
      license = next;
      date = when;
    }
  });
  return license;
}

export function stampOnto<T extends object>(row: T, stamp: SendStamp): T & Partial<SendStamp> {
  const extra: Record<string, unknown> = {};
  if (stamp.time) extra.time = stamp.time;
  if (stamp.method) extra.method = stamp.method;
  if (stamp.applicator) extra.applicator = stamp.applicator;
  if (stamp.applicatorLicense) extra.applicatorLicense = stamp.applicatorLicense;
  if (stamp.epa) extra.epa = stamp.epa;
  if (stamp.windMph != null) extra.windMph = stamp.windMph;
  if (stamp.windDir) extra.windDir = stamp.windDir;
  if (stamp.tempF != null) extra.tempF = stamp.tempF;
  if (stamp.weatherFromStation) extra.weatherFromStation = true;
  if (stamp.reiPhiFromStock) {
    extra.reiPhiFromStock = true;
    extra.reiHours = stamp.reiHours ?? 0;
    extra.phiDays = stamp.phiDays ?? 0;
  }
  return { ...row, ...extra } as T & Partial<SendStamp>;
}

/** RECORD edits only. Shares, quantities, and nutrient mass are not in the patch. */
export function patchRecord<T extends object>(row: T, patch: RecordPatch): T {
  const next: Record<string, unknown> = { ...(row as Record<string, unknown>) };
  const prior = row as Record<string, unknown>;
  for (const key of RECORD_KEYS) {
    if (!(key in patch)) continue;
    const value = patch[key];
    if (key === "time") {
      if (typeof value === "string" && isTimeHM(value)) next.time = value;
      continue;
    }
    if (value == null || value === "") {
      delete next[key];
      continue;
    }
    if (key === "epa" && typeof value === "string") next.epa = value.trim().slice(0, 40);
    else if (key === "method" && typeof value === "string") next.method = value.trim().slice(0, 80);
    else if (key === "applicator" && typeof value === "string") next.applicator = value.trim().slice(0, 80);
    else if (key === "applicatorLicense" && typeof value === "string") next.applicatorLicense = value.trim().slice(0, 40);
    else if (key === "windDir" && typeof value === "string") next.windDir = value.trim().slice(0, 16);
    else if (key === "endTime" && typeof value === "string" && isTimeHM(value)) next.endTime = value;
    else if (key === "windMph" && typeof value === "number" && value >= 0 && value <= 100) next.windMph = value;
    else if (key === "tempF" && typeof value === "number" && value >= -40 && value <= 140) next.tempF = value;
  }
  const windChanged = ("windMph" in patch && (patch.windMph ?? null) !== (prior.windMph ?? null))
    || ("tempF" in patch && (patch.tempF ?? null) !== (prior.tempF ?? null))
    || ("windDir" in patch && clip(typeof patch.windDir === "string" ? patch.windDir : "", 16) !== clip(typeof prior.windDir === "string" ? prior.windDir : "", 16));
  if (windChanged) delete next.weatherFromStation;
  return next as T;
}

export function recordClock(value: string | undefined): string {
  if (!value || !isTimeHM(value)) return "";
  const [hStr, mStr] = value.split(":");
  let hour = Number(hStr);
  const suffix = hour >= 12 ? "pm" : "am";
  hour %= 12;
  if (hour === 0) hour = 12;
  return `${hour}:${mStr} ${suffix}`;
}

export function timeRange(start?: string, end?: string): string {
  const a = recordClock(start);
  const b = recordClock(end);
  if (a && b) {
    const [aClock, aSuffix] = a.split(" ");
    const [bClock, bSuffix] = b.split(" ");
    return aSuffix === bSuffix ? `${aClock} – ${bClock} ${bSuffix}` : `${a} – ${b}`;
  }
  return a || b || "—";
}

export function clearanceLine(
  row: { date: string; time?: string; endTime?: string; reiHours?: number; phiDays?: number },
  today: string,
): { rei: string | null; phi: string | null } {
  const reiHours = row.reiHours ?? 0;
  const phiDays = row.phiDays ?? 0;
  let rei: string | null = null;
  let phi: string | null = null;
  if (reiHours > 0 && row.date) {
    const clock = isTimeHM(row.endTime ?? "") ? row.endTime! : (isTimeHM(row.time ?? "") ? row.time! : "06:00");
    const end = sprayReiEnd({ date: row.date, time: clock, reiHours });
    const when = end.date === today ? " today" : end.date === row.date ? "" : ` ${formatDay(end.date)}`;
    rei = `REI until ${recordClock(end.time)}${when}`;
  }
  if (phiDays > 0 && row.date) phi = `PHI clears ${formatDay(sprayPhiEnd({ date: row.date, phiDays }))}`;
  return { rei, phi };
}

export function intervalText(reiHours?: number, phiDays?: number): string {
  const rei = reiHours ?? 0;
  const phi = phiDays ?? 0;
  if (!(rei > 0) && !(phi > 0)) return "—";
  return `${rei > 0 ? `${rei} h` : "—"} · ${phi > 0 ? `${phi} d` : "—"}`;
}

export function joinedEpa(rows: readonly { epa?: string }[]): string {
  const parts: string[] = [];
  for (const row of rows) {
    for (const bit of (row.epa ?? "").split(" · ")) {
      const text = bit.trim();
      if (text && !parts.includes(text)) parts.push(text);
    }
  }
  return parts.join(" · ");
}

export function usedQuantity(note: string | undefined): string {
  const match = /·\s*([\d.]+)\s+(\S+)\s+total\b/.exec(note ?? "");
  if (!match) return "—";
  const n = Number(match[1]);
  if (!Number.isFinite(n) || n < 0) return "—";
  const text = n >= 10
    ? String(Math.round(n * 10) / 10).replace(/\.0$/, "")
    : String(Math.round(n * 1000) / 1000).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  return `${text} ${match[2]}`;
}

/** Data Used column. A parsed note wins. Zero is 0. A dash is only when the amount cannot be read. */
export function usedFace(row: { note?: string; containers?: number | null }): string {
  const fromNote = usedQuantity(row.note);
  if (fromNote !== "—") return fromNote;
  const containers = row.containers;
  if (typeof containers !== "number" || !Number.isFinite(containers)) return "—";
  if (containers === 0) return "0";
  const n = containers;
  return n >= 10
    ? String(Math.round(n * 10) / 10).replace(/\.0$/, "")
    : String(Math.round(n * 1000) / 1000).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

export type UsedLine = { name: string; qty: string };

/**
 * One line per product. A multi-block send stamps the same total on every row,
 * so matching quantities are listed once instead of summed.
 */
export function usedLines(
  rows: readonly { note?: string; containers?: number | null; bottleName?: string; product?: string }[],
  route: "foliar" | "soil" = "soil",
): UsedLine[] {
  const order: string[] = [];
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    const name = (row.bottleName || row.product || (route === "foliar" ? "Spray" : "Fertilizer")).trim() || "Product";
    if (!groups.has(name)) {
      groups.set(name, []);
      order.push(name);
    }
    groups.get(name)!.push(usedFace(row));
  }
  return order.map((name) => {
    const known = (groups.get(name) ?? []).filter((face) => face !== "—");
    const unique = [...new Set(known)];
    return { name, qty: unique.length === 0 ? "—" : unique.length === 1 ? unique[0]! : unique.join(" + ") };
  });
}

export function acreFigure(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const rounded = Math.round(n * 100) / 100;
  if (Math.abs(rounded) >= 10) return String(Math.round(rounded * 10) / 10).replace(/\.0$/, "");
  return String(rounded).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

function percentParts(shares: number[]): number[] {
  if (shares.length === 0) return [];
  const sum = shares.reduce((total, share) => total + share, 0);
  if (!(sum > 0)) return shares.map(() => 0);
  const scale = Math.abs(sum - 1) < 0.02 ? 1 : sum;
  const raw = shares.map((share) => (share / scale) * 100);
  const base = raw.map((n) => Math.floor(n + 1e-8));
  let left = 100 - base.reduce((total, n) => total + n, 0);
  const order = raw.map((n, index) => ({ index, frac: n - Math.floor(n + 1e-8) })).sort((a, b) => b.frac - a.frac || a.index - b.index);
  for (const item of order) {
    if (left <= 0) break;
    base[item.index] += 1;
    left -= 1;
  }
  return base;
}

export type WentShare = { varietalId: string; name: string; color: string; acres: number; percent: number };

export type WentTo = { label: string; acres: number; estimated: boolean; shares: WentShare[] };

function shareName(doc: FieldDoc, varietalId: string): { name: string; color: string } {
  if (!varietalId) return { name: "Unassigned", color: "#6d675c" };
  const varietal = activeVarietals(doc).find((item) => item.id === varietalId) ?? doc.varietals.find((item) => item.id === varietalId);
  return { name: varietal?.name || "Varietal", color: varietal?.color || "#9caf88" };
}

/** Stored allocations win. A whole-field row with none uses today's acre split and is marked estimated. */
export function wentToShares(doc: FieldDoc, rows: readonly ShareRow[]): WentTo {
  const storedRows = rows.filter((row) => (row.allocations?.length ?? 0) > 0);
  const fieldAcres = scopeSummary(doc, "field").acres;
  let estimated = false;
  let parts: { varietalId: string; share: number; acres?: number }[];
  let multiRow = false;
  if (storedRows.length > 0) {
    const seen = new Set<string>();
    parts = [];
    for (const row of storedRows) {
      for (const alloc of row.allocations ?? []) {
        const key = alloc.varietalId || "";
        if (seen.has(key)) continue;
        seen.add(key);
        parts.push({ varietalId: alloc.varietalId, share: alloc.share, acres: alloc.acres });
      }
    }
    multiRow = storedRows.length > 1 && seen.size > 1;
  } else if (rows.some((row) => row.varietalId)) {
    const seen = new Set<string>();
    parts = [];
    for (const row of rows) {
      const id = row.varietalId || "";
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const acres = typeof row.sentAcres === "number" && row.sentAcres > 0 ? row.sentAcres : scopeSummary(doc, id).acres;
      parts.push({ varietalId: id, share: acres > 0 ? acres : 1, acres });
    }
    multiRow = seen.size > 1;
  } else {
    estimated = true;
    parts = acreShares(doc).map((row) => ({ varietalId: row.varietalId, share: row.share, acres: row.acres }));
  }
  const percents = percentParts(parts.map((row) => row.share));
  const shares = parts.map((row, index) => {
    const named = shareName(doc, row.varietalId);
    const acres = row.acres != null ? row.acres : (fieldAcres > 0 ? row.share * fieldAcres : 0);
    return { varietalId: row.varietalId, name: named.name, color: named.color, acres, percent: percents[index] ?? 0 };
  });
  const namedIds = [...new Set(parts.map((row) => row.varietalId).filter(Boolean))];
  const label = estimated || namedIds.length === 0
    ? "Whole field"
    : namedIds.length === 1 && parts.length === 1
      ? shareName(doc, namedIds[0]!).name
      : multiRow
        ? namedIds.map((id) => shareName(doc, id).name).join(", ")
        : "Whole field";
  const acres = shares.reduce((total, row) => total + row.acres, 0);
  return { label, acres: acres > 0 ? acres : fieldAcres, estimated, shares };
}

/** Stamped plan stage. Never a calendar or leftover field stage. Blank when the send did not stamp one. */
export function stampedSendStage(
  rows: readonly { planStages?: Record<string, string>; varietalId?: string }[],
  scopeId = "field",
): string {
  const stages: string[] = [];
  for (const row of rows) {
    const map = row.planStages;
    if (!map) continue;
    if (scopeId !== "field" && map[scopeId]) return map[scopeId];
    for (const value of Object.values(map)) {
      if (value && !stages.includes(value)) stages.push(value);
    }
  }
  return stages.length === 1 ? stages[0]! : "";
}

/** Stamped plan stage for one target block. Blank when that block was not stamped. */
export function blockStampedStage(
  rows: readonly { planStages?: Record<string, string>; varietalId?: string }[],
  varietalId: string,
): string {
  if (!varietalId) return "";
  for (const row of rows) {
    const stage = row.planStages?.[varietalId];
    if (stage) return stage;
  }
  for (const row of rows) {
    if ((row.varietalId || "") !== varietalId) continue;
    const values = [...new Set(Object.values(row.planStages ?? {}).filter((value) => !!value))];
    if (values.length === 1) return values[0]!;
  }
  return "";
}

export function logCredit(doc: FieldDoc, route: "soil" | "foliar", rows: readonly ShareRow[], scopeId: string): Partial<Record<Nutrient, number>> {
  const creditRows = rows.map((row) => ({ ...row, varietalId: row.varietalId ?? "", route }));
  const nutrients: Partial<Record<Nutrient, number>> = {};
  for (const row of creditRows) {
    const credit = creditOf(doc, row, scopeId, creditRows);
    for (const nutrient of STOCK_NUTRIENTS) {
      const raw = scopedNutrient(row, scopeId, nutrient, credit.factor);
      if (!(raw > 0)) continue;
      nutrients[nutrient] = (nutrients[nutrient] ?? 0) + raw;
    }
  }
  return nutrients;
}

/** A row rebuilt from a stock movement. It must not share a group with a real send. */
export function isRecoveredEntry(row: { id: string; note?: string | null }): boolean {
  return row.id.startsWith("recover-") || /^Recovered\b/.test(row.note ?? "");
}

/**
 * Open this send. A recovered sibling that was stored under a real event id
 * matches only its own id, so it cannot open, relabel, or delete the real send.
 */
export function rowMatchesSend(row: { id: string; eventId?: string; note?: string | null }, eventKey: string): boolean {
  const key = eventKey.trim();
  if (!key) return false;
  if (row.id === key) return true;
  if ((row.eventId || row.id) !== key) return false;
  if (isRecoveredEntry(row)) return false;
  return true;
}

export function sendRows(doc: FieldDoc, route: "foliar" | "soil", eventKey: string): (Spray | FertilizerEntry)[] {
  const source = route === "foliar" ? doc.sprays : doc.fertilizers;
  return source.filter((row) => rowMatchesSend(row, eventKey));
}

/** Marks a typed Apply note inside the stored credit note. Fertilizer notes stop at 200 characters. */
export const SEND_NOTE_MARK = " · Note: ";

/** Keep the generated credit, and append an optional typed note without dropping it. */
export function sendNoteWithUser(credit: string, typed: string): string {
  const extra = typed.trim().replace(/\s+/g, " ").slice(0, 80);
  const base = credit.trim().slice(0, 200);
  if (!extra) return base;
  const room = 200 - SEND_NOTE_MARK.length - extra.length;
  const head = room > 0 ? base.slice(0, room).trimEnd() : "";
  const composed = head ? `${head}${SEND_NOTE_MARK}${extra}` : `Note: ${extra}`;
  return composed.slice(0, 200);
}

/** The typed Apply note, or blank when this row only has the generated credit. */
export function userSendNote(note: string | null | undefined): string {
  if (!note) return "";
  const at = note.lastIndexOf(SEND_NOTE_MARK);
  if (at >= 0) return note.slice(at + SEND_NOTE_MARK.length).trim();
  const bare = SEND_NOTE_MARK.trimStart();
  if (note.startsWith(bare)) return note.slice(bare.length).trim();
  if (note.startsWith("Note: ")) return note.slice("Note: ".length).trim();
  return "";
}

