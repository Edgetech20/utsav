import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";

/** Alarm journal. ?state=open|all&from=ISO&to=ISO */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "surveillance", "view");
  if (err) return err;
  const sp = new URL(req.url).searchParams;
  const from = sp.get("from"), to = sp.get("to");
  const rows = await db.survAlarm.findMany({
    where: {
      ...(sp.get("state") === "open" && { OR: [{ clearedAt: null }, { ackAt: null }] }),
      ...((from || to) && { raisedAt: { ...(from && { gte: new Date(from) }), ...(to && { lte: new Date(to) }) } }),
    },
    include: { zone: { select: { name: true } }, camera: { select: { name: true } } },
    orderBy: { raisedAt: "desc" }, take: 1000,
  });
  return NextResponse.json(rows.map(a => ({ ...a, where: a.zone?.name ?? a.camera?.name ?? null, zone: undefined, camera: undefined })));
}

/**
 * { action: "ack", ids }                       — acknowledge (name + time recorded)
 * { action: "shelve", ids, minutes, reason }   — hide a nuisance alarm for a while (reason required, logged)
 * { action: "unshelve", ids }
 */
export async function PATCH(req: NextRequest) {
  const { user, err } = await requirePerm(req, "surveillance", "monitor");
  if (err) return err;
  const b = await req.json();
  const ids: number[] = Array.isArray(b.ids) ? b.ids.map(Number).filter(Boolean) : [];
  if (!ids.length) return NextResponse.json({ error: "Nothing selected" }, { status: 400 });
  const who = user.name || user.email;
  let res;
  if (b.action === "ack") {
    res = await db.survAlarm.updateMany({ where: { id: { in: ids }, ackAt: null }, data: { ackAt: new Date(), ackBy: who } });
  } else if (b.action === "shelve") {
    const minutes = Math.min(480, Math.max(5, Number(b.minutes) || 30));
    const reason = typeof b.reason === "string" ? b.reason.trim() : "";
    if (!reason) return NextResponse.json({ error: "Give a reason for shelving" }, { status: 400 });
    res = await db.survAlarm.updateMany({ where: { id: { in: ids } }, data: { shelvedUntil: new Date(Date.now() + minutes * 60_000), shelveReason: reason, shelvedBy: who } });
  } else if (b.action === "unshelve") {
    res = await db.survAlarm.updateMany({ where: { id: { in: ids } }, data: { shelvedUntil: null } });
  } else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  await logChange(user.email, "update", "surv-alarm", { action: b.action, ids, reason: b.reason }, getIp(req));
  return NextResponse.json({ updated: res.count });
}
