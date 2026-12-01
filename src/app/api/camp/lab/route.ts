import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser, can, getIp, type SessionUser } from "@/lib/auth";
import { logChange } from "@/lib/changelog";

// Registration desk, doctor and camp admin can order / cancel tests; the lab enters results.
const canOrder = (u: SessionUser) => can(u, "camp", "register") || can(u, "camp", "consult") || can(u, "camp", "manage");

export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "camp", "view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const sp        = new URL(req.url).searchParams;
  const patientId = parseInt(sp.get("patientId") ?? "");
  const status    = sp.get("status");

  // One patient's tests
  if (patientId) {
    const rows = await db.campLabOrder.findMany({
      where: { patientId }, include: { test: true }, orderBy: { orderedAt: "asc" },
    });
    return NextResponse.json(rows);
  }

  // Lab queue: orders with their patient; done list is newest first and capped
  const rows = await db.campLabOrder.findMany({
    where: status ? { status } : undefined,
    include: { test: true, patient: { select: { id: true, token: true, name: true, age: true, gender: true, status: true, department: { select: { name: true } } } } },
    orderBy: status === "done" ? { doneAt: "desc" } : { orderedAt: "asc" },
    take: status === "done" ? 300 : undefined,
  });
  return NextResponse.json(rows);
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!canOrder(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { patientId, testIds } = await req.json();
  if (!patientId || !Array.isArray(testIds) || testIds.length === 0)
    return NextResponse.json({ error: "patientId and testIds required" }, { status: 400 });

  const patient = await db.campPatient.findUnique({ where: { id: patientId } });
  if (!patient) return NextResponse.json({ error: "Patient not found" }, { status: 404 });

  const tests = await db.campLabTest.findMany({ where: { id: { in: testIds.map(Number) }, isActive: true } });
  await db.campLabOrder.createMany({
    data: tests.map(t => ({ patientId, testId: t.id, orderedBy: user.email })),
    skipDuplicates: true, // already ordered → keep the existing order/result
  });
  await logChange(user.email, "create", `camp-lab:${patientId}`, { token: patient.token, tests: tests.map(t => t.name) }, getIp(req));

  const rows = await db.campLabOrder.findMany({ where: { patientId }, include: { test: true }, orderBy: { orderedAt: "asc" } });
  return NextResponse.json(rows);
}

export async function PUT(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "camp", "lab")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id, result } = await req.json();
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const value = typeof result === "string" ? result.trim() : "";

  // Empty result re-opens the test (typo fix); otherwise mark done
  const row = await db.campLabOrder.update({
    where: { id },
    data: value
      ? { result: value, status: "done", doneBy: user.email, doneAt: new Date() }
      : { result: null, status: "pending", doneBy: null, doneAt: null },
    include: { test: true, patient: { select: { token: true } } },
  });
  await logChange(user.email, "update", `camp-lab:${row.patientId}`, { token: row.patient.token, test: row.test.name, result: value || null }, getIp(req));
  return NextResponse.json(row);
}

export async function DELETE(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!canOrder(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const id = parseInt(new URL(req.url).searchParams.get("id") ?? "");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const order = await db.campLabOrder.findUnique({ where: { id }, include: { test: true, patient: { select: { token: true } } } });
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (order.status !== "pending") return NextResponse.json({ error: "Result already entered — can't cancel" }, { status: 400 });

  await db.campLabOrder.delete({ where: { id } });
  await logChange(user.email, "delete", `camp-lab:${order.patientId}`, { token: order.patient.token, test: order.test.name }, getIp(req));
  return NextResponse.json({ ok: true });
}
