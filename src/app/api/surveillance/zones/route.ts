import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { applyZoneCount } from "@/lib/survDb";
import { ZONE_TYPES, type ZoneType } from "@/lib/surveillance";

const int = (v: unknown, min = 0, max = 1_000_000) => Math.min(max, Math.max(min, Math.round(Number(v)) || 0));
const str = (v: unknown) => (typeof v === "string" && v.trim()) || null;

/** Ring [[lng, lat], ...] with 3+ points, or null. */
function ring(v: unknown): string | null {
  if (!Array.isArray(v) || v.length < 3) return null;
  const pts = v.map(p => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : null));
  if (pts.some(p => !p || !isFinite(p[0]) || !isFinite(p[1]) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90)) return null;
  return JSON.stringify(pts);
}

function fields(b: Record<string, unknown>) {
  const amber = int(b.amberPct ?? 60, 1, 500), red = int(b.redPct ?? 85, 1, 500);
  return {
    name: str(b.name) ?? "Zone",
    type: (ZONE_TYPES as readonly string[]).includes(String(b.type)) ? (b.type as ZoneType) : "other",
    ...(b.polygon !== undefined && { polygon: ring(b.polygon) }),
    capacity: int(b.capacity),
    amberPct: Math.min(amber, red), redPct: Math.max(amber, red),
    staffNormal: int(b.staffNormal, 0, 10_000), staffAmber: int(b.staffAmber, 0, 10_000), staffRed: int(b.staffRed, 0, 10_000),
    order: int(b.order),
  };
}

export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "surveillance", "view");
  if (err) return err;
  return NextResponse.json(await db.survZone.findMany({ orderBy: [{ order: "asc" }, { id: "asc" }], include: { _count: { select: { cameras: true } } } }));
}

export async function POST(req: NextRequest) {
  const { user, err } = await requirePerm(req, "surveillance", "manage");
  if (err) return err;
  const b = await req.json();
  if (!str(b.name)) return NextResponse.json({ error: "Name required" }, { status: 400 });
  const z = await db.survZone.create({ data: fields(b) });
  await logChange(user.email, "create", `surv-zone:${z.id}`, { name: z.name }, getIp(req));
  return NextResponse.json(z);
}

/** Full edit, or { id, isActive } to switch a zone on / off, or { id, polygon } to save just the shape. */
export async function PUT(req: NextRequest) {
  const { user, err } = await requirePerm(req, "surveillance", "manage");
  if (err) return err;
  const b = await req.json();
  const id = int(b.id);
  const keys = Object.keys(b).filter(k => k !== "id");
  let data: object;
  if (keys.length === 1 && keys[0] === "isActive") data = { isActive: !!b.isActive };
  else if (keys.length === 1 && keys[0] === "polygon") data = { polygon: ring(b.polygon) };
  else {
    if (!str(b.name)) return NextResponse.json({ error: "Name required" }, { status: 400 });
    data = fields(b);
  }
  const z = await db.survZone.update({ where: { id }, data });
  await logChange(user.email, "update", `surv-zone:${id}`, { name: z.name, fields: keys }, getIp(req));
  return NextResponse.json(z);
}

/** Manual count (no camera in this zone, or a camera is down): { id, inside } */
export async function PATCH(req: NextRequest) {
  const { user, err } = await requirePerm(req, "surveillance", "monitor");
  if (err) return err;
  const b = await req.json();
  const id = int(b.id);
  if (!(await db.survZone.findUnique({ where: { id } }))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await applyZoneCount(id, int(b.inside), true);
  await logChange(user.email, "update", `surv-zone:${id}`, { manualCount: int(b.inside) }, getIp(req));
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const { user, err } = await requirePerm(req, "surveillance", "manage");
  if (err) return err;
  const id = int(new URL(req.url).searchParams.get("id"));
  if (await db.survDeployment.count({ where: { toZoneId: id, status: { not: "released" } } }))
    return NextResponse.json({ error: "Volunteers are deployed to this zone — release them first" }, { status: 400 });
  await db.survZone.delete({ where: { id } });
  await logChange(user.email, "delete", `surv-zone:${id}`, {}, getIp(req));
  return NextResponse.json({ ok: true });
}
