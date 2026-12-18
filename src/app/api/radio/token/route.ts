import { NextRequest, NextResponse } from "next/server";
import { radioUser, whoIs, accessIn, joinToken, lkConfigured, lkUrl, roomName } from "@/lib/radio";

/** ?as=app|staff, { channelId } → LiveKit join token, checked against the channel's access on the server. */
export async function POST(req: NextRequest) {
  const who = await whoIs(await radioUser(req));
  if (!who) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!lkConfigured()) return NextResponse.json({ error: "Walkie-talkie server isn't set up yet (LIVEKIT_* keys missing)." }, { status: 503 });
  const { channelId } = await req.json().catch(() => ({}));
  const access = await accessIn(who, Number(channelId));
  if (!access) return NextResponse.json({ error: "You don't have access to this channel." }, { status: 403 });
  return NextResponse.json({ url: lkUrl(), token: await joinToken(who, Number(channelId), access), access, room: roomName(Number(channelId)) });
}
