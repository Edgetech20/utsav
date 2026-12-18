import { NextRequest, NextResponse } from "next/server";
import { radioUser, whoIs, accessIn, takeFloor, releaseFloor } from "@/lib/radio";

/** Push-to-talk: ?as=app|staff, { channelId, action: "take" | "queue" | "release" }. "take" also renews while held.
 *  Half-duplex: refused (409) with the current talker's name when someone else holds the channel.
 *  "queue": a message recorded meanwhile waits in line; granted in turn, 409 with { position } until then. */
export async function POST(req: NextRequest) {
  const who = await whoIs(await radioUser(req));
  if (!who) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const { channelId, action } = await req.json().catch(() => ({}));
  const id = Number(channelId);
  if (action === "release") { releaseFloor(id, who); return NextResponse.json({ ok: true }); }
  const access = await accessIn(who, id);
  if (access !== "talk") return NextResponse.json({ ok: false, error: access ? "You can listen on this channel but not talk." : "You don't have access to this channel." }, { status: 403 });
  const r = takeFloor(id, who, action === "queue");
  return NextResponse.json(r, { status: r.ok ? 200 : 409 });
}
