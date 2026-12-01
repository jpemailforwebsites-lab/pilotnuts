import { useEffect, useState } from "react";
import { getBearerToken } from "@/lib/auth/client";
import { clearConfirmedSession, noteConfirmedSession } from "@/lib/auth/safe-server";
import { safeGetSession } from "@/lib/auth/safe-session";
import { useCurrentUserState, type AppUser } from "@/lib/auth/use-current-user";
import { ensureDevice } from "@/lib/sync/local";
import type { BookRole } from "./types.ts";
import { switchLiveAccount } from "./account-scope.ts";

const USER_KEY = "fv.lastUser";
const ROLE_KEY = "fv.lastRole";

type StoredUser = {
  id: string;
  displayName: string | null;
  primaryEmail: string | null;
  profileImageUrl: string | null;
};

function readJson<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function readDeviceUser(): AppUser | null {
  const stored = readJson<StoredUser>(USER_KEY);
  if (!stored?.id) return null;
  return {
    id: stored.id,
    displayName: stored.displayName ?? null,
    primaryEmail: stored.primaryEmail ?? null,
    profileImageUrl: stored.profileImageUrl ?? null,
    isDevFallback: false,
  };
}

export function writeDeviceUser(user: AppUser): void {
  if (typeof window === "undefined" || user.isDevFallback) return;
  const stored: StoredUser = {
    id: user.id,
    displayName: user.displayName,
    primaryEmail: user.primaryEmail,
    profileImageUrl: user.profileImageUrl,
  };
  try { window.localStorage.setItem(USER_KEY, JSON.stringify(stored)); } catch { /* private mode */ }
}

export function readDeviceRole(): BookRole | null {
  if (typeof window === "undefined") return null;
  try {
    const role = window.localStorage.getItem(ROLE_KEY);
    return role === "admin" || role === "editor" || role === "viewer" ? role : null;
  } catch {
    return null;
  }
}

export function writeDeviceRole(role: BookRole): void {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(ROLE_KEY, role); } catch { /* private mode */ }
}

/** A real sign-out. A failed session check must not call this. */
export function clearDeviceUser(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(USER_KEY);
    window.localStorage.removeItem(ROLE_KEY);
    clearConfirmedSession();
  } catch { /* private mode */ }
}

/**
 * The signed-in person, even when the session request cannot leave the phone.
 * The remembered person is applied after mount so the server and the first
 * client render agree. A confirmed empty session still means signed out.
 */
export function useFieldUser() {
  const session = useCurrentUserState();
  const [checkedOut, setCheckedOut] = useState(false);
  const [deviceUser, setDeviceUser] = useState<AppUser | null>(null);
  const [deviceReady, setDeviceReady] = useState(false);
  const [cookieUser, setCookieUser] = useState<AppUser | null>(null);

  useEffect(() => {
    setDeviceUser(readDeviceUser());
    setDeviceReady(true);
  }, []);

  useEffect(() => {
    if (!session.user || session.user.isDevFallback) return;
    writeDeviceUser(session.user);
    noteConfirmedSession(session.user.id);
    setDeviceUser(session.user);
    setCookieUser(null);
    setCheckedOut(false);
    void ensureDevice();
  }, [session.user?.id]);

  useEffect(() => {
    // Auth-off preview still has a real Better Auth cookie (test sign-in).
    // The dev fallback never calls useSession, so confirm that cookie here.
    if (!session.user?.isDevFallback) return;
    let dead = false;
    void fetch("/api/auth/get-session", { credentials: "include" })
      .then(async (res) => {
        if (dead || !res.ok) return;
        const body = await res.json().catch(() => null) as {
          user?: { id?: string; name?: string | null; email?: string | null; image?: string | null };
        } | null;
        const id = body?.user?.id?.trim() ?? "";
        if (!id || id === "dev-user") return;
        const real: AppUser = {
          id,
          displayName: body?.user?.name ?? null,
          primaryEmail: body?.user?.email ?? null,
          profileImageUrl: body?.user?.image ?? null,
          isDevFallback: false,
        };
        noteConfirmedSession(id);
        writeDeviceUser(real);
        if (!dead) {
          setCookieUser(real);
          setCheckedOut(false);
        }
        void ensureDevice();
      })
      .catch(() => undefined);
    return () => { dead = true; };
  }, [session.user?.id, session.user?.isDevFallback]);

  useEffect(() => {
    if (session.user || session.isPending) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    let dead = false;
    void safeGetSession().then(async (result) => {
      if (dead) return;
      if (getBearerToken()) {
        if (!result || result.error || result.data?.user?.id) return;
        switchLiveAccount("");
        clearDeviceUser();
        setDeviceUser(null);
        setCookieUser(null);
        setCheckedOut(true);
        return;
      }
      // Cookie sessions have no bearer. safeGetSession does not call the network
      // in that case, so confirm an empty session here. A failed check stays signed in.
      const res = await fetch("/api/auth/get-session", { credentials: "include" }).catch(() => null);
      if (dead || !res?.ok) return;
      const body = await res.json().catch(() => null) as { user?: { id?: string } } | null;
      if (!body?.user?.id) {
        switchLiveAccount("");
        clearDeviceUser();
        setDeviceUser(null);
        setCookieUser(null);
        setCheckedOut(true);
      }
    }).catch(() => undefined);
    return () => { dead = true; };
  }, [session.user?.id, session.isPending]);

  if (cookieUser) return { user: cookieUser, isPending: false };
  if (session.user) return session;
  if (!deviceReady) return { user: null, isPending: true };
  if (checkedOut) return session;
  if (deviceUser) return { user: deviceUser, isPending: false };
  return session;
}
