// Accommodation rules shared by API, UI and the self-check. No imports: client-safe.

export type Gender = "male" | "female" | "family" | "any";
export const GENDERS: Gender[] = ["male", "female", "family", "any"];
export const STATUSES = ["pending", "proposed", "allotted", "checked_in", "checked_out", "rejected"] as const;
export type Status = (typeof STATUSES)[number];
/** Statuses that hold beds. Checked-out frees them. */
export const HOLDS_BEDS: Status[] = ["proposed", "allotted", "checked_in"];

type Group = { male: number; female: number; children: number; senior: number; specialNeeds?: boolean };

/** Children share a parent's bed. A group always needs at least one bed. */
export const bedsNeeded = (g: Group) => Math.max(1, g.male + g.female + g.senior);

/** Men only → male, women only → female, anything mixed (or with children / seniors) → family. */
export function groupKind(g: Group): Exclude<Gender, "any"> {
  if (g.children === 0 && g.senior === 0) {
    if (g.female === 0 && g.male > 0) return "male";
    if (g.male === 0 && g.female > 0) return "female";
  }
  return "family";
}

/** Room accepts the group: its own kind, or an "any" room. */
export const roomFits = (room: Gender, kind: Exclude<Gender, "any">) => room === "any" || room === kind;

export type PlanRoom = { id: number; building: number; beds: number; free: number; gender: Gender; accessible: boolean; order: number; dorm: boolean; empty: boolean };
export type PlanRequest = Group & { id: number };
export type Piece = { roomId: number; beds: number };

/** Beds a group can take: a dormitory shares beds; a private room goes only to one group, and only while empty. */
const avail = (r: PlanRoom, free: Map<number, number>, taken: Set<number>) =>
  r.dorm ? free.get(r.id)! : taken.has(r.id) || !r.empty ? 0 : r.beds;

/**
 * Auto-assign: requests in the given order (oldest first).
 * 1. Whole group in one room — best fit (least free beds that still fits) so rooms fill up.
 * 2. Else split: same building if one can hold the group (fewest rooms), else across buildings.
 *    Biggest rooms first so the group is in as few rooms as possible.
 * Seniors / special needs → accessible rooms first. null = not enough beds anywhere.
 */
export function planAssign(rs: PlanRoom[], requests: PlanRequest[]): Map<number, Piece[] | null> {
  const free = new Map(rs.map(r => [r.id, r.free]));
  const taken = new Set<number>(); // private rooms given out in this run
  const out = new Map<number, Piece[] | null>();
  for (const req of requests) {
    const need = bedsNeeded(req), kind = groupKind(req);
    const wantsAccess = req.senior > 0 || !!req.specialNeeds;
    const ok = rs.filter(r => roomFits(r.gender, kind) && avail(r, free, taken) > 0);
    const a = (r: PlanRoom) => avail(r, free, taken);
    const accessFirst = (x: PlanRoom, y: PlanRoom) => (wantsAccess ? Number(y.accessible) - Number(x.accessible) : 0);

    let plan: Piece[] | null = null;
    const whole = ok.filter(r => a(r) >= need);
    const wholePool = wantsAccess && whole.some(r => r.accessible) ? whole.filter(r => r.accessible) : whole;
    const best = wholePool.sort((x, y) => a(x) - a(y) || x.order - y.order || x.id - y.id)[0];
    if (best) plan = [{ roomId: best.id, beds: need }];
    else {
      const fill = (pool: PlanRoom[]) => {
        const sorted = [...pool].sort((x, y) => accessFirst(x, y) || a(y) - a(x) || x.order - y.order || x.id - y.id);
        const pieces: Piece[] = [];
        let left = need;
        for (const r of sorted) { if (!left) break; const n = Math.min(left, a(r)); pieces.push({ roomId: r.id, beds: n }); left -= n; }
        return left ? null : pieces;
      };
      const perBuilding = [...new Set(ok.map(r => r.building))]
        .map(b => fill(ok.filter(r => r.building === b)))
        .filter((p): p is Piece[] => !!p)
        .sort((x, y) => x.length - y.length);
      plan = perBuilding[0] ?? fill(ok);
    }
    out.set(req.id, plan);
    for (const p of plan ?? []) {
      free.set(p.roomId, free.get(p.roomId)! - p.beds);
      if (!rs.find(r => r.id === p.roomId)!.dorm) taken.add(p.roomId);
    }
  }
  return out;
}

/** "{name}" style placeholders; unknown ones are left as typed. */
export const fillTemplate = (tpl: string, vars: Record<string, string>) =>
  tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? vars[k] : m));

export const DEFAULT_ALLOT_TPL =
  "Namaskar {name} 🙏\n\nYour accommodation is confirmed.\n\n🏠 {building}\n🛏 Room: {room}\n📍 {address}\n{map}\n📞 Contact: {contact}\n\nPlease show this message at the accommodation desk.\n\nJai Guru!";
export const DEFAULT_REJECT_TPL =
  "Namaskar {name} 🙏\n\nWe are sorry — accommodation is fully booked and we could not arrange a room for you this time.\n\nJai Guru!";
