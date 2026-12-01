export const VINE_FILL = {
  live: "#5FA85A",
  dead: "#D4534A",
  baby: "#5B8FD4",
  stunted: "#E0B15A",
  vacant: "#8A948B",
  black: "#161616",
} as const;

/** Known classes use their fill. A future unknown state paints as Empty and stays stored. */
export function vinePaint(state: string): string {
  if (state === "live" || state === "dead" || state === "baby" || state === "stunted" || state === "black") return VINE_FILL[state];
  return VINE_FILL.vacant;
}
