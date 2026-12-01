import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser, can } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "camp", "view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const depts = await db.campDepartment.findMany({
    where: { isActive: true },
    orderBy: { order: "asc" },
  });

  const counts = await db.campPatient.groupBy({
    by: ["departmentId", "status"],
    _count: { id: true },
  });

  const byDept: Record<number, Record<string, number>> = {};
  for (const c of counts) {
    if (!byDept[c.departmentId]) byDept[c.departmentId] = {};
    byDept[c.departmentId][c.status] = c._count.id;
  }

  const departments = depts.map(d => {
    const s          = byDept[d.id] ?? {};
    const waiting    = s.waiting    ?? 0;
    const called     = s.called     ?? 0;
    const doctorDone = s.doctor_done ?? 0;
    const completed  = s.completed  ?? 0;
    return {
      id: d.id, code: d.code, name: d.name,
      waiting, called, doctorDone, completed,
      total: waiting + called + doctorDone + completed,
    };
  });

  const total      = departments.reduce((s, d) => s + d.total,       0);
  const waiting    = departments.reduce((s, d) => s + d.waiting,     0);
  const called     = departments.reduce((s, d) => s + d.called,      0);
  const doctorDone = departments.reduce((s, d) => s + d.doctorDone,  0);
  const completed  = departments.reduce((s, d) => s + d.completed,   0);

  const [labTests, labAgg] = await Promise.all([
    db.campLabTest.findMany({ orderBy: [{ order: "asc" }, { name: "asc" }] }),
    db.campLabOrder.groupBy({ by: ["testId", "status"], _count: { id: true } }),
  ]);
  const lab = labTests.map(t => {
    const n = (status: string) => labAgg.find(a => a.testId === t.id && a.status === status)?._count.id ?? 0;
    return { id: t.id, name: t.name, done: n("done"), pending: n("pending") };
  }).filter(t => t.done || t.pending);

  return NextResponse.json({ total, waiting, called, doctorDone, completed, departments, lab });
}
