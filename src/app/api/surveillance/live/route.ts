import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { checkHealth, todayStartIST, getSetting, staffState } from "@/lib/survDb";
import { pctOf, trend, needFor, NO_REPLY_MS, STALE_MS, type Level } from "@/lib/surveillance";

/**
 * Everything the control-room dashboard shows, in one call. Polled every 2 s.
 * ponytail: polling, not SSE — same DB load per viewer, auto-recovers; switch to SSE if viewers grow past a handful.
 */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "surveillance", "view");
  if (err) return err;
  await checkHealth();

  const now = Date.now();
  const hourAgo = new Date(now - 3600_000), fiveAgo = new Date(now - 5 * 60_000), today = todayStartIST(now);
  const { postings, deps, present, incoming } = await staffState();
  const [zones, samples, alarms, cameras, gateToday, gateHour, geofence, mapView] = await Promise.all([
    db.survZone.findMany({ where: { isActive: true }, orderBy: [{ order: "asc" }, { id: "asc" }] }),
    db.survCount.findMany({ where: { zoneId: { not: null }, inside: { not: null }, at: { gte: hourAgo } }, select: { zoneId: true, inside: true, at: true }, orderBy: { at: "asc" } }),
    db.survAlarm.findMany({
      where: { OR: [{ clearedAt: null }, { ackAt: null }], AND: [{ OR: [{ shelvedUntil: null }, { shelvedUntil: { lt: new Date(now) } }] }] },
      include: { zone: { select: { name: true } }, camera: { select: { name: true } } },
      orderBy: [{ priority: "asc" }, { raisedAt: "desc" }], take: 50,
    }),
    db.survCamera.findMany({ where: { isActive: true }, select: { id: true, name: true, lat: true, lng: true, zoneId: true, lastSeenAt: true, isGate: true } }),
    db.survCount.aggregate({ where: { cameraId: { not: null }, at: { gte: today } }, _sum: { inCount: true, outCount: true } }),
    db.survCount.aggregate({ where: { cameraId: { not: null }, at: { gte: hourAgo } }, _sum: { inCount: true, outCount: true } }),
    getSetting("surv_geofence"), getSetting("surv_map_view"),
  ]);

  const vols = await db.volunteer.findMany({
    where: { id: { in: [...new Set([...postings.map(p => p.volunteerId), ...deps.map(d => d.volunteerId)])] } },
    select: { id: true, name: true, mobile: true, code: true },
  });
  const volName = new Map(vols.map(v => [v.id, v]));

  const zoneOut = zones.map(z => {
    const mine = samples.filter(s => s.zoneId === z.id && s.at >= fiveAgo).map(s => ({ at: s.at.getTime(), inside: s.inside! }));
    if (z.inside != null && z.insideAt) mine.push({ at: z.insideAt.getTime(), inside: z.inside });
    const staffing = { normal: z.staffNormal, amber: z.staffAmber, red: z.staffRed };
    return {
      id: z.id, name: z.name, type: z.type, polygon: z.polygon, capacity: z.capacity, amberPct: z.amberPct, redPct: z.redPct,
      inside: z.inside, insideAt: z.insideAt, manual: z.manual, level: z.level as Level, pendingLevel: z.pendingLevel,
      stale: !z.manual && (!z.insideAt || now - z.insideAt.getTime() > STALE_MS),
      pct: pctOf(z.inside, z.capacity), trend: trend(mine, z.capacity),
      staff: { present: present(z.id), incoming: incoming(z.id), need: needFor(staffing, z.level as Level), ...staffing },
    };
  });

  // Inside total per minute for the last hour: last sample per zone per minute, carried forward
  const series: Array<{ t: number; inside: number }> = [];
  const lastByZone = new Map<number, number>();
  let si = 0;
  for (let m = 59; m >= 0; m--) {
    const end = now - m * 60_000;
    while (si < samples.length && samples[si].at.getTime() <= end) { lastByZone.set(samples[si].zoneId!, samples[si].inside!); si++; }
    series.push({ t: end, inside: [...lastByZone.values()].reduce((s, n) => s + n, 0) });
  }

  return NextResponse.json({
    now,
    geofence: geofence ? JSON.parse(geofence) : null,
    mapView: mapView ? JSON.parse(mapView) : null,
    zones: zoneOut,
    totals: {
      inToday: gateToday._sum.inCount ?? 0, outToday: gateToday._sum.outCount ?? 0,
      insideVenue: (gateToday._sum.inCount ?? 0) - (gateToday._sum.outCount ?? 0),
      inHour: gateHour._sum.inCount ?? 0, outHour: gateHour._sum.outCount ?? 0,
      zonesInside: zoneOut.reduce((s, z) => s + (z.stale ? 0 : z.inside ?? 0), 0),
      onDuty: postings.length,
      deployed: deps.length,
      noReply: deps.filter(d => d.status === "sent" && now - d.sentAt.getTime() > NO_REPLY_MS).length,
    },
    series,
    alarms: alarms.map(a => ({
      id: a.id, kind: a.kind, priority: a.priority, message: a.message, zoneId: a.zoneId,
      where: a.zone?.name ?? a.camera?.name ?? null,
      raisedAt: a.raisedAt, clearedAt: a.clearedAt, ackBy: a.ackBy, ackAt: a.ackAt,
    })),
    deployments: [...deps].sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime()).map(d => ({
      id: d.id, volunteer: volName.get(d.volunteerId) ?? null, volunteerId: d.volunteerId,
      toZoneId: d.toZoneId, fromZoneId: d.fromZoneId, status: d.status, sentAt: d.sentAt, onWayAt: d.onWayAt, reachedAt: d.reachedAt,
      noReply: d.status === "sent" && now - d.sentAt.getTime() > NO_REPLY_MS,
    })),
    cameras: cameras.map(c => ({ ...c, online: !!c.lastSeenAt && now - c.lastSeenAt.getTime() < 60_000 })),
  });
}
