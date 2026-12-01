import { jitterBackoffMs } from "./backoff.ts";
import { shouldAttemptSync } from "./drain.ts";

/** Field sync, the 5a outbox, stock, sends, device records, and (later) role. */
export type SyncTaskName = "field" | "outbox" | "stock" | "sends" | "device" | "role" | "stages";

export type TaskResult = {
  ok?: boolean;
  /** Field ops still queued, or a background loop has more to send. */
  pending?: boolean;
  errorKind?: string;
  status?: number | string;
  /** navigator.onLine is false. Do not arm this task. */
  offline?: boolean;
  /**
   * Wait this long after a failure instead of the jitter backoff.
   * Failures still increment, so a kick does not cut the wait short.
   */
  retryIn?: number;
};

export type TaskView = {
  running: boolean;
  failures: number;
  nextAt: number;
  runs: number;
  maxConcurrent: number;
};

export type SyncDebug = {
  tasks: Record<string, TaskView>;
  timers: number;
};

type Task = {
  name: SyncTaskName;
  run: () => Promise<TaskResult | void> | TaskResult | void;
  interval: number;
  pendingInterval: number;
  cap: number;
  running: boolean;
  again: boolean;
  failures: number;
  runs: number;
  maxConcurrent: number;
  nextAt: number;
  timer: number;
  lastSig: string;
  inflight: number;
};

const tasks = new Map<SyncTaskName, Task>();
/** FX-7: per name, the task object whose run is in flight. One run per name at a time, across re-registration. */
const inFlight = new Map<SyncTaskName, Task>();
const PROBE_MS = 120_000;
let probeTimer = 0;
let listening = false;
let lineOverride: boolean | null = null;
let confirmedOffline = false;
let probeDepth = 0;

export type TaskSpec = {
  name: SyncTaskName;
  run: () => Promise<TaskResult | void> | TaskResult | void;
  interval: number;
  cap: number;
  pendingInterval?: number;
  startIn?: number;
};

function debugOn(): boolean {
  try {
    return import.meta.env.PROD !== true;
  } catch {
    return true;
  }
}

function lineOn(): boolean {
  if (lineOverride !== null) return lineOverride;
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

/** True once the scheduler has confirmed the browser is offline. A direct flush still posts until then. */
export function flushHeld(): boolean {
  return confirmedOffline;
}

export function inSyncProbe(): boolean {
  return probeDepth > 0;
}

export function taskFailures(name: SyncTaskName): number {
  return tasks.get(name)?.failures ?? 0;
}

function timerCount(): number {
  let n = probeTimer ? 1 : 0;
  for (const task of tasks.values()) if (task.timer) n += 1;
  return n;
}

function publishDebug(): void {
  if (!debugOn() || typeof globalThis === "undefined") return;
  const view: SyncDebug = { tasks: {}, timers: timerCount() };
  for (const task of tasks.values()) {
    view.tasks[task.name] = {
      running: task.running,
      failures: task.failures,
      nextAt: task.nextAt,
      runs: task.runs,
      maxConcurrent: task.maxConcurrent,
    };
  }
  (globalThis as { __fvSync?: SyncDebug }).__fvSync = view;
}

function disarm(task: Task): void {
  if (task.timer) {
    clearTimeout(task.timer);
    task.timer = 0;
  }
  task.nextAt = 0;
}

function clearProbe(): void {
  if (!probeTimer) return;
  clearTimeout(probeTimer);
  probeTimer = 0;
}

function armProbe(): void {
  if (lineOn() || tasks.size === 0 || probeTimer) return;
  probeTimer = setTimeout(() => {
    probeTimer = 0;
    if (tasks.size === 0) {
      publishDebug();
      return;
    }
    if (lineOn()) {
      // FX-10: the line came back without an `online` event. Re-arm every task, exactly as `online` does.
      noteOnline();
      return;
    }
    if (shouldAttemptSync(false)) {
      for (const task of [...tasks.values()]) void execute(task, true);
    }
    armProbe();
    publishDebug();
  }, PROBE_MS) as unknown as number;
  publishDebug();
}

function arm(task: Task, wait: number): void {
  if (!tasks.has(task.name)) return;
  if (!lineOn()) {
    disarm(task);
    confirmedOffline = true;
    armProbe();
    publishDebug();
    return;
  }
  confirmedOffline = false;
  clearProbe();
  disarm(task);
  const delay = Math.max(0, Math.round(wait));
  task.nextAt = Date.now() + delay;
  task.timer = setTimeout(() => {
    task.timer = 0;
    task.nextAt = 0;
    void execute(task, false);
  }, delay) as unknown as number;
  publishDebug();
}

async function execute(task: Task, probe: boolean): Promise<void> {
  if (!tasks.has(task.name)) return;
  if (task.running) {
    task.again = true;
    return;
  }
  const holder = inFlight.get(task.name);
  if (holder && holder !== task) return; // FX-7: the holder re-arms the newest task when its run settles
  if (!probe && !lineOn()) {
    confirmedOffline = true;
    disarm(task);
    armProbe();
    publishDebug();
    return;
  }
  task.running = true;
  inFlight.set(task.name, task);
  task.inflight += 1;
  task.maxConcurrent = Math.max(task.maxConcurrent, task.inflight);
  task.runs += 1;
  if (probe) probeDepth += 1;
  let result: TaskResult = { ok: true };
  try {
    const raw = await task.run();
    if (raw && typeof raw === "object") result = raw;
  } catch {
    result = { ok: false, errorKind: "throw", status: 0 };
  } finally {
    task.inflight = Math.max(0, task.inflight - 1);
    if (probe) probeDepth = Math.max(0, probeDepth - 1);
    task.running = false;
    if (inFlight.get(task.name) === task) inFlight.delete(task.name);
  }
  const current = tasks.get(task.name);
  if (current && current !== task) {
    arm(current, 0);
    return;
  }
  if (tasks.get(task.name) !== task) return;
  const follow = task.again;
  task.again = false;
  if (result.offline || !lineOn()) {
    confirmedOffline = true;
    disarm(task);
    armProbe();
    publishDebug();
    return;
  }
  let wait: number;
  if (result.ok !== false) {
    task.failures = 0;
    task.lastSig = "";
    wait = result.pending ? task.pendingInterval : task.interval;
    if (follow) wait = 1_000;
  } else {
    const sig = `${task.name}|${result.errorKind ?? "error"}|${String(result.status ?? "")}`;
    task.lastSig = sig;
    task.failures += 1;
    const asked = typeof result.retryIn === "number" && Number.isFinite(result.retryIn) ? Math.max(0, Math.round(result.retryIn)) : null;
    wait = asked != null ? asked : jitterBackoffMs(task.failures, task.cap);
    if (follow) wait = Math.max(wait, 1_000);
  }
  arm(task, wait);
}

function bindListeners(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("online", () => noteOnline());
  window.addEventListener("offline", () => noteOffline());
  window.addEventListener("focus", () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    kick("field");
    kick("device"); // FX-10
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") return;
    kick("field");
    kick("device"); // FX-10
  });
}

export function registerTask(spec: TaskSpec): () => void {
  const prev = tasks.get(spec.name);
  if (prev) disarm(prev);
  const task: Task = {
    name: spec.name,
    run: spec.run,
    interval: spec.interval,
    pendingInterval: spec.pendingInterval ?? spec.interval,
    cap: spec.cap,
    running: false,
    again: false,
    failures: 0,
    runs: 0,
    maxConcurrent: 0,
    nextAt: 0,
    timer: 0,
    lastSig: "",
    inflight: 0,
  };
  tasks.set(spec.name, task);
  bindListeners();
  if (lineOn()) arm(task, spec.startIn ?? 0);
  else {
    confirmedOffline = true;
    armProbe();
  }
  return () => {
    if (tasks.get(spec.name) !== task) return;
    disarm(task);
    tasks.delete(spec.name);
    if (tasks.size === 0) clearProbe();
    publishDebug();
  };
}

/** One follow-up if a run is already in flight. Does not reset a failure backoff. */
export function kick(name: SyncTaskName): void {
  const task = tasks.get(name);
  if (!task || !lineOn()) return;
  if (task.running) {
    task.again = true;
    publishDebug();
    return;
  }
  if (task.failures > 0) return;
  arm(task, 0);
}

export function noteOnline(): void {
  confirmedOffline = false;
  clearProbe();
  for (const task of tasks.values()) {
    task.failures = 0;
    task.lastSig = "";
    arm(task, 0);
  }
  publishDebug();
}

export function noteOffline(): void {
  confirmedOffline = true;
  for (const task of tasks.values()) disarm(task);
  if (tasks.size > 0) armProbe();
  else clearProbe();
  publishDebug();
}

/**
 * First identical failure returns false so the caller can record it.
 * The same task + kind + status after that returns true: write nothing, set no state.
 */
export function seenFailure(name: SyncTaskName, kind: string, status: number | string = ""): boolean {
  const task = tasks.get(name);
  if (!task) return false;
  const sig = `${name}|${kind}|${String(status)}`;
  if (task.lastSig === sig) return true;
  task.lastSig = sig;
  return false;
}

export function clearFailure(name: SyncTaskName): void {
  const task = tasks.get(name);
  if (!task) return;
  task.lastSig = "";
}

/** Tests only. `null` clears the override without firing online or offline. */
export function setLineForTest(value: boolean | null): void {
  lineOverride = value;
  if (value === false) noteOffline();
  else if (value === true) noteOnline();
  else confirmedOffline = false;
}

export function resetSchedulerForTest(): void {
  for (const task of tasks.values()) disarm(task);
  tasks.clear();
  inFlight.clear();
  clearProbe();
  confirmedOffline = false;
  lineOverride = null;
  probeDepth = 0;
  publishDebug();
}

export function syncDebug(): SyncDebug {
  publishDebug();
  return (globalThis as { __fvSync?: SyncDebug }).__fvSync ?? { tasks: {}, timers: timerCount() };
}
