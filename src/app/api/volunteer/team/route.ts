import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getVolunteerByToken, VOL_COOKIE } from "@/lib/auth";
import { attendanceWindow } from "@/lib/volApp";

async function me(req: NextRequest) {
  const u = await getVolunteerByToken(req.cookies.get(VOL_COOKIE)?.value);
  return u?.volunteerId ? db.volunteer.findUnique({ where: { id: u.volunteerId } }) : null;
}

/** Volunteer app: my department's members; leaders also get today's attendance. */
export async function GET(req: NextRequest) {
  const v = await me(req);
  if (!v) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const { today: date, open, next } = await attendanceWindow();
  const members = await db.volunteer.findMany({
    where: { departmentId: v.departmentId },
    orderBy: [{ isLeader: "desc" }, { leadRank: "asc" }, { code: "asc" }],
    select: { id: true, code: true, name: true, mobile: true, isLeader: true, leadRank: true, gateLotId: true, ...(v.isLeader && { attendance: { where: { date }, select: { present: true } } }) },
  });
  return NextResponse.json({
    date, isLeader: v.isLeader,
    open: open ? { label: open.label } : null, // attendance can be marked today
    next: next ? { date: next.date, label: next.label } : null,
    members: members.map(({ attendance, mobile, gateLotId, ...m }) => ({
      ...m,
      gateLotId: v.isLeader ? gateLotId : undefined, // leader sees and sets gate postings
      mobile: v.isLeader || m.isLeader ? mobile : null, // members see only their leads' numbers
      present: v.isLeader ? (attendance?.[0]?.present ?? null) : undefined, // null = not marked yet
    })),
  });
}

/** Leader marks a member of their own department for today: { volunteerId, present: true | false | null } (null clears). */
export async function POST(req: NextRequest) {
  const v = await me(req);
  if (!v) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!v.isLeader) return NextResponse.json({ error: "Only the team leader can take attendance" }, { status: 403 });
  const { volunteerId, present } = await req.json();
  const target = await db.volunteer.findUnique({ where: { id: Number(volunteerId) } });
  if (!target || target.departmentId !== v.departmentId)
    return NextResponse.json({ error: "Not in your team" }, { status: 403 });

  const { today: date, open } = await attendanceWindow();
  if (!open) return NextResponse.json({ error: "Attendance is closed — today is not a scheduled attendance day" }, { status: 400 });
  const key = { volunteerId_date: { volunteerId: target.id, date } };
  if (present === null) await db.volAttendance.delete({ where: key }).catch(() => {});
  else await db.volAttendance.upsert({
    where: key,
    create: { volunteerId: target.id, date, present: !!present, markedBy: `volunteer:${v.code}` },
    update: { present: !!present, markedBy: `volunteer:${v.code}` },
  });
  return NextResponse.json({ ok: true });
}

/** Leader posts a member of their team at a parking lot's gate: { volunteerId, gateLotId: number | null }. */
export async function PATCH(req: NextRequest) {
  const v = await me(req);
  if (!v) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!v.isLeader) return NextResponse.json({ error: "Only the team leader can assign gates" }, { status: 403 });
  const { volunteerId, gateLotId } = await req.json();
  const target = await db.volunteer.findUnique({ where: { id: Number(volunteerId) } });
  if (!target || target.departmentId !== v.departmentId)
    return NextResponse.json({ error: "Not in your team" }, { status: 403 });
  const lotId = gateLotId ? Number(gateLotId) : null;
  if (lotId && !(await db.parkLot.findFirst({ where: { id: lotId, isActive: true } })))
    return NextResponse.json({ error: "Lot not found" }, { status: 400 });
  await db.volunteer.update({ where: { id: target.id }, data: { gateLotId: lotId } });
  return NextResponse.json({ ok: true });
}
