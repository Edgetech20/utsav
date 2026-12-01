import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { sendAppAccess } from "@/lib/volApp";

/** { ids: number[] } → new PIN for each + WhatsApp with app link, ID and PIN. Also unlocks and signs out old devices. */
export async function POST(req: NextRequest) {
  const { user, err } = await requirePerm(req, "volunteer", "edit");
  if (err) return err;
  const { ids } = await req.json();
  if (!Array.isArray(ids) || !ids.length) return NextResponse.json({ error: "No volunteers selected" }, { status: 400 });
  const origin = new URL(req.url).origin;
  let sent = 0;
  for (const id of ids.map(Number)) {
    if (!(await sendAppAccess(id, origin))) continue;
    await db.volSession.deleteMany({ where: { volunteerId: id } }); // old PIN's devices must sign in again
    await logChange(user.email, "update", `volunteer:${id}`, { pin: "resent" }, getIp(req));
    sent++;
  }
  return NextResponse.json({ sent });
}
