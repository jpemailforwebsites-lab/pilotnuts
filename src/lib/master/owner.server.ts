import { MASTER_OWNER_EMAIL } from "./gate.ts";

/** Server only. Never import this from a component or a route file. */
export function masterOwnerEmail(): string {
  return MASTER_OWNER_EMAIL;
}
