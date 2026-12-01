import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";
import { DEFAULT_PASS_TPL, DEFAULT_PREJECT_TPL } from "@/lib/parking";

const KEYS = ["park_form_slug", "park_wa_pass", "park_wa_reject"];

export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "parking", "view");
  if (err) return err;
  const [rows, forms] = await Promise.all([
    db.setting.findMany({ where: { key: { in: [...KEYS, "event_title"] } } }),
    db.dynamicForm.findMany({ select: { slug: true, name: true }, orderBy: { createdAt: "desc" } }),
  ]);
  const s = Object.fromEntries(rows.map(r => [r.key, r.value]));
  return NextResponse.json({ ...s, forms, park_wa_pass: s.park_wa_pass || DEFAULT_PASS_TPL, park_wa_reject: s.park_wa_reject || DEFAULT_PREJECT_TPL });
}

export async function PUT(req: NextRequest) {
  const { err } = await requirePerm(req, "parking", "manage");
  if (err) return err;
  const body: Record<string, string> = await req.json();
  await Promise.all(KEYS.filter(k => k in body).map(k =>
    db.setting.upsert({ where: { key: k }, update: { value: String(body[k] ?? "") }, create: { key: k, value: String(body[k] ?? "") } })
  ));
  return NextResponse.json({ ok: true });
}
