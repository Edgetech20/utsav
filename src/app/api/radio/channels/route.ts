import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { channelsFor, onlineCounts, floorHolder, resyncRadio, closeRoom, radioSettings, lkConfigured, radioManager } from "@/lib/radio";

// Managing the radio: super admin or staff with "Manage walkie-talkie"
const guard = radioManager;
const LEVELS = ["talk", "listen", "none"];

function fields(b: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  if (typeof b.name === "string") out.name = b.name.trim();
  if (b.description !== undefined) out.description = String(b.description ?? "").trim() || null;
  if (LEVELS.includes(b.leaders as string)) out.leaders = b.leaders;
  if (LEVELS.includes(b.volunteers as string)) out.volunteers = b.volunteers;
  if (typeof b.membersOnly === "boolean") out.membersOnly = b.membersOnly;
  if (typeof b.priority === "boolean") out.priority = b.priority;
  if (typeof b.archived === "boolean") out.archived = b.archived;
  if (b.adminVolunteerId !== undefined) out.adminVolunteerId = Number(b.adminVolunteerId) || null;
  if (b.order !== undefined) out.order = Number(b.order) || 0;
  return out;
}

/** Everything the Manage screen needs: channels + members, settings, live online / talker, volunteer picker. */
export async function GET(req: NextRequest) {
  const { user, err } = await guard(req);
  if (err) return err;
  await channelsFor({ kind: "super", identity: "", name: "", role: "" }); // seeds starter channels on first use
  void user;
  const [channels, settings, online, volunteers] = await Promise.all([
    db.radioChannel.findMany({
      orderBy: [{ archived: "asc" }, { priority: "desc" }, { order: "asc" }, { id: "asc" }],
      include: { members: { include: { volunteer: { select: { id: true, name: true, code: true, isLeader: true, department: { select: { name: true } } } } } } },
    }),
    radioSettings(), onlineCounts(),
    db.volunteer.findMany({ orderBy: [{ departmentId: "asc" }, { code: "asc" }], select: { id: true, name: true, code: true, isLeader: true, department: { select: { name: true } } } }),
  ]);
  return NextResponse.json({
    configured: lkConfigured(), settings, volunteers,
    channels: channels.map(c => ({ ...c, online: online.get(c.id) ?? 0, speaker: floorHolder(c.id) })),
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const { user, err } = await guard(req);
  if (err) return err;
  const data = fields(await req.json());
  if (!data.name) return NextResponse.json({ error: "Channel name is required" }, { status: 400 });
  const last = await db.radioChannel.findFirst({ orderBy: { order: "desc" } });
  const row = await db.radioChannel.create({ data: { name: data.name as string, ...data, order: (last?.order ?? -1) + 1, createdBy: user.email } });
  await logChange(user.email, "create", `radio-channel:${row.id}`, { name: row.name }, getIp(req));
  return NextResponse.json(row);
}

export async function PUT(req: NextRequest) {
  const { user, err } = await guard(req);
  if (err) return err;
  const body = await req.json();
  const id = Number(body.id);
  const data = fields(body);
  if (data.name === "") return NextResponse.json({ error: "Channel name is required" }, { status: 400 });
  const row = await db.radioChannel.update({ where: { id }, data }).catch(() => null);
  if (!row) return NextResponse.json({ error: "Channel not found" }, { status: 404 });
  await logChange(user.email, "update", `radio-channel:${id}`, data, getIp(req));
  if (row.archived) await closeRoom(id); else await resyncRadio(id);
  return NextResponse.json(row);
}

export async function DELETE(req: NextRequest) {
  const { user, err } = await guard(req);
  if (err) return err;
  const id = Number(req.nextUrl.searchParams.get("id"));
  const row = await db.radioChannel.delete({ where: { id } }).catch(() => null);
  if (!row) return NextResponse.json({ error: "Channel not found" }, { status: 404 });
  await closeRoom(id);
  await logChange(user.email, "delete", `radio-channel:${id}`, { name: row.name }, getIp(req));
  return NextResponse.json({ ok: true });
}
