/** FX-7: the user fields that make up a signed-in identity. Dependency-free so node:test can load it. */
export type StableUserFields = {
  id: string;
  displayName: string | null;
  primaryEmail: string | null;
  profileImageUrl: string | null;
  isDevFallback: boolean;
};

/** FX-7: keep the previous user object while every field is unchanged, so effects keyed on it don't re-run on each render. */
export function stableAppUser<T extends StableUserFields>(prev: T | null, next: T | null): T | null {
  if (!prev || !next) return next;
  if (
    prev.id === next.id &&
    prev.displayName === next.displayName &&
    prev.primaryEmail === next.primaryEmail &&
    prev.profileImageUrl === next.profileImageUrl &&
    prev.isDevFallback === next.isDevFallback
  ) {
    return prev;
  }
  return next;
}
