import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser, can, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";

const clean = (v: unknown) => (typeof v === "string" && v.trim()) || null;

export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "camp", "view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const all = new URL(req.url).searchParams.get("all") === "1";
  const [rows, doneAgg] = await Promise.all([
    db.campLabTest.findMany({ where: all ? undefined : { isActive: true }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
    db.campLabOrder.groupBy({ by: ["testId"], where: { status: "done" }, _count: { id: true } }),
  ]);
  const done = Object.fromEntries(doneAgg.map(d => [d.testId, d._count.id]));
  return NextResponse.json(rows.map(r => ({ ...r, doneTotal: done[r.id] ?? 0 })));
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "camp", "manage")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { name, unit, normalRange } = await req.json();
  if (!clean(name)) return NextResponse.json({ error: "name required" }, { status: 400 });
  const row = await db.campLabTest.create({ data: { name: name.trim(), unit: clean(unit), normalRange: clean(normalRange) } });
  await logChange(user.email, "create", `lab-test:${row.id}`, { name: row.name }, getIp(req));
  return NextResponse.json({ ...row, doneTotal: 0 });
}

export async function PUT(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "camp", "manage")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id, name, unit, normalRange, isActive } = await req.json();
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  if (name !== undefined && !clean(name)) return NextResponse.json({ error: "name required" }, { status: 400 });
  const row = await db.campLabTest.update({
    where: { id },
    data: {
      ...(name        !== undefined && { name: name.trim() }),
      ...(unit        !== undefined && { unit: clean(unit) }),
      ...(normalRange !== undefined && { normalRange: clean(normalRange) }),
      ...(isActive    !== undefined && { isActive: !!isActive }),
    },
  });
  await logChange(user.email, "update", `lab-test:${id}`, { name: row.name }, getIp(req));
  return NextResponse.json(row);
}

