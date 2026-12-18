import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, can, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { syncFromForm, roomUsage } from "@/lib/accDb";
import {
  planAssign, bedsNeeded, fillTemplate, STATUSES,
  DEFAULT_ALLOT_TPL, DEFAULT_REJECT_TPL, type Gender,
} from "@/lib/accommodation";

const INCLUDE = { allotments: { include: { room: { include: { building: true } } } } } as const;
/** Once allotted, only super admin can change the allotment or the request. */
const LOCKED = ["allotted", "checked_in"];
const LOCK_MSG = "Room already allotted — only super admin can change it";
const int = (v: unknown) => Math.max(0, parseInt(String(v)) || 0);
/** Desk-entered date/time; falls back to now. */
const when = (v: unknown) => { const d = new Date(String(v ?? "")); return isNaN(+d) ? new Date() : d; };
const str = (v: unknown) => (typeof v === "string" && v.trim()) || null;

/** Pull new form responses in, then list. ?status=pending&q=... */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "accommodation", "view");
  if (err) return err;

  const imported = await syncFromForm();
  const sp = new URL(req.url).searchParams;
  const status = sp.get("status");
  const q = sp.get("q")?.trim();

  const [rows, counts] = await Promise.all([
    db.accRequest.findMany({
      where: {
        ...(status && { status }),
        ...(q && { OR: [{ name: { contains: q } }, { mobile: { contains: q } }, { comingFrom: { contains: q } },
          // token "T-12" / "#12" / "12" → request id
          ...(/^(t-?|#)?\d{1,6}$/i.test(q) ? [{ id: Number(q.replace(/\D/g, "")) }] : [])] }),
      },
      include: INCLUDE,
      orderBy: { createdAt: "asc" },
    }),
    db.accRequest.groupBy({ by: ["status"], _count: { id: true } }),
  ]);
  return NextResponse.json({ imported, rows, counts: Object.fromEntries(counts.map(c => [c.status, c._count.id])) });
}

/** Walk-in / manual request. */
export async function POST(req: NextRequest) {
  const { user, err } = await requirePerm(req, "accommodation", "allocate");
  if (err) return err;
  const b = await req.json();
  if (!str(b.name) || !str(b.mobile)) return NextResponse.json({ error: "Name and mobile required" }, { status: 400 });
  const row = await db.accRequest.create({ data: fields(b) as never, include: INCLUDE });
  await logChange(user.email, "create", `acc-request:${row.id}`, { name: row.name }, getIp(req));
  return NextResponse.json(row);
}

/**
 * Edit request details. Once allotted / checked in, only super admin may edit — and may change the
 * head-count without unassigning (the UI then opens Move / split to fix the beds).
 */
export async function PUT(req: NextRequest) {
  const { user, err } = await requirePerm(req, "accommodation", "allocate");
  if (err) return err;
  const b = await req.json();
  const id = int(b.id);
  const cur = await db.accRequest.findUnique({ where: { id }, include: { allotments: true } });
  if (!cur) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const next = fields(b);
  const isSuper = user.role === "super";
  if (!isSuper && LOCKED.includes(cur.status)) return NextResponse.json({ error: LOCK_MSG }, { status: 403 });
  if (!isSuper && cur.allotments.length && bedsNeeded({ ...cur, ...next }) !== bedsNeeded(cur))
    return NextResponse.json({ error: "Unassign the room before changing the number of people" }, { status: 400 });
  const row = await db.accRequest.update({ where: { id }, data: next, include: INCLUDE });
  await logChange(user.email, "update", `acc-request:${id}`, { name: row.name }, getIp(req));
  return NextResponse.json(row);
}

function fields(b: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const k of ["name", "mobile"]) if (b[k] !== undefined) out[k] = str(b[k]) ?? "";
  for (const k of ["comingFrom", "arrival", "departure", "notes"]) if (b[k] !== undefined) out[k] = str(b[k]);
  for (const k of ["male", "female", "children", "senior"]) if (b[k] !== undefined) out[k] = int(b[k]);
  for (const k of ["specialNeeds", "ownVehicle"]) if (b[k] !== undefined) out[k] = !!b[k];
  return out;
}

type Req = Awaited<ReturnType<typeof loadReqs>>[number];
const loadReqs = (ids: number[]) => db.accRequest.findMany({ where: { id: { in: ids } }, include: INCLUDE, orderBy: { createdAt: "asc" } });

async function queueWa(r: Req, kind: "allot" | "reject") {
  if (!r.mobile.replace(/\D/g, "")) return false;
  const key = kind === "allot" ? "acc_wa_allot" : "acc_wa_reject";
  const tpl = (await db.setting.findUnique({ where: { key } }))?.value || (kind === "allot" ? DEFAULT_ALLOT_TPL : DEFAULT_REJECT_TPL);
  const blds = [...new Map(r.allotments.map(a => [a.room.building.id, a.room.building])).values()];
  const split = r.allotments.length > 1;
  const message = fillTemplate(tpl, {
    name: r.name.split(" ")[0],
    building: blds.map(x => x.name).join(", "),
    room: r.allotments.map(a => split ? `${a.room.name} (${a.beds} bed${a.beds > 1 ? "s" : ""})` : a.room.name).join(", "),
    address: blds[0]?.address ?? "",
    map: blds[0]?.mapUrl ?? "",
    contact: [blds[0]?.contactName, blds[0]?.contactPhone].filter(Boolean).join(" "),
  }).replace(/\n{3,}/g, "\n\n");
  await db.waQueue.create({ data: { whatsapp: r.mobile, recipientName: r.name, message, source: "accommodation" } });
  return true;
}

/**
 * Actions. { action, ids?: number[], id?: number, rooms?: [{roomId, beds}], notify?: boolean }
 *   auto     — assign every pending request it can (proposal)
 *   assign   — put one request in the given room(s) (move / split)
 *   unassign — back to pending
 *   confirm  — proposed → allotted, WhatsApp queued (also re-sends for allotted)
 *   reject / reopen
 *   checkin / checkout / undo_checkin   (desk permission)
 */
export async function PATCH(req: NextRequest) {
  const { user, err } = await requirePerm(req, "accommodation", "view");
  if (err) return err;
  const b = await req.json();
  const action = String(b.action ?? "");
  const desk = ["checkin", "checkout", "undo_checkin"].includes(action);
  if (!can(user, "accommodation", desk ? "checkin" : "allocate")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const ids: number[] = Array.isArray(b.ids) ? b.ids.map(int).filter(Boolean) : b.id ? [int(b.id)] : [];
  const ip = getIp(req);
  const isSuper = user.role === "super";
  const log = (detail: object) => logChange(user.email, "update", "acc-request", { action, ...detail }, ip);

  if (action === "auto") {
    // Serialised so two staff pressing at once can't double-book
    const result = await db.$transaction(async tx => {
      const [rooms, pending, used] = await Promise.all([
        tx.accRoom.findMany({ where: { isActive: true, building: { isActive: true } }, include: { building: { select: { order: true } } } }),
        tx.accRequest.findMany({ where: { status: "pending" }, orderBy: { createdAt: "asc" } }),
        roomUsage(tx),
      ]);
      const plan = planAssign(
        rooms.map(r => ({
          id: r.id, building: r.buildingId, beds: r.beds, free: r.beds - (used.get(r.id) ?? 0), gender: r.gender as Gender,
          accessible: r.accessible, order: r.building.order * 10000 + r.id, dorm: r.dorm, empty: !used.get(r.id),
        })),
        pending,
      );
      let assigned = 0;
      for (const r of pending) {
        const pieces = plan.get(r.id);
        if (pieces) {
          await tx.accAllotment.createMany({ data: pieces.map(p => ({ requestId: r.id, roomId: p.roomId, beds: p.beds })) });
          await tx.accRequest.update({ where: { id: r.id }, data: { status: "proposed", noFit: false } });
          assigned++;
        } else {
          await tx.accRequest.update({ where: { id: r.id }, data: { noFit: true } });
        }
      }
      return { assigned, noFit: pending.length - assigned };
    }, { isolationLevel: "Serializable" });
    await log(result);
    return NextResponse.json(result);
  }

  if (action === "assign") {
    const id = ids[0];
    const want: Array<{ roomId: number; beds: number }> = (Array.isArray(b.rooms) ? b.rooms : [])
      .map((x: { roomId: unknown; beds: unknown }) => ({ roomId: int(x.roomId), beds: int(x.beds) }))
      .filter((x: { roomId: number; beds: number }) => x.roomId && x.beds);
    const r = (await loadReqs([id]))[0];
    if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (["checked_out", "rejected"].includes(r.status)) return NextResponse.json({ error: `Request is ${r.status.replace("_", " ")}` }, { status: 400 });
    if (!isSuper && LOCKED.includes(r.status)) return NextResponse.json({ error: LOCK_MSG }, { status: 403 });
    const need = bedsNeeded(r);
    const total = want.reduce((s, x) => s + x.beds, 0);
    if (total !== need) return NextResponse.json({ error: `This group needs ${need} bed${need > 1 ? "s" : ""}; ${total} selected` }, { status: 400 });

    try {
      await db.$transaction(async tx => {
        await tx.accAllotment.deleteMany({ where: { requestId: id } }); // own beds don't count against the new rooms
        const used = await roomUsage(tx);
        const rooms = await tx.accRoom.findMany({ where: { id: { in: want.map(x => x.roomId) } } });
        for (const w of want) {
          const room = rooms.find(x => x.id === w.roomId);
          if (!room || !room.isActive) throw new Error("Room not available");
          const free = room.beds - (used.get(room.id) ?? 0);
          if (!room.dorm && used.get(room.id)) throw new Error(`${room.name} is a private room already given to another group`);
          if (w.beds > free) throw new Error(`${room.name} has only ${free} free bed${free === 1 ? "" : "s"}`);
          await tx.accAllotment.create({ data: { requestId: id, roomId: room.id, beds: w.beds } });
        }
        // A moved group must be re-confirmed (and re-notified) — except guests already in, who just move
        await tx.accRequest.update({ where: { id }, data: { status: r.status === "checked_in" ? "checked_in" : "proposed", noFit: false } });
      }, { isolationLevel: "Serializable" });
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }
    await log({ id, rooms: want });
    return NextResponse.json((await loadReqs([id]))[0]);
  }

  const reqs = await loadReqs(ids);
  if (!reqs.length) return NextResponse.json({ error: "Nothing selected" }, { status: 400 });
  const by = (st: string[]) => reqs.filter(r => st.includes(r.status));
  if (["unassign", "reject"].includes(action) && !isSuper && reqs.some(r => LOCKED.includes(r.status)))
    return NextResponse.json({ error: LOCK_MSG }, { status: 403 });
  const setStatus = (rs: Req[], data: object) => db.accRequest.updateMany({ where: { id: { in: rs.map(r => r.id) } }, data });

  if (action === "unassign") {
    const rs = by(["proposed", "allotted"]);
    await db.accAllotment.deleteMany({ where: { requestId: { in: rs.map(r => r.id) } } });
    await setStatus(rs, { status: "pending", notifiedAt: null });
    await log({ ids: rs.map(r => r.id) });
    return NextResponse.json({ updated: rs.length });
  }

  if (action === "confirm") {
    const rs = by(["proposed", "allotted"]);
    let sent = 0;
    if (b.notify !== false) for (const r of rs) if (await queueWa(r, "allot")) sent++;
    await setStatus(rs, { status: "allotted", notifiedAt: b.notify !== false ? new Date() : undefined });
    await log({ ids: rs.map(r => r.id), sent });
    return NextResponse.json({ updated: rs.length, sent });
  }

  if (action === "reject") {
    const rs = by(["pending", "proposed", "allotted"]);
    let sent = 0;
    if (b.notify) for (const r of rs) if (await queueWa(r, "reject")) sent++;
    await db.accAllotment.deleteMany({ where: { requestId: { in: rs.map(r => r.id) } } });
    await setStatus(rs, { status: "rejected" });
    await log({ ids: rs.map(r => r.id), sent });
    return NextResponse.json({ updated: rs.length, sent });
  }

  if (action === "reopen") {
    const rs = by(["rejected"]);
    await setStatus(rs, { status: "pending", noFit: false, notifiedAt: null });
    await log({ ids: rs.map(r => r.id) });
    return NextResponse.json({ updated: rs.length });
  }

  if (action === "checkin") {
    const rs = by(["proposed", "allotted"]).filter(r => r.allotments.length);
    if (!rs.length) return NextResponse.json({ error: "No room allotted yet" }, { status: 400 });
    await setStatus(rs, { status: "checked_in", checkedInAt: when(b.at) });
    await log({ ids: rs.map(r => r.id) });
    return NextResponse.json({ updated: rs.length });
  }
  if (action === "checkout") {
    const rs = by(["checked_in"]);
    await setStatus(rs, { status: "checked_out", checkedOutAt: when(b.at) });
    await log({ ids: rs.map(r => r.id) });
    return NextResponse.json({ updated: rs.length });
  }
  if (action === "undo_checkin") {
    const rs = by(["checked_in", "checked_out"]);
    // Undoing a check-out re-takes beds that may since have been given away
    const used = await roomUsage();
    for (const r of rs.filter(x => x.status === "checked_out"))
      for (const a of r.allotments)
        if (a.beds > a.room.beds - (used.get(a.roomId) ?? 0)) return NextResponse.json({ error: `${a.room.name} no longer has space` }, { status: 400 });
    for (const r of rs) await db.accRequest.update({ where: { id: r.id }, data: r.status === "checked_in" ? { status: "allotted", checkedInAt: null } : { status: "checked_in", checkedOutAt: null } });
    await log({ ids: rs.map(r => r.id) });
    return NextResponse.json({ updated: rs.length });
  }

  return NextResponse.json({ error: `Unknown action. Use one of: auto, assign, unassign, confirm, reject, reopen, checkin, checkout, undo_checkin (statuses: ${STATUSES.join(", ")})` }, { status: 400 });
}
