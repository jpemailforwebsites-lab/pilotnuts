import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { readDeviceRole, readDeviceUser, useFieldUser, writeDeviceRole } from "@/lib/field/device-user";
import {
  displayAcres,
  formatFixed,
  formatPercent,
  percentLive,
  tallyField,
  vineCount,
} from "@/lib/field/math";
import { fieldNameTaken, normalizeDoc, stateAt } from "@/lib/field/doc";
import {
  BATCH_MAX,
  isStructural,
  isDuplicateOp,
  queueTouchKeys,
  replay,
  replayForDisplay,
  summarizeOp,
  touchedCells,
  foldScoutOps,
  keepClearedScouts,
  compactPaintOp,
} from "@/lib/field/ops";
import { applyStrike, categoryCulprits, heldReady, holdNamed, holdOps, strikeReAdded } from "@/lib/field/held-ops";
import { foldChunkAcks, nextPaintChunk, paintNeedsChunk, sweepFinishedChunks } from "@/lib/field/paint-chunks";
import { listBook, myRole, saveSettings, syncBatch, createFarm } from "@/lib/field/server";
import { syncSends } from "@/lib/field/send-sync";
import { mergeFieldLogs, sendOpsMissingOnServer } from "@/lib/field/send-union";
import type { BookRole, BookSettings, FieldDoc, Op, SyncStatus } from "@/lib/field/types";
import { DEFAULT_SETTINGS } from "@/lib/field/types";
import { VIEW_ONLY } from "@/lib/field/write-gate";
import { activeAfterEdit, deferUntilHydrated, rememberedPick } from "@/lib/field/active-pick";
import { dropYieldLookConflicts, markYieldFieldMigrated, migrateYieldDoc, readMigratedYieldIds, shouldMigrateYield } from "@/lib/field/season-plan";
import { restoreFarmCache, stashFarmCache, switchLiveAccount, adoptScopeG3, journalWriteTarget, readPhoneAccount, LIVE_OWNER_KEY, readActiveFarmId, switchLiveFarm, farmWriteTarget, adoptScopeG4, adoptJournalFarm } from "@/lib/field/account-scope";
import { clearFieldCache } from "@/lib/offline/fieldCache";
import { adoptDevsyncLegacy } from "@/lib/field/device-sync-client";
import { acresToArea, areaSuffix } from "@/lib/field/units";
import { isSignedIn, skipIfUnsigned, useSignedIn } from "@/lib/auth/safe-server";
import { isSampleField, phoneOnlyUploadOps } from "@/lib/field/order-8";
import { loadLocalDetailed, saveLocal, wipeCaches, wipeLocal, ensureDevice, peekDevice, loadWasOvertaken, markUndoStates, newestFieldMark, touchMarkUndo, adoptStateFarm, type LocalState, type MarkUndoSnap, type RejectedEdit } from "@/lib/sync/local";
import { migrateLocalIfNeeded } from "@/lib/sync/migrate";
import { isPlain } from "@/lib/sync/deep-merge";
import { flush, trackChange } from "@/lib/sync/client";
import { shouldAttemptSync } from "@/lib/sync/drain";
import { afterSync } from "@/lib/sync/backoff";
import { saveConflict } from "@/lib/sync/queue";
import { clearFailure, inSyncProbe, kick as kickTask, noteOnline, registerTask, seenFailure, taskFailures, type TaskResult } from "@/lib/sync/scheduler";
import { reconnectOnVisible } from "@/lib/sync/reconnect";
import { keepPhoneField, keepPhoneOnlyFields, pickPhoneBook, readPhoneJournal, shouldSeedEmptyBook, unionLocalFields, writePhoneJournal, activePickKeyFor } from "@/lib/sync/phone-keep";
import { getAll, putAll } from "@/lib/offline/fieldCache";
import { resolveOwner, type Member } from "@/lib/field/roles";
import { readGreenhouseRaw, restoreGreenhouseRaw } from "@/types/greenhouse";
import { normalizeBottles, seedSampleBottles, type StockBottle } from "@/lib/field/stock";

/** Keep Metallic copper % across normalizeBottles. The percent lives on the product jsonb and is omitted when unset. */
function keepMce(raw: unknown, clean: StockBottle[]): StockBottle[] {
  if (!Array.isArray(raw)) return clean;
  const found = new Map<string, number>();
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const id = (row as { id?: unknown }).id;
    const n = (row as { mceCu?: unknown }).mceCu;
    if (typeof id !== "string" || typeof n !== "number" || !Number.isFinite(n) || !(n > 0) || n > 100) continue;
    found.set(id, n);
  }
  if (found.size === 0) return clean;
  return clean.map((bottle) => {
    const n = found.get(bottle.id);
    return n == null ? bottle : { ...bottle, mceCu: n };
  });
}
import { movePreGateOps } from "@/lib/field/pre-gate-queue";
import { journalOps } from "@/lib/field/sync-face";
import { ensureFieldsVisible } from "@/lib/gate/pre-gate";
import { isUnreachable } from "@/lib/field/offline";
import { readStoredLedger, restoreRememberedStock } from "@/lib/stock/ledger";
import { commitStoredLedger, commitStoredLots, readStoredLots } from "@/lib/stock/merge";
import { keepVigorPrompt } from "@/lib/field/vigor";
import { completeBackupFile, mergeRows, queueAfterSync, restoreFieldOps, sendBatches } from "@/lib/field/order-5a";
import { readSendLog, reviveSends, saveMergedSends, sealFieldList, projectSendsForDisplay, tombstoneSends } from "@/lib/field/send-log";
import { planRestore } from "@/lib/backup/restore-local";
import { noteDeviceWrite } from "@/lib/field/device-queue";
import { writeWxModule } from "@/lib/field/wx-module";

type BookSeed = { settings: BookSettings; fields: FieldDoc[] };

function bootAccountId(): string | null {
  return readDeviceUser()?.id ?? null;
}

/** One sends pull before the book is shown. An empty phone log still asks, so an older send that exists only on the server is in the log before the first Data paint. */
async function primeSendsBeforePaint(): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  try {
    const local = readSendLog();
    const batches = sendBatches(local);
    const groups = batches.length > 0 ? batches : [[] as typeof local];
    for (const records of groups) {
      const result = await syncSends({ data: { records, farmId: readActiveFarmId(localStorage.getItem(LIVE_OWNER_KEY) || "") } });
      if (!result.ok) return;
      projectSendsForDisplay([], result.records);
    }
  } catch {
    /* the later sends round retries */
  }
}

function rememberedActiveId(accountId: string | null = bootAccountId()): string {
  if (typeof localStorage === "undefined") return "";
  let slot = "";
  let base = "";
  try {
    if (accountId) slot = localStorage.getItem(activePickKeyFor(accountId, localStorage.getItem("fv.liveFarm") || "")) || "";
    base = localStorage.getItem("fv.activePick") || "";
  } catch {
    slot = "";
    base = "";
  }
  const journal = (accountId ? readPhoneJournal(accountId) : readPhoneJournal())?.state.activeId ?? "";
  return rememberedPick({ slot, base, journal });
}

function readAccountJournal(accountId: string | null): ReturnType<typeof readPhoneJournal> {
  if (!accountId) return readPhoneJournal();
  const farm = localStorage.getItem("fv.liveFarm") || "";
  const scoped = readPhoneJournal(accountId, farm);
  if (scoped && (scoped.state.fields.length > 0 || scoped.state.ops.length > 0)) return scoped;
  if (readDeviceUser()?.id !== accountId) return scoped;
  const legacy = readPhoneJournal();
  if (!legacy) return scoped;
  if (farm && legacy.state && (legacy.state.fields.length > 0 || legacy.state.ops.length > 0)) {
    writePhoneJournal(legacy.state, accountId, farm);
  }
  return legacy;
}

function bootFields(seedFields: FieldDoc[]): FieldDoc[] {
  const accountId = bootAccountId();
  if (!accountId) {
    const legacy = readPhoneJournal();
    return legacy?.state.fields?.length ? withoutSamples(normList(legacy.state.fields)) : [];
  }
  const journal = readAccountJournal(accountId);
  const fromBook = journal?.state.fields?.length ? journal.state.fields : seedFields;
  return withoutSamples(normList(fromBook));
}

function pickActive(fields: FieldDoc[], current: string): string {
  const live = fields.filter((field) => !field.deletedAt);
  if (live.some((field) => field.id === current)) return current;
  return live[0]?.id ?? "";
}

export function fieldSummary(doc: FieldDoc, settings: BookSettings): string {
  const tally = tallyField(doc);
  const vines = vineCount(tally);
  const shown = displayAcres(doc);
  const area = acresToArea(shown.acres, settings.areaUnit);
  const mark = shown.override ? " override" : " est.";
  return `${vines.toLocaleString("en-US")} ${vines === 1 ? "vine" : "vines"} · ${tally.spots.toLocaleString("en-US")} spaces · ${formatPercent(percentLive(tally.live, vines))} live · ${formatFixed(area, 2)} ${areaSuffix(settings.areaUnit)}${mark}`;
}

function normList(fields: FieldDoc[]): FieldDoc[] {
  return fields.map((field) => normalizeDoc(field));
}

const QA_FIELD = "QA Test 220x320";

function qaIds(groups: FieldDoc[][]): Set<string> {
  const ids = new Set<string>();
  for (const group of groups) {
    for (const field of group) if (field.name.trim() === QA_FIELD) ids.add(field.id);
  }
  return ids;
}

function withoutQa(fields: FieldDoc[], ids: Set<string>): FieldDoc[] {
  return ids.size === 0 ? fields : fields.filter((field) => !ids.has(field.id));
}

function withoutSamples(fields: FieldDoc[]): FieldDoc[] {
  return fields;
}

function sampleIdSet(_groups: FieldDoc[][]): Set<string> {
  return new Set();
}

function dropSampleOps(ops: Op[], _ids: Set<string>): Op[] {
  return ops;
}

function enqueueMissingSends(ops: Op[], rejected: readonly RejectedEdit[], local: FieldDoc | undefined, remote: FieldDoc | null): Op[] {
  if (!local) return ops;
  const skip = new Set(ops.map((op) => op.id));
  const covered = new Set<string>();
  const mark = (op: Op | undefined) => {
    if (!op) return;
    if (op.type === "fert.upsert") covered.add(op.entry.id);
    else if (op.type === "fert.delete") covered.add(op.entryId);
    else if (op.type === "spray.upsert") covered.add(op.spray.id);
    else if (op.type === "spray.delete") covered.add(op.sprayId);
  };
  for (const op of ops) mark(op);
  for (const item of rejected) {
    skip.add(item.id);
    mark(item.op);
  }
  const extra = sendOpsMissingOnServer(local, remote).filter((op) => {
    if (skip.has(op.id)) return false;
    const id = op.type === "fert.upsert" ? op.entry.id : op.type === "spray.upsert" ? op.spray.id : "";
    return id.length > 0 && !covered.has(id);
  });
  return extra.length === 0 ? ops : [...ops, ...extra];
}

function seedOpOnly(op: Op) {
  return op.type === "field.create" || op.type === "field.replace";
}

function unwrapBackup(incoming: unknown): Record<string, unknown> {
  if (!isPlain(incoming)) return {};
  if (isPlain(incoming.book)) return { ...incoming, ...incoming.book };
  return incoming;
}

function rowsWithId(value: unknown): { id: string }[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is { id: string } => !!row && typeof row === "object" && typeof (row as { id?: unknown }).id === "string" && (row as { id: string }).id.length > 0);
}

/** Owner is stored as admin. An existing admin row is not an owner. A recorded owner keeps viewers as viewers. */
function roleFromServer(serverRole: BookRole, userId: string | null, ownerId: string | null): BookRole {
  if (!userId) return serverRole;
  const members: Member[] = [];
  if (ownerId) members.push({ userId: ownerId, role: "owner", isOwner: true });
  if (!members.some((member) => member.userId === userId)) {
    members.push({ userId, role: serverRole });
  }
  const resolved = resolveOwner(members, userId);
  const mine = resolved.find((member) => member.userId === userId);
  if (mine?.role === "owner" || mine?.isOwner) return "admin";
  if (mine?.role === "admin" || mine?.role === "editor" || mine?.role === "viewer") return mine.role;
  return serverRole;
}

/** Queued offline edits go out with the time they were saved and a replay flag. */
function wireOutbox(op: Op): Op {
  const replay = op.replay === true || op.via === "outbox_replay" || (typeof op.queuedAt === "string" && op.queuedAt.length > 0);
  if (!replay) {
    const next: Op = { ...op, via: "online", replay: false };
    delete next.queuedAt;
    return next;
  }
  return {
    ...op,
    replay: true,
    via: "outbox_replay",
    queuedAt: op.queuedAt || new Date().toISOString(),
  };
}

async function categoryDateRefusal(value: unknown): Promise<boolean> {
  if (typeof Response !== "undefined" && value instanceof Response) {
    if (value.status !== 400) return false;
    try {
      const body = (await value.json()) as { error?: unknown };
      return body?.error === "Category and date required";
    } catch {
      return false;
    }
  }
  if (value && typeof value === "object" && "error" in value) {
    return (value as { error?: unknown }).error === "Category and date required";
  }
  return value instanceof Error && value.message.includes("Category and date required");
}

function sameVersions(a: readonly { id: string; version?: number }[], b: readonly { id: string; version?: number }[]): boolean {
  if (a.length !== b.length) return false;
  const versions = new Map<string, number>();
  for (const field of a) versions.set(field.id, field.version ?? 0);
  for (const field of b) {
    if (!versions.has(field.id) || versions.get(field.id) !== (field.version ?? 0)) return false;
    versions.delete(field.id);
  }
  return versions.size === 0;
}

function opAckCount(op: Op): number {
  return op.type === "paint" ? (op.ackedChunks?.length ?? 0) : 0;
}

function sameOps(a: readonly Op[], b: readonly Op[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].id !== b[i].id || opAckCount(a[i]) !== opAckCount(b[i])) return false;
  }
  return true;
}

function sameIds(a: readonly { id: string }[], b: readonly { id: string }[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i].id !== b[i].id) return false;
  return true;
}

function sameIdSet(a: Set<string> | null, b: Set<string>): boolean {
  if (!a || a.size !== b.size) return false;
  for (const id of b) if (!a.has(id)) return false;
  return true;
}

export function useBook(seed: BookSeed) {
  const signedIn = useSignedIn();
  const { user, isPending } = useFieldUser();
  const [fields, setFields] = useState<FieldDoc[]>(() => bootFields(seed.fields));
  const [bases, setBases] = useState<FieldDoc[]>(() => bootFields(seed.fields));
  const [ops, setOps] = useState<Op[]>([]);
  const [rejected, setRejected] = useState<RejectedEdit[]>([]);
  const [paused, setPaused] = useState(false);
  const [settings, setSettings] = useState<BookSettings>(seed.settings);
  const [activeId, setActiveId] = useState(() => rememberedActiveId());
  const [role, setRole] = useState<BookRole | null>(null);
  const [farms, setFarms] = useState<{ id: string; name: string; role: string; paid: boolean }[]>([]);
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [roleReady, setRoleReady] = useState(false);
  const [members, setMembers] = useState<{ user_id: string; role: string; display_name: string; email: string }[]>([]);
  const [invites, setInvites] = useState<{ email: string; role: string; created_at?: string }[]>([]);
  const [requests, setRequests] = useState<{ user_id: string; display_name: string; email: string; created_at: string }[]>([]);
  const [requestStatus, setRequestStatus] = useState<"none" | "pending" | "approved" | "declined">("none");
  const [lastActive, setLastActive] = useState<Record<string, { at: string; summary: string }>>({});
  const [removed, setRemoved] = useState(false);
  const [removedFrom, setRemovedFrom] = useState<{ id: string; name: string } | null>(null);
const [farm, setFarm] = useState<{ id: string; name: string; paid: boolean; needsName: boolean } | null>(null);
  const [online, setOnline] = useState(true);
  const [reachable, setReachable] = useState(true);
  const [acked, setAcked] = useState(false);
  const [foreignNote, setForeignNote] = useState(0);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const hydratedRef = useRef(false);
  hydratedRef.current = hydrated;
  const applyQueue = useRef<{ op: Op; mark?: { push?: MarkUndoSnap; dropId?: string; dropRejectedId?: string } }[]>([]);
  const [markUndo, setMarkUndo] = useState<MarkUndoSnap[]>([]);
  const [bottles, setBottles] = useState<StockBottle[]>([]);
  const settingsDirty = useRef(false);
  const snapshot = useRef<LocalState | null>(null);
  const saveChain = useRef(Promise.resolve());
  const sealed = useRef(false);
  const bookAccount = useRef<string | null>(null);
  const bookFarm = useRef<string | null>(null);
  const accountEpoch = useRef(0);
  const kickSync = useRef<(() => void) | null>(null);
  const listed = useRef(false);
  const confirmedRole = useRef<BookRole | null>(null);
  const serverIdsRef = useRef<Set<string> | null>(null);
  const [serverFieldIds, setServerFieldIds] = useState<Set<string> | null>(null);
  const reachableRef = useRef(true);
  const onlineRef = useRef(true);
  const allowTrack = useRef(false);
  reachableRef.current = reachable;
  onlineRef.current = online;

  const editor = !!user && role !== "viewer";
  const admin = role === "admin";
  const sharing = role === "admin" || role === "editor";
  const editorRef = useRef(editor);
  editorRef.current = editor;
  const roleRef = useRef(role);
  roleRef.current = role;
  const userRef = useRef(user);
  userRef.current = user;
  const takePeople = (result: {
    farm?: { id: string; name: string; paid: boolean; needsName: boolean } | null;
    farms?: { id: string; name: string; role: string; paid: boolean }[];
    role: BookRole;
    ownerId?: string | null;
    members: { user_id: string; role: string; display_name: string; email: string }[];
    invites: { email: string; role: string; created_at?: string }[];
    removed?: boolean;
    removedFrom?: { id: string; name: string } | null;
    requestStatus?: "none" | "pending" | "approved" | "declined";
    requests?: { user_id: string; display_name: string; email: string; created_at: string }[];
    lastActive?: Record<string, { at: string; summary: string }>;
  }) => {
    const uid = userRef.current?.id ?? null;
    const next = result.removed ? "viewer" : roleFromServer(result.role, uid, result.ownerId ?? null);
    confirmedRole.current = next;
    setRole(next);
    setRoleReady(true);
    writeDeviceRole(next);
    setMembers(result.members);
    setInvites(result.invites);
    setOwnerId(result.ownerId ?? null);
    setRemoved(!!result.removed);
    setRemovedFrom(result.removedFrom ?? null);
setFarm(result.farm ?? null);
    setFarms(result.farms ?? []);
    setRequestStatus(result.requestStatus ?? "none");
    setRequests(result.requests ?? []);
    setLastActive(result.lastActive ?? {});
  };

  const publish = useCallback((next: Partial<LocalState> & Pick<LocalState, "fields" | "bases" | "ops">) => {
    if (sealed.current) return;
    const state: LocalState = {
      fields: next.fields,
      bases: next.bases,
      ops: next.ops,
      rejected: next.rejected ?? snapshot.current?.rejected ?? [],
      paused: next.paused ?? snapshot.current?.paused ?? false,
      settings: next.settings ?? snapshot.current?.settings ?? seed.settings,
      activeId: next.activeId ?? snapshot.current?.activeId ?? "",
      settingsDirty: settingsDirty.current,
      markUndo: next.markUndo ?? snapshot.current?.markUndo ?? [],
      bottles: next.bottles ?? snapshot.current?.bottles ?? [],
      phoneRev: (snapshot.current?.phoneRev ?? 0) + 1,
    };
    const commit = (saved: LocalState) => {
      snapshot.current = saved;
      const currentId = userRef.current?.id ?? readDeviceUser()?.id ?? null;
      const target = journalWriteTarget(bookAccount.current, currentId);
      const farmTarget = farmWriteTarget(bookFarm.current, localStorage.getItem("fv.liveFarm"));
      if (farmTarget === null) return;
      if (target === null) return;
      const epoch = accountEpoch.current;
      writePhoneJournal(saved, target);
      saveChain.current = saveChain.current.then(() => {
        if (accountEpoch.current !== epoch) return;
        return saveLocal(saved, target);
      });
      if (allowTrack.current) trackChange("book", "upsert", saved);
    };
    const sealedFields = sealFieldList(state.fields);
    if (sealedFields !== state.fields) {
      const sealed = { ...state, fields: sealedFields };
      setFields(sealedFields);
      commit(sealed);
      return;
    }
    commit(state);
  }, [seed.settings]);

  useEffect(() => {
    let dead = false;
    const epochAtStart = accountEpoch.current;
    const atStart = snapshot.current;
    // A later run of this effect must not reload over a book that already published.
    if (atStart) {
      setHydrated(true);
      return;
    }
    const stop = () => {
      if (dead || sealed.current || accountEpoch.current !== epochAtStart) return "dead" as const;
      if (loadWasOvertaken(atStart, snapshot.current)) return "moved" as const;
      return null;
    };
    const halt = () => {
      const why = stop();
      if (!why) return false;
      if (why === "moved") setHydrated(true);
      return true;
    };
    let bootUid = "";
    let bootFarm = "";
    try { bootUid = localStorage.getItem(LIVE_OWNER_KEY) || ""; bootFarm = localStorage.getItem("fv.liveFarm") || ""; } catch { /* private */ }
    if (bootUid && bootFarm) {
      adoptJournalFarm(bootUid, bootFarm);
      void adoptStateFarm(bootUid, bootFarm);
    }
    void loadLocalDetailed(bootAccountId() ?? undefined).then(async (loaded) => {
      if (halt()) return;
      await primeSendsBeforePaint();
      if (halt()) return;
      const journal = readPhoneJournal(bootAccountId() ?? undefined);
      const local = loaded.ok ? pickPhoneBook(loaded.state, journal) : (journal?.state ?? null);
      if (!local) {
        if (!shouldSeedEmptyBook(loaded.ok, null)) {
          if (!dead) setHydrated(true);
          return;
        }
        try { await getAll<FieldDoc>("fields"); } catch { /* open the cache so its stores exist before the gate check */ }
        if (halt()) return;
        const visible = typeof indexedDB === "undefined" ? false : await ensureFieldsVisible().catch(() => false);
        if (halt()) return;
        if (visible) {
          try {
            const cached = await getAll<FieldDoc>("fields");
            if (halt()) return;
            if (cached.length > 0) {
              const seeded = withoutSamples(normList(cached));
              publish({
                fields: seeded,
                bases: seeded,
                ops: [],
                rejected: [],
                paused: false,
                settings: seed.settings,
                activeId: pickActive(seeded, rememberedActiveId()),
                markUndo: [],
                bottles: [],
              });
              if (!dead) setHydrated(true);
              return;
            }
          } catch { /* the phone cache is empty or unavailable */ }
        }
        if (halt()) return;
        if (!dead) setHydrated(true);
        const seeded = withoutSamples(normList(seed.fields));
        publish({
          fields: seeded,
          bases: seeded,
          ops: [],
          rejected: [],
          paused: false,
          settings: seed.settings,
          activeId: pickActive(seeded, rememberedActiveId()),
          markUndo: [],
          bottles: [],
        });
        return;
      }
      settingsDirty.current = local.settingsDirty;
      const rawFields = local.fields.length ? normList(local.fields) : normList(seed.fields);
      const rawBases = local.bases.length ? normList(local.bases) : normList(seed.fields);
      const banned = qaIds([rawFields, rawBases]);
      const heldSamples = sampleIdSet([rawFields, rawBases]);
      let localFields = withoutSamples(withoutQa(rawFields, banned));
      let localBases = withoutSamples(withoutQa(rawBases, banned));
      if (localFields.length === 0 && heldSamples.size > 0) {
        localFields = withoutSamples(normList(seed.fields));
        localBases = withoutSamples(normList(seed.fields));
      }
      const localOps = dropSampleOps(banned.size ? local.ops.filter((op) => !banned.has(op.fieldId)) : local.ops, heldSamples);
      localFields = localFields.map((field) => {
        const base = localBases.find((item) => item.id === field.id) ?? field;
        const mine = localOps.filter((op) => op.fieldId === field.id);
        const queued = mine.length ? (replayForDisplay(base, mine).doc ?? field) : field;
        return foldScoutOps(queued, mine, field);
      });
      const localMarks = Array.isArray(local.markUndo) ? local.markUndo.filter((snap) => !banned.has(snap.fieldId) && !heldSamples.has(snap.fieldId)) : [];
      let idbVisible = false;
      try {
        await getAll<FieldDoc>("fields");
        idbVisible = await ensureFieldsVisible();
      } catch { idbVisible = false; }
      if (halt()) return;
      if (localFields.length === 0 && idbVisible) {
        try {
          const cached = withoutSamples(normList(await getAll<FieldDoc>("fields")));
          if (halt()) return;
          if (cached.length > 0) {
            localFields = cached;
            localBases = cached;
          }
        } catch { /* keep the book fields */ }
      }
      if (halt()) return;
      let swept = true;
      try { swept = window.localStorage.getItem("fv.preGateSwept") === "1"; } catch { swept = true; }
      const moved = movePreGateOps({ ops: localOps, rejected: local.rejected ?? [], paused: local.paused }, swept);
      try { if (!swept) window.localStorage.setItem("fv.preGateSwept", "1"); } catch { /* keep the queue if we cannot remember the sweep */ }
      const queued = moved.state.ops;
      const rejected = moved.state.rejected;
      const storedBottles = keepMce(local.bottles, normalizeBottles(local.bottles));
      const bottles = localFields.some((field) => !field.deletedAt && (field.property ?? "") === "Sample data")
        ? seedSampleBottles(storedBottles, new Date().toISOString())
        : storedBottles;
      const activeId = pickActive(localFields, rememberedActiveId() || local.activeId || "");
      if (halt()) return;
      const painted = sealFieldList(localFields);
      setFields(painted);
      setBases(localBases);
      setOps(queued);
      setMarkUndo(localMarks);
      setRejected(rejected);
      setPaused(moved.state.paused);
      setSettings(keepVigorPrompt(local.settingsDirty ? local.settings : seed.settings, local.settings));
      setActiveId(activeId);
      setBottles(bottles);
      const saved = { ...local, fields: painted, bases: localBases, ops: queued, rejected, paused: moved.state.paused, markUndo: localMarks, activeId, bottles };
      snapshot.current = saved;
      const idbRev = loaded.ok && loaded.state ? (loaded.state.phoneRev ?? 0) : -1;
      const journalWon = !!journal && journal.rev > idbRev;
      if (!dead && (bottles !== storedBottles || journalWon || painted !== localFields)) publish(saved);
      if (!dead) setHydrated(true);
    });
    return () => {
      dead = true;
    };
  }, [publish, seed.fields, seed.settings]);

  useLayoutEffect(() => {
    const navOn = typeof navigator === "undefined" || navigator.onLine !== false;
    if (!navOn) {
      setOnline(false);
      setReachable(false);
    }
    const queued = journalOps(readPhoneJournal(bootAccountId() ?? undefined));
    if (queued.length > 0) setOps((current) => (current.length > 0 ? current : queued));
  }, []);

  const seenAccount = useRef<string | null>(bootAccountId());
  useEffect(() => {
    if (isPending) return;
    adoptScopeG3(readPhoneAccount());
    const uid = localStorage.getItem(LIVE_OWNER_KEY) || "";
    if (uid) {
      void myRole({ data: { farmId: readActiveFarmId(uid) } }).then((role) => {
        if (role && role.farm && role.farm.id) {
          adoptScopeG4(uid, role.farm.id);
          adoptJournalFarm(uid, role.farm.id);
          void adoptStateFarm(uid, role.farm.id);
        }
      });
    }
    void adoptDevsyncLegacy();
    const next = user?.id ?? null;
    const prev = seenAccount.current;
    const isDev = !!user?.isDevFallback;
    const RELOAD_KEY = "fv.g3b.reload";
    const OUT = "__out__";
    const targetKey = next == null ? OUT : next;
    let pending: string | null = null;
    try { pending = sessionStorage.getItem(RELOAD_KEY); } catch { pending = null; }
    // Just reloaded for this exact target: clear and settle. Missing flag never matches.
    if (pending !== null && pending === targetKey) {
      try { sessionStorage.removeItem(RELOAD_KEY); } catch { /* private */ }
      bookAccount.current = next;
      bookFarm.current = localStorage.getItem("fv.liveFarm");
      seenAccount.current = next;
      return;
    }
    let liveOwnerNow = "";
    let storageOk = true;
    try { liveOwnerNow = localStorage.getItem(LIVE_OWNER_KEY) || ""; } catch { storageOk = false; }
    const mismatch = storageOk && liveOwnerNow !== (next ?? "");
    if (prev === next && !mismatch) {
      try { sessionStorage.removeItem(RELOAD_KEY); } catch { /* private */ }
      if (bookAccount.current == null) bookAccount.current = next;
      if (bookFarm.current == null) bookFarm.current = localStorage.getItem("fv.liveFarm");
      return;
    }
    // Auth-off / storage failed: do the storage switch but do NOT bump epoch or cancel hydration.
    // A no-op switch leaves the mount hydration effect free to load the book.
    if (isDev || !storageOk) {
      const prevFarm = localStorage.getItem("fv.liveFarm") || "";
      switchLiveAccount(next ?? "");
      try { localStorage.removeItem("fv.lastRole"); } catch { /* private */ }
      void clearFieldCache();
      if (prev && !next) {
        const current = snapshot.current;
        if (current) {
          writePhoneJournal(current, prev, prevFarm);
          void saveLocal(current, prev, prevFarm);
        }
      }
      bookAccount.current = next;
      bookFarm.current = localStorage.getItem("fv.liveFarm");
      seenAccount.current = next;
      return;
    }
    // Real switch with working storage: full reset + keyed reload at most once.
    sealed.current = true;
    accountEpoch.current += 1;
    const prevFarm = localStorage.getItem("fv.liveFarm") || "";
    switchLiveAccount(next ?? "");
    try { localStorage.removeItem("fv.lastRole"); } catch { /* private */ }
    void clearFieldCache();
    if (prev && !next) {
      const current = snapshot.current;
      if (current) {
        writePhoneJournal(current, prev, prevFarm);
        void saveLocal(current, prev, prevFarm);
      }
    }
    setFields([]);
    setBases([]);
    setOps([]);
    setRejected([]);
    setSettings({ ...DEFAULT_SETTINGS });
    setBottles([]);
    setActiveId("");
    setMarkUndo([]);
    snapshot.current = null;
    bookAccount.current = next;
    sealed.current = false;
    bookFarm.current = localStorage.getItem("fv.liveFarm");
    seenAccount.current = next;
    try {
      sessionStorage.setItem(RELOAD_KEY, targetKey);
      location.reload();
    } catch {
      // setItem failed: already reset in memory; do not reload.
    }
  }, [user?.id, isPending]);

  useEffect(() => {
    let dead = false;
    let timer = 0;
    const attempt = () => {
      if (dead) return;
      const navOn = typeof navigator === "undefined" || navigator.onLine !== false;
      if (!navOn) {
        setOnline(false);
        setReachable(false);
        timer = window.setTimeout(attempt, 2_000);
        return;
      }
      const ctrl = new AbortController();
      const abort = window.setTimeout(() => ctrl.abort(), 2_500);
      fetch("/api/health", { cache: "no-store", signal: ctrl.signal })
        .then(() => {
          if (dead) return;
          if (typeof navigator !== "undefined" && navigator.onLine === false) {
            setOnline(false);
            setReachable(false);
            timer = window.setTimeout(attempt, 2_000);
            return;
          }
          setOnline(true);
          setReachable(true);
          noteOnline();
        })
        .catch(() => {
          if (dead) return;
          setOnline(false);
          setReachable(false);
          if (typeof navigator !== "undefined" && navigator.onLine === false) {
            timer = window.setTimeout(attempt, 2_000);
          }
        })
        .finally(() => window.clearTimeout(abort));
    };
    attempt();
    return () => {
      dead = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!hydrated || allowTrack.current) return;
    let greenhouse: unknown = null;
    try {
      greenhouse = JSON.parse(localStorage.getItem("fv.greenhouse.v1") || "null");
    } catch {
      greenhouse = null;
    }
    const legacy = snapshot.current ?? { fields, bases, ops, settings, bottles, activeId };
    migrateLocalIfNeeded({ ...legacy, greenhouse });
    allowTrack.current = true;
    void flush();
  }, [hydrated, fields, bases, ops, settings, bottles, activeId]);

  useEffect(() => {
    const stored = readDeviceRole();
    if (stored) setRole((current) => current ?? stored);
  }, []);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  useEffect(() => {
    const storage = navigator.storage;
    if (storage?.persist) void storage.persist();
  }, []);

  useEffect(() => {
    if (!user) return;
    setNeedsSignIn(false);
    const storage = navigator.storage;
    if (storage?.persist) void storage.persist();
    void ensureDevice();
  }, [user?.id]);

  useEffect(() => {
    if (!user) {
      if (typeof navigator !== "undefined" && navigator.onLine === false && readDeviceRole()) return;
      confirmedRole.current = null;
      setRole(null);
      setOwnerId(null);
      setRoleReady(false);
      setMembers([]);
      setInvites([]);
      setRequests([]);
      setRequestStatus("none");
      setLastActive({});
      setRemoved(false);
    setFarm(null);
      return;
    }
    if (!isSignedIn()) {
      confirmedRole.current = null;
      setRoleReady(true);
      return;
    }
    let dead = false;
    const epochAtStart = accountEpoch.current;
    void skipIfUnsigned(() => myRole({ data: { farmId: readActiveFarmId(localStorage.getItem(LIVE_OWNER_KEY) || "") } }), null)
      .then((result) => {
        if (dead || accountEpoch.current !== epochAtStart || !result) {
          if (!dead && accountEpoch.current === epochAtStart) {
            setRoleReady(true);
            if (!result && isSignedIn()) kickTask("role");
          }
          return;
        }
        const uid = user?.id ?? null;
        takePeople({ ...result, ownerId: result.ownerId ?? null });
        if (uid) kickSync.current?.();
      })
      .catch((err) => {
        if (dead) return;
        if (isUnreachable(err)) setReachable(false);
        if (isSignedIn()) kickTask("role");
      });
    return () => {
      dead = true;
    };
  }, [user?.id, signedIn]);

  const applyLocal = useCallback(
    (op: Op, mark?: { push?: MarkUndoSnap; dropId?: string; dropRejectedId?: string }): { ok: true } | { ok: false; reason: string } => {
      if (userRef.current && roleRef.current === "viewer") return { ok: false, reason: VIEW_ONLY };
      const held = deferUntilHydrated(hydratedRef.current, applyQueue.current, { op, mark });
      if (!held.apply) {
        applyQueue.current = held.queued;
        return { ok: true };
      }
      const actor = userRef.current;
      const device = peekDevice();
      const offline = (typeof navigator !== "undefined" && navigator.onLine === false) || reachableRef.current === false;
      const queuedOffline = offline || op.replay === true || op.via === "outbox_replay";
      const queuedAt = queuedOffline ? (op.queuedAt || new Date().toISOString()) : undefined;
      let stamped: Op = {
        ...op,
        deviceId: op.deviceId || device?.id || "",
        deviceLabel: op.deviceLabel || device?.label || "",
        via: queuedOffline ? "outbox_replay" : "online",
        replay: queuedOffline,
        queuedAt,
      };
      if (!queuedOffline) delete stamped.queuedAt;
      if (stamped.type === "paint" || stamped.type === "labor.upsert" || stamped.type === "labor.add" || stamped.type === "labor.update" || stamped.type === "labor.bulkAdd") {
        const at = "at" in stamped && stamped.at ? stamped.at : new Date().toISOString();
        if (stamped.type === "paint") {
          const name = (actor?.displayName ?? "").trim();
          stamped = { ...stamped, at, savedBy: name || stamped.savedBy };
        } else if (stamped.type === "labor.bulkAdd") {
          stamped = {
            ...stamped,
            at,
            entries: stamped.entries.map((entry) => ({
              ...entry,
              userId: entry.userId || actor?.id || "",
              savedBy: (entry.savedBy ?? "").trim() || (actor?.displayName ?? "").trim(),
              updatedAt: entry.updatedAt || at,
              deviceId: stamped.deviceId || entry.deviceId || "",
              deviceLabel: stamped.deviceLabel || entry.deviceLabel || "",
            })),
          };
        } else {
          const name = (stamped.entry.savedBy ?? "").trim() || (actor?.displayName ?? "").trim();
          stamped = {
            ...stamped,
            at,
            entry: {
              ...stamped.entry,
              userId: stamped.entry.userId || actor?.id || "",
              savedBy: name,
              updatedAt: stamped.entry.updatedAt || at,
              deviceId: stamped.deviceId || stamped.entry.deviceId || "",
              deviceLabel: stamped.deviceLabel || stamped.entry.deviceLabel || "",
            },
          };
        }
      }
      op = stamped;
      if (op.type === "paint") op = compactPaintOp(op);
      const currentFields = snapshot.current?.fields ?? fields;
      const currentBases = snapshot.current?.bases ?? bases;
      const currentOps = snapshot.current?.ops ?? ops;
      if (isDuplicateOp(op, currentOps)) return { ok: true };
      if (op.type === "field.create" || op.type === "field.replace") {
        if (fieldNameTaken(currentFields, op.doc.name, op.fieldId)) return { ok: false, reason: "A field already uses that name." };
      }
      if (op.type === "field.meta" && op.patch.name != null) {
        if (fieldNameTaken(currentFields, op.patch.name, op.fieldId)) return { ok: false, reason: "A field already uses that name." };
      }
      const base = op.type === "field.create" ? null : (currentBases.find((field) => field.id === op.fieldId) ?? currentFields.find((field) => field.id === op.fieldId) ?? null);
      const mine = currentOps.filter((item) => item.fieldId === op.fieldId);
      const result = replay(base, [...mine, op]);
      if (!result.doc || result.failed) return { ok: false, reason: result.failed?.reason ?? "That edit did not apply." };
      if (op.type === "fert.delete") tombstoneSends([op.entryId]);
      else if (op.type === "spray.delete") tombstoneSends([op.sprayId]);
      const nextFields = currentFields.some((field) => field.id === result.doc!.id)
        ? currentFields.map((field) => (field.id === result.doc!.id ? result.doc! : field))
        : [...currentFields, result.doc];
      const nextOps = [...currentOps, op];
      const nextMarks = mark && (mark.push || mark.dropId)
        ? touchMarkUndo(snapshot.current?.markUndo ?? [], mark)
        : null;
      const nextRejected = mark?.dropRejectedId
        ? (snapshot.current?.rejected ?? []).filter((item) => item.id !== mark.dropRejectedId)
        : null;
      setFields(nextFields);
      setOps(nextOps);
      if (nextMarks) setMarkUndo(nextMarks);
      if (nextRejected) setRejected(nextRejected);
      const keptActive = activeAfterEdit(snapshot.current?.activeId ?? "", result.doc.id);
      publish({
        fields: nextFields,
        bases: currentBases,
        ops: nextOps,
        ...(keptActive ? { activeId: keptActive } : {}),
        paused: snapshot.current?.paused ?? false,
        rejected: nextRejected ?? snapshot.current?.rejected ?? [],
        settings: snapshot.current?.settings ?? settings,
        ...(nextMarks ? { markUndo: nextMarks } : {}),
      });
      queueMicrotask(() => kickSync.current?.());
      return { ok: true };
    },
    [bases, fields, ops, publish, settings],
  );

  useEffect(() => {
    if (!hydrated) return;
    const waiting = applyQueue.current.splice(0);
    for (const item of waiting) applyLocal(item.op, item.mark);
  }, [hydrated, applyLocal]);

  const undo = useCallback(() => {
    const current = snapshot.current;
    if (!current || current.ops.length === 0) return;
    const last = current.ops[current.ops.length - 1];
    // A mark is undone by writing the saved states back, never by dropping the queued paint.
    if (last?.type === "paint") return;
    if (last?.type === "fert.delete") reviveSends([last.entryId]);
    else if (last?.type === "spray.delete") reviveSends([last.sprayId]);
    const stockId = last?.type === "fert.delete" ? last.entryId : last?.type === "spray.delete" ? last.sprayId : "";
    const nextOps = current.ops.slice(0, -1);
    const ids = new Set(nextOps.map((op) => op.fieldId));
    let nextFields = current.fields.filter((field) => current.bases.some((base) => base.id === field.id) || ids.has(field.id) || nextOps.some((op) => op.fieldId === field.id));
    const created = new Set(nextOps.filter((op) => op.type === "field.create").map((op) => op.fieldId));
    nextFields = nextFields.filter((field) => current.bases.some((base) => base.id === field.id) || created.has(field.id));
    for (const fieldId of new Set(nextOps.map((op) => op.fieldId))) {
      const base = current.bases.find((field) => field.id === fieldId) ?? null;
      const replayed = replay(base, nextOps.filter((op) => op.fieldId === fieldId));
      if (!replayed.doc) continue;
      nextFields = nextFields.some((field) => field.id === fieldId)
        ? nextFields.map((field) => (field.id === fieldId ? replayed.doc! : field))
        : [...nextFields, replayed.doc];
    }
    const untouched = current.bases.filter((base) => !nextOps.some((op) => op.fieldId === base.id));
    for (const base of untouched) {
      nextFields = nextFields.map((field) => (field.id === base.id ? structuredClone(base) : field));
    }
    setFields(nextFields);
    setOps(nextOps);
    publish({ ...current, fields: nextFields, ops: nextOps });
    if (stockId) restoreRememberedStock(stockId);
  }, [publish]);

  useEffect(() => {
    if (!hydrated) return;
    const role = confirmedRole.current;
    const marked = readMigratedYieldIds();
    const docs = (snapshot.current?.fields ?? fields).filter((doc) => shouldMigrateYield({
      hydrated: true,
      role,
      yieldMigrated: doc.yieldMigrated,
      alreadyMarked: marked.has(doc.id),
      deleted: !!doc.deletedAt,
      sample: isSampleField(doc),
    }));
    if (docs.length === 0) return;
    let legacy: Record<string, number> = {};
    try {
      legacy = JSON.parse(localStorage.getItem("fieldview.plan.last-yield.v1") || "{}") as Record<string, number>;
    } catch {
      legacy = {};
    }
    const now = new Date().toISOString();
    const extra: RejectedEdit[] = [];
    for (const doc of docs) {
      const next = migrateYieldDoc(doc, legacy, [], now);
      let blocked = false;
      for (const varietal of next.varietals) {
        const prev = doc.varietals.find((item) => item.id === varietal.id);
        if (JSON.stringify(prev?.lastYield ?? null) === JSON.stringify(varietal.lastYield ?? null)) continue;
        const op: Op = { id: crypto.randomUUID(), fieldId: doc.id, type: "varietal.patch", varietal, baseVersion: doc.version };
        const saved = applyLocal(op);
        if (!saved.ok) {
          if (saved.reason === VIEW_ONLY) { blocked = true; break; }
          extra.push({ id: op.id, summary: summarizeOp(op), reason: saved.reason, at: now, op });
        }
      }
      if (blocked) continue;
      const patch: { yieldMigrated: true; lastYield?: FieldDoc["lastYield"] | null } = { yieldMigrated: true };
      if (JSON.stringify(doc.lastYield ?? null) !== JSON.stringify(next.lastYield ?? null)) patch.lastYield = next.lastYield ?? null;
      const op: Op = { id: crypto.randomUUID(), fieldId: doc.id, type: "field.meta", patch, baseVersion: doc.version };
      const saved = applyLocal(op);
      if (!saved.ok) {
        if (saved.reason === VIEW_ONLY) continue;
        extra.push({ id: op.id, summary: summarizeOp(op), reason: saved.reason, at: now, op });
      }
      markYieldFieldMigrated(doc.id);
    }
    if (extra.length > 0) {
      const current = snapshot.current;
      const nextRejected = [...extra, ...(current?.rejected ?? [])].slice(0, 100);
      setRejected(nextRejected);
      if (current) publish({ ...current, rejected: nextRejected });
    }
    dropYieldLookConflicts();
  }, [hydrated, roleReady, fields, applyLocal, publish]);

  useEffect(() => {
    if (!hydrated) return;
    let dead = false;
    const epochAtStart = accountEpoch.current;
    let attempt = 0;
    let isolate: string[] = [];
    const pull = async () => {
      const remote = await listBook({ data: { farmId: readActiveFarmId(localStorage.getItem(LIVE_OWNER_KEY) || "") } });
      if (dead || sealed.current || accountEpoch.current !== epochAtStart) return { ok: true };
      if (remote.access === "none") {
        return { ok: true };
      }
      const ids = new Set(remote.fields.map((field) => field.id));
      if (!sameIdSet(serverIdsRef.current, ids)) setServerFieldIds(ids);
      serverIdsRef.current = ids;
      const current = snapshot.current;
      if (!current) return;
      const banned = qaIds([current.fields, current.bases, remote.fields]);
      const heldSamples = sampleIdSet([current.fields, current.bases, remote.fields]);
      let ops = dropSampleOps(current.ops, heldSamples);
      if (banned.size) ops = ops.filter((op) => !banned.has(op.fieldId));
      const pending = new Set(ops.map((op) => op.fieldId));
      let nextFields = withoutSamples(withoutQa(remote.fields.map((field) => {
        const normalized = normalizeDoc(field);
        const local = current.fields.find((item) => item.id === field.id);
        if (!local) return normalized;
        const merged = mergeFieldLogs(local, normalized, pending.has(field.id) ? "local" : "remote");
        return pending.has(field.id) ? merged : keepPhoneField(local, merged);
      }), banned));
      for (const local of current.fields) {
        if (pending.has(local.id) && !banned.has(local.id) && !nextFields.some((field) => field.id === local.id)) nextFields.push(local);
      }
      nextFields = unionLocalFields(current.fields, keepPhoneOnlyFields(current.fields, nextFields));
      let nextBases = withoutSamples(withoutQa(remote.fields.map((field) => {
        const normalized = normalizeDoc(field);
        if (!pending.has(field.id)) return normalized;
        const base = current.bases.find((item) => item.id === field.id);
        if (!base) return normalized;
        return mergeFieldLogs(base, normalized, "local");
      }), banned));
      nextBases = unionLocalFields(current.bases, keepPhoneOnlyFields(current.bases, nextBases));
      for (const field of remote.fields) {
        if (banned.has(field.id)) continue;
        const local = current.fields.find((item) => item.id === field.id);
        ops = enqueueMissingSends(ops, current.rejected, local, normalizeDoc(field));
      }
      const nextSettings = keepVigorPrompt(current.settingsDirty ? current.settings : remote.settings, current.settings);
      const fieldsSame = sameVersions(current.fields, nextFields);
      const basesSame = sameVersions(current.bases, nextBases);
      const opsSame = sameOps(current.ops, ops);
      const settingsSame = current.settingsDirty || JSON.stringify(current.settings) === JSON.stringify(nextSettings);
      if (!opsSame) setOps(ops);
      if (!fieldsSame) setFields(nextFields);
      if (!basesSame) setBases(nextBases);
      if (!settingsSame) setSettings(nextSettings);
      if (!fieldsSame || !basesSame || !opsSame || !settingsSame) {
        publish({
          ...current,
          fields: nextFields,
          bases: nextBases,
          ops,
          settings: nextSettings,
          activeId: pickActive(nextFields, current.activeId),
        });
      }
      setActiveId((id) => {
        const nextId = pickActive(nextFields, id);
        return nextId === id ? id : nextId;
      });
    };
    const tickBody = async (): Promise<TaskResult | void> => {
      if (dead || sealed.current || accountEpoch.current !== epochAtStart) return { ok: true };
      const opened = snapshot.current;
      if (!opened) return { ok: true };
      let current: LocalState = opened;
      const lineOn = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);
      const markReachable = (value: boolean) => {
        if (reachableRef.current === value) return;
        reachableRef.current = value;
        setReachable(value);
      };
      const arm = (failed: boolean, extra?: { errorKind?: string; status?: number | string }): TaskResult => {
        const live = snapshot.current?.ops ?? current.ops;
        const pendingCount = live.filter((op) => op.held !== true).length;
        const next = afterSync({ onLine: lineOn(), pending: pendingCount, failed, failures: attempt });
        attempt = next.failures;
        if (!failed) clearFailure("field");
        return failed
          ? { ok: false, pending: pendingCount > 0, errorKind: extra?.errorKind ?? "sync", status: extra?.status ?? 1 }
          : { ok: true, pending: pendingCount > 0 };
      };
      if (!lineOn() && !inSyncProbe()) {
        if (onlineRef.current) setOnline(false);
        return { ok: true, offline: true };
      }
      if (!shouldAttemptSync(typeof navigator === "undefined" ? undefined : navigator.onLine)) {
        if (onlineRef.current) setOnline(false);
        return { ok: true };
      }
      if (!onlineRef.current) setOnline(true);
      let sentBatch: Op[] = [];
      const parkCategoryDate = (sent: Op[]) => {
        const latest = snapshot.current ?? current;
        const at = new Date().toISOString();
        const culprits = categoryCulprits(sent);
        if (culprits.length > 0) {
          const nextOps = holdOps(latest.ops, culprits.map((op) => op.id), "Category and date required", at);
          setOps(nextOps);
          publish({ ...latest, ops: nextOps });
          return true;
        }
        if (sent.length > 1) {
          isolate = sent.filter((op) => op.held !== true).map((op) => op.id);
          return true;
        }
        if (sent.length === 1) {
          const nextOps = holdOps(latest.ops, [sent[0]!.id], "Category and date required", at);
          setOps(nextOps);
          publish({ ...latest, ops: nextOps });
          return true;
        }
        return false;
      };
      const strikeOne = (reason: string) => {
        if (sentBatch.length !== 1) return false;
        const latest = snapshot.current ?? current;
        const id = sentBatch[0]!.id;
        const at = new Date().toISOString();
        const nextOps = applyStrike(latest.ops, id, reason, at);
        setOps(nextOps);
        publish({ ...latest, ops: nextOps });
        const heldNow = nextOps.find((op) => op.id === id)?.held === true;
        return heldNow;
      };
      try {
        if (!isSignedIn()) {
          // /api/sync does not write a field table. Treating its 200 as a save
          // deleted the phone's edits, and the next pull had nothing left to keep.
          const next = arm(current.ops.length > 0);
          if (next.ok === false) return next;
          return;
        }
        let roleNow = confirmedRole.current;
        if (roleNow !== "editor" && roleNow !== "admin") {
          if (roleNow === "viewer") {
            await pull();
            if (dead || sealed.current || accountEpoch.current !== epochAtStart) return { ok: true };
            markReachable(true);
            setAcked(true);
            return { ok: true };
          }
          kickTask("role");
          return { ok: true };
        }
        if (!listed.current) {
          await pull();
          if (dead || sealed.current || accountEpoch.current !== epochAtStart) return { ok: true };
          listed.current = true;
          setAcked(true);
          current = snapshot.current ?? current;
          const extra = phoneOnlyUploadOps(current.fields, serverIdsRef.current ?? new Set(), current.ops, current.rejected);
          if (extra.length > 0) {
            const nextOps = [...current.ops, ...extra];
            setOps(nextOps);
            publish({ ...current, ops: nextOps });
            current = snapshot.current ?? { ...current, ops: nextOps };
          }
        }
        if (current.ops.length > 0) {
          const swept = sweepFinishedChunks(current.ops);
          if (swept !== current.ops) {
            setOps(swept);
            publish({ ...current, ops: swept });
            current = snapshot.current ?? { ...current, ops: swept };
          }
        }
        if (current.ops.length > 0) {
          const covered = new Set(current.ops.filter((op) => op.type === "field.create" || op.type === "field.replace").map((op) => op.fieldId));
          const upload: Op[] = [];
          for (const op of current.ops) {
            if (covered.has(op.fieldId)) continue;
            if (current.ops.some((item) => item.id === `upload-${op.fieldId}`)) continue;
            if (current.rejected.some((item) => item.id === `upload-${op.fieldId}`)) continue;
            const base = current.bases.find((field) => field.id === op.fieldId);
            if (!base || base.version !== 0) continue;
            const live = current.fields.find((field) => field.id === op.fieldId);
            const doc = live && live.version === 0 ? live : base;
            upload.push({ id: `upload-${op.fieldId}`, fieldId: op.fieldId, type: "field.replace", baseVersion: 0, doc });
            covered.add(op.fieldId);
          }
          const queuedAll = [...upload, ...current.ops];
          let queued = queuedAll;
          if (isolate.length > 0) {
            const id = isolate[0]!;
            isolate = isolate.slice(1);
            const one = current.ops.find((op) => op.id === id && op.held !== true);
            queued = one ? [one] : [];
          } else {
            const open = queuedAll.filter((op) => op.held !== true);
            if (open.length > 0) queued = open;
            else {
              const due = current.ops.find((op) => heldReady(op));
              queued = due ? [due] : [];
            }
          }
          const batch: Op[] = [];
          let cells = 0;
          for (const op of queued) {
            if (op.type === "paint" && paintNeedsChunk(op)) {
              if (batch.length > 0) break;
              const chunk = nextPaintChunk(op);
              if (!chunk) continue;
              batch.push(chunk);
              cells += chunk.cells.length;
              break;
            }
            const n = op.type === "paint" ? op.cells.length : op.type === "labor.bulkAdd" ? Math.min(50, op.entries.length) : op.type === "field.replace" || op.type === "field.create" ? 200 : 1;
            if (batch.length > 0 && (batch.length >= BATCH_MAX || cells + n > 1200)) break;
            batch.push(op);
            cells += n;
            if (cells >= 1200) break;
          }
          // A paint chunk's cells are the touch list. Repeating 1,200 keys made the request the oversized one.
          const chunkOnly = batch.length === 1 && batch[0]?.type === "paint" && batch[0].id.includes("/");
          const queueTouched = chunkOnly
            ? []
            : batch.flatMap((op) => {
              const doc = current.bases.find((field) => field.id === op.fieldId) ?? current.fields.find((field) => field.id === op.fieldId) ?? null;
              return queueTouchKeys(op.fieldId, touchedCells(doc, op));
            });
          if (batch.length === 0) {
            return arm(false);
          }
          if (batch.length === 1 && batch[0]?.held) {
            const at = new Date().toISOString();
            const id = batch[0].id;
            const latest = snapshot.current ?? current;
            const nextOps = latest.ops.map((op) => (op.id === id ? { ...op, heldTriedAt: at } : op));
            setOps(nextOps);
            publish({ ...latest, ops: nextOps });
            current = snapshot.current ?? { ...latest, ops: nextOps };
          }
          sentBatch = batch;
          const raw: unknown = await syncBatch({
            data: {
              ops: batch.map(wireOutbox),
              queueTouched,
              queueStructural: current.ops.some((op) => isStructural(op)),
              farmId: readActiveFarmId(localStorage.getItem(LIVE_OWNER_KEY) || ""),
            },
          });
          if (dead || sealed.current || accountEpoch.current !== epochAtStart) return { ok: true };
          if (!raw) {
            return arm(true, { errorKind: "sync", status: 0 });
          }
          if (await categoryDateRefusal(raw)) {
            parkCategoryDate(sentBatch);
            markReachable(true);
            return arm(false);
          }
          if (typeof Response !== "undefined" && raw instanceof Response) throw new Error("Save failed");
          const result = raw as {
            ok: boolean;
            paused?: boolean;
            stale?: boolean;
            applied: string[];
            rejected: { id: string; reason: string }[];
            fields: FieldDoc[];
          };
          markReachable(true);
          if (!result.ok) {
            if (categoryCulprits(sentBatch).length > 0) {
              parkCategoryDate(sentBatch);
              return arm(false);
            }
            const reasonField = (result as { reason?: unknown }).reason;
            const reason = typeof reasonField === "string" ? reasonField : "Save failed";
            if (reason !== "View only" && strikeOne(reason)) return arm(false);
            return arm(true, { errorKind: "sync", status: "not-ok" });
          }
          setAcked(true);
          const savedIds = Array.isArray(result.applied) ? result.applied.filter((id): id is string => typeof id === "string") : [];
          const rejectedAll = Array.isArray(result.rejected) ? result.rejected : [];
          const uploadRejects = rejectedAll.filter((item) => item.id.startsWith("upload-"));
          const rejectedNow = rejectedAll.filter((item) => !item.id.startsWith("upload-"));
          const heldOps = (snapshot.current ?? current).ops;
          const kept = queueAfterSync(isSignedIn(), heldOps, savedIds);
          if (savedIds.length === 0 && rejectedNow.length === 0 && uploadRejects.length === 0 && kept.length === heldOps.length) {
            return arm(kept.length > 0);
          }
          if (result.paused) {
            const held = snapshot.current ?? current;
            if (!held.paused) {
              setPaused(true);
              publish({ ...held, paused: true });
            }
            return arm(true, { errorKind: "paused", status: "paused" });
          }
          const applied = new Set(result.applied);
          const clearedScouts = new Set<string>();
          for (const op of sentBatch) {
            if (!applied.has(op.id) || op.type !== "scout.upsert") continue;
            if (op.log.resolvedAt == null || op.log.resolvedAt === "") clearedScouts.add(op.log.id);
          }
          const rejectedIds = new Set(rejectedNow.map((item) => item.id));
          const dropped = new Set([...applied, ...rejectedIds]);
          const latest = snapshot.current ?? current;
          const sentById = new Map(sentBatch.map((op) => [op.id, op]));
          const haveUpload = new Set(latest.ops.map((op) => op.id));
          const missingUploads = uploadRejects.flatMap((item) => {
            if (haveUpload.has(item.id)) return [];
            const sent = sentById.get(item.id);
            return sent ? [sent] : [];
          });
          const heldUploads = holdNamed(
            missingUploads.length ? [...latest.ops, ...missingUploads] : latest.ops,
            uploadRejects,
            new Date().toISOString(),
          );
          let nextOps = foldChunkAcks(heldUploads.filter((op) => !dropped.has(op.id)), result.applied, rejectedNow.map((item) => item.id));
          const nextRejected = [
            ...rejectedNow.map((item) => {
              const op = latest.ops.find((row) => row.id === item.id) ?? current.ops.find((row) => row.id === item.id) ?? sentById.get(item.id);
              return {
                id: item.id,
                summary: summarizeOp(op ?? latest.ops[0] ?? current.ops[0]),
                reason: item.reason,
                at: new Date().toISOString(),
                op,
              };
            }),
            ...latest.rejected,
          ].slice(0, 100);
          const pending = new Set(nextOps.map((op) => op.fieldId));
          let nextFields = withoutSamples(result.fields.map((field) => normalizeDoc(field)));
          let nextBases = withoutSamples(result.fields.map((field) => normalizeDoc(field)));
          if (clearedScouts.size) {
            nextFields = nextFields.map((field) => keepClearedScouts(field, latest.fields.find((item) => item.id === field.id), clearedScouts));
            nextBases = nextBases.map((field) => keepClearedScouts(field, latest.fields.find((item) => item.id === field.id), clearedScouts));
          }
          for (const fieldId of pending) {
            const base = nextBases.find((field) => field.id === fieldId) ?? null;
            const mine = nextOps
              .filter((op) => op.fieldId === fieldId)
              .map((op) => ({ ...op, baseVersion: base?.version ?? op.baseVersion }));
            nextOps = nextOps.map((op) => mine.find((item) => item.id === op.id) ?? op);
            const replayed = replayForDisplay(base, mine);
            if (replayed.failed.length > 0) {
              const failed = replayed.failed[0]!;
              const failedOp = failed.op;
              const keepHeld = failedOp.held === true || categoryCulprits([failedOp]).length > 0;
              if (keepHeld) {
                nextOps = holdOps(nextOps, [failedOp.id], failedOp.heldReason || failed.reason, new Date().toISOString());
              } else {
                nextOps = nextOps.filter((op) => op.id !== failedOp.id);
                nextRejected.unshift({
                  id: failedOp.id,
                  summary: summarizeOp(failedOp),
                  reason: failed.reason,
                  at: new Date().toISOString(),
                  op: failedOp,
                });
              }
            }
            if (replayed.doc) {
              nextFields = nextFields.some((field) => field.id === fieldId)
                ? nextFields.map((field) => (field.id === fieldId ? replayed.doc! : field))
                : [...nextFields, replayed.doc];
            }
          }
          // QF-21: ledger overlay on the docs the sync round just rebuilt, same path hydrate already uses.
          nextFields = sealFieldList(nextFields);
          for (const local of latest.fields) {
            if (pending.has(local.id) && local.version === 0 && !nextFields.some((field) => field.id === local.id)) {
              const replayed = replay(null, nextOps.filter((op) => op.fieldId === local.id));
              if (replayed.doc) nextFields.push(replayed.doc);
            }
          }
          nextOps = dropSampleOps(nextOps, sampleIdSet([nextFields, nextBases, latest.fields]));
          nextFields = nextFields.map((field) => {
            const local = latest.fields.find((item) => item.id === field.id);
            if (!local) return field;
            const merged = mergeFieldLogs(local, field, "remote");
            return pending.has(field.id) ? merged : keepPhoneField(local, merged);
          });
          for (const local of latest.fields) {
            const remoteDoc = result.fields.find((field) => field.id === local.id);
            if (!remoteDoc) continue;
            nextOps = enqueueMissingSends(nextOps, nextRejected, local, normalizeDoc(remoteDoc));
          }
          nextOps = strikeReAdded(nextOps, sentBatch, result.applied ?? [], new Date().toISOString());
          nextFields = unionLocalFields(latest.fields, keepPhoneOnlyFields(latest.fields, nextFields));
          nextBases = unionLocalFields(latest.bases, keepPhoneOnlyFields(latest.bases, nextBases));
          nextFields = withoutSamples(nextFields);
          nextBases = withoutSamples(nextBases);
          const fieldsSame = sameVersions(latest.fields, nextFields);
          const basesSame = sameVersions(latest.bases, nextBases);
          const opsSame = sameOps(latest.ops, nextOps);
          const rejectedSame = sameIds(latest.rejected, nextRejected);
          if (!fieldsSame) setFields(nextFields);
          if (!basesSame) setBases(nextBases);
          if (!opsSame) setOps(nextOps);
          if (!rejectedSame) setRejected(nextRejected);
          if (latest.paused) setPaused(false);
          if (!fieldsSame || !basesSame || !opsSame || !rejectedSame || latest.paused) {
            publish({
              ...latest,
              fields: nextFields,
              bases: nextBases,
              ops: nextOps,
              rejected: nextRejected,
              paused: false,
            });
          }
          if (result.stale) {
            setForeignNote((n) => n + 1);
            for (const item of rejectedNow) {
              if (!item.reason.includes("newer")) continue;
              const op = latest.ops.find((row) => row.id === item.id) ?? sentById.get(item.id) ?? current.ops.find((row) => row.id === item.id);
              const remote = op ? result.fields.find((field) => field.id === op.fieldId) : undefined;
              if (!op || !remote) continue;
              const at = "at" in op && typeof op.at === "string" ? op.at : new Date().toISOString();
              saveConflict({
                recordId: op.fieldId,
                collection: "fields",
                local: { value: op, updatedAt: at, author: "This device" },
                remote: { value: remote, updatedAt: remote.updatedAt || new Date().toISOString(), author: remote.updatedBy || "Other device" },
              });
            }
          }
          if (!sameVersions(latest.fields, result.fields)) {
            void putAll("fields", result.fields.filter((field) => field && typeof field.id === "string")).catch(() => undefined);
          }
          const syncedIds = new Set(result.fields.map((field) => field.id));
          if (!sameIdSet(serverIdsRef.current, syncedIds)) setServerFieldIds(syncedIds);
          serverIdsRef.current = syncedIds;
        } else if (isSignedIn()) {
          await pull();
          if (dead || sealed.current || accountEpoch.current !== epochAtStart) return { ok: true };
          markReachable(true);
          setAcked(true);
          return arm(false);
        }
      } catch (err) {
        if (dead || sealed.current || accountEpoch.current !== epochAtStart) return { ok: true };
        if (!isUnreachable(err) && categoryCulprits(sentBatch).length > 0) {
          parkCategoryDate(sentBatch);
          markReachable(true);
          return arm(false);
        }
        if (await categoryDateRefusal(err)) {
          parkCategoryDate(sentBatch);
          markReachable(true);
          return arm(false);
        }
        const text = err instanceof Error ? err.message : String(err);
        const auth = text.includes("Sign in to save") || text.includes("Unauthorized") || text.includes("401");
        if (auth) return { ok: true };
        const network = auth || isUnreachable(err);
        if (!network && strikeOne(text.slice(0, 160) || "Save failed")) {
          markReachable(true);
          return arm(false);
        }
        const kind = auth ? "auth" : "network";
        const status = auth ? 401 : 0;
        if (!seenFailure("field", kind, status)) {
          if (auth) setNeedsSignIn(true);
          markReachable(false);
        }
        const failed = arm(true, { errorKind: kind, status });
        // Flat 25s, not the 60s cap. The cap's early steps spend the 8-try budget, and its tail misses a 30s recovery.
        if (network && !auth) return { ...failed, retryIn: 25_000 };
        return failed;
      }
      return arm(false);
    };
    const stopRole = registerTask({
      name: "role",
      interval: 60_000,
      cap: 60_000,
      run: async () => {
        if (dead || sealed.current || accountEpoch.current !== epochAtStart) return { ok: true };
        if (!isSignedIn()) return { ok: true };
        if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: true, offline: true };
        try {
          const result = await myRole({ data: { farmId: readActiveFarmId(localStorage.getItem(LIVE_OWNER_KEY) || "") } });
          if (dead || sealed.current || accountEpoch.current !== epochAtStart) return { ok: true };
          if (!result?.role) return { ok: false, errorKind: "role", status: 0 };
          const uid = userRef.current?.id ?? null;
          takePeople({ ...result, ownerId: result.ownerId ?? null });
          if (!uid) return { ok: true };
          clearFailure("role");
          kickTask("field");
          return { ok: true };
        } catch (err) {
          const status = typeof Response !== "undefined" && err instanceof Response ? err.status : 0;
          const unreachable = isUnreachable(err);
          if (!seenFailure("role", "role", status) && unreachable) setReachable(false);
          if (unreachable) return { ok: false, errorKind: "role", status, retryIn: 90_000 };
          return { ok: false, errorKind: "role", status };
        }
      },
    });
    const stop = registerTask({
      name: "field",
      interval: 60_000,
      pendingInterval: 1_000,
      cap: 60_000,
      run: () => tickBody(),
    });
    const kick = () => {
      if (document.visibilityState === "hidden") return;
      if (taskFailures("field") === 0) attempt = 0;
      if (attempt > 0) return;
      kickTask("field");
    };
    const onOnline = () => {
      attempt = 0;
      clearFailure("field");
      const latest = snapshot.current;
      if (latest?.ops.some((op) => op.held && op.heldTriedAt)) {
        const nextOps = latest.ops.map((op) => (op.held ? { ...op, heldTriedAt: "" } : op));
        setOps(nextOps);
        publish({ ...latest, ops: nextOps });
      }
      setOnline(true);
      setReachable(true);
      listed.current = false;
      noteOnline();
      kickTask("field");
    };
    const onOffline = () => {
      if (onlineRef.current) setOnline(false);
    };
    const onVisibleWithEdits = () => {
      if (typeof document === "undefined" || document.visibilityState === "hidden") return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (!reconnectOnVisible(snapshot.current?.ops ?? [])) return;
      onOnline();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibleWithEdits);
    kickSync.current = kick;
    if (!signedIn) listed.current = false;
    return () => {
      dead = true;
      kickSync.current = null;
      stop();
      stopRole();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibleWithEdits);
    };
  }, [hydrated, publish, signedIn]);

  const updateSettings = useCallback(
    async (nextInput: BookSettings) => {
      const next = keepVigorPrompt(nextInput, nextInput);
      settingsDirty.current = true;
      setSettings(next);
      const current = snapshot.current;
      if (current) publish({ ...current, settings: next });
      if (!editorRef.current) return { ok: false as const, reason: VIEW_ONLY };
      if (roleRef.current !== "editor" && roleRef.current !== "admin") return { ok: true as const, settings: next };
      if (!isSignedIn()) return { ok: true as const, settings: next };
      const saved = await skipIfUnsigned(() => saveSettings({ data: { ...next, farmId: readActiveFarmId(localStorage.getItem(LIVE_OWNER_KEY) || "") } }), null);
      if (saved && saved.ok) {
        const kept = keepVigorPrompt(saved.settings, next);
        settingsDirty.current = false;
        setSettings(kept);
        const latest = snapshot.current;
        if (latest) publish({ ...latest, settings: kept });
        return { ...saved, settings: kept };
      }
      return saved;
    },
    [publish],
  );

  const switchFarm = useCallback((farmId: string) => {
    const uid = localStorage.getItem(LIVE_OWNER_KEY) || "";
    if (!uid || !farmId) return;
    sealed.current = true;
    accountEpoch.current += 1;
    switchLiveFarm(uid, farmId);
    try { localStorage.removeItem("fv.lastRole"); } catch { /* private */ }
    void clearFieldCache();
    setFields([]);
    setBases([]);
    setOps([]);
    setRejected([]);
    setSettings({ ...DEFAULT_SETTINGS });
    setBottles([]);
    setActiveId("");
    setMarkUndo([]);
    snapshot.current = null;
    bookFarm.current = farmId;
    sealed.current = false;
    try {
      location.reload();
    } catch {
      // reload failed: already reset in memory.
    }
  }, []);
  const newFarm = useCallback(async () => {
    const created = await createFarm();
    if (created && created.farmId) switchFarm(created.farmId);
  }, [switchFarm]);
  const discardPending = useCallback(async () => {
    const remote = await listBook({ data: { farmId: readActiveFarmId(localStorage.getItem(LIVE_OWNER_KEY) || "") } });
    settingsDirty.current = false;
    const remoteFields = withoutSamples(normList(remote.fields));
    settingsDirty.current = false;
    setFields(remoteFields);
    setBases(remoteFields);
    setOps([]);
    setPaused(false);
    const kept = keepVigorPrompt(remote.settings, snapshot.current?.settings);
    setSettings(kept);
    setActiveId(pickActive(remoteFields, snapshot.current?.activeId ?? ""));
    publish({
      fields: remoteFields,
      bases: remoteFields,
      ops: [],
      rejected: snapshot.current?.rejected ?? [],
      paused: false,
      settings: kept,
      activeId: pickActive(remoteFields, snapshot.current?.activeId ?? ""),
    });
  }, [publish]);

  const retrySync = useCallback(() => {
    setPaused(false);
    setNeedsSignIn(false);
    const current = snapshot.current;
    if (!current) return;
    const back = current.rejected.flatMap((item) => (item.op ? [item.op] : []));
    const ids = new Set(current.ops.map((op) => op.id));
    const nextOps = [
      ...current.ops.map((op) => (op.held ? { ...op, heldTriedAt: "" } : op)),
      ...back.filter((op) => !ids.has(op.id)),
    ];
    const nextRejected = current.rejected.filter((item) => !item.op);
    setOps(nextOps);
    setRejected(nextRejected);
    publish({ ...current, ops: nextOps, rejected: nextRejected, paused: false });
    queueMicrotask(() => kickSync.current?.());
  }, [publish]);

  const dismissRejected = useCallback(
    (id: string) => {
      const next = (snapshot.current?.rejected ?? []).filter((item) => item.id !== id);
      setRejected(next);
      const current = snapshot.current;
      if (current) publish({ ...current, rejected: next });
    },
    [publish],
  );

  const pushMarkUndo = useCallback((snap: MarkUndoSnap) => {
    const current = snapshot.current;
    if (!current) return;
    const next = touchMarkUndo(current.markUndo ?? [], { push: snap });
    setMarkUndo(next);
    publish({ ...current, markUndo: next });
  }, [publish]);

  const dropMarkUndo = useCallback((fieldId: string) => {
    const current = snapshot.current;
    if (!current) return;
    const next = (current.markUndo ?? []).filter((snap) => snap.fieldId !== fieldId);
    setMarkUndo(next);
    publish({ ...current, markUndo: next });
  }, [publish]);

  const undoMark = useCallback((fieldId: string, season?: number) => {
    const current = snapshot.current;
    const stack = current?.markUndo ?? [];
    const snap = newestFieldMark(stack, fieldId);
    const left = () => stack.filter((item) => item.fieldId === fieldId).length;
    if (!current || !snap) return 0;
    const doc = current.fields.find((field) => field.id === snap.fieldId);
    if (!doc) return left();
    const cells = markUndoStates(snap).map((cell) => ({
      r: cell.r,
      v: cell.v,
      state: cell.state,
      before: stateAt(doc, cell.r, cell.v),
    }));
    if (cells.length === 0) return left();
    const applied = applyLocal({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "paint",
      baseVersion: doc.version,
      season: season ?? (typeof doc.seasonView === "number" ? doc.seasonView : undefined),
      cells,
      proofKind: "undo",
    }, { dropId: snap.id });
    if (!applied.ok) return left();
    return (snapshot.current?.markUndo ?? []).filter((item) => item.fieldId === fieldId).length;
  }, [applyLocal]);


  const signOutAndWipe = useCallback(async (signOut: () => Promise<void>) => {
    sealed.current = true;
    snapshot.current = null;
    setFields([]);
    setBases([]);
    setOps([]);
    setRejected([]);
    await wipeLocal();
    await wipeCaches();
    await signOut();
  }, []);

  const picked = fields.find((field) => field.id === activeId && !field.deletedAt) ?? null;
  const active = picked ?? (hydrated ? (fields.find((field) => !field.deletedAt) ?? null) : null);
  const status: SyncStatus = !online || !reachable
    ? "offline"
    : !editor
      ? "view"
      : !sharing
        ? "local"
        : paused || ops.length > 0
          ? "pending"
          : "live";

  const selectField = useCallback((id: string) => {
    setActiveId(id);
    const accountId = userRef.current?.id ?? readDeviceUser()?.id ?? "";
    try {
      window.localStorage.setItem("fv.activePick", id);
      if (accountId) window.localStorage.setItem(activePickKeyFor(accountId, localStorage.getItem("fv.liveFarm") || ""), id);
    } catch { /* private mode */ }
    const current = snapshot.current;
    if (!current || current.activeId === id) return;
    publish({ ...current, activeId: id });
  }, [publish]);

  const adoptLocal = useCallback((docs: FieldDoc[], dropIds: string[], preferId = "") => {
    const current = snapshot.current;
    if (!current) return false;
    const drop = new Set(dropIds);
    const incoming = docs.filter((doc) => current.ops.filter((op) => op.fieldId === doc.id).every(seedOpOnly)).map((doc) => normalizeDoc(doc));
    const ids = new Set(incoming.map((doc) => doc.id));
    const nextFields = withoutSamples([
      ...current.fields.filter((field) => !ids.has(field.id) && !drop.has(field.id)),
      ...incoming.map((doc) => structuredClone(doc)),
    ]);
    const nextBases = withoutSamples([
      ...current.bases.filter((field) => !ids.has(field.id) && !drop.has(field.id)),
      ...incoming.map((doc) => structuredClone(doc)),
    ]);
    const nextOps = dropSampleOps(current.ops.filter((op) => !ids.has(op.fieldId) && !drop.has(op.fieldId)), sampleIdSet([current.fields, current.bases, incoming]));
    const nextMarks = (current.markUndo ?? []).filter((snap) => {
      if (drop.has(snap.fieldId)) return false;
      const nextDoc = incoming.find((doc) => doc.id === snap.fieldId);
      if (!nextDoc) return true;
      const prev = current.fields.find((field) => field.id === snap.fieldId);
      if (!prev || prev.states.length !== nextDoc.states.length) return false;
      for (let i = 0; i < prev.states.length; i += 1) {
        if (prev.states[i] !== nextDoc.states[i]) return false;
      }
      return true;
    });
    let activeId = current.activeId;
    const currentDoc = nextFields.find((field) => field.id === activeId && !field.deletedAt);
    const keepCurrent = !!currentDoc;
    if (!keepCurrent) {
      const prefer = nextFields.find((field) => field.id === preferId && !field.deletedAt);
      activeId = prefer?.id ?? (nextFields.find((field) => !field.deletedAt)?.id ?? "");
    }
    setFields(nextFields);
    setBases(nextBases);
    setOps(nextOps);
    setMarkUndo(nextMarks);
    setActiveId(activeId);
    publish({ ...current, fields: nextFields, bases: nextBases, ops: nextOps, activeId, markUndo: nextMarks });
    return true;
  }, [publish]);

  const setStock = useCallback((next: StockBottle[]) => {
    const clean = keepMce(next, normalizeBottles(next));
    setBottles(clean);
    const current = snapshot.current;
    if (!current) return;
    publish({ ...current, bottles: clean });
  }, [publish]);

  const addSampleBottles = useCallback((now = new Date().toISOString()) => {
    const raw = snapshot.current?.bottles;
    const current = keepMce(raw, normalizeBottles(raw));
    const next = seedSampleBottles(current, now);
    if (next === current) return;
    setBottles(next);
    const snap = snapshot.current;
    if (snap) publish({ ...snap, bottles: next });
  }, [publish]);

  const mergeRestore = useCallback((incoming: unknown): unknown | null => {
    const current: LocalState = snapshot.current ?? {
      fields,
      bases,
      ops,
      rejected,
      paused,
      settings,
      activeId,
      settingsDirty: settingsDirty.current,
      markUndo,
      bottles,
    };
    const device: Record<string, string | null> = {};
    if (typeof localStorage !== "undefined") {
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key) device[key] = localStorage.getItem(key);
      }
    }
    const plan = planRestore({
      fields: current.fields,
      bases: current.bases,
      ops: current.ops,
      settings: current.settings,
      bottles: current.bottles ?? [],
      rejected: current.rejected,
      markUndo: current.markUndo,
      sends: readSendLog() as never,
      stock: readStoredLedger() as never,
      lots: readStoredLots() as never,
      wx: device["fv.wx.module.v1"] ?? null,
      device,
    }, incoming);
    let greenhouse: unknown = null;
    const src = unwrapBackup(incoming);
    if (Array.isArray(src.greenhouse)) {
      greenhouse = restoreGreenhouseRaw(src.greenhouse);
      if (greenhouse != null) trackChange("greenhouse", "upsert", greenhouse);
    }
    if (!plan.ok || !plan.changed) return greenhouse;
    const sendRows = rowsWithId(src.sends);
    const stockRows = rowsWithId(src.stock);
    const keptSends = mergeRows(readSendLog(), sendRows);
    const keptStock = mergeRows(readStoredLedger(), stockRows);
    const nextFields = plan.fields.map((doc) => {
      try { return normalizeDoc(doc as FieldDoc); } catch { return doc as FieldDoc; }
    });
    const nextBases = plan.bases.map((doc) => {
      try { return normalizeDoc(doc as FieldDoc); } catch { return doc as FieldDoc; }
    });
    const nextOps = plan.ops as Op[];
    const nextRejected = plan.rejected as RejectedEdit[];
    const nextSettings = keepVigorPrompt(plan.settings as BookSettings, current.settings);
    const nextMarks = plan.markUndo as MarkUndoSnap[];
    const nextBottles = keepMce(plan.bottles, normalizeBottles(plan.bottles));
    const nextActive = current.activeId && nextFields.some((field) => field.id === current.activeId)
      ? current.activeId
      : (nextFields.find((field) => !field.deletedAt)?.id ?? current.activeId);
    if (JSON.stringify(nextSettings) !== JSON.stringify(current.settings)) settingsDirty.current = true;
    setFields(nextFields);
    setBases(nextBases);
    setOps(nextOps);
    setRejected(nextRejected);
    setSettings(nextSettings);
    setActiveId(nextActive);
    setMarkUndo(nextMarks);
    setBottles(nextBottles);
    publish({
      fields: nextFields,
      bases: nextBases,
      ops: nextOps,
      rejected: nextRejected,
      paused: current.paused,
      settings: nextSettings,
      activeId: nextActive,
      markUndo: nextMarks,
      bottles: nextBottles,
    });
    if (plan.sends.length || keptSends.length) saveMergedSends((plan.sends.length ? plan.sends : keptSends) as never);
    if (plan.stock.length) commitStoredLedger(plan.stock as never);
    else if (keptStock.length) commitStoredLedger(keptStock as never);
    if (plan.lots.length) commitStoredLots(plan.lots as never);
    if (plan.wxChanged && plan.wx) writeWxModule(plan.wx as never);
    if (typeof localStorage !== "undefined") {
      for (const write of plan.deviceWrites) localStorage.setItem(write.key, write.value);
    }
    if (plan.wxChanged || plan.deviceWrites.length) noteDeviceWrite();
    const restored = restoreFieldOps(nextFields.filter((field) => plan.fieldsToSync.some((row) => row.id === field.id)), nextOps);
    if (restored.length) {
      const withRestore = [...nextOps, ...(restored as Op[])];
      setOps(withRestore);
      const latest = snapshot.current;
      if (latest) publish({ ...latest, ops: withRestore });
    }
    queueMicrotask(() => kickSync.current?.());
    trackChange("backup.restore", "upsert", { ...(snapshot.current ?? current), greenhouse });
    return greenhouse;
  }, [activeId, bases, bottles, fields, markUndo, ops, paused, publish, rejected, settings]);

  const backup = useCallback(() => {
    const current = snapshot.current;
    const book = {
      fields: current?.fields ?? fields,
      bases: current?.bases ?? bases,
      ops: current?.ops ?? ops,
      settings: current?.settings ?? settings,
      bottles: current?.bottles ?? bottles,
      rejected: current?.rejected ?? rejected,
      activeId: current?.activeId ?? activeId,
      markUndo: current?.markUndo ?? markUndo,
      paused: current?.paused ?? paused,
      greenhouse: readGreenhouseRaw(),
    };
    return completeBackupFile(book, readSendLog(), readStoredLedger(), readStoredLots());
  }, [activeId, bases, bottles, fields, markUndo, ops, paused, rejected, settings]);

  const realFields = useMemo(() => fields.filter((field) => !field.deletedAt), [fields]);
  const trash = useMemo(() => fields.filter((field) => field.deletedAt && !field.purgedAt), [fields]);
  const phoneOnlyCount = useMemo(() => {
    if (!serverFieldIds) return 0;
    return fields.filter((field) => !field.deletedAt && !field.purgedAt && !isSampleField(field) && !serverFieldIds.has(field.id)).length;
  }, [fields, serverFieldIds]);

  const takePeopleRef = useRef(takePeople);
  takePeopleRef.current = takePeople;
  useEffect(() => {
    let dead = false;
    const refreshPaid = () => {
      void skipIfUnsigned(() => myRole({ data: { farmId: readActiveFarmId(localStorage.getItem(LIVE_OWNER_KEY) || "") } }), null)
        .then((result) => {
          if (dead || !result) return;
          takePeopleRef.current({ ...result, ownerId: result.ownerId ?? null });
        })
        .catch(() => { /* keep the last paid flag */ });
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) refreshPaid();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshPaid();
    };
    const onPaid = () => refreshPaid();
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("fv-paid-change", onPaid);
    return () => {
      dead = true;
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("fv-paid-change", onPaid);
    };
  }, []);

  return {
    user,
    sessionOn: signedIn,
    farms,
    switchFarm,
    newFarm,
    isPending,
    editor,
    admin,
    role,
    roleReady,
    owner: !!user?.id && !!ownerId && ownerId === user.id,
    ownerId,
    members,
    invites,
    requests,
    requestStatus,
    lastActive,
    removed,
    removedFrom,
    farm,
    setMembers,
    fields,
    realFields,
    trash,
    active,
    activeId,
    setActiveId,
    selectField,
    adoptLocal,
    ops,
    rejected,
    paused,
    settings,
    status,
    acked,
    hydrated,
    foreignNote,
    needsSignIn,
    phoneOnlyCount,
    applyLocal,
    undo,
    undoMark,
    pushMarkUndo,
    dropMarkUndo,
    markUndo,
    bottles,
    setStock,
    addSampleBottles,
    updateSettings,
    mergeRestore,
    backup,
    discardPending,
    retrySync,
    dismissRejected,
    signOutAndWipe,
    reprojectSends: () => {
      const current = snapshot.current;
      if (!current) return;
      publish({ ...current, fields: current.fields, bases: current.bases, ops: current.ops });
    },
    refreshMembers: async () => {
      const result = await skipIfUnsigned(() => myRole({ data: { farmId: readActiveFarmId(localStorage.getItem(LIVE_OWNER_KEY) || "") } }), null);
      if (!result) return;
      const uid = userRef.current?.id ?? null;
      takePeople({ ...result, ownerId: result.ownerId ?? null });
      if (!uid) return;
    },
  };
}
