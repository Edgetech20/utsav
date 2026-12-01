import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, can, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { lotUsage, newPassCode, syncFromAccommodation, syncFromForm, passUrl } from "@/lib/parkDb";
import { fillTemplate } from "@/lib/accommodation";
import {
  planParking, capOf, normPlate, VTYPES, CATEGORIES, VTYPE_LABEL,
  DEFAULT_PASS_TPL, DEFAULT_PREJECT_TPL, type VType, type Category,
} from "@/lib/parking";

const INCLUDE = {
  lot: true,
  accRequest: { select: { id: true, status: true, allotments: { select: { room: { select: { name: true, buildingId: true, building: { select: { name: true } } } } } } } },
} as const;
const int = (v: unknown) => Math.max(0, parseInt(String(v)) || 0);
const str = (v: unknown) => (typeof v === "string" && v.trim()) || null;

/** Pull new accommodation vehicles in, then list. ?status=&q=  ·  ?volunteers=1 → volunteer picker list */
export async function GET(req: NextRequest) {
  const { user, err } = await requirePerm(req, "parking", "view");
  if (err) return err;
  const sp = new URL(req.url).searchParams;

  if (sp.get("volunteers")) {
    if (!can(user, "parking", "allocate")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const vols = await db.volunteer.findMany({ select: { id: true, code: true, name: true, mobile: true, department: { select: { name: true } } }, orderBy: { code: "asc" } });
    return NextResponse.json(vols);
  }

  const imported = (await syncFromAccommodation()) + (await syncFromForm());
  const status = sp.get("status");
  const q = sp.get("q")?.trim();
  const plate = normPlate(q);
  const [rows, counts] = await Promise.all([
    db.parkVehicle.findMany({
      where: {
        ...(status && { status }),
        ...(q && { OR: [{ ownerName: { contains: q } }, { mobile: { contains: q } }, ...(plate ? [{ number: { contains: plate } }] : [])] }),
      },
      include: INCLUDE,
      orderBy: { createdAt: "asc" },
    }),
    db.parkVehicle.groupBy({ by: ["status"], _count: { id: true } }),
  ]);
  return NextResponse.json({ imported, rows, counts: Object.fromEntries(counts.map(c => [c.status, c._count.id])) });
}

function fields(b: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  if (b.number !== undefined) out.number = normPlate(String(b.number ?? ""));
  if (b.type !== undefined) out.type = (VTYPES as readonly string[]).includes(String(b.type)) ? b.type : "car";
  if (b.category !== undefined) out.category = (CATEGORIES as readonly string[]).includes(String(b.category)) ? b.category : "visitor";
  if (b.ownerName !== undefined) out.ownerName = str(b.ownerName) ?? "";
  for (const k of ["mobile", "notes"]) if (b[k] !== undefined) out[k] = str(b[k]);
  if (b.volunteerId !== undefined) out.volunteerId = b.volunteerId ? int(b.volunteerId) : null;
  return out;
}
const dupNumber = (e: unknown) => (e as { code?: string }).code === "P2002";

/** Add a staff / VIP / any vehicle by hand. */
export async function POST(req: NextRequest) {
  const { user, err } = await requirePerm(req, "parking", "allocate");
  if (err) return err;
  const b = await req.json();
  const data = fields(b);
  if (!data.ownerName) return NextResponse.json({ error: "Owner name required" }, { status: 400 });
  try {
    const row = await db.parkVehicle.create({ data: { ...data, passCode: newPassCode() } as never, include: INCLUDE });
    await logChange(user.email, "create", `park-vehicle:${row.id}`, { number: row.number, owner: row.ownerName }, getIp(req));
    return NextResponse.json(row);
  } catch (e) {
    if (dupNumber(e)) return NextResponse.json({ error: "That vehicle number is already registered" }, { status: 400 });
    throw e;
  }
}

/** Edit details. Changing the type of a vehicle that holds a space is refused (the space is per type). */
export async function PUT(req: NextRequest) {
  const { user, err } = await requirePerm(req, "parking", "allocate");
  if (err) return err;
  const b = await req.json();
  const id = int(b.id);
  const cur = await db.parkVehicle.findUnique({ where: { id } });
  if (!cur) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const data = fields(b);
  if (cur.lotId && data.type && data.type !== cur.type && ["proposed", "allotted", "in"].includes(cur.status))
    return NextResponse.json({ error: "Unassign the lot before changing the vehicle type" }, { status: 400 });
  try {
    const row = await db.parkVehicle.update({ where: { id }, data, include: INCLUDE });
    await logChange(user.email, "update", `park-vehicle:${id}`, { number: row.number }, getIp(req));
    return NextResponse.json(row);
  } catch (e) {
    if (dupNumber(e)) return NextResponse.json({ error: "That vehicle number is already registered" }, { status: 400 });
    throw e;
  }
}

type Veh = Awaited<ReturnType<typeof loadVehs>>[number];
const loadVehs = (ids: number[]) => db.parkVehicle.findMany({ where: { id: { in: ids } }, include: INCLUDE, orderBy: { createdAt: "asc" } });

async function queueWa(v: Veh, kind: "pass" | "reject", origin: string) {
  if (!v.mobile?.replace(/\D/g, "")) return false;
  const key = kind === "pass" ? "park_wa_pass" : "park_wa_reject";
  const tpl = (await db.setting.findUnique({ where: { key } }))?.value || (kind === "pass" ? DEFAULT_PASS_TPL : DEFAULT_PREJECT_TPL);
  const message = fillTemplate(tpl, {
    name: v.ownerName.split(" ")[0],
    vehicle: [VTYPE_LABEL[v.type as VType], v.number].filter(Boolean).join(" · "),
    lot: v.lot?.name ?? "",
    address: v.lot?.address ?? "",
    map: v.lot?.mapUrl ?? "",
    pass: passUrl(v.passCode, origin),
  }).replace(/\n{3,}/g, "\n\n");
  await db.waQueue.create({ data: { whatsapp: v.mobile, recipientName: v.ownerName, message, source: "parking" } });
  return true;
}

/**
 * { action, ids?, id?, lotId?, notify? }
 *   auto · assign (id + lotId) · unassign · confirm (queues pass WhatsApp) · reject · reopen
 */
export async function PATCH(req: NextRequest) {
  const { user, err } = await requirePerm(req, "parking", "allocate");
  if (err) return err;
  const b = await req.json();
  const action = String(b.action ?? "");
  const ids: number[] = Array.isArray(b.ids) ? b.ids.map(int).filter(Boolean) : b.id ? [int(b.id)] : [];
  const ip = getIp(req);
  const origin = new URL(req.url).origin;
  const log = (detail: object) => logChange(user.email, "update", "park-vehicle", { action, ...detail }, ip);

  if (action === "auto") {
    const result = await db.$transaction(async tx => {
      const [lots, pending, used] = await Promise.all([
        tx.parkLot.findMany({ where: { isActive: true } }),
        tx.parkVehicle.findMany({ where: { status: "pending" }, include: INCLUDE, orderBy: { createdAt: "asc" } }),
        lotUsage(tx),
      ]);
      const plan = planParking(
        lots.map(l => {
          const u = used.get(l.id) ?? { "2w": 0, car: 0, bus: 0 };
          return { id: l.id, reservedFor: l.reservedFor as Category | null, nearBuildingId: l.nearBuildingId, order: l.order,
            free: { "2w": l.cap2w - u["2w"], car: l.capCar - u.car, bus: l.capBus - u.bus } };
        }),
        pending.map(v => ({ id: v.id, type: v.type as VType, category: v.category as Category, buildingId: v.accRequest?.allotments[0]?.room.buildingId ?? null })),
      );
      let assigned = 0;
      for (const v of pending) {
        const lotId = plan.get(v.id);
        await tx.parkVehicle.update({ where: { id: v.id }, data: lotId ? { lotId, status: "proposed", noFit: false } : { noFit: true } });
        if (lotId) assigned++;
      }
      return { assigned, noFit: pending.length - assigned };
    }, { isolationLevel: "Serializable" });
    await log(result);
    return NextResponse.json(result);
  }

  if (action === "assign") {
    const lotId = int(b.lotId);
    try {
      await db.$transaction(async tx => {
        const v = await tx.parkVehicle.findUnique({ where: { id: ids[0] } });
        const lot = await tx.parkLot.findUnique({ where: { id: lotId } });
        if (!v || !lot || !lot.isActive) throw new Error("Vehicle or lot not found");
        if (["rejected"].includes(v.status)) throw new Error("Vehicle is rejected — reopen it first");
        const used = (await lotUsage(tx)).get(lotId)?.[v.type as VType] ?? 0;
        const own = v.lotId === lotId && ["proposed", "allotted", "in"].includes(v.status) ? 1 : 0;
        if (used - own >= capOf(lot, v.type as VType)) throw new Error(`${lot.name} has no ${VTYPE_LABEL[v.type as VType]} space left`);
        await tx.parkVehicle.update({ where: { id: v.id }, data: {
          lotId, noFit: false,
          // a vehicle already parked just changes lot; others must be re-confirmed (new pass message)
          status: v.status === "in" ? "in" : "proposed",
        } });
      }, { isolationLevel: "Serializable" });
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }
    await log({ id: ids[0], lotId });
    return NextResponse.json((await loadVehs(ids))[0]);
  }

  const vs = await loadVehs(ids);
  if (!vs.length) return NextResponse.json({ error: "Nothing selected" }, { status: 400 });
  const by = (st: string[]) => vs.filter(v => st.includes(v.status));
  const setStatus = (list: Veh[], data: object) => db.parkVehicle.updateMany({ where: { id: { in: list.map(v => v.id) } }, data });

  if (action === "unassign") {
    const list = by(["proposed", "allotted"]);
    await setStatus(list, { status: "pending", lotId: null, notifiedAt: null });
    await log({ ids: list.map(v => v.id) });
    return NextResponse.json({ updated: list.length });
  }
  if (action === "confirm") {
    const list = by(["proposed", "allotted"]).filter(v => v.lotId);
    let sent = 0;
    if (b.notify !== false) for (const v of list) if (await queueWa(v, "pass", origin)) sent++;
    await setStatus(list, { status: "allotted", ...(b.notify !== false && { notifiedAt: new Date() }) });
    await log({ ids: list.map(v => v.id), sent });
    return NextResponse.json({ updated: list.length, sent });
  }
  if (action === "reject") {
    const list = by(["pending", "proposed", "allotted"]);
    let sent = 0;
    if (b.notify) for (const v of list) if (await queueWa(v, "reject", origin)) sent++;
    await setStatus(list, { status: "rejected", lotId: null });
    await log({ ids: list.map(v => v.id), sent });
    return NextResponse.json({ updated: list.length, sent });
  }
  if (action === "reopen") {
    const list = by(["rejected"]);
    await setStatus(list, { status: "pending", noFit: false, notifiedAt: null });
    await log({ ids: list.map(v => v.id) });
    return NextResponse.json({ updated: list.length });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
