import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { isWorker } from "@/lib/survDb";

// ponytail: latest frame per camera kept in memory only (one server process); lost on restart until the next snapshot, ~10 s
const g = globalThis as unknown as { survSnaps?: Map<number, { jpg: Buffer; at: number }> };
const snaps = (g.survSnaps ??= new Map());
const MAX = 400_000;

/** Counter → site: small JPEG preview (people boxes drawn) of one camera. Body: image/jpeg. */
export async function POST(req: NextRequest) {
  if (!isWorker(req)) return NextResponse.json({ error: "Invalid key" }, { status: 401 });
  const cameraId = Number(req.nextUrl.searchParams.get("cameraId"));
  const cam = await db.survCamera.findUnique({ where: { id: cameraId || 0 }, select: { id: true } });
  if (!cam) return NextResponse.json({ error: "No such camera" }, { status: 404 });
  const jpg = Buffer.from(await req.arrayBuffer());
  if (jpg.length > MAX || jpg[0] !== 0xff || jpg[1] !== 0xd8) return NextResponse.json({ error: "JPEG under 400 KB only" }, { status: 400 });
  snaps.set(cam.id, { jpg, at: Date.now() });
  return NextResponse.json({ ok: true });
}

/** Panel → latest preview. */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "surveillance", "view");
  if (err) return err;
  const s = snaps.get(Number(req.nextUrl.searchParams.get("cameraId")));
  if (!s) return new NextResponse(null, { status: 204 }); // no picture yet (counter not sending) — not an error
  return new NextResponse(new Uint8Array(s.jpg), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store", "X-Snapshot-At": String(s.at) },
  });
}
