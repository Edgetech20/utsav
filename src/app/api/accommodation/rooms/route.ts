import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { roomUsage } from "@/lib/accDb";
import { GENDERS, HOLDS_BEDS, type Gender } from "@/lib/accommodation";

const str = (v: unknown) => (typeof v === "string" && v.trim()) || null;
const int = (v: unknown, min = 0) => Math.max(min, parseInt(String(v)) || 0);
const gender = (v: unknown): Gender => (GENDERS.includes(v as Gender) ? (v as Gender) : "any");

/** Everything the room screens need: buildings, room types, rooms with beds used + who is in them. */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "accommodation", "view");
  if (err) return err;

  const [buildings, types, rooms, used, guests] = await Promise.all([
    db.accBuilding.findMany({ orderBy: [{ order: "asc" }, { id: "asc" }] }),
    db.accRoomType.findMany({ orderBy: { name: "asc" } }),
    db.accRoom.findMany({ orderBy: [{ buildingId: "asc" }, { name: "asc" }], include: { type: { select: { name: true } } } }),
    roomUsage(),
    db.accAllotment.findMany({
      where: { request: { status: { in: HOLDS_BEDS } } },
      select: { roomId: true, beds: true, request: { select: { id: true, name: true, mobile: true, status: true } } },
    }),
  ]);
  return NextResponse.json({
    buildings, types,
    rooms: rooms.map(r => ({ ...r, used: used.get(r.id) ?? 0, guests: guests.filter(g => g.roomId === r.id).map(g => ({ ...g.request, beds: g.beds })) })),
  });
}

/** Create: { kind: "building" | "type" | "room", ... } or bulk rooms { kind: "rooms", items: [...] }. */
export async function POST(req: NextRequest) {
  const { user, err } = await requirePerm(req, "accommodation", "manage");
  if (err) return err;
  const b = await req.json();
  const ip = getIp(req);

  if (b.kind === "building") {
    if (!str(b.name)) return NextResponse.json({ error: "Name required" }, { status: 400 });
    const row = await db.accBuilding.create({ data: {
      name: b.name.trim(), address: str(b.address), mapUrl: str(b.mapUrl),
      contactName: str(b.contactName), contactPhone: str(b.contactPhone), order: int(b.order),
    } });
    await logChange(user.email, "create", `acc-building:${row.id}`, { name: row.name }, ip);
    return NextResponse.json(row);
  }

  if (b.kind === "type") {
    if (!str(b.name)) return NextResponse.json({ error: "Name required" }, { status: 400 });
    const row = await db.accRoomType.create({ data: { name: b.name.trim(), defaultBeds: int(b.defaultBeds, 1) } }).catch(() => null);
    if (!row) return NextResponse.json({ error: "A room type with that name already exists" }, { status: 400 });
    await logChange(user.email, "create", `acc-type:${row.id}`, { name: row.name }, ip);
    return NextResponse.json(row);
  }

  if (b.kind === "room" || b.kind === "rooms") {
    const items: Array<Record<string, unknown>> = b.kind === "rooms" ? (Array.isArray(b.items) ? b.items : []) : [b];
    const [buildings, types] = await Promise.all([db.accBuilding.findMany(), db.accRoomType.findMany()]);
    const errors: string[] = [];
    const data = items.flatMap((it, i) => {
      // bulk import names buildings/types by text; the form sends ids
      const bld = it.buildingId ? buildings.find(x => x.id === Number(it.buildingId))
        : buildings.find(x => x.name.toLowerCase() === String(it.building ?? "").trim().toLowerCase());
      const typ = it.typeId ? types.find(x => x.id === Number(it.typeId))
        : types.find(x => x.name.toLowerCase() === String(it.type ?? "").trim().toLowerCase());
      const beds = int(it.beds) || typ?.defaultBeds || 0;
      if (!bld) { errors.push(`Row ${i + 1}: building not found`); return []; }
      if (!str(it.name)) { errors.push(`Row ${i + 1}: room name required`); return []; }
      if (beds < 1) { errors.push(`Row ${i + 1}: beds must be at least 1`); return []; }
      return [{ buildingId: bld.id, typeId: typ?.id ?? null, name: String(it.name).trim(), beds, gender: gender(it.gender), accessible: it.accessible === true || /^y/i.test(String(it.accessible ?? "")), notes: str(it.notes),
        // form sends a boolean; import accepts "yes"/"dorm…" in a dorm column, or a type named like "Dormitory"
        dorm: it.dorm === true || /^(y|dorm)/i.test(String(it.dorm ?? "")) || (it.dorm === undefined && /dorm/i.test(typ?.name ?? "")) }];
    });
    if (b.kind === "room" && errors.length) return NextResponse.json({ error: errors[0].replace(/^Row 1: /, "") }, { status: 400 });
    const res = await db.accRoom.createMany({ data, skipDuplicates: true });
    await logChange(user.email, "create", "acc-room:bulk", { count: res.count }, ip);
    return NextResponse.json({ created: res.count, skipped: data.length - res.count, errors });
  }

  return NextResponse.json({ error: "Unknown kind" }, { status: 400 });
}

/** Update: { kind, id, ...fields }. Deactivating instead of deleting keeps past allotments intact. */
export async function PUT(req: NextRequest) {
  const { user, err } = await requirePerm(req, "accommodation", "manage");
  if (err) return err;
  const b = await req.json();
  const id = int(b.id);
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const ip = getIp(req);

  if (b.kind === "building") {
    const row = await db.accBuilding.update({ where: { id }, data: {
      ...(b.name !== undefined && { name: str(b.name) ?? "Unnamed" }),
      ...(b.address !== undefined && { address: str(b.address) }),
      ...(b.mapUrl !== undefined && { mapUrl: str(b.mapUrl) }),
      ...(b.contactName !== undefined && { contactName: str(b.contactName) }),
      ...(b.contactPhone !== undefined && { contactPhone: str(b.contactPhone) }),
      ...(b.order !== undefined && { order: int(b.order) }),
      ...(b.isActive !== undefined && { isActive: !!b.isActive }),
    } });
    await logChange(user.email, "update", `acc-building:${id}`, { name: row.name }, ip);
    return NextResponse.json(row);
  }

  if (b.kind === "type") {
    const row = await db.accRoomType.update({ where: { id }, data: {
      ...(b.name !== undefined && { name: str(b.name) ?? "Unnamed" }),
      ...(b.defaultBeds !== undefined && { defaultBeds: int(b.defaultBeds, 1) }),
    } });
    await logChange(user.email, "update", `acc-type:${id}`, { name: row.name }, ip);
    return NextResponse.json(row);
  }

  if (b.kind === "room") {
    if (b.beds !== undefined) {
      const used = (await roomUsage()).get(id) ?? 0;
      if (int(b.beds, 1) < used) return NextResponse.json({ error: `${used} beds are in use — move guests out first` }, { status: 400 });
    }
    if (b.isActive === false && ((await roomUsage()).get(id) ?? 0) > 0)
      return NextResponse.json({ error: "Room has guests — move them out first" }, { status: 400 });
    const row = await db.accRoom.update({ where: { id }, data: {
      ...(b.name !== undefined && { name: str(b.name) ?? "Unnamed" }),
      ...(b.buildingId !== undefined && { buildingId: int(b.buildingId) }),
      ...(b.typeId !== undefined && { typeId: b.typeId ? int(b.typeId) : null }),
      ...(b.beds !== undefined && { beds: int(b.beds, 1) }),
      ...(b.gender !== undefined && { gender: gender(b.gender) }),
      ...(b.accessible !== undefined && { accessible: !!b.accessible }),
      ...(b.dorm !== undefined && { dorm: !!b.dorm }),
      ...(b.notes !== undefined && { notes: str(b.notes) }),
      ...(b.isActive !== undefined && { isActive: !!b.isActive }),
    } }).catch(() => null);
    if (!row) return NextResponse.json({ error: "That room name already exists in this building" }, { status: 400 });
    await logChange(user.email, "update", `acc-room:${id}`, { name: row.name }, ip);
    return NextResponse.json(row);
  }

  return NextResponse.json({ error: "Unknown kind" }, { status: 400 });
}
