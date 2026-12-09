import { NextResponse } from "next/server";
import { db } from "@/lib/db";

type Geo = { status: string; city: string; regionName: string; country: string; query: string };
// IP → location, kept for the life of the server: each load only looks up IPs it hasn't seen.
// ponytail: in-memory, refilled after a restart; move to a DB table if restarts make the first load slow again
const g = globalThis as unknown as { geoCache?: Map<string, Geo> };
const cache = (g.geoCache ??= new Map());
const MAX_BATCHES = 5; // ip-api.com free tier allows 15 batch calls/min; the rest resolve on the next loads

export async function GET() {
  // view count per IP (one row per visitor)
  const viewRows = await db.clickEvent.groupBy({ by: ["ip"], where: { type: "view" }, _count: { id: true } });
  const viewCounts = Object.fromEntries(viewRows.map(r => [r.ip, r._count.id]));
  const ips = viewRows.map(r => r.ip).filter(ip => ip && ip !== "unknown");

  if (!ips.length) return NextResponse.json({ locations: [], total: 0 });

  const todo = ips.filter(ip => !cache.has(ip));
  for (let i = 0; i < todo.length && i < MAX_BATCHES * 100; i += 100) {
    try {
      const res = await fetch("http://ip-api.com/batch?fields=status,city,regionName,country,query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(todo.slice(i, i + 100).map(ip => ({ query: ip }))),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) break; // 429 = rate limited: show what we have
      for (const r of (await res.json()) as Geo[]) cache.set(r.query, r); // failed ones too, so they aren't retried
    } catch { break; }
  }
  const geoResults = ips.map(ip => cache.get(ip)).filter((r): r is Geo => !!r);

  // Aggregate by city
  type LocationEntry = { city: string; region: string; country: string; unique: number; views: number };
  const cityMap = new Map<string, LocationEntry>();

  for (const r of geoResults) {
    if (r.status !== "success") continue;
    const key = `${r.city}||${r.regionName}||${r.country}`;
    const views = viewCounts[r.query] ?? 1;
    const entry = cityMap.get(key);
    if (entry) { entry.unique++; entry.views += views; }
    else cityMap.set(key, { city: r.city, region: r.regionName, country: r.country, unique: 1, views });
  }

  const locations = Array.from(cityMap.values()).sort((a, b) => b.unique - a.unique);
  return NextResponse.json({ locations, total: ips.length, resolved: geoResults.filter(r => r.status === "success").length });
}
