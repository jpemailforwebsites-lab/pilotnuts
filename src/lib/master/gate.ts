/**
 * MP-1 owner gate. Pure: the caller passes the session user's verified email.
 * Fails closed: null, blank, or non-matching email means nobody is the owner.
 * Case-insensitive. This is not the farm "owner"/admin role. Farm roles grant nothing on /master.
 */
export const MASTER_OWNER_EMAIL = "jpemailforwebsites@gmail.com";

export function isMasterOwner(email: string | null | undefined): boolean {
  const user = typeof email === "string" ? email.trim().toLowerCase() : "";
  return user.length > 0 && user === MASTER_OWNER_EMAIL;
}
