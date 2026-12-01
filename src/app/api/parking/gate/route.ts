import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { lotUsage, newPassCode } from "@/lib/parkDb";
import { capOf, normPlate, VTYPES, VTYPE_LABEL, type VType } from "@/lib/parking";

const INCLUDE = { lot: { select: { id: true, name: true } } } as const;
const int = (v: unknown) => Math.max(0, parseInt(String(v)) || 0);

/** Find a vehicle by scanned pass code or typed number (exact first, then partial). */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "parking", "gate");
  if (err) return err;
  const raw = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  // a scanned QR holds the pass link; keep just the code
  const q = raw.replace(/^.*\/p\//, "");
  const plate = normPlate(q);
  if (!plate) return NextResponse.json([]);
  const exact = await db.parkVehicle.findMany({ where: { OR: [{ passCode: plate }, { number: plate }] }, include: INCLUDE });
  if (exact.length) return NextResponse.json(exact);
  const partial = await db.parkVehicle.findMany({
    where: { OR: [{ number: { contains: plate } }, { ownerName: { contains: q } }, { mobile: { contains: q } }] },
    include: INCLUDE, take: 10,
  });
  return NextResponse.json(partial);
}

/** Lots (active, tracked) with space for this type, most free first — offered when a lot is full. */
async function alternatives(type: VType, exceptLot: number) {
  const [lots, used] = await Promise.all([db.parkLot.findMany({ where: { isActive: true, tracking: true, reservedFor: null } }), lotUsage()]);
  return lots.filter(l => l.id !== exceptLot)
    .map(l => ({ id: l.id, name: l.name, free: capOf(l, type) - (used.get(l.id)?.[type] ?? 0) }))
    .filter(l => l.free > 0).sort((a, b) => b.free - a.free).slice(0, 3);
}

/**
 * { action: "in", id, lotId, force?, number?, people? } — force parks it here even if its pass says another lot;
 *                                                  number corrects / fills the plate, people = head-count that came
 * { action: "out", id }
 * { action: "walkin", lotId, type, number, ownerName?, mobile?, people? }
 * Problems come back as { error, code, ... } so the gate screen can offer the next step.
 */
export async function POST(req: NextRequest) {
  const { user, err } = await requirePerm(req, "parking", "gate");
  if (err) return err;
  const b = await req.json();
  const lotId = int(b.lotId);
  const by = user.email;
  const people = int(b.people) || null;

  if (b.action === "out") {
    const v = await db.parkVehicle.findUnique({ where: { id: int(b.id) } });
    if (!v || v.status !== "in" || !v.lotId) return NextResponse.json({ error: "Vehicle is not inside" }, { status: 400 });
    await db.$transaction([
      db.parkVehicle.update({ where: { id: v.id }, data: { status: "out" } }),
      db.parkMove.create({ data: { vehicleId: v.id, lotId: v.lotId, direction: "out", by } }),
    ]);
    return NextResponse.json({ ok: true });
  }

  const lot = lotId ? await db.parkLot.findUnique({ where: { id: lotId } }) : null;
  if (!lot || !lot.isActive) return NextResponse.json({ error: "Pick the lot you are standing at" }, { status: 400 });

  // A volunteer their team leader posted at a lot can only check vehicles in there
  if (user.volunteerId) {
    const vol = await db.volunteer.findUnique({ where: { id: user.volunteerId }, select: { isLeader: true, gateLotId: true } });
    if (vol && !vol.isLeader && vol.gateLotId && vol.gateLotId !== lot.id)
      return NextResponse.json({ error: "You are assigned to a different gate. Ask your team leader to change it." }, { status: 403 });
  }

  if (b.action === "walkin") {
    const type: VType = (VTYPES as readonly string[]).includes(b.type) ? b.type : "car";
    const number = normPlate(b.number);
    if (!number) return NextResponse.json({ error: "Vehicle number required" }, { status: 400 });
    const existing = await db.parkVehicle.findUnique({ where: { number }, include: INCLUDE });
    if (existing) return NextResponse.json({ error: "This vehicle is already registered", code: "exists", vehicle: existing }, { status: 409 });
    const used = (await lotUsage()).get(lot.id)?.[type] ?? 0;
    if (used >= capOf(lot, type)) return NextResponse.json({ error: `${lot.name} is full for ${VTYPE_LABEL[type]}`, code: "full", alternatives: await alternatives(type, lot.id) }, { status: 409 });
    const v = await db.parkVehicle.create({ data: {
      number, type, ownerName: String(b.ownerName ?? "").trim() || "Walk-in", mobile: String(b.mobile ?? "").trim() || null,
      category: "visitor", lotId: lot.id, status: "in", passCode: newPassCode(),
    }, include: INCLUDE });
    await db.parkMove.create({ data: { vehicleId: v.id, lotId: lot.id, direction: "in", by, people } });
    return NextResponse.json(v);
  }

  if (b.action === "in") {
    const v = await db.parkVehicle.findUnique({ where: { id: int(b.id) }, include: INCLUDE });
    if (!v) return NextResponse.json({ error: "Vehicle not found" }, { status: 404 });
    if (v.status === "in") return NextResponse.json({ error: `Already inside${v.lot ? ` ${v.lot.name}` : ""}`, code: "inside" }, { status: 409 });
    if (v.status === "rejected") return NextResponse.json({ error: "This vehicle's parking was rejected", code: "rejected" }, { status: 409 });
    if (v.lotId && v.lotId !== lot.id && !b.force)
      return NextResponse.json({ error: `Pass is for ${v.lot?.name}`, code: "wrong_lot", passLot: v.lot }, { status: 409 });
    const number = b.number !== undefined ? normPlate(b.number) : v.number;
    if (number && number !== v.number) {
      const other = await db.parkVehicle.findUnique({ where: { number }, select: { ownerName: true } });
      if (other) return NextResponse.json({ error: `${number} is already registered to ${other.ownerName}` }, { status: 409 });
    }

    // Does it already hold a space here? (proposed / allotted at this lot) — otherwise it needs a free one
    const holdsHere = v.lotId === lot.id && ["proposed", "allotted"].includes(v.status);
    if (!holdsHere) {
      const used = (await lotUsage()).get(lot.id)?.[v.type as VType] ?? 0;
      if (used >= capOf(lot, v.type as VType))
        return NextResponse.json({ error: `${lot.name} is full for ${VTYPE_LABEL[v.type as VType]}`, code: "full", alternatives: await alternatives(v.type as VType, lot.id) }, { status: 409 });
    }
    await db.$transaction([
      db.parkVehicle.update({ where: { id: v.id }, data: { status: "in", lotId: lot.id, number } }),
      db.parkMove.create({ data: { vehicleId: v.id, lotId: lot.id, direction: "in", by, people } }),
    ]);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
