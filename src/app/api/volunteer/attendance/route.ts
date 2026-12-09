import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { eventDate } from "@/lib/volApp";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * ?date=2026-12-01 → every volunteer with that day's mark, plus the attendance schedule.
 * No date → today if scheduled, else the latest scheduled day before today, else today.
 */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "volunteer", "view");
  if (err) return err;
  const today = eventDate();
  const schedule = await db.volAttendDay.findMany({ orderBy: { date: "asc" }, select: { date: true, label: true } });
  const q = new URL(req.url).searchParams.get("date") ?? "";
  const date = DATE.test(q) ? q
    : schedule.some(d => d.date === today) ? today
    : schedule.filter(d => d.date < today).at(-1)?.date ?? today;

  const vols = await db.volunteer.findMany({
    orderBy: [{ departmentId: "asc" }, { isLeader: "desc" }, { leadRank: "asc" }, { code: "asc" }],
    select: { id: true, code: true, name: true, mobile: true, isLeader: true, leadRank: true, departmentId: true, attendance: { where: { date }, select: { present: true, markedBy: true } } },
  });
  return NextResponse.json({
    date, today, schedule,
    open: date === today && schedule.some(d => d.date === today), // marking allowed only on a scheduled day, that day
    volunteers: vols.map(({ attendance, ...v }) => ({ ...v, present: attendance[0]?.present ?? null, markedBy: attendance[0]?.markedBy ?? null })),
  });
}

/** Mark anyone, today only, and only if today is scheduled: { volunteerId, present: true | false | null } (null clears). */
export async function POST(req: NextRequest) {
  const { user, err } = await requirePerm(req, "volunteer", "attendance");
  if (err) return err;
  const { volunteerId, present } = await req.json();
  const date = eventDate();
  if (!(await db.volAttendDay.findUnique({ where: { date } })))
    return NextResponse.json({ error: "Attendance is closed — today is not a scheduled attendance day" }, { status: 400 });
  const v = await db.volunteer.findUnique({ where: { id: Number(volunteerId) } });
  if (!v) return NextResponse.json({ error: "Volunteer not found" }, { status: 404 });

  const key = { volunteerId_date: { volunteerId: v.id, date } };
  if (present === null) await db.volAttendance.delete({ where: key }).catch(() => {});
  else await db.volAttendance.upsert({
    where: key,
    create: { volunteerId: v.id, date, present: !!present, markedBy: user.email },
    update: { present: !!present, markedBy: user.email },
  });
  await logChange(user.email, "update", `volunteer:${v.id}`, { attendance: date, present }, getIp(req));
  return NextResponse.json({ ok: true });
}

/** Schedule a day: { date, label? } — today or later. */
export async function PUT(req: NextRequest) {
  const { user, err } = await requirePerm(req, "volunteer", "attendance");
  if (err) return err;
  const { date, label } = await req.json();
  if (!DATE.test(String(date)) || date < eventDate()) return NextResponse.json({ error: "Pick today or a future date" }, { status: 400 });
  await db.volAttendDay.upsert({
    where: { date },
    create: { date, label: label?.trim() || null, createdBy: user.email },
    update: { label: label?.trim() || null },
  });
  await logChange(user.email, "create", `vol-attend-day:${date}`, { label }, getIp(req));
  return NextResponse.json({ ok: true });
}

/** Unschedule a day: { date }. Marks already taken on it are kept for the report. */
export async function DELETE(req: NextRequest) {
  const { user, err } = await requirePerm(req, "volunteer", "attendance");
  if (err) return err;
  const { date } = await req.json();
  await db.volAttendDay.delete({ where: { date: String(date) } }).catch(() => {});
  await logChange(user.email, "delete", `vol-attend-day:${date}`, undefined, getIp(req));
  return NextResponse.json({ ok: true });
}
