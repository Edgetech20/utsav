import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser, can, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { DEFAULT_ALLOT_TPL, DEFAULT_REJECT_TPL } from "@/lib/accommodation";
import { DEFAULT_PASS_TPL, DEFAULT_PREJECT_TPL } from "@/lib/parking";
import { DEFAULT_MOBILISE_TPL, DEFAULT_RELEASE_TPL, DEFAULT_ALERT_TPL } from "@/lib/surveillance";
import { DEFAULT_VOL_PIN_TPL, DEFAULT_VOL_IDCHANGE_TPL } from "@/lib/volApp";

/** Module messages. Stored in Setting under the same keys the module settings pages edit, so both stay in sync.
 *  Always on (each module decides when to send); blank = the default text. `need` = placeholders the message can't work without. */
const MODULE: Record<string, { name: string; desc: string; def: string; vars: string; need?: string }> = {
  vol_wa_pin:        { name: "Volunteer · App access",  desc: "New volunteer / PIN sent or reset",        def: DEFAULT_VOL_PIN_TPL,      vars: "{name} {event} {dept} {link} {id} {pin}", need: "{pin}" },
  vol_wa_idchange:   { name: "Volunteer · ID changed",  desc: "Moved to another department (PIN kept)",   def: DEFAULT_VOL_IDCHANGE_TPL, vars: "{name} {event} {dept} {link} {id}" },
  acc_wa_allot:      { name: "Accommodation · Allotted", desc: "Room allotted to a request",              def: DEFAULT_ALLOT_TPL,        vars: "{name} {building} {room} {address} {map} {contact}" },
  acc_wa_reject:     { name: "Accommodation · Rejected", desc: "Request could not be given a room",       def: DEFAULT_REJECT_TPL,       vars: "{name}" },
  park_wa_pass:      { name: "Parking · Pass",          desc: "Parking pass issued for a vehicle",        def: DEFAULT_PASS_TPL,         vars: "{name} {vehicle} {lot} {address} {map} {pass}", need: "{pass}" },
  park_wa_reject:    { name: "Parking · Rejected",      desc: "No reserved parking for the vehicle",      def: DEFAULT_PREJECT_TPL,      vars: "{name}" },
  surv_tpl_mobilise: { name: "Surveillance · Mobilise", desc: "Volunteer sent to a crowded zone",         def: DEFAULT_MOBILISE_TPL,     vars: "{name} {zone} {link}", need: "{link}" },
  surv_tpl_release:  { name: "Surveillance · Release",  desc: "Zone back to normal, volunteer returns",  def: DEFAULT_RELEASE_TPL,      vars: "{name} {zone} {post}" },
  surv_tpl_alert:    { name: "Surveillance · Alarm",    desc: "P1/P2 alarm to the duty team numbers",     def: DEFAULT_ALERT_TPL,        vars: "{level} {zone} {pct} {inside} {capacity} {time}" },
};

const DEFAULTS: Record<string, { name: string; body: string }> = {
  rsvp_auto: {
    name: "RSVP Auto-Message",
    body:
      `Namaskar {name} 🙏\n\n` +
      `We have received your registration for Priyabodhi Mahotsav on 20 December.\n\n` +
      `Thank you for letting us know. We look forward to your presence.\n\n` +
      `Jai Guru!`,
  },
};

export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "templates", "view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const fixed = await Promise.all(
    Object.entries(DEFAULTS).map(async ([key, def]) => {
      const existing = await db.waTemplate.findUnique({ where: { key } });
      if (existing) return existing;
      return db.waTemplate.create({ data: { key, name: def.name, body: def.body, enabled: true } });
    })
  );

  const forms = await db.dynamicForm.findMany({ select: { name: true, slug: true } });
  await Promise.all(
    forms.map(f =>
      db.waTemplate.upsert({
        where:  { key: `form_${f.slug}` },
        create: {
          key: `form_${f.slug}`, name: `${f.name} Auto-Message`,
          body: `Namaskar {name} 🙏\n\nYour ${f.name} registration has been received.\n\nThank you!\n\nJai Guru!`,
          enabled: false,
        },
        update: {},
      })
    )
  );

  const formTpls = await db.waTemplate.findMany({
    where: { key: { startsWith: "form_" } },
    orderBy: { key: "asc" },
  });

  const set = await db.setting.findMany({ where: { key: { in: Object.keys(MODULE) } } });
  const val = Object.fromEntries(set.map(r => [r.key, r.value]));
  const modTpls = Object.entries(MODULE).map(([key, m]) => ({
    id: 0, key, name: m.name, desc: m.desc, vars: m.vars, def: m.def, module: true, enabled: true, body: val[key] || m.def,
  }));

  return NextResponse.json([...fixed, ...formTpls, ...modTpls]);
}

export async function PUT(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user, "templates", "edit")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { key, body, enabled } = await req.json();
  if (!key) return NextResponse.json({ error: "key required" }, { status: 400 });

  const mod = Object.hasOwn(MODULE, key) ? MODULE[key] : null;
  if (mod) {
    const value = String(body ?? "").trim();
    if (mod.need && value && !value.includes(mod.need))
      return NextResponse.json({ error: `Keep ${mod.need} in the message — it can't work without it` }, { status: 400 });
    // saving the default text stores blank, so later default changes still reach it
    const v = value === mod.def.trim() ? "" : value;
    await db.setting.upsert({ where: { key }, update: { value: v }, create: { key, value: v } });
    await logChange(user.email, "update", `template:${key}`, {}, getIp(req));
    return NextResponse.json({ key, body: v || mod.def });
  }

  const isFixed = key in DEFAULTS;
  const isDynamic = typeof key === "string" && key.startsWith("form_");
  if (!isFixed && !isDynamic) return NextResponse.json({ error: "invalid key" }, { status: 400 });

  const existing = await db.waTemplate.findUnique({ where: { key } });
  if (!existing) return NextResponse.json({ error: "template not found" }, { status: 404 });

  const data: Record<string, unknown> = {};
  if (body    !== undefined) data.body    = body.trim();
  if (enabled !== undefined) data.enabled = enabled;

  const tpl = await db.waTemplate.update({ where: { key }, data });
  await logChange(user.email, "update", `template:${key}`, { enabled: tpl.enabled }, getIp(req));
  return NextResponse.json(tpl);
}
