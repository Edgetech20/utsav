import { NextRequest, NextResponse } from "next/server";
import { requirePerm } from "@/lib/auth";

type Place = { place_id: string; display_name: string; lat: number; lon: number };
const KEY = process.env.GOOGLE_MAPS_KEY;

/** Google Places text search: finds small local places (grounds, halls) the free map lacks. */
async function google(q: string): Promise<Place[] | null> {
  if (!KEY) return null;
  const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": KEY, "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location" },
    body: JSON.stringify({ textQuery: q, regionCode: "in", languageCode: "en", pageSize: 6 }),
  }).catch(() => null);
  if (!r?.ok) return null;
  const d = await r.json();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (d.places ?? []).map((p: any) => ({
    place_id: p.id, display_name: [p.displayName?.text, p.formattedAddress].filter(Boolean).join(", "),
    lat: p.location?.latitude, lon: p.location?.longitude,
  }));
}

/** OpenStreetMap fallback (no key). Nominatim rejects browser requests, hence this proxy with an app User-Agent. */
async function osm(q: string): Promise<Place[] | null> {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=6&countrycodes=in&accept-language=en&q=${encodeURIComponent(q)}`, {
    headers: { "User-Agent": "event-surveillance/1.0" },
  }).catch(() => null);
  if (!r?.ok) return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (await r.json()).map((p: any) => ({ place_id: String(p.place_id), display_name: p.display_name, lat: Number(p.lat), lon: Number(p.lon) }));
}

/** Venue search. ?q= → [{ place_id, display_name, lat, lon }] */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "surveillance", "manage");
  if (err) return err;
  const q = new URL(req.url).searchParams.get("q")?.trim().slice(0, 200);
  if (!q) return NextResponse.json([]);
  const g = await google(q);
  const res = g?.length ? g : await osm(q);
  if (!res) return NextResponse.json({ error: "Map search is unavailable right now — zoom the map by hand" }, { status: 502 });
  return NextResponse.json(res);
}
