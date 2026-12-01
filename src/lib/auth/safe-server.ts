import { useEffect, useState } from "react";
import { hasGateSessionMarker } from "./gate-session-marker.ts";

const BEARER_KEY = "grok-auth.bearer-token";

function bearerPresent(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return !!window.sessionStorage.getItem(BEARER_KEY);
  } catch {
    return false;
  }
}

/** A real cookie session. Not the remembered fv.lastUser. */
export const CONFIRMED_SESSION_KEY = "fv.confirmedUser";

const listeners = new Set<() => void>();

function emitSignedIn(): void {
  for (const listener of listeners) listener();
}

export function readConfirmedUserId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const id = window.sessionStorage.getItem(CONFIRMED_SESSION_KEY);
    return id && id.trim() ? id : null;
  } catch {
    return null;
  }
}

/** Remember a session user id once useSession returns a real, non-dev user. */
export function noteConfirmedSession(userId: string): void {
  if (typeof window === "undefined" || !userId.trim()) return;
  try {
    if (window.sessionStorage.getItem(CONFIRMED_SESSION_KEY) === userId) return;
    window.sessionStorage.setItem(CONFIRMED_SESSION_KEY, userId);
  } catch {
    return;
  }
  emitSignedIn();
}

/** A confirmed empty session or a sign-out. A remembered user stays remembered. */
export function clearConfirmedSession(): void {
  if (typeof window === "undefined") return;
  try {
    if (!window.sessionStorage.getItem(CONFIRMED_SESSION_KEY)) return;
    window.sessionStorage.removeItem(CONFIRMED_SESSION_KEY);
  } catch {
    return;
  }
  emitSignedIn();
}

export function subscribeSignedIn(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True when a real session can call auth server functions. Sample and signed-out cannot. */
export function isSignedIn(): boolean {
  if (typeof window === "undefined") return false;
  if (bearerPresent()) return true;
  // Deployed gate sessions keep the marker. The session token itself is HttpOnly.
  if (hasGateSessionMarker()) return true;
  return readConfirmedUserId() !== null;
}

export function useSignedIn(): boolean {
  const [on, setOn] = useState(isSignedIn);
  useEffect(() => subscribeSignedIn(() => setOn(isSignedIn())), []);
  return on;
}

export function skipIfUnsigned<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  if (!isSignedIn()) return Promise.resolve(fallback);
  return fn().catch(() => fallback);
}
