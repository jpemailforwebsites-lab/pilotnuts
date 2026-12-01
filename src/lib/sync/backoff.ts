/** Wait after a failed /api/sync. Doubles from 1s and caps at 60s. */
export function syncBackoffMs(failures: number): number {
  const n = Math.max(1, Math.floor(failures));
  const step = Math.min(16, n - 1);
  return Math.min(60_000, 1000 * 2 ** step);
}

export type SyncWait = { failures: number; wait: number };

/**
 * Next delay for the field sync loop.
 * Offline does not post and does not drop the queue; an online event resets failures.
 * A failed request doubles from 1s up to 60s. A success clears the wait.
 * Pending ops after a success still drain, but a failure never retries at 700ms.
 */
export function afterSync(input: {
  onLine: boolean;
  pending: number;
  failed: boolean;
  failures: number;
}): SyncWait {
  if (!input.onLine) return { failures: input.failures, wait: 60_000 };
  if (input.failed) {
    const failures = input.failures + 1;
    return { failures, wait: syncBackoffMs(failures) };
  }
  return { failures: 0, wait: input.pending > 0 ? 1_000 : 60_000 };
}

/**
 * Full jitter. `failures` is 1-based.
 * wait is in [0.5, 1] × min(cap, 2s × 2^failures).
 */
export function jitterBackoffMs(failures: number, cap: number, rand: () => number = Math.random): number {
  const n = Math.max(1, Math.floor(failures));
  const factor = 0.5 + rand() * 0.5;
  const base = Math.min(cap, 2_000 * 2 ** n);
  return Math.round(factor * base);
}
