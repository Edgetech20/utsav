import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser, can, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";

// Queue sources that can be stopped / started. RSVP auto-messages use the rsvp_auto template's enabled flag instead.
// The bot (whatsapp-bot.js) skips pending queue rows whose source is in the "wa_paused" setting; they send after Start.
const WA_SOURCES = ["volunteer", "parking", "accommodation", "surveillance", "form", "broadcast", "general"] as const;
const KEY = "wa_paused";

async function paused(): Promise<string[]> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  try { const v = JSON.parse(row?.value ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}

/** { paused: string[], pending: { [source]: count } } */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "whatsapp", "view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const [p, counts] = await Promise.all([
    paused(),
    db.waQueue.groupBy({ by: ["source"], where: { status: "pending" }, _count: { id: true } }),
  ]);
  return NextResponse.json({ paused: p, pending: Object.fromEntries(counts.map(c => [c.source, c._count.id])) });
}

/** { source, paused: boolean } */
export async function PUT(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "whatsapp", "edit")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { source, paused: stop } = await req.json();
  if (!(WA_SOURCES as readonly string[]).includes(source)) return NextResponse.json({ error: "Unknown message type" }, { status: 400 });

  const cur = new Set(await paused());
  if (stop) cur.add(source); else cur.delete(source);
  const value = JSON.stringify([...cur]);
  await db.setting.upsert({ where: { key: KEY }, update: { value }, create: { key: KEY, value } });
  await logChange(user.email, "update", `setting:${KEY}`, { source, paused: !!stop }, getIp(req));
  return NextResponse.json({ paused: [...cur] });
}

/** { id } — send one pending message right away, skipping every WhatsApp setting (stop, gap, daily cap, hours).
 *  The bot reads the "wa_send_now" id list; ids no longer pending are pruned on each write. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "whatsapp", "edit")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const id = Number((await req.json()).id);
  const row = await db.setting.findUnique({ where: { key: "wa_send_now" } });
  let ids: number[] = [];
  try { const v = JSON.parse(row?.value ?? "[]"); if (Array.isArray(v)) ids = v; } catch {}
  const still = await db.waQueue.findMany({ where: { id: { in: [...ids, id] }, status: "pending" }, select: { id: true, whatsapp: true } });
  if (!still.some(r => r.id === id)) return NextResponse.json({ error: "Message is no longer pending" }, { status: 404 });
  const value = JSON.stringify(still.map(r => r.id));
  await db.setting.upsert({ where: { key: "wa_send_now" }, update: { value }, create: { key: "wa_send_now", value } });
  await logChange(user.email, "update", "setting:wa_send_now", { id }, getIp(req));
  (globalThis as { __waSendNow?: () => void }).__waSendNow?.(); // bot runs in this process: send now, not on its next poll
  return NextResponse.json({ ok: true });
}
