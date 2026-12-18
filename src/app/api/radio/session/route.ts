import { NextRequest, NextResponse } from "next/server";
import { radioUser, whoIs, radioSettings, radioOpen, channelsFor, onlineCounts, floorHolder, lkConfigured, lkUrl } from "@/lib/radio";

/** ?as=app|staff → who I am on the radio and the channels I can use (online count, who's talking).
 *  Polled every 15 s by the radio UI, so permission changes reach open phones. */
export async function GET(req: NextRequest) {
  const who = await whoIs(await radioUser(req));
  if (!who) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const s = await radioSettings();
  const off = !radioOpen(who, s);
  const [channels, online] = await Promise.all([off ? [] : channelsFor(who, s), onlineCounts()]);
  return NextResponse.json({
    configured: lkConfigured(), url: lkUrl(),
    me: { name: who.name, role: who.role, kind: who.kind, identity: who.identity },
    available: !off, // false → hide the radio (turned off, or Leaders only and I'm a volunteer)
    reason: off ? (!s.enabled ? "The walkie-talkie is turned off." : "The walkie-talkie isn't enabled for your role.") : null,
    channels: channels.map(c => ({ ...c, online: online.get(c.id) ?? 0, speaker: floorHolder(c.id) })),
  }, { headers: { "Cache-Control": "no-store" } });
}
