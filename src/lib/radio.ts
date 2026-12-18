// Walkie-talkie core: who may join / talk in which channel, LiveKit tokens, push-to-talk floor, revocation.
// Voice itself goes through LiveKit Cloud (WebRTC, Opus). One LiveKit room per channel: "radio-<id>".
// Env: LIVEKIT_URL (wss://<project>.livekit.cloud), LIVEKIT_API_KEY, LIVEKIT_API_SECRET — server only.
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import { db } from "@/lib/db";
import { can, getUserByToken, getVolunteerByToken, STAFF_COOKIE, VOL_COOKIE, type SessionUser } from "@/lib/auth";

/** Manages channels and access: super admin, or staff whose role has "Manage walkie-talkie". Never a volunteer-app session. */
export const canManageRadio = (u: SessionUser | null | undefined) => !!u && !u.volunteerId && !u.appAdmin && can(u, "radio", "manage");

/** Guard for the management APIs (staff cookie only). */
export async function radioManager(req: NextRequest) {
  const user = await getUserByToken(req.cookies.get(STAFF_COOKIE)?.value);
  if (!user) return { err: Response.json({ error: "Unauthorised" }, { status: 401 }) };
  if (!canManageRadio(user)) return { err: Response.json({ error: "Forbidden" }, { status: 403 }) };
  return { user };
}

export type Access = "talk" | "listen";
export type Level = "talk" | "listen" | "none";
export type Mode = "all" | "leaders" | "admin"; // who besides the super admin may use the radio

/** The person using the radio. Super admin = staff super, or a super admin's ADM-xxx app login. */
export type Who =
  | { kind: "super"; identity: string; name: string; role: string }
  | { kind: "leader" | "volunteer"; identity: string; name: string; role: string; volunteerId: number; department: string };

export const lkUrl = () => process.env.LIVEKIT_URL ?? "";
export const lkConfigured = () => !!(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET);
export const roomName = (channelId: number) => `radio-${channelId}`;
const channelOf = (room: string) => Number(room.replace(/^radio-/, "")) || null;

let rs: RoomServiceClient | null = null;
export function roomService() {
  if (!lkConfigured()) return null;
  return (rs ??= new RoomServiceClient(lkUrl().replace(/^ws/, "http"), process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!));
}

// ── Identity ─────────────────────────────────────────────────────────────────

/** ?as=app → the volunteer-app session; otherwise the staff session. A browser can hold both cookies. */
export async function radioUser(req: NextRequest): Promise<SessionUser | null> {
  const as = req.nextUrl.searchParams.get("as");
  return as === "app"
    ? getVolunteerByToken(req.cookies.get(VOL_COOKIE)?.value)
    : getUserByToken(req.cookies.get(STAFF_COOKIE)?.value);
}

export async function whoIs(user: SessionUser | null): Promise<Who | null> {
  if (!user) return null;
  if (user.appAdmin) return { kind: "super", identity: `adminapp-${user.email.replace("volunteer:", "")}`, name: user.name || "Super Admin", role: "Super Admin" };
  if (user.role === "super" || canManageRadio(user)) { // radio managers get the super admin's full radio access
    // email stays private: other clients only ever see this hash as the participant identity
    const h = crypto.createHash("sha256").update(user.email).digest("hex").slice(0, 12);
    return { kind: "super", identity: `admin-${h}`, name: user.name || user.email.split("@")[0], role: user.role === "super" ? "Super Admin" : "Radio Manager" };
  }
  if (!user.volunteerId) return null; // other staff: no radio
  return volunteerWho(user.volunteerId);
}

async function volunteerWho(id: number): Promise<Who | null> {
  const v = await db.volunteer.findUnique({ where: { id }, include: { department: { select: { name: true, isActive: true } } } });
  if (!v || !v.department.isActive) return null;
  return { kind: v.isLeader ? "leader" : "volunteer", identity: `vol-${v.id}`, name: v.name, role: v.isLeader ? "Leader" : "Volunteer", volunteerId: v.id, department: v.department.name };
}

// ── Settings & access ────────────────────────────────────────────────────────

export async function radioSettings() {
  const rows = await db.setting.findMany({ where: { key: { in: ["radio_enabled", "radio_access"] } } });
  const s = Object.fromEntries(rows.map(r => [r.key, r.value]));
  const access = (["all", "leaders", "admin"].includes(s.radio_access) ? s.radio_access : "all") as Mode;
  return { enabled: s.radio_enabled !== "0", access };
}
export type RadioSettings = Awaited<ReturnType<typeof radioSettings>>;

/** Radio open to this person at all? Super admin always; others need it on and their role let in. */
export function radioOpen(who: Who | null, s: RadioSettings) {
  if (!who) return false;
  if (who.kind === "super") return true;
  return s.enabled && (who.kind === "leader" ? s.access !== "admin" : s.access === "all");
}

type Chan = { id: number; adminVolunteerId: number | null; archived: boolean };

/** The one access rule. Admins (super admin, radio managers): every channel, always talk.
 *  Leaders and volunteers: only the channel the admin assigned them to (or one they're channel admin of),
 *  with the talk / listen-only they were given, and only while the radio is on and their role let in. */
export function accessFor(who: Who, ch: Chan, s: RadioSettings, member?: { canTalk: boolean } | null): Access | null {
  if (who.kind === "super") return "talk";
  if (!s.enabled || ch.archived) return null;
  const roleIn = who.kind === "leader" ? s.access !== "admin" : s.access === "all";
  if (!roleIn) return null;
  if (ch.adminVolunteerId === who.volunteerId) return "talk";
  return member ? (member.canTalk ? "talk" : "listen") : null;
}

/** Channels this person can join, with their access in each. */
export async function channelsFor(who: Who, s?: RadioSettings) {
  s ??= await radioSettings();
  await ensureDefaults();
  const vid = who.kind === "super" ? -1 : who.volunteerId;
  const chans = await db.radioChannel.findMany({
    where: { archived: false },
    orderBy: [{ priority: "desc" }, { order: "asc" }, { id: "asc" }],
    include: { members: { where: { volunteerId: vid }, select: { canTalk: true } } },
  });
  return chans.flatMap(c => {
    const access = accessFor(who, c, s, c.members[0]);
    return access ? [{ id: c.id, name: c.name, description: c.description, priority: c.priority, access }] : [];
  });
}

export async function accessIn(who: Who, channelId: number): Promise<Access | null> {
  const c = await db.radioChannel.findUnique({
    where: { id: channelId },
    include: { members: { where: { volunteerId: who.kind === "super" ? -1 : who.volunteerId }, select: { canTalk: true } } },
  });
  return c ? accessFor(who, c, await radioSettings(), c.members[0]) : null;
}

// Starter channels, once, so the radio works before anyone opens Manage
let seeded = false;
async function ensureDefaults() {
  if (seeded) return;
  if (await db.radioChannel.count() === 0) {
    await db.radioChannel.createMany({ data: [
      { name: "Emergency", description: "Emergencies only. Keep it clear.", leaders: "talk", volunteers: "listen", priority: true, order: 0, createdBy: "system" },
      { name: "General Communication", description: "Everyone on duty.", leaders: "talk", volunteers: "talk", order: 1, createdBy: "system" },
      { name: "Team Leaders", description: "Leaders and the control room.", leaders: "talk", volunteers: "none", order: 2, createdBy: "system" },
      { name: "Volunteer Coordination", description: "Shift changes, postings, breaks.", leaders: "talk", volunteers: "talk", order: 3, createdBy: "system" },
      { name: "Event Operations", description: "Stage, sound, parking, food.", leaders: "talk", volunteers: "none", order: 4, createdBy: "system" },
    ] });
  }
  seeded = true;
}

// ── LiveKit token ────────────────────────────────────────────────────────────

/** Join token: listen-only people can't publish at all; talkers may publish the microphone only. */
export async function joinToken(who: Who, channelId: number, access: Access) {
  const at = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, {
    identity: who.identity, name: who.name, ttl: "6h",
    metadata: JSON.stringify({ role: who.role, department: who.kind === "super" ? null : who.department }),
  });
  at.addGrant({
    room: roomName(channelId), roomJoin: true, canSubscribe: true, canPublishData: false,
    canPublish: access === "talk", canPublishSources: access === "talk" ? [TrackSource.MICROPHONE] : [],
    canUpdateOwnMetadata: false,
  });
  return at.toJwt();
}

// ── Push-to-talk floor (half-duplex: one talker per channel) ─────────────────
// ponytail: in-memory per server process — right for one PM2 instance; move to Redis if scaled out.
const FLOOR_MS = 15_000; // talker renews every 5 s; a dropped phone frees the floor within 15 s
const floors = ((globalThis as unknown as { radioFloors?: Map<number, { identity: string; name: string; until: number }> }).radioFloors ??= new Map());

// Messages recorded while someone else talked wait here, first come first served; a waiter re-asks every second.
const WAIT_MS = 5_000; // a waiter not heard from for 5 s (phone gone) drops out of the line
type Waiter = { identity: string; name: string; seen: number };
const lines: Map<number, Waiter[]> = ((globalThis as unknown as { radioLines?: Map<number, Waiter[]> }).radioLines ??= new Map());

/** "take" (live talk, also renews) or queued = true (a recorded message waiting its turn). */
export function takeFloor(channelId: number, who: Who, queued = false): { ok: true } | { ok: false; holder: string; position?: number } {
  const now = Date.now(), cur = floors.get(channelId);
  const line = (lines.get(channelId) ?? []).filter(w => now - w.seen < WAIT_MS);
  lines.set(channelId, line);
  const grant = () => {
    const i = line.findIndex(w => w.identity === who.identity);
    if (i >= 0) line.splice(i, 1);
    floors.set(channelId, { identity: who.identity, name: who.name, until: now + FLOOR_MS });
    return { ok: true as const };
  };
  const busy = cur && cur.until > now;
  if (busy && cur.identity === who.identity) return grant(); // renewal
  if (who.kind === "super" && !queued) return grant();       // control room breaks in over anyone
  if (queued) {
    const me = line.find(w => w.identity === who.identity);
    if (me) me.seen = now; else line.push({ identity: who.identity, name: who.name, seen: now });
  }
  const position = queued ? line.findIndex(w => w.identity === who.identity) + 1 : undefined;
  if (busy) return { ok: false, holder: cur.name, position };
  if (line.length && line[0].identity !== who.identity) return { ok: false, holder: line[0].name, position }; // a waiting message goes first
  return grant();
}
export function releaseFloor(channelId: number, who: Who) {
  if (floors.get(channelId)?.identity === who.identity) floors.delete(channelId);
  const line = lines.get(channelId); // gave up waiting (left the channel): out of the line
  if (line) lines.set(channelId, line.filter(w => w.identity !== who.identity));
}
export function floorHolder(channelId: number) {
  const f = floors.get(channelId);
  return f && f.until > Date.now() ? f.name : null;
}

// ── Presence ─────────────────────────────────────────────────────────────────

let onlineCache: { at: number; counts: Map<number, number> } | null = null;
/** People connected per channel (LiveKit), cached 4 s so many phones polling cost one API call. */
export async function onlineCounts(): Promise<Map<number, number>> {
  if (onlineCache && Date.now() - onlineCache.at < 4000) return onlineCache.counts;
  const svc = roomService();
  const counts = new Map<number, number>();
  if (svc) {
    const rooms = await svc.listRooms().catch(() => []);
    for (const r of rooms) { const id = channelOf(r.name); if (id) counts.set(id, r.numParticipants); }
  }
  onlineCache = { at: Date.now(), counts };
  return counts;
}

// ── Revocation ───────────────────────────────────────────────────────────────

/** After any permission change: re-check everyone connected; kick who lost access, switch talk ↔ listen. */
export async function resyncRadio(onlyChannelId?: number) {
  const svc = roomService();
  if (!svc) return;
  try {
    const s = await radioSettings();
    const rooms = (await svc.listRooms()).filter(r => r.name.startsWith("radio-") && (!onlyChannelId || r.name === roomName(onlyChannelId)));
    for (const r of rooms) {
      const id = channelOf(r.name)!;
      const ch = await db.radioChannel.findUnique({ where: { id }, include: { members: true } });
      for (const p of await svc.listParticipants(r.name)) {
        if (!p.identity.startsWith("vol-")) continue; // super admin keeps access whatever changes
        const who = await volunteerWho(Number(p.identity.slice(4)));
        const access = who && ch ? accessFor(who, ch, s, ch.members.find(m => m.volunteerId === (who as { volunteerId: number }).volunteerId)) : null;
        if (!access) { await svc.removeParticipant(r.name, p.identity).catch(() => {}); continue; }
        const talk = access === "talk";
        if (p.permission?.canPublish !== talk)
          await svc.updateParticipant(r.name, p.identity, { permission: { canSubscribe: true, canPublish: talk, canPublishData: false, canPublishSources: talk ? [TrackSource.MICROPHONE] : [] } }).catch(() => {});
      }
    }
    onlineCache = null;
  } catch (e) { console.error("[radio] resync failed:", (e as Error).message); }
}

/** Channel deleted / archived: end the LiveKit room so nobody stays connected. */
export async function closeRoom(channelId: number) {
  await roomService()?.deleteRoom(roomName(channelId)).catch(() => {});
  floors.delete(channelId);
  onlineCache = null;
}
