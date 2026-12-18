import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, can } from "@/lib/auth";
import { db } from "@/lib/db";

export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "whatsapp", "edit")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  // connecting here also undoes a "Stop" from System Load, so restarts reconnect again
  await db.setting.deleteMany({ where: { key: "svc_wa_stopped" } });
  (globalThis as any).__waStart?.().catch(console.error);
  return NextResponse.json({ ok: true });
}
