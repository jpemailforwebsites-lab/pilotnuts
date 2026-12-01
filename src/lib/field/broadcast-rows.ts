/** Display filter shared by the Overview card and the Condition Broadcast list. */
export function broadcastTips<T extends { id: string }>(
  items: readonly T[],
  dismissed: readonly string[],
  zoneId: string,
): T[] {
  return items.filter((item) => !dismissed.includes(`amend:${zoneId}:${item.id}`)).slice(0, 2);
}
