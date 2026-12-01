// Server-side surveillance helpers (DB). Pure rules live in ./surveillance.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import {
  stepLevel, pctOf, fill, ALARM_KINDS, OFFLINE_MS, STALE_MS, DEFAULT_ALERT_TPL,
  type AlarmKind, type Level,
} from "@/lib/surveillance";

export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");
export const newKey = () => `surv_${randomBytes(24).toString("base64url")}`;
export const newToken = () => randomBytes(9).toString("base64url"); // 12 chars, in volunteer links

/** True when the request carries the built-in people counter's key (see survWorker.ts). */
export function isWorker(req: Request) {
  const key = Buffer.from(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "");
  const want = Buffer.from(process.env.SURV_WORKER_KEY ?? "");
  return want.length > 0 && key.length === want.length && timingSafeEqual(key, want);
}

/** Public address for volunteer links (BASE_URL in production; the request origin in dev). */
export const publicUrl = (path: string, origin: string) => new URL(path, process.env.BASE_URL || origin).toString();

export async function getSetting(key: string) {
  return (await db.setting.findUnique({ where: { key } }))?.value ?? "";
}

/** WhatsApp through the bot queue, tagged so the module's log shows it. */
export async function queueWa(to: string, name: string, message: string) {
  const digits = to.replace(/\D/g, "");
  if (digits.length < 10) return false;
  await db.waQueue.create({ data: { whatsapp: digits, recipientName: name, message, source: "surveillance" } });
  return true;
}

type Target = { zoneId?: number; cameraId?: number; edgeId?: number };

/** Raise unless the same alarm is already open. P1/P2 zone alarms also WhatsApp the duty team. */
export async function raiseAlarm(kind: AlarmKind, t: Target, message: string, dedupe = true) {
  if (dedupe && (await db.survAlarm.findFirst({ where: { kind, ...t, clearedAt: null } }))) return null;
  const a = await db.survAlarm.create({ data: { kind, priority: ALARM_KINDS[kind].priority, message, ...t } });
  if (a.priority <= 2) {
    const numbers = (await getSetting("surv_alert_wa")).split(/[,\s]+/).filter(Boolean);
    for (const n of numbers) await queueWa(n, "Duty team", message);
  }
  return a;
}

/** Mark open alarms of these kinds as cleared (they stay listed until acknowledged). */
export async function clearAlarms(kinds: AlarmKind[], t: Target) {
  await db.survAlarm.updateMany({ where: { kind: { in: kinds }, ...t, clearedAt: null }, data: { clearedAt: new Date() } });
}

const lastZoneSample = new Map<number, number>(); // zoneId → ms of last stored sample
const SAMPLE_EVERY_MS = 10_000; // ponytail: raw 10 s samples kept forever; roll up per minute if the table gets big

/**
 * New occupancy for a zone (from cameras or typed by staff): store it, step the level machine,
 * raise / clear the zone alarms.
 */
export async function applyZoneCount(zoneId: number, inside: number, manual: boolean, now = new Date()) {
  const z = await db.survZone.findUnique({ where: { id: zoneId } });
  if (!z) return;
  const pct = pctOf(inside, z.capacity);
  const step = stepLevel(
    { level: z.level as Level, pendingLevel: (z.pendingLevel as Level) ?? null, pendingSince: z.pendingSince?.getTime() ?? null },
    pct, z.amberPct, z.redPct, now.getTime(),
  );
  await db.survZone.update({ where: { id: zoneId }, data: {
    inside, insideAt: now, manual, level: step.level, pendingLevel: step.pendingLevel,
    pendingSince: step.pendingSince == null ? null : new Date(step.pendingSince),
  } });
  if (manual || now.getTime() - (lastZoneSample.get(zoneId) ?? 0) >= SAMPLE_EVERY_MS) {
    lastZoneSample.set(zoneId, now.getTime());
    await db.survCount.create({ data: { zoneId, inside, at: now } });
  }

  if (step.raised) {
    const tpl = (await getSetting("surv_tpl_alert")) || DEFAULT_ALERT_TPL;
    const msg = fill(tpl, {
      level: step.level === "red" ? "CRITICAL" : "BUSY", zone: z.name, pct: String(pct ?? "?"),
      inside: String(inside), capacity: String(z.capacity),
      time: now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }),
    });
    if (step.level === "red") { await clearAlarms(["zone_amber"], { zoneId }); await raiseAlarm("zone_red", { zoneId }, msg); }
    else await raiseAlarm("zone_amber", { zoneId }, msg);
  }
  if (step.lowered) await clearAlarms(step.level === "green" ? ["zone_red", "zone_amber"] : ["zone_red"], { zoneId });
}

/** Zone occupancy = sum of its fresh headcount cameras. Called after the people counter reports. */
export async function recomputeZonesFromCameras(zoneIds: number[], now = new Date()) {
  for (const zoneId of new Set(zoneIds)) {
    const cams = await db.survCamera.findMany({ where: { zoneId, isActive: true, isHeadcount: true, inside: { not: null } } });
    const fresh = cams.filter(c => c.lastSeenAt && now.getTime() - c.lastSeenAt.getTime() < STALE_MS);
    if (fresh.length) await applyZoneCount(zoneId, fresh.reduce((s, c) => s + (c.inside ?? 0), 0), false, now);
  }
}

let lastHealthCheck = 0;
/** Camera silence → offline alarms (and clear them when they come back). Throttled; called by the live feed. */
export async function checkHealth(now = Date.now()) {
  if (now - lastHealthCheck < 10_000) return;
  lastHealthCheck = now;
  // only things that have reported at least once — a camera still being set up is not "offline"
  const cams = await db.survCamera.findMany({ where: { isActive: true, lastSeenAt: { not: null } } });
  for (const c of cams) {
    if (now - c.lastSeenAt!.getTime() > OFFLINE_MS) await raiseAlarm("camera_offline", { cameraId: c.id }, `${c.name} offline`);
    else await clearAlarms(["camera_offline"], { cameraId: c.id });
  }
}

/** Start of today in India time, for "today" footfall. */
export function todayStartIST(now = Date.now()) {
  const IST = 5.5 * 3600_000;
  return new Date(Math.floor((now + IST) / 86_400_000) * 86_400_000 - IST);
}

/**
 * Who is where right now. A deployed volunteer keeps their posting (so "release" sends them back),
 * but counts at the zone they were sent to once they reach it, and not at their own post while away.
 */
export async function staffState() {
  const [postings, deps] = await Promise.all([
    db.survPosting.findMany(),
    db.survDeployment.findMany({ where: { status: { not: "released" } } }),
  ]);
  const away = new Set(deps.map(d => d.volunteerId));
  const free = (zoneId: number | null) => postings.filter(p => p.zoneId === zoneId && !away.has(p.volunteerId)).map(p => p.volunteerId);
  const present = (zoneId: number) => free(zoneId).length + deps.filter(d => d.toZoneId === zoneId && d.status === "reached").length;
  const incoming = (zoneId: number) => deps.filter(d => d.toZoneId === zoneId && d.status !== "reached").length;
  return { postings, deps, free, present, incoming };
}
