import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { raiseAlarm } from "@/lib/survDb";

// Public: a volunteer's one-tap page. The unguessable token in their WhatsApp link is the only key.

async function load(token: string) {
  if (!/^[\w-]{8,32}$/.test(token)) return null;
  return db.survDeployment.findUnique({ where: { token }, include: { toZone: { select: { id: true, name: true } } } });
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const d = await load((await ctx.params).token);
  if (!d) return NextResponse.json({ error: "This link is not valid" }, { status: 404 });
  const v = await db.volunteer.findUnique({ where: { id: d.volunteerId }, select: { name: true } });
  return NextResponse.json({ name: v?.name ?? "", zone: d.toZone.name, status: d.status, sentAt: d.sentAt, onWayAt: d.onWayAt, reachedAt: d.reachedAt });
}

/** { action: "on_way" | "reached" } or { action: "report", message } */
export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const d = await load((await ctx.params).token);
  if (!d) return NextResponse.json({ error: "This link is not valid" }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const now = new Date();

  if (b.action === "report") {
    const message = typeof b.message === "string" ? b.message.trim().slice(0, 500) : "";
    if (!message) return NextResponse.json({ error: "Write what you see" }, { status: 400 });
    // only while deployed; once released the link stays readable but can't raise alarms
    if (d.status === "released") return NextResponse.json({ error: "You have been released from this duty" }, { status: 400 });
    const v = await db.volunteer.findUnique({ where: { id: d.volunteerId }, select: { name: true } });
    await db.survFieldReport.create({ data: { volunteerId: d.volunteerId, zoneId: d.toZoneId, message } });
    await raiseAlarm("field_report", { zoneId: d.toZoneId }, `${v?.name ?? "Volunteer"} at ${d.toZone.name}: ${message}`, false);
    return NextResponse.json({ ok: true });
  }

  if (d.status === "released") return NextResponse.json({ error: "You have been released from this duty" }, { status: 400 });
  if (b.action === "on_way" && d.status === "sent")
    await db.survDeployment.update({ where: { id: d.id }, data: { status: "on_way", onWayAt: now } });
  else if (b.action === "reached" && (d.status === "sent" || d.status === "on_way"))
    await db.survDeployment.update({ where: { id: d.id }, data: { status: "reached", reachedAt: now, onWayAt: d.onWayAt ?? now } });
  else if (!["on_way", "reached"].includes(b.action)) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  return NextResponse.json({ ok: true });
}
