const DEVICE_KEY = "fv.insight.unlocked";
const userKey = (userId: string) => `fv.insight.unlocked.${userId}`;

export function readInsightUnlocked(userId: string | undefined | null): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    if (localStorage.getItem(DEVICE_KEY) === "1") return true;
    if (userId && localStorage.getItem(userKey(userId)) === "1") return true;
    return false;
  } catch {
    return false;
  }
}

export function writeInsightUnlocked(userId: string | undefined | null, unlocked: boolean): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (unlocked) {
      localStorage.setItem(DEVICE_KEY, "1");
      if (userId) localStorage.setItem(userKey(userId), "1");
    } else {
      localStorage.removeItem(DEVICE_KEY);
      if (userId) localStorage.removeItem(userKey(userId));
    }
  } catch {
    /* ignore quota / private mode */
  }
}
