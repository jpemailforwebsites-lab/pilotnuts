export type BookRole = "viewer" | "editor" | "admin" | "owner";

export interface Member {
  userId: string;
  role: BookRole;
  isOwner?: boolean;
}

export function resolveOwner(members: Member[], currentUserId: string | null): Member[] {
  if (!members.length && currentUserId) {
    return [{ userId: currentUserId, role: "owner", isOwner: true }];
  }
  const hasOwner = members.some((m) => m.role === "owner" || m.isOwner);
  if (hasOwner) {
    return members.map((m) =>
      m.role === "owner" || m.isOwner ? { ...m, role: "owner", isOwner: true } : m,
    );
  }
  if (currentUserId) {
    const existing = members.find((m) => m.userId === currentUserId);
    if (existing) {
      return members.map((m) =>
        m.userId === currentUserId ? { ...m, role: "owner", isOwner: true } : m,
      );
    }
    return [...members, { userId: currentUserId, role: "owner", isOwner: true }];
  }
  return members;
}

export function canEdit(role: BookRole | undefined): boolean {
  return role === "editor" || role === "admin" || role === "owner";
}

export function canAdmin(role: BookRole | undefined): boolean {
  return role === "admin" || role === "owner";
}
