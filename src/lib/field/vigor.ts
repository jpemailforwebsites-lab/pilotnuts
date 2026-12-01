/**
 * Vigor prompt. A class is a notebook record. It does not move a stage or a budget number.
 */
import { seasonOf } from "./budget.ts";
import { effectiveAge, isBaby } from "./baby-block.ts";
import { activeVarietals } from "./doc.ts";
import { varietalDisplayStage } from "./phenology.ts";
import { railForDoc, railStageName, stageIndex } from "./rail.ts";
import { DEFAULT_VIGOR_PROMPT, type BookSettings, type FieldDoc, type VigorPrompt, type VigorRecord } from "./types.ts";
import { formatDay, isDateOnly } from "./units.ts";
import { addDays, daySpan } from "./water.ts";

export type VigorRead = VigorRecord["read"];
export type VigorClass = VigorRecord["vigor"];

/** Empty day count stays empty. A non-integer, a negative, or a number over 365 is not a setting. */
export function vigorPromptOf(settings: { vigorPrompt?: VigorPrompt | null } | null | undefined): VigorPrompt {
  const raw = settings?.vigorPrompt;
  const days = raw?.daysAfterBudbreak;
  const clean = typeof days === "number" && Number.isInteger(days) && days >= 0 && days <= 365 ? days : null;
  return {
    stage: "Bloom",
    daysAfterBudbreak: clean,
    veraisonRead: raw?.veraisonRead === true,
  };
}

/** Keep a locally stored day count when the server settings row has no column for it. */
export function keepVigorPrompt(base: BookSettings, local?: { vigorPrompt?: VigorPrompt | null } | null): BookSettings {
  const source = local && local.vigorPrompt != null ? local : base;
  return { ...base, vigorPrompt: vigorPromptOf(source) };
}

export function vigorClassLabel(vigor: VigorClass): string {
  if (vigor === "weak") return "Weak";
  if (vigor === "medium") return "Medium";
  return "Vigorous";
}

/** Chips on the Advance confirm sheet. Labels only; stored keys stay weak / medium / vigorous. */
export const VIGOR_ADVANCE_CHIPS: readonly { label: "Low" | "Adequate" | "High"; vigor: VigorClass }[] = [
  { label: "Low", vigor: "weak" },
  { label: "Adequate", vigor: "medium" },
  { label: "High", vigor: "vigorous" },
];

/** The read a forward Advance into this stage can score. Bloom always; Veraison only when the second read is on. */
export function vigorAdvanceRead(target: string | null, settings: { vigorPrompt?: VigorPrompt | null } | null | undefined): VigorRead | null {
  if (target === "Bloom") return "bloom";
  if (target === "Veraison" && vigorPromptOf(settings).veraisonRead) return "veraison";
  return null;
}

/**
 * Active mature varietals a field-wide Advance scores. Deleted and baby blocks are skipped.
 * A Plan varietal scope scores only that varietal, and only if it is mature.
 */
export function vigorAdvanceVarietals(doc: FieldDoc, season: number, scopeVarietalId?: string | null) {
  const live = activeVarietals(doc).filter((item) => !isBaby(effectiveAge(item, season)));
  if (scopeVarietalId) return live.filter((item) => item.id === scopeVarietalId);
  return live;
}

/** Prefill: the class every scored varietal already shares for this read, else null. */
export function vigorAdvancePick(doc: FieldDoc, season: number, read: VigorRead, scopeVarietalId?: string | null): VigorClass | null {
  const rows = vigorAdvanceVarietals(doc, season, scopeVarietalId).map((item) => vigorRecord(doc, item.id, season, read));
  if (rows.length === 0 || rows.some((row) => !row)) return null;
  const first = rows[0]!.vigor;
  return rows.every((row) => row!.vigor === first) ? first : null;
}

/**
 * Upsert records for an optional Advance vigor score. Blank pick → [].
 * One record per scored varietal for this season + read. Reuses the stored row (id, date, tips, laterals,
 * canopy, photos, note) and changes only vigor + savedAt. A varietal already stored with the same class is skipped,
 * so an unchanged re-Advance writes nothing. A Plan varietal scope writes that varietal only.
 */
export function vigorAdvancePayloads(
  doc: FieldDoc,
  season: number,
  read: VigorRead,
  picked: VigorClass | null,
  today: string,
  nowIso: string = new Date().toISOString(),
  scopeVarietalId?: string | null,
): VigorRecord[] {
  if (!picked) return [];
  const out: VigorRecord[] = [];
  for (const varietal of vigorAdvanceVarietals(doc, season, scopeVarietalId)) {
    const existing = vigorRecord(doc, varietal.id, season, read);
    if (existing && existing.vigor === picked) continue;
    out.push(existing
      ? { ...existing, vigor: picked, savedAt: nowIso }
      : { id: crypto.randomUUID(), varietalId: varietal.id, season, date: today, read, vigor: picked, tips: null, laterals: null, canopy: null, photos: [], note: "", savedAt: nowIso });
  }
  return out;
}

export function vigorRecord(doc: FieldDoc, varietalId: string, season: number, read: VigorRead): VigorRecord | null {
  let found: VigorRecord | null = null;
  for (const row of doc.vigor ?? []) {
    if (row.varietalId !== varietalId || row.season !== season || row.read !== read) continue;
    if (!found || row.savedAt >= found.savedAt) found = row;
  }
  return found;
}

/** Latest vigor class this season. A later savedAt wins across bloom and veraison. Same rule as the season ledger. */
export function latestVigorClass(doc: FieldDoc, varietalId: string, season: number): VigorClass | null {
  let found: { vigor: VigorClass; savedAt: string } | null = null;
  for (const row of doc.vigor ?? []) {
    if (row.varietalId !== varietalId || row.season !== season) continue;
    if (row.vigor !== "weak" && row.vigor !== "medium" && row.vigor !== "vigorous") continue;
    if (!found || row.savedAt > found.savedAt) found = { vigor: row.vigor, savedAt: row.savedAt };
  }
  return found ? found.vigor : null;
}

/** Vigor and irrigation the lab budget should share with Plan. Mixed field classes stay unset. */
export function labBudgetContext(doc: FieldDoc, scopeId: string, season: number): { vigor: VigorClass | null; irrigation: string | null } {
  const ids = scopeId === "field" ? activeVarietals(doc).map((item) => item.id) : [scopeId];
  const classes = ids.map((id) => latestVigorClass(doc, id, season)).filter((value): value is VigorClass => value != null);
  const same = classes.length > 0 && classes.every((value) => value === classes[0]);
  return {
    vigor: same ? classes[0]! : null,
    irrigation: doc.blockFacts?.irrigation ?? null,
  };
}

function budbreakOn(doc: FieldDoc, varietalId: string, season: number): string | null {
  let date: string | null = null;
  for (const entry of doc.phenology ?? []) {
    if (entry.varietalId !== varietalId || entry.kind !== "budbreak") continue;
    if (!isDateOnly(entry.date) || seasonOf(entry.date, doc.lat) !== season) continue;
    if (!date || entry.date > date) date = entry.date;
  }
  return date;
}

/**
 * The stage Data shows for this varietal, on the crop rail.
 * Data's reader ignores the stored season (and the sample book has no stored stage at all).
 * A user stage dated after the season being viewed still belongs to that later year.
 */
function stageName(doc: FieldDoc, varietalId: string, season: number): string | null {
  const varietal = doc.varietals.find((item) => item.id === varietalId && !item.deletedAt);
  if (!varietal) return null;
  const stored = varietal.stage;
  if (stored && stored.setBy !== "migration" && stored.season > season) return null;
  return railStageName(railForDoc(doc), varietalDisplayStage(doc, varietalId));
}

function reached(doc: FieldDoc, varietalId: string, season: number, name: string): boolean {
  const at = stageName(doc, varietalId, season);
  if (!at) return false;
  const pack = railForDoc(doc);
  const index = stageIndex(pack, at);
  const need = stageIndex(pack, name);
  return index >= 0 && need >= 0 && index >= need;
}

export type VigorOpen = {
  read: VigorRead;
  via: "stage" | "days";
  budbreak: string | null;
  days: number | null;
};

function bloomOpen(doc: FieldDoc, varietalId: string, season: number, settings: { vigorPrompt?: VigorPrompt | null } | null | undefined, today: string | undefined): VigorOpen | null {
  if (vigorRecord(doc, varietalId, season, "bloom")) return null;
  const prompt = vigorPromptOf(settings);
  const days = prompt.daysAfterBudbreak;
  if (days == null) {
    return reached(doc, varietalId, season, "Bloom") ? { read: "bloom", via: "stage", budbreak: null, days: null } : null;
  }
  const budbreak = budbreakOn(doc, varietalId, season);
  if (!budbreak || !today || !isDateOnly(today)) return null;
  if (today < addDays(budbreak, days)) return null;
  return { read: "bloom", via: "days", budbreak, days };
}

function veraisonOpen(doc: FieldDoc, varietalId: string, season: number, settings: { vigorPrompt?: VigorPrompt | null } | null | undefined): VigorOpen | null {
  if (!vigorPromptOf(settings).veraisonRead) return null;
  if (vigorRecord(doc, varietalId, season, "veraison")) return null;
  if (!reached(doc, varietalId, season, "Veraison")) return null;
  return { read: "veraison", via: "stage", budbreak: null, days: null };
}

/** The read that is waiting, bloom before veraison. Null when nothing is due. */
export function vigorOpen(
  doc: FieldDoc,
  varietalId: string,
  season: number,
  settings: { vigorPrompt?: VigorPrompt | null } | null | undefined,
  today: string | undefined,
): VigorOpen | null {
  return bloomOpen(doc, varietalId, season, settings, today) ?? veraisonOpen(doc, varietalId, season, settings);
}

/** Due when this season's read has no record yet. Never moves a stage. */
export function vigorDue(
  doc: FieldDoc,
  varietalId: string,
  season: number,
  settings: { vigorPrompt?: VigorPrompt | null } | null | undefined,
  today: string,
): boolean {
  return vigorOpen(doc, varietalId, season, settings, today) != null;
}

export type VigorStatus = {
  state: "due" | "done" | "missing";
  label: string;
  read: VigorRead | null;
};

export function vigorStatus(
  doc: FieldDoc,
  varietalId: string,
  season: number,
  settings: { vigorPrompt?: VigorPrompt | null } | null | undefined,
  today: string | undefined,
): VigorStatus {
  const open = vigorOpen(doc, varietalId, season, settings, today);
  if (open) return { state: "due", label: "", read: open.read };
  const latest = vigorRecord(doc, varietalId, season, "veraison") ?? vigorRecord(doc, varietalId, season, "bloom");
  if (latest) return { state: "done", label: vigorClassLabel(latest.vigor), read: latest.read };
  return { state: "missing", label: "", read: null };
}

export function vigorScopeChip(
  doc: FieldDoc,
  scopeId: string,
  season: number,
  settings: { vigorPrompt?: VigorPrompt | null } | null | undefined,
  today: string | undefined,
): { state: "due" | "done" | "missing"; sub: string } {
  const rows = scopeId === "field" ? activeVarietals(doc) : activeVarietals(doc).filter((item) => item.id === scopeId);
  if (scopeId !== "field") {
    const one = rows[0];
    if (!one) return { state: "missing", sub: "not saved" };
    const status = vigorStatus(doc, one.id, season, settings, today);
    if (status.state === "due") return { state: "due", sub: "due now" };
    if (status.state === "done") return { state: "done", sub: status.label };
    return { state: "missing", sub: "not saved" };
  }
  if (rows.length === 0) return { state: "missing", sub: "not saved" };
  const statuses = rows.map((item) => vigorStatus(doc, item.id, season, settings, today));
  const due = statuses.filter((item) => item.state === "due").length;
  const done = statuses.filter((item) => item.state === "done").length;
  if (due > 0) return { state: "due", sub: `${due} due` };
  if (done > 0) return { state: "done", sub: `${done} of ${rows.length}` };
  return { state: "missing", sub: "not saved" };
}

/** Waiting line for a varietal that is not the one on the card. Done varietals stay off the queue. */
export function vigorQueueLine(
  doc: FieldDoc,
  varietalId: string,
  season: number,
  settings: { vigorPrompt?: VigorPrompt | null } | null | undefined,
  today: string,
): string | null {
  const status = vigorStatus(doc, varietalId, season, settings, today);
  if (status.state === "done") return null;
  if (status.state === "due") return "due now";
  const days = vigorPromptOf(settings).daysAfterBudbreak;
  if (days == null) return "at its bloom";
  const date = budbreakOn(doc, varietalId, season);
  if (!date || !isDateOnly(today)) return "after its budbreak";
  const left = daySpan(today, addDays(date, days));
  if (left <= 0) return "due now";
  return left === 1 ? "in 1 day" : `in ${left} days`;
}

export function vigorCardLine(
  doc: FieldDoc,
  varietalId: string,
  season: number,
  settings: { vigorPrompt?: VigorPrompt | null } | null | undefined,
  today: string,
): string {
  const name = doc.varietals.find((item) => item.id === varietalId)?.name || "Varietal";
  const open = vigorOpen(doc, varietalId, season, settings, today);
  const days = vigorPromptOf(settings).daysAfterBudbreak;
  if (open?.read === "veraison" || days == null || !open?.budbreak) {
    return `${name} · ${open?.read === "veraison" ? "Veraison" : "Bloom"}`;
  }
  const unit = days === 1 ? "day" : "days";
  return `${name} · budbreak ${formatDay(open.budbreak)} · ${days} ${unit} after`;
}

export function vigorFollowSub(settings: { vigorPrompt?: VigorPrompt | null } | null | undefined): string {
  const days = vigorPromptOf(settings).daysAfterBudbreak;
  if (days == null) return "at Bloom";
  return days === 1 ? "1 day after each budbreak" : `${days} days after each budbreak`;
}

export { DEFAULT_VIGOR_PROMPT };
