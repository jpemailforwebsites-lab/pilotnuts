/** A save happened on a device store. No imports, so writers stay free of the server. */

type Listener = () => void;

const listeners = new Set<Listener>();

export function onDeviceWrite(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function noteDeviceWrite(): void {
  for (const listener of listeners) {
    try { listener(); } catch { /* one listener cannot block the save */ }
  }
}
