import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";

/** surv_geofence: [[lng, lat], ...] JSON · surv_map_view: { lat, lng, zoom } JSON · the rest plain text. */
const KEYS = ["surv_geofence", "surv_map_view", "surv_alert_wa", "surv_tpl_mobilise", "surv_tpl_release", "surv_tpl_alert"];

export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "surveillance", "view");
  if (err) return err;
  const rows = await db.setting.findMany({ where: { key: { in: KEYS } } });
  return NextResponse.json(Object.fromEntries(KEYS.map(k => [k, rows.find(r => r.key === k)?.value ?? ""])));
}

export async function PUT(req: NextRequest) {
  const { user, err } = await requirePerm(req, "surveillance", "manage");
  if (err) return err;
  const b: Record<string, unknown> = await req.json();
  const keys = KEYS.filter(k => k in b);
  for (const k of keys) {
    const v = typeof b[k] === "string" ? (b[k] as string) : b[k] == null ? "" : JSON.stringify(b[k]);
    await db.setting.upsert({ where: { key: k }, update: { value: v }, create: { key: k, value: v } });
  }
  await logChange(user.email, "update", "surv-settings", { keys }, getIp(req));
  return NextResponse.json({ ok: true });
}
