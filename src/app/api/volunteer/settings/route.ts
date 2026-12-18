import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { hashPin, genPin, ensureAdminCodes } from "@/lib/volApp";

const VOL_KEYS = ["vol_form_slug", "vol_card_size"];
const READ_KEYS = [...VOL_KEYS, "event_title", "event_title_sub"];

export async function GET(req: NextRequest) {
  const { user, err } = await requirePerm(req, "volunteer", "view");
  if (err) return err;
  const isSuper = user.role === "super";
  if (isSuper) await ensureAdminCodes(); // every super admin has an ADM-xxx app ID
  const [rows, forms, admins] = await Promise.all([
    db.setting.findMany({ where: { key: { in: READ_KEYS } } }),
    db.dynamicForm.findMany({ select: { slug: true, name: true }, orderBy: { createdAt: "desc" } }),
    isSuper ? db.adminUser.findMany({ where: { role: "super" }, orderBy: { appCode: "asc" }, select: { email: true, name: true, appCode: true, appPin: true } }) : [],
  ]);
  return NextResponse.json({
    ...Object.fromEntries(rows.map(r => [r.key, r.value])), forms,
    // never the PIN hash; only whether one is set
    ...(isSuper && { appAdmins: admins.map(a => ({ email: a.email, name: a.name, code: a.appCode, pinSet: !!a.appPin, me: a.email === user.email })) }),
  });
}

export async function PUT(req: NextRequest) {
  const { user, err } = await requirePerm(req, "volunteer", "edit");
  if (err) return err;
  const body: Record<string, string> = await req.json();

  // Super admins' app logins: { appPin: { email, action: "generate" | "off" } } — generate returns the new PIN, once
  const ap = body.appPin as unknown as { email?: string; action?: string } | undefined;
  if (ap) {
    if (user.role !== "super") return NextResponse.json({ error: "Only a super admin can do this" }, { status: 403 });
    const a = await db.adminUser.findUnique({ where: { email: String(ap.email) } });
    if (!a || a.role !== "super" || !a.appCode) return NextResponse.json({ error: "Not a super admin" }, { status: 400 });
    const pin = ap.action === "generate" ? genPin() : null;
    await db.adminUser.update({ where: { email: a.email }, data: { appPin: pin ? hashPin(pin) : null } });
    await db.volSession.deleteMany({ where: { adminEmail: a.email } }); // a new PIN (or off) signs that person out of the app
    await logChange(user.email, "update", `app-login:${a.appCode}`, { pin: pin ? "generated" : "turned off" }, getIp(req));
    return NextResponse.json({ ok: true, code: a.appCode, pin });
  }

  await Promise.all(VOL_KEYS.filter(k => k in body).map(k =>
    db.setting.upsert({ where: { key: k }, update: { value: body[k] ?? "" }, create: { key: k, value: body[k] ?? "" } })
  ));
  return NextResponse.json({ ok: true });
}
