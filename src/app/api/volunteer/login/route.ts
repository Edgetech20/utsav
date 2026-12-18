import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { db } from "@/lib/db";
import { getIp, VOL_COOKIE } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { checkPin, PIN_MAX_FAILS, PIN_LOCK_MS, VOL_SESSION_DAYS } from "@/lib/volApp";

// Per-IP cap on wrong attempts, so one device can't try one PIN across every ID.
// ponytail: in-memory, per server process — fine for one PM2 instance; move to DB if scaled out.
const ipFails = new Map<string, { n: number; until: number }>();
const IP_MAX = 20;
// Super admins' app logins (ADM-001…) have no Volunteer row to hold a lock counter
const adminLocks = new Map<string, { fails: number; until: number }>();

/** { code: "SEC-001", pin: "1234" } → sets the session cookie. */
export async function POST(req: NextRequest) {
  const ip = getIp(req);
  const now = Date.now();
  const f = ipFails.get(ip);
  if (f && f.until > now && f.n >= IP_MAX)
    return NextResponse.json({ error: "Too many wrong attempts. Try again in 15 minutes." }, { status: 429 });

  const { code, pin } = await req.json().catch(() => ({}));
  const id = String(code ?? "").trim().toUpperCase();
  const p = String(pin ?? "").trim();
  if (!id || !/^\d{4}$/.test(p)) return NextResponse.json({ error: "Enter your volunteer ID and 4-digit PIN" }, { status: 400 });

  const ipFail = () => { const cur = f && f.until > now ? f : { n: 0, until: now + PIN_LOCK_MS }; ipFails.set(ip, { n: cur.n + 1, until: cur.until }); };

  // Super admin's app login: ID ADM-xxx, PIN generated in Volunteers → Settings (no PIN = can't sign in)
  if (/^ADM-\d+$/.test(id)) {
    const lock = adminLocks.get(id) ?? { fails: 0, until: 0 };
    if (lock.until > now)
      return NextResponse.json({ error: `Too many wrong PINs. Try again in ${Math.ceil((lock.until - now) / 60000)} min.` }, { status: 429 });
    const a = await db.adminUser.findUnique({ where: { appCode: id }, select: { email: true, role: true, appPin: true } });
    if (!a || a.role !== "super" || !checkPin(p, a.appPin)) {
      ipFail();
      adminLocks.set(id, ++lock.fails >= PIN_MAX_FAILS ? { fails: 0, until: now + PIN_LOCK_MS } : lock);
      return NextResponse.json({ error: "Wrong ID or PIN" }, { status: 401 });
    }
    adminLocks.delete(id);
    return startSession(ip, now, { adminEmail: a.email }, id);
  }

  const v = await db.volunteer.findUnique({ where: { code: id } });
  if (v?.lockedUntil && v.lockedUntil.getTime() > now) {
    const mins = Math.ceil((v.lockedUntil.getTime() - now) / 60000);
    return NextResponse.json({ error: `Too many wrong PINs. Try again in ${mins} min or ask your coordinator to resend your PIN.` }, { status: 429 });
  }

  if (!v || !checkPin(p, v.pinHash)) {
    ipFail();
    if (v) {
      const fails = v.pinFails + 1;
      await db.volunteer.update({
        where: { id: v.id },
        data: fails >= PIN_MAX_FAILS ? { pinFails: 0, lockedUntil: new Date(now + PIN_LOCK_MS) } : { pinFails: fails },
      });
    }
    // same message for unknown ID and wrong PIN, so IDs can't be probed
    return NextResponse.json({ error: "Wrong ID or PIN" }, { status: 401 });
  }

  await db.volunteer.update({ where: { id: v.id }, data: { pinFails: 0, lockedUntil: null } });
  return startSession(ip, now, { volunteerId: v.id }, v.code);
}

async function startSession(ip: string, now: number, who: { volunteerId: number } | { adminEmail: string }, code: string) {
  const token = crypto.randomBytes(32).toString("hex");
  await db.volSession.create({ data: { token, ...who, expiresAt: new Date(now + VOL_SESSION_DAYS * 86400_000) } });
  await logChange(`volunteer:${code}`, "login", "auth", undefined, ip);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(VOL_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", maxAge: VOL_SESSION_DAYS * 86400 });
  return res;
}

/** Sign out of the volunteer app (staff session, if any, is untouched). */
export async function DELETE(req: NextRequest) {
  const token = req.cookies.get(VOL_COOKIE)?.value;
  if (token) await db.volSession.delete({ where: { token } }).catch(() => {});
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(VOL_COOKIE);
  return res;
}
