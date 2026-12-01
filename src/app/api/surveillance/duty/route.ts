import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";

/** Every volunteer with where they are posted (zoneId, null = Standby, absent = off duty) and any live deployment. */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "surveillance", "view");
  if (err) return err;
  const [volunteers, departments, postings, deps, zones] = await Promise.all([
    db.volunteer.findMany({ select: { id: true, code: true, name: true, mobile: true, departmentId: true }, orderBy: { code: "asc" } }),
    db.volDepartment.findMany({ where: { isActive: true }, select: { id: true, name: true, code: true }, orderBy: { order: "asc" } }),
    db.survPosting.findMany(),
    db.survDeployment.findMany({ where: { status: { not: "released" } } }),
    db.survZone.findMany({ where: { isActive: true }, select: { id: true, name: true, level: true }, orderBy: [{ order: "asc" }, { id: "asc" }] }),
  ]);
  const post = new Map(postings.map(p => [p.volunteerId, p]));
  const dep = new Map(deps.map(d => [d.volunteerId, d]));
  return NextResponse.json({
    departments, zones,
    volunteers: volunteers.map(v => ({
      ...v,
      onDuty: post.has(v.id),
      zoneId: post.get(v.id)?.zoneId ?? null,
      deployment: dep.get(v.id) ? { id: dep.get(v.id)!.id, toZoneId: dep.get(v.id)!.toZoneId, status: dep.get(v.id)!.status } : null,
    })),
  });
}

/** Post volunteers: { volunteerIds, zoneId } (zoneId null = Standby) · take off duty: { volunteerIds, off: true } */
export async function PUT(req: NextRequest) {
  const { user, err } = await requirePerm(req, "surveillance", "mobilise");
  if (err) return err;
  const b = await req.json();
  const ids: number[] = Array.isArray(b.volunteerIds) ? b.volunteerIds.map(Number).filter(Boolean) : [];
  if (!ids.length) return NextResponse.json({ error: "Nothing selected" }, { status: 400 });
  if (b.off) {
    await db.survPosting.deleteMany({ where: { volunteerId: { in: ids } } });
  } else {
    const zoneId = b.zoneId == null || b.zoneId === "" ? null : Number(b.zoneId);
    if (zoneId && !(await db.survZone.findUnique({ where: { id: zoneId } }))) return NextResponse.json({ error: "Zone not found" }, { status: 404 });
    for (const volunteerId of ids)
      await db.survPosting.upsert({ where: { volunteerId }, update: { zoneId, since: new Date() }, create: { volunteerId, zoneId } });
  }
  await logChange(user.email, "update", "surv-duty", { ids, zoneId: b.zoneId ?? null, off: !!b.off }, getIp(req));
  return NextResponse.json({ updated: ids.length });
}
