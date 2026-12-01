import { DEFAULT_SETTINGS, type BookSettings, type FieldDoc } from "./types.ts";

export type BookSeed = { settings: BookSettings; fields: FieldDoc[] };

/** A loader failed because the phone cannot reach the server. */
export function isUnreachable(err: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return /failed to fetch|networkerror|load failed|network request failed|the network connection was lost|offline/i.test(errorText(err));
}

export function emptyBook(): BookSeed {
  return { settings: DEFAULT_SETTINGS, fields: [] };
}

function errorText(err: unknown): string {
  if (!err) return "";
  if (typeof err === "string") return err;
  if (err instanceof Error) {
    const cause = "cause" in err ? errorText((err as Error & { cause?: unknown }).cause) : "";
    return `${err.name} ${err.message} ${cause}`;
  }
  return String(err);
}
