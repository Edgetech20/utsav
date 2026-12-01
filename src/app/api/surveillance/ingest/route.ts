import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isWorker, recomputeZonesFromCameras } from "@/lib/survDb";
import { survLive } from "@/lib/survLive";

const int = (v: unknown) => (v == null || v === "" ? null : Math.max(0, Math.round(Number(v)) || 0));

/**
 * Built-in people counter (edge/edge_counter.py, started by the server) → site, every ~3 s.  Authorization: Bearer <SURV_WORKER_KEY>
 * { version?, samples: [{ cameraId, inside?, in?, out? }], status?: [{ cameraId, ok, error? }] }
 *   inside   people in the camera's counting area now
 *   in / out crossings of its gate line since the previous sample
 * Only numbers — never video or images.
 */
export async function POST(req: NextRequest) {
  if (!isWorker(req)) { survLive.rejectedAt = Date.now(); return NextResponse.json({ error: "Invalid key" }, { status: 401 }); }
  const b = await req.json().catch(() => null);
  const samples: Array<Record<string, unknown>> = Array.isArray(b?.samples) ? b.samples.slice(0, 100) : [];
  const now = new Date();
  survLive.counterAt = now.getTime();
  if (Array.isArray(b?.status)) for (const s of b.status.slice(0, 200)) {
    const id = Number(s?.cameraId);
    if (id) survLive.cams.set(id, { ok: !!s.ok, error: typeof s.error === "string" ? s.error.slice(0, 200) : null, at: now.getTime() });
  }

  const cams = await db.survCamera.findMany({ where: { isActive: true } });
  const zones: number[] = [];
  let accepted = 0;
  for (const s of samples) {
    const cam = cams.find(c => c.id === Number(s.cameraId));
    if (!cam) continue;
    const inside = int(s.inside), inC = int(s.in) ?? 0, outC = int(s.out) ?? 0;
    await db.survCamera.update({ where: { id: cam.id }, data: { lastSeenAt: now, ...(inside != null && { inside }) } });
    if (inC || outC) await db.survCount.create({ data: { cameraId: cam.id, zoneId: cam.zoneId, inCount: inC, outCount: outC, at: now } });
    if (inside != null && cam.isHeadcount && cam.zoneId) zones.push(cam.zoneId);
    accepted++;
  }
  await recomputeZonesFromCameras(zones, now);
  // the counter reads its camera list from here, so a camera added on the site starts counting by itself
  // url (with password) only goes to the counter's key, never to a browser
  return NextResponse.json({ accepted, cameras: cams.map(c => ({ id: c.id, name: c.name, zoneId: c.zoneId, isHeadcount: c.isHeadcount, isGate: c.isGate, url: c.streamUrl })) });
}
