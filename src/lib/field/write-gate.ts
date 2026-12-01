/** Shown when a signed-in viewer taps a write control. */
export const VIEW_ONLY = "View only. Ask for editor access in Settings.";

/** Signed-out still writes on the phone. A signed-in viewer does not. */
export function viewerWrite(role: string | null | undefined, signedIn: boolean): { ok: true } | { ok: false; reason: typeof VIEW_ONLY } {
  if (signedIn && role === "viewer") return { ok: false, reason: VIEW_ONLY };
  return { ok: true };
}
