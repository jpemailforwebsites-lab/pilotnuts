import { authClient, getBearerToken } from "./client";

export async function safeGetSession() {
  if (typeof window === "undefined") return { data: null, error: null };
  const hasToken = Boolean(getBearerToken());
  if (!hasToken) {
    return { data: null, error: null };
  }
  try {
    return await authClient.getSession();
  } catch (error) {
    return { data: null, error };
  }
}
