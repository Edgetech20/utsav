// The 3 lead positions a department can have, one person each. All three get the same lead powers (isLeader).
export const LEAD_ROLES = ["Team Leader", "Deputy Leader", "Assistant"] as const;

/** Position title, or null for a plain volunteer. A leader with no rank was set before ranks existed = Team Leader. */
export function leadTitle(v: { isLeader: boolean; leadRank?: number | null }): string | null {
  return v.isLeader ? LEAD_ROLES[(v.leadRank ?? 1) - 1] ?? LEAD_ROLES[0] : null;
}
