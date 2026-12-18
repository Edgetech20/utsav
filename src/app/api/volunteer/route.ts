import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { sendAppAccess } from "@/lib/volApp";
import { resyncRadio } from "@/lib/radio";

const guard = (req: NextRequest, a: "view" | "edit" | "delete" | "leader") => requirePerm(req, "volunteer", a);

// Never send the PIN hash or lock counters to the browser
function pub<T extends { pinHash: string | null; pinFails: number }>(r: T) {
  const { pinHash, pinFails, ...rest } = r;
  void pinFails;
  return { ...rest, hasPin: !!pinHash };
}

// Next free "SEC-007" for a department (max existing + 1, so deletes never cause reuse collisions)
async function nextCode(deptCode: string) {
  const rows = await db.volunteer.findMany({ where: { code: { startsWith: `${deptCode}-` } }, select: { code: true } });
  const max = Math.max(0, ...rows.map(r => parseInt(r.code.slice(deptCode.length + 1)) || 0));
  return `${deptCode}-${String(max + 1).padStart(3, "0")}`;
}

// Create/update with a fresh code; retry if two admins grab the same number at once (unique constraint)
async function withCode<T>(deptCode: string, write: (code: string) => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await write(await nextCode(deptCode)); }
    catch (e) { if (i >= 2 || (e as { code?: string }).code !== "P2002") throw e; }
  }
}

export async function GET(req: NextRequest) {
  const { err } = await guard(req, "view");
  if (err) return err;
  // ?gateLots=1 → lots a parking volunteer can be posted at (same filter as the leader's picker in the app)
  if (new URL(req.url).searchParams.get("gateLots"))
    return NextResponse.json(await db.parkLot.findMany({ where: { isActive: true, tracking: true }, select: { id: true, name: true }, orderBy: [{ order: "asc" }, { id: "asc" }] }));
  const [rows, parkDepts] = await Promise.all([
    db.volunteer.findMany({ include: { department: true, gateLot: { select: { name: true } } }, orderBy: [{ departmentId: "asc" }, { isLeader: "desc" }, { leadRank: "asc" }, { code: "asc" }] }),
    // parking departments = their app role grants any parking permission, or they're named/coded "parking" (no role set yet)
    db.volDepartment.findMany({ where: { OR: [
      { role: { permissions: { some: { perm: { startsWith: "parking:" } } } } },
      { name: { contains: "parking" } }, { code: "PAR" },
    ] }, select: { id: true } }),
  ]);
  const parking = new Set(parkDepts.map(d => d.id));
  // Attach what they filled on the linked form (age, gender…) for display
  const ids = rows.flatMap(r => r.responseId ? [r.responseId] : []);
  const resps = ids.length ? await db.dynamicFormResponse.findMany({ where: { id: { in: ids } }, select: { id: true, data: true } }) : [];
  const answers = new Map(resps.map(r => { try { return [r.id, JSON.parse(r.data)]; } catch { return [r.id, {}]; } }));
  // Delivery status of each volunteer's last app-access WhatsApp
  const waIds = rows.flatMap(r => r.pinWaId ? [r.pinWaId] : []);
  const was = waIds.length ? await db.waQueue.findMany({ where: { id: { in: waIds } }, select: { id: true, status: true } }) : [];
  const waStatus = new Map(was.map(w => [w.id, w.status]));
  return NextResponse.json(rows.map(r => ({
    ...pub(r),
    parkingDept: parking.has(r.departmentId),
    answers: (r.responseId && answers.get(r.responseId)) || {},
    pinStatus: r.pinWaId ? waStatus.get(r.pinWaId) ?? "pending" : null, // pending | sent | failed | null (never sent)
  })));
}

export async function POST(req: NextRequest) {
  const { user, err } = await guard(req, "edit");
  if (err) return err;
  const { name, mobile, address, departmentId, responseId } = await req.json();
  if (!name?.trim() || !mobile?.trim() || !departmentId)
    return NextResponse.json({ error: "Name, mobile and department are required" }, { status: 400 });
  const dept = await db.volDepartment.findUnique({ where: { id: departmentId } });
  if (!dept) return NextResponse.json({ error: "Department not found" }, { status: 400 });
  if (responseId && await db.volunteer.findUnique({ where: { responseId } }))
    return NextResponse.json({ error: "Already registered from this form entry" }, { status: 400 });

  const row = await withCode(dept.code, code => db.volunteer.create({
    data: { code, name: name.trim(), mobile: mobile.trim(), address: address?.trim() || null, departmentId, responseId: responseId || null },
    include: { department: true },
  }));
  await logChange(user.email, "create", `volunteer:${row.id}`, { code: row.code, name: row.name }, getIp(req));
  await sendAppAccess(row.id, new URL(req.url).origin); // WhatsApp: app link, ID, PIN
  return NextResponse.json(pub(row));
}

export async function PUT(req: NextRequest) {
  const { user, err } = await guard(req, "edit");
  if (err) return err;
  const { id, name, mobile, address, departmentId, gateLotId } = await req.json();
  const cur = await db.volunteer.findUnique({ where: { id } });
  if (!cur) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const lotId = gateLotId ? Number(gateLotId) : null;
  if (lotId && !(await db.parkLot.findFirst({ where: { id: lotId, isActive: true } })))
    return NextResponse.json({ error: "Lot not found" }, { status: 400 });
  const data = {
    ...(gateLotId !== undefined && { gateLotId: lotId }),
    ...(name !== undefined && { name: name.trim() }),
    ...(mobile !== undefined && { mobile: mobile.trim() }),
    ...(address !== undefined && { address: address?.trim() || null }),
  };
  // Moving to another department gives a new ID with that department's prefix
  const dept = departmentId && departmentId !== cur.departmentId ? await db.volDepartment.findUnique({ where: { id: departmentId } }) : null;
  const row = dept
    // a leader moved out stops leading the old department
    ? await withCode(dept.code, code => db.volunteer.update({ where: { id }, data: { ...data, code, departmentId, isLeader: false, leadRank: null, gateLotId: null }, include: { department: true } }))
    : await db.volunteer.update({ where: { id }, data, include: { department: true } });
  await logChange(user.email, "update", `volunteer:${id}`, { code: row.code, name: row.name }, getIp(req));
  // New ID → tell them (PIN stays). No PIN yet → nothing to update, they get it with "Send PIN".
  if (dept && cur.pinHash) await sendAppAccess(id, new URL(req.url).origin, { pin: false });
  return NextResponse.json(pub(row));
}

/** { id, leadRank: 1 | 2 | 3 | null } — set or clear a lead position (LEAD_ROLES). One person per position per
 *  department: giving it to someone takes it from whoever had it. */
export async function PATCH(req: NextRequest) {
  const { user, err } = await guard(req, "leader");
  if (err) return err;
  const { id, leadRank } = await req.json();
  const rank = [1, 2, 3].includes(Number(leadRank)) ? Number(leadRank) : null;
  const cur = await db.volunteer.findUnique({ where: { id } });
  if (!cur) return NextResponse.json({ error: "Not found" }, { status: 404 });
  // rank 1 also matches leaders set before ranks existed (isLeader with no rank)
  const holder = rank === 1 ? { OR: [{ leadRank: 1 }, { isLeader: true, leadRank: null }] } : { leadRank: rank };
  await db.$transaction([
    ...(rank ? [db.volunteer.updateMany({ where: { departmentId: cur.departmentId, id: { not: id }, ...holder }, data: { isLeader: false, leadRank: null } })] : []),
    db.volunteer.update({ where: { id }, data: { isLeader: !!rank, leadRank: rank } }),
  ]);
  await logChange(user.email, "update", `volunteer:${id}`, { code: cur.code, name: cur.name, leadRank: rank }, getIp(req));
  resyncRadio(); // leader ↔ volunteer can change which channels they may be in
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const { user, err } = await guard(req, "delete");
  if (err) return err;
  const { id } = await req.json();
  const row = await db.volunteer.delete({ where: { id } }).catch(() => null);
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await logChange(user.email, "delete", `volunteer:${id}`, { code: row.code, name: row.name }, getIp(req));
  resyncRadio(); // a deleted volunteer drops off any channel they're in
  return NextResponse.json({ ok: true });
}
