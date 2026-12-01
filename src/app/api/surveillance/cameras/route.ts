import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { survLive } from "@/lib/survLive";

const idOrNull = (v: unknown) => (v === "" || v == null ? null : Math.round(Number(v)) || null);
const num = (v: unknown) => (v === "" || v == null || !isFinite(Number(v)) ? null : Number(v));
const str = (v: unknown) => (typeof v === "string" && v.trim()) || null;

function fields(b: Record<string, unknown>) {
  return {
    name: str(b.name) ?? "Camera",
    zoneId: idOrNull(b.zoneId),
    lat: num(b.lat), lng: num(b.lng),
    isHeadcount: !!b.isHeadcount, isGate: !!b.isGate,
    notes: str(b.notes),
    ...(b.isActive !== undefined && { isActive: !!b.isActive }),
    ...(b.streamUrl !== undefined && { streamUrl: str(b.streamUrl) }), // undefined = keep the saved one
  };
}

const badUrl = (b: Record<string, unknown>) => b.streamUrl != null && b.streamUrl !== "" && !/^(rtsp|https?):\/\/\S+$/i.test(String(b.streamUrl).trim());
// the browser only ever sees the URL with its password hidden
const mask = <T extends { streamUrl: string | null }>(c: T) => ({ ...c, streamUrl: c.streamUrl?.replace(/\/\/([^:/@]*):[^@]*@/, "//$1:****@") ?? null });

export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "surveillance", "view");
  if (err) return err;
  const cams = await db.survCamera.findMany({ orderBy: { name: "asc" }, include: { zone: { select: { id: true, name: true } } } });
  return NextResponse.json({
    counterAt: survLive.counterAt || null, // last time the people counter checked in
    setup: { downloadedAt: survLive.downloadedAt || null, scriptAt: survLive.scriptAt || null, rejectedAt: survLive.rejectedAt || null },
    cameras: cams.map(c => ({ ...mask(c), conn: survLive.cams.get(c.id) ?? null })),
  });
}

export async function POST(req: NextRequest) {
  const { user, err } = await requirePerm(req, "surveillance", "manage");
  if (err) return err;
  const b = await req.json();
  if (!str(b.name)) return NextResponse.json({ error: "Name required" }, { status: 400 });
  if (badUrl(b)) return NextResponse.json({ error: "Stream URL must start with rtsp://" }, { status: 400 });
  const c = await db.survCamera.create({ data: fields(b) });
  await logChange(user.email, "create", `surv-camera:${c.id}`, { name: c.name }, getIp(req));
  return NextResponse.json(mask(c));
}

export async function PUT(req: NextRequest) {
  const { user, err } = await requirePerm(req, "surveillance", "manage");
  if (err) return err;
  const b = await req.json();
  if (!str(b.name)) return NextResponse.json({ error: "Name required" }, { status: 400 });
  if (badUrl(b)) return NextResponse.json({ error: "Stream URL must start with rtsp://" }, { status: 400 });
  if (typeof b.streamUrl === "string" && b.streamUrl.includes(":****@")) { // form left the password empty → keep the saved one
    const old = (await db.survCamera.findUnique({ where: { id: Number(b.id) }, select: { streamUrl: true } }))?.streamUrl;
    const pass = old?.match(/\/\/[^:/@]*:([^@]*)@/)?.[1];
    if (!pass) return NextResponse.json({ error: "Enter the password" }, { status: 400 });
    b.streamUrl = b.streamUrl.replace(":****@", `:${pass}@`);
  }
  const c = await db.survCamera.update({ where: { id: Number(b.id) }, data: fields(b) });
  await logChange(user.email, "update", `surv-camera:${c.id}`, { name: c.name }, getIp(req));
  return NextResponse.json(mask(c));
}

export async function DELETE(req: NextRequest) {
  const { user, err } = await requirePerm(req, "surveillance", "manage");
  if (err) return err;
  const id = Number(new URL(req.url).searchParams.get("id"));
  await db.survCamera.delete({ where: { id } });
  await logChange(user.email, "delete", `surv-camera:${id}`, {}, getIp(req));
  return NextResponse.json({ ok: true });
}
