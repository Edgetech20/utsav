import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser, can } from "@/lib/auth";

// When the bot (whatsapp-bot.js) will send its next message, for the Analytics countdown.
// Mirrors the bot's rules: business hours (IST), daily cap, stopped message types, gap between messages.
const DEF = { wa_interval_min: 90, wa_interval_max: 120, wa_daily_cap: 50, wa_hours_from: 9, wa_hours_to: 20 };

/** Seconds until `pending` messages are all sent, walking day by day through sending hours and the daily cap.
 *  ponytail: average gap + ~7s (typing pause, 10s poll); assumes the cap resets at the start of sending hours. */
function queueEta(pending: number, hour: number, sentToday: number, c: typeof DEF): number | null {
  if (pending <= 0) return 0;
  const gap = (c.wa_interval_min + c.wa_interval_max) / 2 + 7;
  let left = pending, h = hour, sent = sentToday, t = 0;
  for (let day = 0; day < 365; day++) {
    if (h < c.wa_hours_from) { t += (c.wa_hours_from - h) * 3600; h = c.wa_hours_from; }
    if (h < c.wa_hours_to && sent < c.wa_daily_cap) {
      const slots = Math.min(c.wa_daily_cap - sent, Math.floor(((c.wa_hours_to - h) * 3600) / gap));
      if (left <= slots) return Math.round(t + left * gap);
      left -= slots;
    }
    t += (24 - h + c.wa_hours_from) * 3600; h = c.wa_hours_from; sent = 0;
  }
  return null; // over a year: settings allow ~nothing per day
}

export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "whatsapp", "view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0); // same reset as the bot's daily cap
  const [rows, wa, tpl, todaySent] = await Promise.all([
    db.setting.findMany({ where: { key: { in: [...Object.keys(DEF), "wa_paused", "wa_send_now"] } } }),
    db.waStatus.findFirst({ orderBy: { updatedAt: "desc" } }),
    db.waTemplate.findUnique({ where: { key: "rsvp_auto" } }),
    db.waLog.count({ where: { status: "sent", sentAt: { gte: dayStart } } }),
  ]);
  const map = Object.fromEntries(rows.map(r => [r.key, r.value]));
  const cfg = Object.fromEntries(Object.entries(DEF).map(([k, d]) => [k, parseFloat(map[k]) || d])) as typeof DEF;
  let paused: string[] = [];
  try { paused = JSON.parse(map.wa_paused || "[]"); } catch {}
  let sendNow: number[] = [];
  try { sendNow = JSON.parse(map.wa_send_now || "[]"); } catch {}

  const [queue, rsvp] = await Promise.all([
    db.waQueue.count({ where: { status: "pending", ...(paused.length && { OR: [{ source: { notIn: paused } }, { id: { in: sendNow } }] }) } }),
    tpl?.enabled ? db.rsvp.count({ where: { waSent: false } }) : 0,
  ]);
  const pending = queue + rsvp;

  const online = wa?.status === "connected" && Date.now() - wa.updatedAt.getTime() < 30_000;
  const hour = (new Date().getUTCHours() + 5.5) % 24; // IST, as the bot checks it
  const inHours = hour >= cfg.wa_hours_from && hour < cfg.wa_hours_to;
  const nextAt: number = (globalThis as any).__waNextAt?.() ?? 0;

  const state =
    !online                          ? "offline"  :
    !inHours                         ? "off_hours" :
    todaySent >= cfg.wa_daily_cap    ? "cap"      :
    pending === 0                    ? "empty"    :
    nextAt > Date.now()              ? "waiting"  : "soon";

  return NextResponse.json({
    state,
    nextAt: state === "waiting" ? new Date(nextAt).toISOString() : null,
    now: new Date().toISOString(),
    pending, todaySent,
    etaSec: queueEta(pending, hour, todaySent, cfg),
    cap: cfg.wa_daily_cap,
    intervalMin: cfg.wa_interval_min, intervalMax: cfg.wa_interval_max,
    hoursFrom: cfg.wa_hours_from, hoursTo: cfg.wa_hours_to,
  });
}
