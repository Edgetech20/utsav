import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser, can } from "@/lib/auth";
import { leadTitle } from "@/lib/volRoles";

const last10 = (p: string) => p.replace(/\D/g, "").slice(-10);
function arr<T>(v?: string): T[] { try { const a = JSON.parse(v ?? "[]"); return Array.isArray(a) ? a : []; } catch { return []; } }

export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "whatsapp", "view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  // ?counts=1 → { sent, failed, pending } for the dashboard card
  if (new URL(req.url).searchParams.get("counts")) {
    const [log, pending] = await Promise.all([
      db.waLog.groupBy({ by: ["status"], _count: { id: true } }),
      db.waQueue.count({ where: { status: "pending" } }),
    ]);
    const n = Object.fromEntries(log.map(r => [r.status, r._count.id]));
    return NextResponse.json({ sent: n.sent ?? 0, failed: n.failed ?? 0, pending });
  }

  const [logs, queue, leaders, sendNowRow] = await Promise.all([
    db.waLog.findMany({ orderBy: { sentAt: "desc" }, take: 500 }),
    db.waQueue.findMany({ where: { status: "pending" }, orderBy: { createdAt: "desc" } }),
    db.volunteer.findMany({ where: { isLeader: true }, select: { mobile: true, isLeader: true, leadRank: true } }),
    db.setting.findUnique({ where: { key: "wa_send_now" } }),
  ]);
  const leadOf = new Map(leaders.map(l => [last10(l.mobile), leadTitle(l)]));
  const sendNow = new Set(arr<number>(sendNowRow?.value));
  // Team Leader / Deputy Leader / Assistant when a volunteer message went to one of the department leads
  const lead = (type: string, phone: string) => (type === "volunteer" && leadOf.get(last10(phone))) || null;

  const pending = queue.map(q => {
    const type = q.source || "broadcast";
    return {
      id: q.id, type, name: q.recipientName, whatsapp: q.whatsapp, lead: lead(type, q.whatsapp),
      status: "pending" as const, error: null, sentAt: q.createdAt.toISOString(),
      sendNow: sendNow.has(q.id), // admin pressed "Send now"; the bot sends it at once
    };
  });

  const sent = logs.map(l => ({
    id: l.id, type: l.type, name: l.name, whatsapp: l.whatsapp, lead: lead(l.type, l.whatsapp),
    status: l.status as "sent" | "failed", error: l.error ?? null, sentAt: l.sentAt.toISOString(),
  }));

  return NextResponse.json([...pending, ...sent]);
}
