import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { lotUsage } from "@/lib/parkDb";
import { CATEGORIES, type VType } from "@/lib/parking";

const str = (v: unknown) => (typeof v === "string" && v.trim()) || null;
const int = (v: unknown) => Math.max(0, parseInt(String(v)) || 0);
const reserved = (v: unknown) => (CATEGORIES as readonly string[]).includes(String(v)) ? String(v) : null;

/** Lots with held spaces (proposed/allotted/in) and vehicles physically inside, per type. */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "parking", "view");
  if (err) return err;
  const [lots, held, inside, buildings] = await Promise.all([
    db.parkLot.findMany({ orderBy: [{ order: "asc" }, { id: "asc" }], include: { nearBuilding: { select: { name: true } } } }),
    lotUsage(),
    db.parkVehicle.groupBy({ by: ["lotId", "type"], _count: { id: true }, where: { status: "in", lotId: { not: null } } }),
    db.accBuilding.findMany({ select: { id: true, name: true }, orderBy: { order: "asc" } }),
  ]);
  const zero = () => ({ "2w": 0, car: 0, bus: 0 });
  return NextResponse.json({
    buildings,
    lots: lots.map(l => {
      const ins = zero();
      for (const r of inside.filter(x => x.lotId === l.id)) ins[r.type as VType] = r._count.id;
      return { ...l, held: held.get(l.id) ?? zero(), inside: ins };
    }),
  });
}

function fields(b: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const k of ["address", "mapUrl", "contactName", "contactPhone"]) if (b[k] !== undefined) out[k] = str(b[k]);
  for (const k of ["cap2w", "capCar", "capBus", "order"]) if (b[k] !== undefined) out[k] = int(b[k]);
  for (const k of ["tracking", "isActive"]) if (b[k] !== undefined) out[k] = !!b[k];
  if (b.name !== undefined) out.name = str(b.name) ?? "Unnamed lot";
  if (b.reservedFor !== undefined) out.reservedFor = reserved(b.reservedFor);
  if (b.nearBuildingId !== undefined) out.nearBuildingId = b.nearBuildingId ? int(b.nearBuildingId) : null;
  return out;
}

export async function POST(req: NextRequest) {
  const { user, err } = await requirePerm(req, "parking", "manage");
  if (err) return err;
  const b = await req.json();
  if (!str(b.name)) return NextResponse.json({ error: "Name required" }, { status: 400 });
  const row = await db.parkLot.create({ data: fields(b) as never });
  await logChange(user.email, "create", `park-lot:${row.id}`, { name: row.name }, getIp(req));
  return NextResponse.json(row);
}

export async function PUT(req: NextRequest) {
  const { user, err } = await requirePerm(req, "parking", "manage");
  if (err) return err;
  const b = await req.json();
  const id = int(b.id);
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  // Capacity can't drop below what's already held there
  const held = (await lotUsage()).get(id);
  if (held) {
    const map = { cap2w: "2w", capCar: "car", capBus: "bus" } as const;
    for (const [k, t] of Object.entries(map)) {
      if (b[k] !== undefined && int(b[k]) < held[t]) return NextResponse.json({ error: `${held[t]} ${t === "2w" ? "2-wheelers" : t + "s"} are assigned here — move them first` }, { status: 400 });
    }
    if (b.isActive === false && Object.values(held).some(n => n > 0)) return NextResponse.json({ error: "Vehicles are assigned to this lot — move them first" }, { status: 400 });
  }
  const row = await db.parkLot.update({ where: { id }, data: fields(b) });
  await logChange(user.email, "update", `park-lot:${id}`, { name: row.name }, getIp(req));
  return NextResponse.json(row);
}
