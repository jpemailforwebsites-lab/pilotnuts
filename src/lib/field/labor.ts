import { formatDay, formatDayRange, formatMonthDay, isMonthDay } from "./units.ts";
import type { FieldDoc, LaborCategory, LaborEntry, Op, ProjectEntry, ScoutLog } from "./types.ts";
import { LABOR_CATEGORIES } from "./types.ts";
import { weekBounds } from "./agenda.ts";
import { addDays, seasonStart } from "./water.ts";

export type LaborSpan = "week" | "month" | "season";

export const LABOR_CATEGORY_META: readonly {
  id: LaborCategory;
  label: string;
  color: string;
}[] = [
  { id: "field", label: "Field", color: "#C8D0C4" },
  { id: "canopy", label: "Canopy", color: "#5FA85A" },
  { id: "irrigation", label: "Irrigation", color: "#3EC4D8" },
  { id: "fertilizer", label: "Fertilizer", color: "#C9A227" },
  { id: "pest", label: "Pest", color: "#FF8A3D" },
  { id: "plant", label: "Plant", color: "#7D9A6A" },
  { id: "harvest", label: "Harvest", color: "#A58BFF" },
  { id: "misc", label: "Misc", color: "#9AA496" },
] as const;

export const LABOR_CATEGORY_COLOR: Record<LaborCategory, string> = {
  field: "#C8D0C4",
  canopy: "#5FA85A",
  irrigation: "#3EC4D8",
  fertilizer: "#C9A227",
  pest: "#FF8A3D",
  plant: "#7D9A6A",
  harvest: "#A58BFF",
  misc: "#9AA496",
};

export const LABOR_CATEGORY_LABEL: Record<LaborCategory, string> = {
  field: "Field",
  canopy: "Canopy",
  irrigation: "Irrigation",
  fertilizer: "Fertilizer",
  pest: "Pest",
  plant: "Plant",
  harvest: "Harvest",
  misc: "Misc",
};

export function isLaborCategory(value: string | undefined): value is LaborCategory {
  return !!value && (LABOR_CATEGORIES as readonly string[]).includes(value);
}

/** Optional link from a Plant entry back to the replant issue. Blank is not set. */
export function cleanIssueId(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const id = raw.trim().slice(0, 80);
  return id || undefined;
}

export function laborCategory(
  entry: Pick<LaborEntry, "category" | "projectId">,
  projects?: readonly Pick<ProjectEntry, "id" | "category" | "deletedAt">[] | null,
): LaborCategory {
  if (entry.projectId && projects) {
    const project = projects.find((item) => item.id === entry.projectId);
    if (project && isLaborCategory(project.category)) return project.category;
  }
  return isLaborCategory(entry.category) ? entry.category : "misc";
}

/** A new sheet with no project and no seed starts with nothing selected. A saved entry, an explicit seed, or a project still picks one. */
export function freshLaborCategory(
  existing: string | null | undefined,
  seeded: string | null | undefined,
  projectCategory: string | null | undefined,
): LaborCategory | "" {
  if (isLaborCategory(existing ?? undefined)) return existing as LaborCategory;
  if (isLaborCategory(seeded ?? undefined)) return seeded as LaborCategory;
  if (isLaborCategory(projectCategory ?? undefined)) return projectCategory as LaborCategory;
  return "";
}

/** Hours, date, and crew rules stay. A new entry with no project also needs a tapped category. */
export function laborPostReady(input: {
  canWrite: boolean;
  hours: number;
  date: string;
  crew: number;
  category: string;
  hasProject: boolean;
}): boolean {
  if (!input.canWrite) return false;
  if (!(input.hours >= 0.25 && input.hours <= 24)) return false;
  if (!input.date) return false;
  if (!(input.crew >= 1)) return false;
  if (!input.hasProject && !input.category) return false;
  return true;
}

/** Full week, calendar month, or labor season that contains the anchor. Not cut off at today. */
export function laborSpan(mode: LaborSpan, anchor: string, seasonMd: string): { start: string; end: string; label: string } {
  if (mode === "week") {
    const bounds = weekBounds(anchor);
    return { ...bounds, label: formatDayRange(bounds.start, bounds.end) };
  }
  if (mode === "month") {
    const year = Number(anchor.slice(0, 4));
    const month = Number(anchor.slice(5, 7));
    const start = `${anchor.slice(0, 7)}-01`;
    const dim = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const end = `${anchor.slice(0, 7)}-${String(dim).padStart(2, "0")}`;
    const label = new Date(Date.UTC(year, month - 1, 1)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    return { start, end, label };
  }
  const startMd = isMonthDay(seasonMd) ? seasonMd : "01-01";
  const start = seasonStart(anchor, startMd);
  const next = seasonStart(addDays(start, 370), startMd);
  const end = addDays(next, -1);
  return { start, end, label: `${formatMonthDay(startMd)} to ${formatDay(end)}` };
}

export function laborInSpan(
  entries: readonly LaborEntry[],
  start: string,
  end: string,
  category: "all" | LaborCategory,
  target: string,
  projects?: readonly Pick<ProjectEntry, "id" | "category" | "deletedAt">[] | null,
): LaborEntry[] {
  return entries.filter((entry) => {
    if (entry.deletedAt) return false;
    if (entry.date < start || entry.date > end) return false;
    if (category !== "all" && laborCategory(entry, projects) !== category) return false;
    if (target === "all") return true;
    if (target === "field") return !entry.varietalId;
    return entry.varietalId === target;
  });
}

export function hoursTotal(entries: readonly LaborEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.hours, 0);
}

export function categoryHours(
  entries: readonly LaborEntry[],
  projects?: readonly Pick<ProjectEntry, "id" | "category" | "deletedAt">[] | null,
): { category: LaborCategory; hours: number }[] {
  const totals = new Map<LaborCategory, number>();
  for (const entry of entries) {
    const category = laborCategory(entry, projects);
    totals.set(category, (totals.get(category) ?? 0) + entry.hours);
  }
  return LABOR_CATEGORIES.map((category) => ({ category, hours: totals.get(category) ?? 0 }));
}

export function projectLaborStats(doc: FieldDoc, project: ProjectEntry): {
  hours: number;
  entryCount: number;
  entries: LaborEntry[];
  progressPct: number;
} {
  const name = project.name.trim().toLowerCase();
  const entries = doc.labor.filter((entry) => {
    if (entry.deletedAt) return false;
    if (entry.projectId === project.id) return true;
    return !entry.projectId && (entry.projectName ?? "").trim().toLowerCase() === name;
  });
  const hours = hoursTotal(entries);
  const progressPct = project.targetHours && project.targetHours > 0
    ? Math.min(100, Math.round((hours / project.targetHours) * 100))
    : hours > 0 ? 100 : 0;
  return { hours, entryCount: entries.length, entries, progressPct };
}

/** Saved name, or the live project with this id. Blank when the entry is not on a project. */
export function laborProjectName(
  entry: { projectId?: string | null; projectName?: string | null },
  projects?: readonly { id: string; name: string; deletedAt?: string | null }[] | null,
): string {
  const named = (entry.projectName ?? "").trim();
  if (named) return named;
  const id = (entry.projectId ?? "").trim();
  if (!id) return "";
  return (projects ?? []).find((item) => item.id === id && !item.deletedAt)?.name?.trim() ?? "";
}

/**
 * Where a labor row happened. A real varietal or valve wins.
 * Otherwise a project name replaces "Whole field".
 */
export function laborWhereText(
  doc: {
    varietals: readonly { id: string; name: string; deletedAt?: string | null }[];
    valves: readonly { id: string; name: string; deletedAt?: string | null }[];
    projects?: readonly { id: string; name: string; deletedAt?: string | null }[] | null;
  },
  entry: { varietalId?: string | null; valveId?: string | null; projectId?: string | null; projectName?: string | null },
): string {
  const varietalId = (entry.varietalId ?? "").trim();
  if (varietalId) {
    const name = doc.varietals.find((item) => item.id === varietalId && !item.deletedAt)?.name?.trim();
    if (name) return name;
  }
  const valveId = (entry.valveId ?? "").trim();
  if (valveId) {
    const name = doc.valves.find((item) => item.id === valveId && !item.deletedAt)?.name?.trim();
    if (name) return name;
  }
  return laborProjectName(entry, doc.projects) || "Whole field";
}

export function issueTitle(log: ScoutLog): string {
  if (log.title && log.title.trim()) return log.title.trim();
  if (log.pestOther && log.pestOther.trim() && log.pestOther !== "water") return log.pestOther.trim();
  if (log.note && log.note.trim()) return (log.note.trim().split(/\r?\n/)[0] ?? "").slice(0, 72);
  if (log.kind === "disease") return "Disease / canopy issue";
  if (log.kind === "replant") return "Vine replant needed";
  if (log.kind === "frost") return "Frost damage check";
  return "Field issue";
}

export function issueCategory(log: ScoutLog): LaborCategory {
  if (log.category && isLaborCategory(log.category)) return log.category;
  if (log.scope === "valve" || log.pestOther === "water") return "irrigation";
  if (log.kind === "disease" || log.kind === "watch") return "pest";
  if (log.kind === "replant") return "plant";
  return "field";
}

export const NOTE_PRESETS = ["Flagging", "Needs replant", "Emitter clogged", "Trunk damage"] as const;
export const VINE_FLAGS = ["Flagging", "Pest", "Water"] as const;
/** Home, Data, and the vine tray share these names. */
export const ISSUE_CHIPS = ["Emitter plugged", "Mainline leak", "Trunk damage", "Replant", "Other"] as const;

export function issueSeverity(log: ScoutLog): "urgent" | "watch" | "low" {
  if (log.severity === "urgent" || log.severity === "watch" || log.severity === "low") return log.severity;
  if (log.kind === "disease" || (log.scale != null && log.scale >= 3)) return "urgent";
  if (log.kind === "replant") return "low";
  return "watch";
}

/** Home board and the Issues sheet. Vine notes and flag toggles stay off it. */
export function isBoardIssue(log: ScoutLog): boolean {
  if (log.pestOther?.startsWith("flag:") || log.pest === "flag_walk" || log.pestOther === "flag_walk") return false;
  if (log.note === "Sway test check") return false;
  if (!log.title && (log.kind === "event" || log.kind === "frost")) return false;
  return true;
}

/** Newest five open board issues. seeAll is the full count when a sixth exists. */
export function homeIssueWindow<T>(rows: readonly T[]): { shown: T[]; seeAll: number | null } {
  return {
    shown: rows.slice(0, 5),
    seeAll: rows.length > 5 ? rows.length : null,
  };
}

export function issueAge(iso: string, today: string): string {
  const a = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${today.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return formatDay(iso);
  const days = Math.round((b - a) / 86400000);
  if (days <= 0) return "Today";
  if (days < 7) return `${days}d`;
  const weeks = Math.round(days / 7);
  if (weeks < 8) return `${weeks}w`;
  return formatDay(iso);
}

export function issueSpot(
  doc: Pick<FieldDoc, "name">,
  log: { valveId?: string; varietalId?: string; rowNum?: number | null; vineNum?: number | null; cells?: { r: number; v: number }[] },
): string {
  const cell = log.cells?.[0];
  if (log.rowNum && log.vineNum) return `Row ${log.rowNum} · Vine ${log.vineNum}`;
  if (cell) return `Row ${cell.r} · Vine ${cell.v}`;
  return doc.name;
}

/** Same keys the Data issues table paints: vine cells, else every vine on the valve, else the varietal. */
export function issueMapKeys(doc: FieldDoc, log: ScoutLog): string[] {
  if (log.cells.length > 0) return log.cells.map((cell) => `${cell.r}:${cell.v}`);
  const id = log.valveId || log.varietalId || "";
  const ids = log.valveId ? doc.valveIds : log.varietalId ? doc.varietalIds : null;
  if (!ids || !id || !(doc.vinesPerRow > 0)) return [];
  const keys: string[] = [];
  for (let i = 0; i < ids.length; i += 1) {
    if (ids[i] !== id) continue;
    const r = Math.floor(i / doc.vinesPerRow) + 1;
    const v = (i % doc.vinesPerRow) + 1;
    keys.push(`${r}:${v}`);
  }
  return keys;
}

export type ResolvedMark = {
  resolvedAt: string | null;
  resolvedNote: string | null;
  replant: ScoutLog["replant"];
};

/** Put a reopened issue back exactly as it was. Does not stamp a new resolved time. */
export function restoreResolved(
  doc: FieldDoc,
  log: ScoutLog,
  prev: ResolvedMark,
  onCommit: (op: Op) => { ok: boolean; reason?: string },
) {
  const current = doc.scouts.find((item) => item.id === log.id) ?? log;
  return onCommit({
    id: crypto.randomUUID(),
    fieldId: doc.id,
    type: "scout.upsert",
    baseVersion: doc.version,
    log: {
      ...current,
      resolvedAt: prev.resolvedAt,
      resolvedNote: prev.resolvedNote,
      replant: prev.replant,
    },
  });
}
