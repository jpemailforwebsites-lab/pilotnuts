import { useEffect, useRef } from "react";
import {
  hashFor,
  navStep,
  normalizePlace,
  placeFromHash,
  samePlace,
  type NavEntry,
  type Place,
} from "@/lib/field/nav-hash";

/** Phone Back / back swipe (QA 8). Open layers live here; history holds at most ONE extra entry (the guard) while
 *  anything is open. Back pops the guard -> close the top layer, re-push the guard if more is still open.
 *  X / Cancel / Save / Esc drop the guard (history.back) once nothing is open, so Back on Home exits. */
export type BackKind = "tab" | "page" | "sheet" | "pop";
type Layer = { kind: BackKind; seq: number; close: () => void };
type GuardState = Record<string, unknown> & { fvBack?: boolean; fvNav?: string; __TSR_index?: number };

const layers: Layer[] = [];
let seq = 0, skip = 0, timer = 0, ready = false;

const now = (): GuardState => {
  const s: unknown = window.history.state;
  return s && typeof s === "object" ? (s as GuardState) : {};
};
/** Overlays (sheet/pop) sit above pages, pages above the tab; the newest wins inside a tier. */
const TIER: Record<BackKind, number> = { tab: 0, page: 1, sheet: 2, pop: 2 };
const rank = (l: Layer) => TIER[l.kind] * 1e9 + l.seq;
const top = () => layers.reduce<Layer | undefined>((a, l) => (!a || rank(l) > rank(a) ? l : a), undefined);

function hashedDataLayer(): boolean {
  const layer = top();
  if (!layer || layer.kind === "sheet" || layer.kind === "pop") return false;
  const place = placeFromHash(window.location.hash);
  const topEntry = navStack[navStack.length - 1];
  return !!place && place.tab === "data" && place.data !== "list" && !!topEntry && samePlace(topEntry.place, place);
}

function sync() {
  timer = 0;
  if (skip > 0) return;
  const s = now();
  // A Data sub-view is already its own hash. A guard on that same hash makes Back pop the guard and leave the view open.
  if (layers.length > 0 && !s.fvBack && !hashedDataLayer()) {
    window.history.pushState({ ...s, fvBack: true, __TSR_index: (s.__TSR_index ?? 0) + 1 }, "", window.location.href);
  } else if (layers.length === 0 && s.fvBack) {
    const place = placeFromHash(window.location.hash);
    const topEntry = navStack[navStack.length - 1];
    const guardIsView = !!place && !!topEntry && samePlace(topEntry.place, place);
    if (guardIsView) {
      skip += 1;
      window.history.back();
    } else {
      const next = { ...s };
      delete next.fvBack;
      window.history.replaceState(next, "", window.location.href);
    }
  }
}
function schedule() {
  if (!timer) timer = window.setTimeout(sync, 0);
}

let navListener: ((place: Place) => void) | null = null;
let navStack: NavEntry[] = [];
let navHold = true;
let fromPop = false;

function replaceNav(entry: NavEntry, dropGuard = false) {
  const s = now();
  if (!dropGuard && window.location.hash === entry.hash && s.fvNav === entry.hash) return;
  const next: GuardState = { ...s, fvNav: entry.hash };
  if (dropGuard) delete next.fvBack;
  window.history.replaceState(next, "", entry.hash);
}

function pushNav(entry: NavEntry) {
  const s = now();
  const next: GuardState = { ...s, fvNav: entry.hash, __TSR_index: (s.__TSR_index ?? 0) + 1 };
  delete next.fvBack;
  window.history.pushState(next, "", entry.hash);
}

function syncNavFromLocation() {
  const place = placeFromHash(window.location.hash);
  if (!place) return;
  const next = normalizePlace(place);
  let idx = -1;
  for (let i = navStack.length - 1; i >= 0; i -= 1) {
    if (samePlace(navStack[i].place, next)) {
      idx = i;
      break;
    }
  }
  if (idx >= 0) navStack = navStack.slice(0, idx + 1);
  else navStack = [...navStack, { hash: hashFor(next), place: next }];
  navListener?.(next);
}

function onPop() {
  if (skip > 0) {
    skip -= 1;
    syncNavFromLocation();
    schedule();
    return;
  }
  const place = placeFromHash(window.location.hash);
  const topEntry = navStack[navStack.length - 1];
  const hashAgrees = !!place && !!topEntry && samePlace(topEntry.place, place) && window.location.hash === topEntry.hash;
  // A guard entry has the same hash as the view. Anything else is a real Back and the view follows it.
  if (hashAgrees && layers.length > 0) {
    top()?.close();
    schedule();
    return;
  }
  if (place) {
    fromPop = true;
    syncNavFromLocation();
    return;
  }
  if (!now().fvBack) {
    window.history.back();
    return;
  }
  schedule();
}

function onHash() {
  if (skip > 0 || layers.length > 0) return;
  const place = placeFromHash(window.location.hash);
  if (!place) return;
  const topEntry = navStack[navStack.length - 1];
  if (topEntry && samePlace(topEntry.place, place) && window.location.hash === topEntry.hash) return;
  syncNavFromLocation();
}

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return; // qa-D3: capture phase, see init
  const t = top();
  if (t && (t.kind === "sheet" || t.kind === "pop")) { e.preventDefault(); t.close(); }
}
/** qa-D3: a guard found at load (reload / auto-reload on Field, Data or an open sheet) is ADOPTED, never demoted:
 *  sync() keeps it while something is open, else steps back off it. Demoting it left a stray in-app entry. */
function init() {
  if (ready) return;
  ready = true;
  window.addEventListener("popstate", onPop);
  window.addEventListener("hashchange", onHash);
  window.addEventListener("keydown", onKey, true);
  schedule();
}

/** Adopt the URL hash (refresh) and keep later tab / Data-view changes on the same stack. */
export function installNav(listener: (place: Place) => void) {
  navListener = listener;
  init();
  navHold = true;
  const place = normalizePlace(placeFromHash(window.location.hash) ?? { tab: "home", data: "list" });
  const entry = { hash: hashFor(place), place };
  navStack = [entry];
  replaceNav(entry);
  listener(place);
  return () => {
    if (navListener === listener) navListener = null;
  };
}

/** Push the place that is already on screen. A Data sub-view closing steps back instead of stacking a new list. */
export function followNav(place: Place) {
  const next = normalizePlace(place);
  if (fromPop) {
    fromPop = false;
    const topEntry = navStack[navStack.length - 1];
    if (!topEntry || samePlace(topEntry.place, next)) return;
  }
  const held = navStack[navStack.length - 1];
  if (navHold) {
    if (held && samePlace(held.place, next)) navHold = false;
    return;
  }
  let stack = navStack;
  const open = stack[stack.length - 1];
  const leavingSubview = !!open && open.place.tab === "data" && open.place.data !== "list" && next.tab !== "data";
  if (leavingSubview) {
    const closed = navStep(stack, { tab: "data", data: "list" });
    stack = closed.action === "replace" ? [] : closed.stack;
  }
  const stepped = navStep(stack, next);
  if (stepped.action === "stay") return;
  if (stepped.action === "back") {
    const parent = stepped.stack[stepped.stack.length - 1];
    if (parent && window.location.hash === parent.hash && !now().fvBack) {
      navStack = stepped.stack;
      return;
    }
    navStack = stepped.stack;
    if (now().fvBack && parent && window.location.hash !== parent.hash) {
      skip += 1;
      window.history.go(-2);
      return;
    }
    window.history.back();
    return;
  }
  navStack = stepped.stack;
  const entry = navStack[navStack.length - 1];
  if (!entry) return;
  if (stepped.action === "replace" || leavingSubview) replaceNav(entry, leavingSubview);
  else pushNav(entry);
}

/** While `open`, Back (and Esc for sheet/pop) calls `close`: pass the same handler the X / Cancel button uses. */
export function useBackLayer(kind: BackKind, open: boolean, close: () => void) {
  const ref = useRef(close);
  useEffect(() => { ref.current = close; });
  useEffect(() => {
    if (!open) return;
    init();
    seq += 1;
    const layer: Layer = { kind, seq, close: () => ref.current() };
    layers.push(layer);
    schedule();
    return () => {
      const i = layers.indexOf(layer);
      if (i >= 0) layers.splice(i, 1);
      schedule();
    };
  }, [kind, open]);
}

/** Reload keeps the tab (not sheets): #home / #field / #stock / #apply / #plan / #soil / #data on the current entry. */
export function readTabHash<T extends string>(tabs: readonly T[]): T | null {
  const h = window.location.hash.slice(1);
  return tabs.find((t) => t === h) ?? null;
}
export function writeTabHash(tab: string) {
  init(); // qa-D3: listeners + guard check from the first render, even on Home with nothing open
  const hash = tab === "soil" ? "plan" : tab === "foliar" ? "apply" : tab;
  if (window.location.hash !== `#${hash}`) window.history.replaceState(window.history.state, "", `#${hash}`);
}
