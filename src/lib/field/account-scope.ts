import { DEVICE_KEY_LIST } from "./device-records.ts";
import { PHONE_JOURNAL_KEY } from "../sync/phone-keep.ts";

export const FARM_CACHE_KEYS = [
  PHONE_JOURNAL_KEY,
  "fv.activePick",
  "fieldview.sends.v1",
  "fieldview.stock.ledger.v1",
  "fieldview.stock.lots.v1",
  "fv.budgetStage.v1",
  "fieldview.nutrient.v1",
  "fv.home.card.v1",
  "fv.warn.snooze",
  "fv.plan.side",
  ...DEVICE_KEY_LIST,
  "fieldview.stages.v1",
  "fieldview.snapshots.v1",
  "fieldview.snapshots.index.v1",
  "fieldview.stock.bottles.v1",
  "fieldview.stock.undo.v1",
  "farm.outbox.conflicts.v1",
  "farm.pending.ops.v1",
  "fv.sends.v1",
  "farm.error.log",
  "farm.audit.log",
  "fieldview-reminder-sent",
  "fieldview-reminder-mail",
  "fieldview-reminder-prefs",
];

export const CLASS_A_PREFIXES = ["fv.warn.", "fv.devsync."];

export const LIVE_OWNER_KEY = "fv.liveOwner";
export const LIVE_FARM_KEY = "fv.liveFarm";
export const SCOPE_G3_KEY = "fv.scope.g3";
export const SCOPE_G4_KEY = "fv.scope.g4";
export const DEVSYNC_ADOPT_FLAG = "fv.scope.devsync.g3";
export const UNCLAIMED = "unclaimed";

export const CLASS_C_KEYS = [
  "fv.preGateSwept",
  "farm.outbox.conflicts.fx6",
  "farm.outbox.conflicts.fx7",
  "fieldview.stock.ledger.migrated.v1",
  "fieldview.plan.yield-migrated.v1",
  "farm.migrated.v1",
  LIVE_OWNER_KEY,
  LIVE_FARM_KEY,
  SCOPE_G3_KEY,
  SCOPE_G4_KEY,
  DEVSYNC_ADOPT_FLAG,
];

export function scopedStorageKey(base: string, accountId: string): string {
  return base + "::" + accountId;
}

export function scopedFarmKey(base: string, accountId: string, farmId: string): string {
  return base + "::" + accountId + "::" + farmId;
}

function defaultStorage(): Storage | null {
  if (typeof globalThis !== "undefined" && "localStorage" in globalThis) {
    return (globalThis as unknown as { localStorage: Storage }).localStorage;
  }
  return null;
}

export function readPhoneAccount(): string | null {
  const storage = defaultStorage();
  if (!storage) return null;
  try {
    const raw = JSON.parse(storage.getItem("fv.lastUser") || "null") as { id?: unknown } | null;
    return raw && typeof raw.id === "string" && raw.id ? raw.id : null;
  } catch {
    return null;
  }
}

function listPrefixKeys(storage: Storage, prefix: string): string[] {
  const out: string[] = [];
  try {
    const len = storage.length;
    for (let i = 0; i < len; i++) {
      const key = storage.key(i);
      if (key && key.startsWith(prefix) && !key.includes("::")) out.push(key);
    }
  } catch { /* private */ }
  return out;
}

function allLiveClassAKeys(storage: Storage): string[] {
  const exact = [...FARM_CACHE_KEYS];
  const pref: string[] = [];
  for (const p of CLASS_A_PREFIXES) pref.push(...listPrefixKeys(storage, p));
  return [...new Set([...exact, ...pref])];
}

function stashToSlot(s: Storage, base: string, slot: string): void {
  const value = s.getItem(base);
  if (base === PHONE_JOURNAL_KEY) {
    const existing = s.getItem(slot);
    if (existing != null && existing !== "") return;
    if (value == null) return;
    s.setItem(slot, value);
    return;
  }
  if (value == null) return;
  s.setItem(slot, value);
}

export function stashFarmCache(accountId: string, storage?: Storage): void {
  const s = storage ?? defaultStorage();
  if (!s || !accountId) return;
  try {
    for (const base of allLiveClassAKeys(s)) {
      stashToSlot(s, base, scopedStorageKey(base, accountId));
    }
  } catch { /* private */ }
}

export function restoreFarmCache(accountId: string, storage?: Storage): void {
  const s = storage ?? defaultStorage();
  if (!s || !accountId) return;
  try {
    for (const base of FARM_CACHE_KEYS) {
      const slotVal = s.getItem(scopedStorageKey(base, accountId));
      if (slotVal == null) s.removeItem(base);
      else s.setItem(base, slotVal);
    }
    for (const prefix of CLASS_A_PREFIXES) {
      const liveNow = listPrefixKeys(s, prefix).slice();
      for (const live of liveNow) s.removeItem(live);
      const suffix = "::" + accountId;
      const toRestore: { base: string; val: string }[] = [];
      const len = s.length;
      for (let i = 0; i < len; i++) {
        const key = s.key(i);
        if (!key) continue;
        if (key.endsWith(suffix) && key.startsWith(prefix)) {
          const base = key.slice(0, -suffix.length);
          const val = s.getItem(key);
          if (val != null) toRestore.push({ base, val });
        }
      }
      for (const item of toRestore) s.setItem(item.base, item.val);
    }
  } catch { /* private */ }
}

export function blankLiveFarmCache(storage?: Storage): void {
  const s = storage ?? defaultStorage();
  if (!s) return;
  try {
    for (const base of allLiveClassAKeys(s)) s.removeItem(base);
  } catch { /* private */ }
}

function readAdoptedUids(s: Storage): string[] {
  try {
    const raw = s.getItem(SCOPE_G4_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeAdoptedUids(s: Storage, uids: string[]): void {
  try {
    s.setItem(SCOPE_G4_KEY, JSON.stringify(uids));
  } catch { /* private */ }
}

export function switchLiveAccount(next: string | "", storage?: Storage): void {
  const s = storage ?? defaultStorage();
  if (!s) return;
  try {
    const current = s.getItem(LIVE_OWNER_KEY) ?? "";
    if (current === next) return;
    const liveFarm = s.getItem(LIVE_FARM_KEY) ?? "";
    if (current && liveFarm) {
      for (const base of allLiveClassAKeys(s)) {
        stashToSlot(s, base, scopedFarmKey(base, current, liveFarm));
      }
    }
    if (current) {
      for (const base of allLiveClassAKeys(s)) {
        stashToSlot(s, base, scopedStorageKey(base, current));
      }
    }
    if (next) {
      const preferred = s.getItem(scopedStorageKey("fv.activeFarm", next)) ?? "";
      let restored = false;
      if (preferred) {
        const farmSlotExists = FARM_CACHE_KEYS.some((base) => s.getItem(scopedFarmKey(base, next, preferred)) != null);
        if (farmSlotExists) {
          for (const base of FARM_CACHE_KEYS) {
            const val = s.getItem(scopedFarmKey(base, next, preferred));
            if (val == null) s.removeItem(base);
            else s.setItem(base, val);
          }
          for (const prefix of CLASS_A_PREFIXES) {
            const liveNow = listPrefixKeys(s, prefix).slice();
            for (const live of liveNow) s.removeItem(live);
            const suffix = "::" + next + "::" + preferred;
            const toRestore: { base: string; val: string }[] = [];
            const len = s.length;
            for (let i = 0; i < len; i++) {
              const key = s.key(i);
              if (!key) continue;
              if (key.endsWith(suffix) && key.startsWith(prefix)) {
                const base = key.slice(0, -suffix.length);
                const val = s.getItem(key);
                if (val != null) toRestore.push({ base, val });
              }
            }
            for (const item of toRestore) s.setItem(item.base, item.val);
          }
          s.setItem(LIVE_FARM_KEY, preferred);
          restored = true;
        }
      }
      if (!restored) {
        restoreFarmCache(next, s);
        s.removeItem(LIVE_FARM_KEY);
      }
    } else {
      for (const base of allLiveClassAKeys(s)) s.removeItem(base);
      s.removeItem(LIVE_FARM_KEY);
    }
    s.setItem(LIVE_OWNER_KEY, next);
  } catch { /* private */ }
}

export function adoptScopeG3(lastUserId: string | null, storage?: Storage): void {
  const s = storage ?? defaultStorage();
  if (!s) return;
  try {
    if (s.getItem(SCOPE_G3_KEY) === "1") return;
    const owner = s.getItem(LIVE_OWNER_KEY);
    if (owner != null && owner !== "") {
      s.setItem(SCOPE_G3_KEY, "1");
      return;
    }
    if (lastUserId) {
      s.setItem(LIVE_OWNER_KEY, lastUserId);
    } else {
      let any = false;
      for (const base of allLiveClassAKeys(s)) {
        const value = s.getItem(base);
        if (value != null) {
          s.setItem(scopedStorageKey(base, UNCLAIMED), value);
          any = true;
        }
      }
      if (any || owner === null) s.setItem(LIVE_OWNER_KEY, "");
    }
    s.setItem(SCOPE_G3_KEY, "1");
  } catch { /* private */ }
}

export function journalWriteTarget(
  bookAccount: string | null,
  currentUser: string | null,
): string | undefined | null {
  if (bookAccount == null && currentUser == null) return undefined;
  if (bookAccount == null) return currentUser ?? undefined;
  if (currentUser == null) return null;
  return bookAccount === currentUser ? bookAccount : null;
}

export async function adoptDevsyncLegacyPure(args: {
  get: (key: string) => Promise<unknown>;
  put: (key: string, value: unknown) => Promise<void>;
  del: (key: string) => Promise<void>;
  liveOwner: string;
  storage: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void } | null;
}): Promise<void> {
  const { get, put, del, liveOwner, storage } = args;
  if (storage && storage.getItem(DEVSYNC_ADOPT_FLAG) === "1") return;
  const target = liveOwner || UNCLAIMED;
  const bases = ["stamps:v1", "outbox:v1", "files:v1"];
  for (const base of bases) {
    const legacy = await get(base);
    if (legacy == null) continue;
    const dest = base + "::" + target;
    const existing = await get(dest);
    if (existing == null) {
      await put(dest, legacy);
      await del(base);
    }
  }
  if (storage) {
    try { storage.setItem(DEVSYNC_ADOPT_FLAG, "1"); } catch { /* private */ }
  }
}

export function readSkipIds(uid: string, storage?: Storage): string[] {
  const s = storage ?? defaultStorage();
  if (!s) return [];
  try {
    const raw = s.getItem(scopedStorageKey("fv.nameFarm.skip", uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch { return []; }
}

export function writeSkipIds(uid: string, ids: string[], storage?: Storage): void {
  const s = storage ?? defaultStorage();
  if (!s) return;
  try {
    s.setItem(scopedStorageKey("fv.nameFarm.skip", uid), JSON.stringify(ids));
  } catch { /* private */ }
}

export function shouldOpenNameSheet(args: {
  signedIn: boolean;
  roleFresh: boolean;
  farm: { id: string; needsName: boolean; role?: string } | null;
  skipped: string[];
  otherSheetOpen: boolean;
  route: string;
}): boolean {
  if (!args.signedIn || !args.roleFresh) return false;
  if (!args.farm || !args.farm.needsName) return false;
  if (args.farm.role && args.farm.role !== "owner") return false;
  if (args.farm.id === "farm-legacy") return false;
  if (args.skipped.includes(args.farm.id)) return false;
  if (args.otherSheetOpen) return false;
  if (["/login", "/master", "/privacy"].some((p) => args.route.startsWith(p))) return false;
  if (args.route.includes("share")) return false;
  return true;
}

export function readActiveFarmId(uid: string, storage?: Storage): string {
  const s = storage ?? defaultStorage();
  if (!s || !uid) return "";
  try {
    return s.getItem(scopedStorageKey("fv.activeFarm", uid)) ?? "";
  } catch {
    return "";
  }
}

export function scopedFor(base: string, owner: string, farm: string): string {
  if (owner && farm) return base + "::" + owner + "::" + farm;
  if (owner) return base + "::" + owner;
  return base;
}

export function switchLiveFarm(accountId: string, nextFarmId: string, storage?: Storage): void {
  const s = storage ?? defaultStorage();
  if (!s || !accountId || !nextFarmId) return;
  try {
    const currentFarm = s.getItem(LIVE_FARM_KEY) ?? "";
    if (currentFarm === nextFarmId) return;
    const activeKey = scopedStorageKey("fv.activeFarm", accountId);
    const activeFarm = s.getItem(activeKey) ?? "";
    if (!currentFarm && !activeFarm) {
      for (const base of allLiveClassAKeys(s)) {
        stashToSlot(s, base, scopedStorageKey(base, accountId));
      }
    } else if (!currentFarm && activeFarm) {
      for (const base of allLiveClassAKeys(s)) {
        stashToSlot(s, base, scopedFarmKey(base, accountId, activeFarm));
      }
    } else if (currentFarm && currentFarm !== nextFarmId) {
      for (const base of allLiveClassAKeys(s)) {
        stashToSlot(s, base, scopedFarmKey(base, accountId, currentFarm));
      }
    }
    for (const base of FARM_CACHE_KEYS) {
      const slot = scopedFarmKey(base, accountId, nextFarmId);
      const val = s.getItem(slot);
      if (val == null) s.removeItem(base);
      else s.setItem(base, val);
    }
    for (const prefix of CLASS_A_PREFIXES) {
      const liveNow = listPrefixKeys(s, prefix).slice();
      for (const live of liveNow) s.removeItem(live);
      const suffix = "::" + accountId + "::" + nextFarmId;
      const toRestore: { base: string; val: string }[] = [];
      const len = s.length;
      for (let i = 0; i < len; i++) {
        const key = s.key(i);
        if (!key) continue;
        if (key.endsWith(suffix) && key.startsWith(prefix)) {
          const base = key.slice(0, -suffix.length);
          const val = s.getItem(key);
          if (val != null) toRestore.push({ base, val });
        }
      }
      for (const item of toRestore) s.setItem(item.base, item.val);
    }
    s.setItem(LIVE_FARM_KEY, nextFarmId);
    s.setItem(activeKey, nextFarmId);
  } catch { /* private */ }
}

export function adoptScopeG4(accountId: string, resolvedFarmId: string, storage?: Storage): void {
  const s = storage ?? defaultStorage();
  if (!s || !accountId || !resolvedFarmId) return;
  try {
    const adopted = readAdoptedUids(s);
    if (adopted.includes(accountId)) return;
    const liveFarm = s.getItem(LIVE_FARM_KEY);
    if (liveFarm && liveFarm === resolvedFarmId) {
      adopted.push(accountId);
      writeAdoptedUids(s, adopted);
      return;
    }
    for (const base of allLiveClassAKeys(s)) {
      const value = s.getItem(base);
      const accountSlot = scopedStorageKey(base, accountId);
      const farmSlot = scopedFarmKey(base, accountId, resolvedFarmId);
      const src = value != null ? value : s.getItem(accountSlot);
      if (src != null && s.getItem(farmSlot) == null) {
        s.setItem(farmSlot, src);
      }
    }
    s.setItem(LIVE_FARM_KEY, resolvedFarmId);
    s.setItem(scopedStorageKey("fv.activeFarm", accountId), resolvedFarmId);
    adopted.push(accountId);
    writeAdoptedUids(s, adopted);
  } catch { /* private */ }
}

export function adoptJournalFarm(uid: string, farmId: string, storage?: Storage): void {
  const s = storage ?? defaultStorage();
  if (!s || !uid || !farmId) return;
  try {
    const jSrc = "fv.phone.book.v1::" + uid;
    const jDest = "fv.phone.book.v1::" + uid + "::" + farmId;
    if (s.getItem(jDest) == null) {
      const v = s.getItem(jSrc);
      if (v != null) {
        s.setItem(jDest, v);
        s.removeItem(jSrc);
      }
    }
    const pSrc = "fv.activePick::" + uid;
    const pDest = "fv.activePick::" + uid + "::" + farmId;
    if (s.getItem(pDest) == null) {
      const v = s.getItem(pSrc);
      if (v != null) {
        s.setItem(pDest, v);
        s.removeItem(pSrc);
      }
    }
  } catch { /* private */ }
}

export function farmWriteTarget(
  bookFarm: string | null,
  currentFarm: string | null,
): string | undefined | null {
  if (bookFarm == null && currentFarm == null) return undefined;
  if (bookFarm == null) return currentFarm ?? undefined;
  if (currentFarm == null) return null;
  return bookFarm === currentFarm ? bookFarm : null;
}
