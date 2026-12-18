import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { resyncRadio, radioManager } from "@/lib/radio";

// Managing the radio: super admin or staff with "Manage walkie-talkie"
const guard = radioManager;

/** Assign volunteers to a channel: { channelId, volunteerIds: number[], canTalk? }.
 *  One channel per person: this moves them out of any channel they were in (they're switched over live). */
export async function POST(req: NextRequest) {
  const { user, err } = await guard(req);
  if (err) return err;
  const { channelId, volunteerIds, canTalk = true } = await req.json();
  const ids: number[] = Array.isArray(volunteerIds) ? volunteerIds.map(Number).filter(Boolean) : [];
  if (!ids.length) return NextResponse.json({ error: "Pick at least one volunteer" }, { status: 400 });
  await db.$transaction([
    db.radioMember.deleteMany({ where: { volunteerId: { in: ids }, channelId: { not: Number(channelId) } } }),
    db.radioMember.createMany({ data: ids.map(volunteerId => ({ channelId: Number(channelId), volunteerId, canTalk: !!canTalk })), skipDuplicates: true }),
  ]);
  await logChange(user.email, "update", `radio-channel:${channelId}`, { assign: ids }, getIp(req));
  await resyncRadio(); // all channels: anyone moved is dropped from their old one
  return NextResponse.json({ ok: true });
}

/** Talk or listen-only for one member: { channelId, volunteerId, canTalk } */
export async function PATCH(req: NextRequest) {
  const { user, err } = await guard(req);
  if (err) return err;
  const { channelId, volunteerId, canTalk } = await req.json();
  await db.radioMember.update({ where: { channelId_volunteerId: { channelId: Number(channelId), volunteerId: Number(volunteerId) } }, data: { canTalk: !!canTalk } });
  await logChange(user.email, "update", `radio-channel:${channelId}`, { volunteerId, canTalk }, getIp(req));
  await resyncRadio(Number(channelId));
  return NextResponse.json({ ok: true });
}

/** ?channelId=&volunteerId= — remove; they are disconnected at once if that was their only way in. */
export async function DELETE(req: NextRequest) {
  const { user, err } = await guard(req);
  if (err) return err;
  const channelId = Number(req.nextUrl.searchParams.get("channelId")), volunteerId = Number(req.nextUrl.searchParams.get("volunteerId"));
  await db.radioMember.deleteMany({ where: { channelId, volunteerId } });
  await logChange(user.email, "update", `radio-channel:${channelId}`, { removeMember: volunteerId }, getIp(req));
  await resyncRadio(channelId);
  return NextResponse.json({ ok: true });
}
