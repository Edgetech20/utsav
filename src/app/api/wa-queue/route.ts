import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";

/** Modules with their own WhatsApp log, and the permission that opens it / retries from it. */
const MODULES: Record<string, { view: string; retry: string }> = {
  accommodation: { view: "view", retry: "allocate" },
  parking:       { view: "view", retry: "allocate" },
  surveillance:  { view: "view", retry: "mobilise" },
};

/** ?source=accommodation&status=failed&q=... — latest 300 messages queued by that module. */
export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams;
  const source = sp.get("source") ?? "";
  const mod = MODULES[source];
  if (!mod) return NextResponse.json({ error: "Unknown module" }, { status: 400 });
  const { err } = await requirePerm(req, source, mod.view);
  if (err) return err;

  const status = sp.get("status");
  const q = sp.get("q")?.trim();
  const [rows, counts] = await Promise.all([
    db.waQueue.findMany({
      where: {
        source,
        ...(status && { status }),
        ...(q && { OR: [{ recipientName: { contains: q } }, { whatsapp: { contains: q } }] }),
      },
      orderBy: { id: "desc" },
      take: 300,
    }),
    db.waQueue.groupBy({ by: ["status"], where: { source }, _count: { id: true } }),
  ]);
  return NextResponse.json({ rows, counts: Object.fromEntries(counts.map(c => [c.status, c._count.id])) });
}

/** { source, ids } — put failed messages back in the queue; the bot picks them up on its next poll. */
export async function POST(req: NextRequest) {
  const b = await req.json();
  const mod = MODULES[String(b.source)];
  if (!mod) return NextResponse.json({ error: "Unknown module" }, { status: 400 });
  const { user, err } = await requirePerm(req, b.source, mod.retry);
  if (err) return err;
  const ids: number[] = Array.isArray(b.ids) ? b.ids.map(Number).filter(Boolean) : [];
  const res = await db.waQueue.updateMany({
    where: { id: { in: ids }, source: b.source, status: "failed" },
    data: { status: "pending", error: null },
  });
  await logChange(user.email, "update", `wa-queue:${b.source}`, { retried: res.count }, getIp(req));
  return NextResponse.json({ updated: res.count });
}
