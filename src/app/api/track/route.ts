import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

function getIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    "unknown"
  );
}

export async function POST(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const t = searchParams.get("type");
  const type = t === "attend" ? "attend" : t === "map" ? "map" : "view";
  const ip = getIp(req);

  // runs on every public page view: just record it (the totals it used to return were never read)
  await db.clickEvent.create({ data: { type, ip } });
  return NextResponse.json({ ok: true });
}

// COUNT(DISTINCT) in MySQL — groupBy({ by: ["ip"] }) pulled every visitor IP into Node just to count them
const distinctIps = async (type: string) =>
  Number((await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(DISTINCT ip) AS n FROM ClickEvent WHERE type = ${type}`)[0]?.n ?? 0);

export async function GET(_req: NextRequest) {
  const [views, viewHits, attending, mapClicks, mapHits, rsvp, rsvpAgg] = await Promise.all([
    distinctIps("view"),
    db.clickEvent.count({ where: { type: "view" } }),
    distinctIps("attend"),
    distinctIps("map"),
    db.clickEvent.count({ where: { type: "map" } }),
    db.rsvp.count(),
    db.rsvp.aggregate({ _sum: { totalAttending: true } }),
  ]);
  const totalAttending = rsvpAgg._sum.totalAttending ?? 0;
  return NextResponse.json({ views, viewHits, attending, mapClicks, mapHits, rsvp, totalAttending });
}
