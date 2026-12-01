import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { DEFAULT_ALLOT_TPL, DEFAULT_REJECT_TPL } from "@/lib/accommodation";

const KEYS = ["acc_form_slug", "acc_wa_allot", "acc_wa_reject"];

export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "accommodation", "view");
  if (err) return err;
  const [rows, forms] = await Promise.all([
    db.setting.findMany({ where: { key: { in: [...KEYS, "event_title", "event_title_sub"] } } }),
    db.dynamicForm.findMany({ select: { slug: true, name: true }, orderBy: { createdAt: "desc" } }),
  ]);
  const s = Object.fromEntries(rows.map(r => [r.key, r.value]));
  return NextResponse.json({
    ...s,
    acc_wa_allot:  s.acc_wa_allot  || DEFAULT_ALLOT_TPL,
    acc_wa_reject: s.acc_wa_reject || DEFAULT_REJECT_TPL,
    forms,
  });
}

export async function PUT(req: NextRequest) {
  const { err } = await requirePerm(req, "accommodation", "manage");
  if (err) return err;
  const body: Record<string, string> = await req.json();
  await Promise.all(KEYS.filter(k => k in body).map(k =>
    db.setting.upsert({ where: { key: k }, update: { value: String(body[k] ?? "") }, create: { key: k, value: String(body[k] ?? "") } })
  ));
  return NextResponse.json({ ok: true });
}
