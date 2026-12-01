import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { todayStartIST } from "@/lib/survDb";

const IST = 5.5 * 3600_000;
const hourKey = (d: Date) => new Date(Math.floor((d.getTime() + IST) / 3600_000) * 3600_000 - IST).toISOString();

/** ?from=ISO&to=ISO (default: today, India time) → footfall per hour, peak per zone, alarms, deployments. */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "surveillance", "view");
  if (err) return err;
  const sp = new URL(req.url).searchParams;
  const from = sp.get("from") ? new Date(sp.get("from")!) : todayStartIST();
  const to = sp.get("to") ? new Date(sp.get("to")!) : new Date();
  const range = { gte: from, lte: to };

  const [gate, zoneSamples, zones, cameras, alarms, deps, reports] = await Promise.all([
    db.survCount.findMany({ where: { cameraId: { not: null }, at: range }, select: { cameraId: true, at: true, inCount: true, outCount: true } }),
    db.survCount.findMany({ where: { zoneId: { not: null }, inside: { not: null }, at: range }, select: { zoneId: true, at: true, inside: true } }),
    db.survZone.findMany({ select: { id: true, name: true, capacity: true } }),
    db.survCamera.findMany({ select: { id: true, name: true } }),
    db.survAlarm.findMany({ where: { raisedAt: range }, include: { zone: { select: { name: true } }, camera: { select: { name: true } } }, orderBy: { raisedAt: "asc" } }),
    db.survDeployment.findMany({ where: { sentAt: range }, include: { toZone: { select: { name: true } } }, orderBy: { sentAt: "asc" } }),
    db.survFieldReport.findMany({ where: { at: range }, include: { zone: { select: { name: true } } }, orderBy: { at: "asc" } }),
  ]);

  // Footfall per hour (all gate cameras) and per camera
  const hours = new Map<string, { hour: string; in: number; out: number }>();
  const perCam = new Map<number, { in: number; out: number }>();
  for (const g of gate) {
    const k = hourKey(g.at);
    const h = hours.get(k) ?? { hour: k, in: 0, out: 0 };
    h.in += g.inCount; h.out += g.outCount; hours.set(k, h);
    const c = perCam.get(g.cameraId!) ?? { in: 0, out: 0 };
    c.in += g.inCount; c.out += g.outCount; perCam.set(g.cameraId!, c);
  }
  const footfall = [...hours.values()].sort((a, b) => a.hour.localeCompare(b.hour));
  const peakHour = footfall.reduce<typeof footfall[number] | null>((m, h) => (!m || h.in > m.in ? h : m), null);

  // Peak occupancy per zone
  const peaks = zones.map(z => {
    const mine = zoneSamples.filter(s => s.zoneId === z.id);
    const top = mine.reduce<typeof mine[number] | null>((m, s) => (!m || s.inside! > m.inside! ? s : m), null);
    return { zone: z.name, capacity: z.capacity, peak: top?.inside ?? null, at: top?.at ?? null, pct: top && z.capacity ? Math.round((top.inside! / z.capacity) * 100) : null };
  }).filter(p => p.peak != null);

  const vols = await db.volunteer.findMany({ where: { id: { in: [...new Set([...deps.map(d => d.volunteerId), ...reports.map(r => r.volunteerId)])] } }, select: { id: true, name: true, code: true } });
  const vName = (id: number) => vols.find(v => v.id === id);
  const mins = (a: Date | null, b: Date | null) => (a && b ? Math.round((b.getTime() - a.getTime()) / 6000) / 10 : null);

  return NextResponse.json({
    from, to,
    totals: { in: gate.reduce((s, g) => s + g.inCount, 0), out: gate.reduce((s, g) => s + g.outCount, 0), peakHour },
    footfall,
    gates: [...perCam.entries()].map(([id, c]) => ({ camera: cameras.find(x => x.id === id)?.name ?? `#${id}`, ...c })),
    peaks,
    alarms: alarms.map(a => ({
      id: a.id, kind: a.kind, priority: a.priority, message: a.message, where: a.zone?.name ?? a.camera?.name ?? null,
      raisedAt: a.raisedAt, ackAt: a.ackAt, ackBy: a.ackBy, clearedAt: a.clearedAt, shelveReason: a.shelveReason, shelvedBy: a.shelvedBy,
      ackMins: mins(a.raisedAt, a.ackAt),
    })),
    deployments: deps.map(d => ({
      id: d.id, volunteer: vName(d.volunteerId)?.name ?? `#${d.volunteerId}`, code: vName(d.volunteerId)?.code ?? "", zone: d.toZone.name,
      status: d.status, sentAt: d.sentAt, sentBy: d.sentBy, reachedAt: d.reachedAt, releasedAt: d.releasedAt,
      replyMins: mins(d.sentAt, d.onWayAt), reachMins: mins(d.sentAt, d.reachedAt),
    })),
    fieldReports: reports.map(r => ({ at: r.at, volunteer: vName(r.volunteerId)?.name ?? "", zone: r.zone?.name ?? "", message: r.message })),
  });
}
