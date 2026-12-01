import { blankField, cleanTrellis, normalizeDoc } from "./doc.ts";
import { cellIndex, displayAcres, inField, tallyField, vineCount } from "./math.ts";
import { CELL_STATES, type CellState, type Edge, type FieldDoc, type LaborCategory, type LaborEntry, type PostSettings, type BuildSettings, type ProjectEntry, type TrellisKind, type Valve, type Varietal } from "./types.ts";
import { cleanPosts } from "./posts.ts";
import { cleanBuild } from "./build.ts";
import { cleanIssueId } from "./labor.ts";
import { readPlanSeason } from "./budget.ts";

export type TransferMark = { r: number; v: number; state: CellState };

export type TransferLabor = {
  id: string;
  fieldId: string;
  category: string;
  hours: number;
  date: string;
  userId: string;
  varietalId: string;
  valveId: string;
  projectId?: string | null;
  projectName?: string | null;
  task: string;
  note: string;
  savedBy: string;
  updatedAt: string;
  deletedAt: string | null;
  issueId?: string;
  planSeason?: number;
};

export type FieldTransfer = {
  name: string;
  plantSpacing: number;
  rowSpacing: number;
  plotSize: { rows: number; vinesPerRow: number; headlandFt: number; edges: Edge[] };
  acres: number;
  acresOverride: number | null;
  vineCount: number;
  varietals: Varietal[];
  valves: Valve[];
  marks: TransferMark[];
  labor: TransferLabor[];
  projects?: ProjectEntry[];
  posts?: PostSettings;
  build?: BuildSettings;
  trellis?: TrellisKind;
  plantedSeason?: Record<string, number>;
  plantedDate?: Record<string, string>;
  ageAsked?: Record<string, true>;
  newPlanting?: number;
};

const STATES = new Set<string>(CELL_STATES);

function isEdge(value: unknown): value is Edge {
  if (!value || typeof value !== "object") return false;
  const edge = value as Edge;
  return Number.isInteger(edge.start) && Number.isInteger(edge.end) && typeof edge.startLocked === "boolean" && typeof edge.endLocked === "boolean";
}

function isCategory(value: string): value is LaborCategory {
  return value === "field" || value === "canopy" || value === "irrigation" || value === "fertilizer" || value === "pest" || value === "plant" || value === "harvest" || value === "misc";
}

export function toTransfer(doc: FieldDoc): FieldTransfer {
  const shown = displayAcres(doc);
  const marks: TransferMark[] = [];
  for (let r = 1; r <= doc.rows; r += 1) {
    const edge = doc.edges[r - 1];
    for (let v = 1; v <= doc.vinesPerRow; v += 1) {
      if (!edge || !inField(edge, v)) continue;
      marks.push({ r, v, state: doc.states[cellIndex(doc.vinesPerRow, r, v)] ?? "vacant" });
    }
  }
  return {
    name: doc.name,
    plantSpacing: doc.vineFt,
    rowSpacing: doc.rowFt,
    plotSize: {
      rows: doc.rows,
      vinesPerRow: doc.vinesPerRow,
      headlandFt: doc.headlandFt,
      edges: doc.edges.map((edge) => ({ ...edge })),
    },
    acres: shown.acres,
    acresOverride: doc.acresOverride,
    vineCount: vineCount(tallyField(doc)),
    varietals: doc.varietals.map((item) => structuredClone(item)),
    valves: doc.valves.map((item) => structuredClone(item)),
    marks,
    labor: doc.labor.map((entry) => ({
      id: entry.id,
      fieldId: doc.id,
      category: entry.category ?? "misc",
      hours: entry.hours,
      date: entry.date,
      userId: entry.userId ?? "",
      varietalId: entry.varietalId ?? "",
      valveId: entry.category === "irrigation" ? (entry.valveId ?? "") : "",
      projectId: entry.projectId ?? null,
      projectName: entry.projectName ?? null,
      task: entry.task,
      note: entry.note ?? "",
      savedBy: entry.savedBy ?? "",
      updatedAt: entry.updatedAt ?? "",
      deletedAt: entry.deletedAt ?? null,
      ...(entry.issueId ? { issueId: entry.issueId } : {}),
      ...(readPlanSeason(entry.planSeason) != null ? { planSeason: readPlanSeason(entry.planSeason) } : {}),
    })),
    projects: (doc.projects ?? []).map((item) => structuredClone(item)),
    ...(doc.posts ? { posts: { ...doc.posts } } : {}),
    ...(doc.build ? { build: structuredClone(doc.build) } : {}),
    ...(doc.trellis ? { trellis: doc.trellis } : {}),
    ...(doc.plantedSeason ? { plantedSeason: { ...doc.plantedSeason } } : {}),
    ...(doc.plantedDate ? { plantedDate: { ...doc.plantedDate } } : {}),
    ...(doc.ageAsked ? { ageAsked: { ...doc.ageAsked } } : {}),
    ...(Number.isInteger(doc.newPlanting) ? { newPlanting: doc.newPlanting } : {}),
  };
}

function toLabor(entry: Partial<TransferLabor>): LaborEntry {
  const category = typeof entry.category === "string" && isCategory(entry.category) ? entry.category : "misc";
  const issueId = cleanIssueId(entry.issueId);
  return {
    id: typeof entry.id === "string" && entry.id ? entry.id : crypto.randomUUID(),
    date: typeof entry.date === "string" ? entry.date : "",
    task: typeof entry.task === "string" ? entry.task : "",
    crew: 1,
    workers: "",
    hours: typeof entry.hours === "number" ? entry.hours : 0,
    category,
    varietalId: typeof entry.varietalId === "string" ? entry.varietalId : "",
    valveId: category === "irrigation" && typeof entry.valveId === "string" ? entry.valveId : "",
    projectId: typeof entry.projectId === "string" && entry.projectId.trim() ? entry.projectId.trim() : null,
    projectName: typeof entry.projectName === "string" && entry.projectName.trim() ? entry.projectName.trim().slice(0, 80) : null,
    note: typeof entry.note === "string" ? entry.note : "",
    userId: typeof entry.userId === "string" ? entry.userId : "",
    savedBy: typeof entry.savedBy === "string" ? entry.savedBy : "",
    updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : "",
    deletedAt: typeof entry.deletedAt === "string" && entry.deletedAt ? entry.deletedAt : null,
    ...(issueId ? { issueId } : {}),
    ...(readPlanSeason(entry.planSeason) != null ? { planSeason: readPlanSeason(entry.planSeason) } : {}),
  };
}

export function fromTransfer(payload: unknown, input: { id: string; now: string }): FieldDoc {
  if (!payload || typeof payload !== "object") throw new Error("That field could not be read.");
  const raw = payload as Partial<FieldTransfer>;
  const plot = raw.plotSize;
  if (!plot || typeof plot !== "object" || !Array.isArray(plot.edges) || !plot.edges.every(isEdge)) {
    throw new Error("That field could not be read.");
  }
  const doc = blankField({
    id: input.id,
    name: typeof raw.name === "string" ? raw.name : "",
    rows: plot.rows,
    vinesPerRow: plot.vinesPerRow,
    vineFt: Number(raw.plantSpacing),
    rowFt: Number(raw.rowSpacing),
    headlandFt: plot.headlandFt,
    lat: null,
    lon: null,
    weatherZip: null,
    now: input.now,
  });
  doc.acresOverride = typeof raw.acresOverride === "number" && Number.isFinite(raw.acresOverride) ? raw.acresOverride : null;
  doc.edges = plot.edges.map((edge) => ({ ...edge }));
  doc.varietals = Array.isArray(raw.varietals) ? raw.varietals.map((item) => structuredClone(item)) : [];
  doc.valves = Array.isArray(raw.valves) ? raw.valves.map((item) => structuredClone(item)) : [];
  if (!Array.isArray(raw.marks)) throw new Error("That field could not be read.");
  for (const mark of raw.marks) {
    if (!mark || !Number.isInteger(mark.r) || !Number.isInteger(mark.v) || typeof mark.state !== "string" || !STATES.has(mark.state)) continue;
    if (mark.r < 1 || mark.r > doc.rows || mark.v < 1 || mark.v > doc.vinesPerRow) continue;
    doc.states[cellIndex(doc.vinesPerRow, mark.r, mark.v)] = mark.state;
  }
  doc.labor = Array.isArray(raw.labor) ? raw.labor.map((entry) => toLabor(entry)) : [];
  doc.projects = Array.isArray(raw.projects) ? raw.projects.map((item) => structuredClone(item)) : [];
  doc.version = 1;
  const posts = cleanPosts((raw as { posts?: unknown }).posts);
  if (posts) doc.posts = posts;
  const build = (raw as { build?: unknown }).build === undefined ? null : cleanBuild((raw as { build?: unknown }).build);
  if (build) doc.build = build;
  const trellis = cleanTrellis((raw as { trellis?: unknown }).trellis);
  if (trellis) doc.trellis = trellis;
  if ((raw as { plantedSeason?: unknown }).plantedSeason) doc.plantedSeason = (raw as { plantedSeason?: FieldDoc["plantedSeason"] }).plantedSeason;
  if ((raw as { plantedDate?: unknown }).plantedDate) doc.plantedDate = (raw as { plantedDate?: FieldDoc["plantedDate"] }).plantedDate;
  if ((raw as { ageAsked?: unknown }).ageAsked) doc.ageAsked = (raw as { ageAsked?: FieldDoc["ageAsked"] }).ageAsked;
  if (typeof (raw as { newPlanting?: unknown }).newPlanting === "number") doc.newPlanting = (raw as { newPlanting: number }).newPlanting;
  return normalizeDoc(doc);
}
