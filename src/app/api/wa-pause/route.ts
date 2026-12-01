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
