type MappedRole = {
  role?: string;
  eventStatus?: string | null;
  demotedFrom?: string | null;
};

const ENDED_EVENT_STATUSES = ["completed", "cancelled"];

/**
 * A contestant of an event still running. Participant roles left over from finished events,
 * or that are really a judge/mentor role shown as participant (`demotedFrom`), do not count.
 */
export function isActiveContestantRole(role: MappedRole): boolean {
  return role.role === "participant"
    && !role.demotedFrom
    && !ENDED_EVENT_STATUSES.includes(String(role.eventStatus || ""));
}

/**
 * Where a judge or mentor lands: straight into their page when they hold one of the two roles,
 * the role picker when they hold both, null when they hold neither.
 */
export function expertHomePath(roles: MappedRole[] = []): string | null {
  const isJudge = roles.some((role) => role.role === "judge");
  const isMentor = roles.some((role) => role.role === "mentor");
  if (isJudge && isMentor) return "/expert/dashboard";
  if (isJudge) return "/expert/projects";
  if (isMentor) return "/expert/mentored-teams";
  return null;
}

/**
 * The expert page a user belongs on instead of the contestant portal: set for a judge or
 * mentor (for example one whose access was revoked and then granted again) who does not
 * also compete in a running event.
 */
export function expertRedirectFromContestantPortal(user: any, roles: MappedRole[] = []): string | null {
  if (!user || user.isSystemAdmin) return null;
  if (roles.some(isActiveContestantRole)) return null;
  return expertHomePath(roles);
}
