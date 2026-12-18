import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { radioSettings, resyncRadio, radioManager } from "@/lib/radio";

/** { enabled?: boolean, access?: "all" | "leaders" | "admin" } — applies at once: people who lose access are disconnected. */
export async function PUT(req: NextRequest) {
  const { user, err } = await radioManager(req);
  if (err) return err;
  const b = await req.json();
  const set = (key: string, value: string) => db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  if (typeof b.enabled === "boolean") await set("radio_enabled", b.enabled ? "1" : "0");
  if (["all", "leaders", "admin"].includes(b.access)) await set("radio_access", b.access);
  await logChange(user.email, "update", "radio-settings", b, getIp(req));
  await resyncRadio();
  return NextResponse.json(await radioSettings());
}
