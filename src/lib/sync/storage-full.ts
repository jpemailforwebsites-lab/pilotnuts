/** Phone storage refused a write. The in-memory rows stay. The banner reads this flag. */
let full = false;

export function storageIsFull(): boolean {
  return full;
}

export function markStorageFull(): void {
  full = true;
  if (typeof window !== "undefined") window.dispatchEvent(new Event("fv-storage-full"));
}

export function clearStorageFull(): void {
  if (!full) return;
  full = false;
  if (typeof window !== "undefined") window.dispatchEvent(new Event("fv-storage-full"));
}

export function storageFullMessage(): string {
  return "Storage full. Sends and stock on this phone are still here.";
}
