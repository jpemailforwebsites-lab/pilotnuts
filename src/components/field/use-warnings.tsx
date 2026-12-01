import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { climateFromPlace } from "@/lib/field/climate";
import type { BookSettings, FieldDoc } from "@/lib/field/types";
import { todayInZone } from "@/lib/field/units";
import {
  evaluateWarnings,
  readWarnPrefs,
  visibleWarnings,
  type Finding,
  type WarnBundle,
  type WarnLevel,
} from "@/lib/field/warn";
import { warnForecast } from "@/lib/field/warn-server";
import { isSignedIn } from "@/lib/auth/safe-server";

type SnoozeRow = { until: number; sev: number };
type SeenRow = { v: number; at: number; prev?: { v: number; at: number } };

export type WarnContextValue = {
  fieldName: string;
  status: "idle" | "loading" | "ready" | "error" | "offline";
  checkedAt: string | null;
  shown: Finding[];
  active: Finding[];
  byDate: Map<string, Finding[]>;
  level: WarnLevel;
  zone: string;
  unit: BookSettings["tempUnit"];
  isSnoozed: (key: string) => boolean;
  snoozeUntil: (key: string) => number | null;
  snooze: (key: string) => void;
  unsnooze: (key: string) => void;
  open: (key?: string) => void;
  close: () => void;
  openKey: string | null;
  isOpen: boolean;
  was: (key: string) => { v: number; at: number } | null;
  history: Record<string, HistEntry>;
};

const inert: WarnContextValue = {
  fieldName: "",
  status: "idle",
  checkedAt: null,
  shown: [],
  active: [],
  byDate: new Map(),
  level: "normal",
  zone: "America/Phoenix",
  unit: "F",
  isSnoozed: () => false,
  snoozeUntil: () => null,
  snooze: () => {},
  unsnooze: () => {},
  open: () => {},
  close: () => {},
  openKey: null,
  isOpen: false,
  was: () => null,
  history: {},
};

const WarnContext = createContext<WarnContextValue>(inert);

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch {
    return fallback;
  }
}

export type HistEntry = {
  sev: 1 | 2 | 3;
  hazard: Finding["hazard"];
  title: string;
  rule: Finding["rule"];
  v?: number;
};

const HIST_RULES = new Set(["frost", "freeze", "heat", "wind", "rain", "nws"]);

export function bestFinding(rows: Finding[]): Finding | null {
  let best: Finding | null = null;
  for (const row of rows) {
    if (!best || row.severity > best.severity) best = row;
    else if (row.severity === best.severity && row.rule === "nws" && best.rule !== "nws") best = row;
    else if (row.severity === best.severity && !(best.rule === "nws" && row.rule !== "nws") && row.startsAt < best.startsAt) best = row;
  }
  return best;
}

function histMetric(row: Finding): number | undefined {
  if (row.metric == null || !Number.isFinite(row.metric)) return undefined;
  if (row.rule === "frost" || row.rule === "freeze" || row.rule === "heat" || row.rule === "wind") return row.metric;
  return undefined;
}

function isoShift(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, (d || 1) + days)).toISOString().slice(0, 10);
}

function readHist(fieldId: string): Record<string, HistEntry> {
  try {
    const raw = localStorage.getItem(`fv.warn.hist.${fieldId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, HistEntry> = {};
    for (const [date, row] of Object.entries(parsed as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !row || typeof row !== "object" || Array.isArray(row)) continue;
      const item = row as Record<string, unknown>;
      if (item.sev !== 1 && item.sev !== 2 && item.sev !== 3) continue;
      if (typeof item.title !== "string" || typeof item.hazard !== "string" || typeof item.rule !== "string") continue;
      if (!HIST_RULES.has(item.rule)) continue;
      const next: HistEntry = { sev: item.sev, hazard: item.hazard as HistEntry["hazard"], title: item.title, rule: item.rule as HistEntry["rule"] };
      if (typeof item.v === "number" && Number.isFinite(item.v)) next.v = item.v;
      out[date] = next;
    }
    return out;
  } catch {
    return {};
  }
}

function bundleOf(raw: unknown): WarnBundle | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as WarnBundle;
  if (row.ok !== true || !Array.isArray(row.hourly) || !Array.isArray(row.daily)) return null;
  return row;
}

function liveSnooze(raw: Record<string, SnoozeRow>): Record<string, SnoozeRow> {
  const now = Date.now();
  const next: Record<string, SnoozeRow> = {};
  for (const [key, row] of Object.entries(raw)) {
    if (row && typeof row.until === "number" && row.until > now && typeof row.sev === "number") next[key] = row;
  }
  return next;
}

export function WarnProvider({ doc, settings, zone, children }: {
  doc: FieldDoc | null;
  settings: BookSettings;
  zone: string;
  children: ReactNode;
}) {
  const [bundle, setBundle] = useState<WarnBundle | null>(null);
  const [status, setStatus] = useState<WarnContextValue["status"]>("idle");
  const [tick, setTick] = useState(0);
  const [snoozeMap, setSnoozeMap] = useState<Record<string, SnoozeRow>>({});
  const [seen, setSeen] = useState<Record<string, SeenRow>>({});
  const [isOpen, setOpen] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [history, setHistory] = useState<Record<string, HistEntry>>({});
  const fieldId = doc?.id ?? "";

  useEffect(() => {
    const id = window.setInterval(() => setTick((value) => value + 1), 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setSnoozeMap(liveSnooze(readJson("fv.warn.snooze", {} as Record<string, SnoozeRow>)));
  }, []);

  useEffect(() => {
    if (!fieldId) {
      setBundle(null);
      setStatus("idle");
      setSeen({});
      setOpen(false);
      return;
    }
    setBundle(bundleOf(readJson(`fv.warn.${fieldId}`, null)));
    setSeen(readJson(`fv.warn.seen.${fieldId}`, {} as Record<string, SeenRow>));
    setOpen(false);
    setOpenKey(null);
    let dead = false;
    const load = async () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        if (!dead) setStatus("offline");
        return;
      }
      if (!isSignedIn() || doc?.property === "Sample data") {
        const cached = bundleOf(readJson(`fv.warn.${fieldId}`, null));
        if (!dead) setStatus(cached ? "ready" : "idle");
        return;
      }
      if (!dead) setStatus((prev) => (prev === "ready" ? prev : "loading"));
      try {
        const result = await warnForecast({
          data: { fieldId, lat: doc?.lat ?? null, lon: doc?.lon ?? null, zip: doc?.weatherZip ?? null, timezone: zone },
        });
        if (dead) return;
        if (!result.ok) {
          setStatus("error");
          return;
        }
        setBundle(result);
        setStatus("ready");
        try { localStorage.setItem(`fv.warn.${fieldId}`, JSON.stringify(result)); } catch { /* quota */ }
      } catch {
        if (!dead) setStatus("error");
      }
    };
    const stale = () => {
      const current = bundleOf(readJson(`fv.warn.${fieldId}`, null));
      const age = current ? Date.now() - Date.parse(current.fetchedAt) : Infinity;
      if (!Number.isFinite(age) || age > 10 * 60 * 1000) void load();
      else if (!dead) setStatus("ready");
    };
    stale();
    const onVis = () => { if (document.visibilityState === "visible") stale(); };
    document.addEventListener("visibilitychange", onVis);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") stale(); }, 30 * 60 * 1000);
    return () => {
      dead = true;
      document.removeEventListener("visibilitychange", onVis);
      window.clearInterval(timer);
    };
  }, [fieldId, doc?.lat, doc?.lon, doc?.weatherZip, doc?.property, zone]);

  const prefs = useMemo(() => (doc ? readWarnPrefs(doc) : readWarnPrefs({ lat: null, elevationFt: null, weatherWarn: undefined })), [doc]);
  const sunburnF = doc ? climateFromPlace(doc.lat, doc.elevationFt).thresholds.heatSunburnF : 95;
  const today = todayInZone(zone);

  const evaluated = useMemo(
    () => evaluateWarnings(bundle, prefs, fieldId, Date.now(), today, zone, settings.tempUnit, sunburnF),
    [bundle, prefs, fieldId, today, zone, settings.tempUnit, sunburnF, tick],
  );
  const shown = useMemo(() => visibleWarnings(evaluated, prefs), [evaluated, prefs]);

  useEffect(() => {
    if (!fieldId) {
      setHistory({});
      return;
    }
    setHistory(readHist(fieldId));
  }, [fieldId]);

  useEffect(() => {
    if (!fieldId) return;
    const key = `fv.warn.hist.${fieldId}`;
    const store = readHist(fieldId);
    const byDate = new Map<string, Finding>();
    for (const row of shown) {
      const have = byDate.get(row.eventDate);
      const pick = !have ? row : (bestFinding([have, row]) ?? row);
      byDate.set(row.eventDate, pick);
    }
    const cutoff = isoShift(today, -400);
    let changed = false;
    for (const date of Object.keys(store)) {
      if (date < cutoff) {
        delete store[date];
        changed = true;
      }
    }
    for (const [date, row] of byDate) {
      const prev = store[date];
      const v = histMetric(row);
      if (!prev || row.severity > prev.sev) {
        const next: HistEntry = { sev: row.severity, hazard: row.hazard, title: row.title, rule: row.rule };
        if (v != null) next.v = v;
        store[date] = next;
        changed = true;
      } else if (prev && row.severity === prev.sev && v != null && prev.v !== v) {
        store[date] = { ...prev, v };
        changed = true;
      }
    }
    if (!changed) return;
    try { localStorage.setItem(key, JSON.stringify(store)); } catch { /* quota */ }
    setHistory(store);
  }, [shown, fieldId, today]);

  useEffect(() => {
    if (!fieldId) return;
    const key = `fv.warn.seen.${fieldId}`;
    const store = readJson(key, {} as Record<string, SeenRow>);
    const yesterday = todayInZone(zone, new Date(Date.now() - 86_400_000));
    let changed = false;
    for (const id of Object.keys(store)) {
      const date = id.split("|")[2] ?? "";
      if (date && date < yesterday) {
        delete store[id];
        changed = true;
      }
    }
    const now = Date.now();
    for (const row of evaluated) {
      if (row.metric == null) continue;
      const prior = store[row.key];
      const step = row.rule === "rain" ? 0.1 : 1;
      if (!prior) {
        store[row.key] = { v: row.metric, at: now };
        changed = true;
      } else if (Math.abs(prior.v - row.metric) >= step) {
        store[row.key] = { v: row.metric, at: now, prev: { v: prior.v, at: prior.at } };
        changed = true;
      }
    }
    if (changed) {
      try { localStorage.setItem(key, JSON.stringify(store)); } catch { /* quota */ }
      setSeen(store);
    }
  }, [evaluated, fieldId, zone]);

  const isSnoozed = (key: string) => {
    const row = snoozeMap[key];
    if (!row || Date.now() >= row.until) return false;
    const finding = evaluated.find((item) => item.key === key);
    return finding ? finding.severity <= row.sev : true;
  };

  const writeSnooze = (next: Record<string, SnoozeRow>) => {
    setSnoozeMap(next);
    try { localStorage.setItem("fv.warn.snooze", JSON.stringify(next)); } catch { /* quota */ }
  };

  const active = shown.filter((row) => row.severity >= 2 && !isSnoozed(row.key));
  const byDate = new Map<string, Finding[]>();
  for (const row of active) {
    const list = byDate.get(row.eventDate) ?? [];
    list.push(row);
    byDate.set(row.eventDate, list);
  }

  const value: WarnContextValue = {
    fieldName: doc?.name ?? "",
    status,
    checkedAt: bundle?.fetchedAt ?? null,
    shown,
    active,
    byDate,
    level: prefs.level,
    zone,
    unit: settings.tempUnit,
    isSnoozed,
    snoozeUntil: (key) => {
      const row = snoozeMap[key];
      return row && Date.now() < row.until ? row.until : null;
    },
    snooze: (key) => {
      const finding = shown.find((item) => item.key === key) ?? evaluated.find((item) => item.key === key);
      if (!finding) return;
      writeSnooze({ ...liveSnooze(snoozeMap), [key]: { until: Date.now() + 12 * 60 * 60 * 1000, sev: finding.severity } });
    },
    unsnooze: (key) => {
      const next = { ...snoozeMap };
      delete next[key];
      writeSnooze(next);
    },
    open: (key) => {
      setOpenKey(key ?? null);
      setOpen(true);
    },
    close: () => setOpen(false),
    openKey,
    isOpen,
    was: (key) => seen[key]?.prev ?? null,
    history,
  };

  return <WarnContext.Provider value={value}>{children}</WarnContext.Provider>;
}

export function useWarn(): WarnContextValue {
  return useContext(WarnContext);
}

export function topWarning(active: Finding[]): Finding | null {
  return active.find((row) => row.severity === 3) ?? null;
}

export function topFrost(active: Finding[]): Finding | null {
  return active.find((row) => row.hazard === "frost" && row.severity >= 2) ?? null;
}

export function topSoon(active: Finding[], today: string): Finding | null {
  const [y, m, d] = today.split("-").map(Number);
  const end = new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) + 3)).toISOString().slice(0, 10);
  return active.find((row) => row.severity >= 2 && row.eventDate >= today && row.eventDate <= end) ?? null;
}
