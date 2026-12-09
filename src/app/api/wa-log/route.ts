import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser, can } from "@/lib/auth";

const last10 = (p: string) => p.replace(/\D/g, "").slice(-10);
function arr<T>(v?: string): T[] { try { const a = JSON.parse(v ?? "[]"); return Array.isArray(a) ? a : []; } catch { return []; } }

export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "whatsapp", "view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const [logs, queue, leaders, settings] = await Promise.all([
    db.waLog.findMany({ orderBy: { sentAt: "desc" }, take: 500 }),
    db.waQueue.findMany({ where: { status: "pending" }, orderBy: { createdAt: "desc" } }),
    db.volunteer.findMany({ where: { isLeader: true }, select: { mobile: true } }),
    db.setting.findMany({ where: { key: { in: ["wa_paused", "wa_send_now"] } } }),
  ]);
  const leaderSet = new Set(leaders.map(l => last10(l.mobile)));
  const map = Object.fromEntries(settings.map(s => [s.key, s.value]));
  const paused = new Set(arr<string>(map.wa_paused));
  const sendNow = new Set(arr<number>(map.wa_send_now));
  const leader = (type: string, phone: string) => type === "volunteer" && leaderSet.has(last10(phone));

  const pending = queue.map(q => {
    const type = q.source || "broadcast";
    return {
      id: q.id, type, name: q.recipientName, whatsapp: q.whatsapp, leader: leader(type, q.whatsapp),
      status: "pending" as const, error: null, sentAt: q.createdAt.toISOString(),
      held: paused.has(type), sendNow: sendNow.has(q.id), // held = its type is stopped; sendNow = admin let this one through
    };
  });

  const sent = logs.map(l => ({
    id: l.id, type: l.type, name: l.name, whatsapp: l.whatsapp, leader: leader(l.type, l.whatsapp),
    status: l.status as "sent" | "failed", error: l.error ?? null, sentAt: l.sentAt.toISOString(),
  }));

  return NextResponse.json([...pending, ...sent]);
}
