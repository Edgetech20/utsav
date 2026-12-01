import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { staffState, queueWa, getSetting, publicUrl, newToken } from "@/lib/survDb";
import { suggest, needFor, fill, DEFAULT_MOBILISE_TPL, DEFAULT_RELEASE_TPL, type Level } from "@/lib/surveillance";

/** Suggested volunteers for a zone: ?zoneId=  → { need, present, incoming, short, picks: [{ volunteerId, fromZoneId, name, ... }] } */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "surveillance", "view");
  if (err) return err;
  const zoneId = Number(new URL(req.url).searchParams.get("zoneId"));
  const zones = await db.survZone.findMany({ where: { isActive: true } });
  const target = zones.find(z => z.id === zoneId);
  if (!target) return NextResponse.json({ error: "Zone not found" }, { status: 404 });

  const st = await staffState();
  const staffing = (z: typeof target) => ({ normal: z.staffNormal, amber: z.staffAmber, red: z.staffRed });
  const need = needFor(staffing(target), target.level as Level);
  const present = st.present(zoneId), incoming = st.incoming(zoneId);
  const short = Math.max(0, need - present - incoming);
  const picks = suggest(short, st.free(null), zones.map(z => ({ id: z.id, level: z.level as Level, staffing: staffing(z), posted: st.free(z.id) })), zoneId);
  const vols = await db.volunteer.findMany({ where: { id: { in: picks.map(p => p.volunteerId) } }, select: { id: true, name: true, code: true } });
  return NextResponse.json({
    need, present, incoming, short,
    picks: picks.map(p => ({ ...p, ...vols.find(v => v.id === p.volunteerId), from: p.fromZoneId ? zones.find(z => z.id === p.fromZoneId)?.name : "Standby" })),
  });
}

/**
 * { action: "mobilise", zoneId, volunteerIds, alarmId? } — WhatsApp each a one-tap link
 * { action: "release", ids }                             — WhatsApp "return to your post"
 * { action: "resend", id }                               — same link again
 * { action: "broadcast", message, zoneId? | departmentId? } — to everyone on duty there (zoneId null = Standby, neither = all on duty)
 */
export async function POST(req: NextRequest) {
  const { user, err } = await requirePerm(req, "surveillance", "mobilise");
  if (err) return err;
  const b = await req.json();
  const ip = getIp(req), origin = new URL(req.url).origin;

  if (b.action === "mobilise") {
    const zone = await db.survZone.findUnique({ where: { id: Number(b.zoneId) } });
    if (!zone) return NextResponse.json({ error: "Zone not found" }, { status: 404 });
    const ids: number[] = Array.isArray(b.volunteerIds) ? b.volunteerIds.map(Number).filter(Boolean) : [];
    const st = await staffState();
    const busy = new Set(st.deps.map(d => d.volunteerId));
    const post = new Map(st.postings.map(p => [p.volunteerId, p.zoneId]));
    const vols = await db.volunteer.findMany({ where: { id: { in: ids.filter(id => !busy.has(id)) } } });
    if (!vols.length) return NextResponse.json({ error: "Those volunteers are already deployed" }, { status: 400 });
    const tpl = (await getSetting("surv_tpl_mobilise")) || DEFAULT_MOBILISE_TPL;
    let sent = 0;
    for (const v of vols) {
      const d = await db.survDeployment.create({ data: {
        token: newToken(), volunteerId: v.id, toZoneId: zone.id, fromZoneId: post.get(v.id) ?? null,
        alarmId: b.alarmId ? Number(b.alarmId) : null, sentBy: user.name || user.email,
      } });
      if (await queueWa(v.mobile, v.name, fill(tpl, { name: v.name.split(" ")[0], zone: zone.name, link: publicUrl(`/v/${d.token}`, origin) }))) sent++;
    }
    await logChange(user.email, "create", "surv-deploy", { zone: zone.name, volunteers: vols.map(v => v.id) }, ip);
    return NextResponse.json({ deployed: vols.length, sent, skipped: ids.length - vols.length });
  }

  if (b.action === "release") {
    const ids: number[] = Array.isArray(b.ids) ? b.ids.map(Number).filter(Boolean) : [];
    const deps = await db.survDeployment.findMany({ where: { id: { in: ids }, status: { not: "released" } }, include: { toZone: { select: { name: true } } } });
    const [vols, posts] = await Promise.all([
      db.volunteer.findMany({ where: { id: { in: deps.map(d => d.volunteerId) } } }),
      db.survPosting.findMany({ where: { volunteerId: { in: deps.map(d => d.volunteerId) } }, include: { zone: { select: { name: true } } } }),
    ]);
    const tpl = (await getSetting("surv_tpl_release")) || DEFAULT_RELEASE_TPL;
    await db.survDeployment.updateMany({ where: { id: { in: deps.map(d => d.id) } }, data: { status: "released", releasedAt: new Date() } });
    if (b.notify !== false)
      for (const d of deps) {
        const v = vols.find(x => x.id === d.volunteerId);
        if (!v) continue;
        const p = posts.find(x => x.volunteerId === v.id);
        const postName = p ? (p.zone?.name ?? "Standby") : "your post";
        await queueWa(v.mobile, v.name, fill(tpl, { name: v.name.split(" ")[0], zone: d.toZone.name, post: postName }));
      }
    await logChange(user.email, "update", "surv-deploy", { action: "release", ids: deps.map(d => d.id) }, ip);
    return NextResponse.json({ released: deps.length });
  }

  if (b.action === "resend") {
    const d = await db.survDeployment.findUnique({ where: { id: Number(b.id) }, include: { toZone: true } });
    if (!d || d.status === "released") return NextResponse.json({ error: "Deployment not active" }, { status: 400 });
    const v = await db.volunteer.findUnique({ where: { id: d.volunteerId } });
    if (!v) return NextResponse.json({ error: "Volunteer not found" }, { status: 404 });
    const tpl = (await getSetting("surv_tpl_mobilise")) || DEFAULT_MOBILISE_TPL;
    await queueWa(v.mobile, v.name, fill(tpl, { name: v.name.split(" ")[0], zone: d.toZone.name, link: publicUrl(`/v/${d.token}`, origin) }));
    await db.survDeployment.update({ where: { id: d.id }, data: { sentAt: new Date() } }); // restart the no-reply clock
    return NextResponse.json({ ok: true });
  }

  if (b.action === "broadcast") {
    const message = typeof b.message === "string" ? b.message.trim() : "";
    if (!message) return NextResponse.json({ error: "Message required" }, { status: 400 });
    const posts = await db.survPosting.findMany({
      where: b.zoneId !== undefined ? { zoneId: b.zoneId === null ? null : Number(b.zoneId) } : {},
    });
    const vols = await db.volunteer.findMany({ where: {
      id: { in: posts.map(p => p.volunteerId) },
      ...(b.departmentId && { departmentId: Number(b.departmentId) }),
    } });
    let sent = 0;
    for (const v of vols) if (await queueWa(v.mobile, v.name, message.replace(/\{name\}/g, v.name.split(" ")[0]))) sent++;
    await logChange(user.email, "create", "surv-broadcast", { zoneId: b.zoneId, departmentId: b.departmentId, sent }, ip);
    return NextResponse.json({ sent });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
