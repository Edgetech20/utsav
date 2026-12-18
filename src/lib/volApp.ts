// Volunteer app: 4-digit PIN login, PIN WhatsApp message.
import crypto from "crypto";
import { db } from "./db"; // relative so scripts/check-vol-pin.ts can load this file

export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_MS = 15 * 60 * 1000;
export const VOL_SESSION_DAYS = 30;

export const genPin = () => crypto.randomInt(0, 10000).toString().padStart(4, "0");

// Hashed so the DB never shows PINs. A 4-digit hash is still guessable offline — the
// real protection is the per-ID lockout + per-IP limit in /api/volunteer/login.
export function hashPin(pin: string) {
  const salt = crypto.randomBytes(8).toString("hex");
  return `${salt}:${crypto.scryptSync(pin, salt, 32).toString("hex")}`;
}
export function checkPin(pin: string, stored: string | null) {
  if (!stored) return false;
  const [salt, hash] = stored.split(":");
  const got = crypto.scryptSync(pin, salt, 32);
  return got.length === Buffer.from(hash, "hex").length && crypto.timingSafeEqual(got, Buffer.from(hash, "hex"));
}

export const DEFAULT_VOL_PIN_TPL =
  "Namaskar {name} 🙏\nYou are registered as a volunteer for *{event}* ({dept}).\n\n📱 App: {link}\n🪪 ID: *{id}*\n🔑 PIN: *{pin}*\n\nDo not share your PIN.";
export const DEFAULT_VOL_IDCHANGE_TPL =
  "Namaskar {name} 🙏\nYour volunteer ID for *{event}* has changed ({dept}).\n\n📱 App: {link}\n🪪 ID: *{id}*\n🔑 PIN: unchanged\n\nDo not share your PIN.";

/**
 * New PIN for a volunteer + queue the WhatsApp with app link, ID and PIN.
 * `pin: false` keeps the current PIN (ID changed after a department move) and says so.
 */
export async function sendAppAccess(volunteerId: number, origin: string, opts: { pin?: boolean } = {}) {
  const v = await db.volunteer.findUnique({ where: { id: volunteerId }, include: { department: true } });
  if (!v) return null;
  const newPin = opts.pin === false && v.pinHash ? null : genPin();
  const key = newPin ? "vol_wa_pin" : "vol_wa_idchange"; // editable in WhatsApp → Templates
  const rows = await db.setting.findMany({ where: { key: { in: ["event_title", key] } } });
  const st = Object.fromEntries(rows.map(r => [r.key, r.value]));
  const vars: Record<string, string> = { name: v.name, event: st.event_title || "Utsav", dept: v.department.name, link: `${origin}/app`, id: v.code, pin: newPin ?? "" };
  const message = (st[key] || (newPin ? DEFAULT_VOL_PIN_TPL : DEFAULT_VOL_IDCHANGE_TPL)).replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? vars[k] : m));
  const wa = await db.waQueue.create({ data: { whatsapp: v.mobile, recipientName: v.name, message, source: "volunteer" } });
  await db.volunteer.update({
    where: { id: v.id },
    data: { pinWaId: wa.id, ...(newPin && { pinHash: hashPin(newPin), pinFails: 0, lockedUntil: null }) },
  });
  return wa.id;
}

/** Event-local calendar date "2026-12-01" (Asia/Kolkata), so attendance after midnight UTC lands on the right day. */
export const eventDate = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);

/** Attendance is open only when today is a scheduled day. Returns today's schedule row (or null) and the next upcoming day. */
export async function attendanceWindow() {
  const today = eventDate();
  const [open, next] = await Promise.all([
    db.volAttendDay.findUnique({ where: { date: today } }),
    db.volAttendDay.findFirst({ where: { date: { gt: today } }, orderBy: { date: "asc" } }),
  ]);
  return { today, open, next };
}

/** Every super admin gets a volunteer-app ID: ADM-001, ADM-002… in the order they were added. Never reused. */
export async function ensureAdminCodes() {
  const missing = await db.adminUser.findMany({ where: { role: "super", appCode: null }, orderBy: { createdAt: "asc" }, select: { email: true } });
  if (!missing.length) return;
  const taken = await db.adminUser.findMany({ where: { appCode: { not: null } }, select: { appCode: true } });
  let n = Math.max(0, ...taken.map(t => parseInt(t.appCode!.slice(4)) || 0));
  // unique index guards a race between two admins opening Settings at once; the loser just keeps no code this time
  for (const m of missing) await db.adminUser.update({ where: { email: m.email }, data: { appCode: `ADM-${String(++n).padStart(3, "0")}` } }).catch(() => {});
}
