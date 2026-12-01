/** True when at least one queued op is not held, i.e. edits are waiting to send. */
export function reconnectOnVisible(ops: readonly { held?: boolean }[]): boolean {
  return ops.some((op) => op.held !== true);
}
