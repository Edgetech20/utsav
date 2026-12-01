// Server-side parking helpers (DB). Pure rules live in ./parking.
import crypto from "crypto";
import { db } from "@/lib/db";
import { HOLDS_SPACE, normPlate, parseVType, type VType } from "@/lib/parking";

type Client = { parkVehicle: typeof db.parkVehicle };
export type Usage = Map<number, Record<VType, number>>;

/** Spaces held per lot and type (proposed / allotted / in). Pass the tx client when it decides a booking. */
export async function lotUsage(client: Client = db): Promise<Usage> {
  const rows = await client.parkVehicle.groupBy({
    by: ["lotId", "type"], _count: { id: true },
    where: { lotId: { not: null }, status: { in: HOLDS_SPACE } },
  });
  const out: Usage = new Map();
  for (const r of rows) {
    const u = out.get(r.lotId!) ?? { "2w": 0, car: 0, bus: 0 };
    u[r.type as VType] = r._count.id;
    out.set(r.lotId!, u);
  }
  return out;
}

/** Unguessable pass code: 8 chars, no look-alikes (0/O, 1/I). */
export function newPassCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.randomBytes(8), b => abc[b % abc.length]).join("");
}

function pick(data: Record<string, unknown>, re: RegExp): string {
  for (const [label, val] of Object.entries(data)) if (re.test(label.trim())) return String(val ?? "").trim();
  return "";
}

/** Accommodation requests that said "own vehicle = Yes" become guest vehicles (once). */
export async function syncFromAccommodation(): Promise<number> {
  const reqs = await db.accRequest.findMany({
    where: { ownVehicle: true, status: { not: "rejected" }, vehicles: { none: {} } },
    orderBy: { createdAt: "asc" },
  });
  if (!reqs.length) return 0;

  const responses = await db.dynamicFormResponse.findMany({ where: { id: { in: reqs.map(r => r.responseId).filter((x): x is number => x !== null) } } });
  const taken = new Set((await db.parkVehicle.findMany({ where: { number: { not: null } }, select: { number: true } })).map(v => v.number));

  let n = 0;
  for (const r of reqs) {
    let data: Record<string, unknown> = {};
    try { data = JSON.parse(responses.find(x => x.id === r.responseId)?.data ?? "{}"); } catch {}
    let number = normPlate(pick(data, /vehicle\s*(no|num|reg)/i));
    const notes: string[] = [];
    if (number && taken.has(number)) { notes.push(`Form gave ${number}, already registered to another vehicle`); number = null; }
    if (number) taken.add(number);
    if (!number) notes.push("Vehicle number not given — fill in");
    try {
      await db.parkVehicle.create({ data: {
        number, type: parseVType(pick(data, /vehicle\s*type/i)), ownerName: r.name, mobile: r.mobile,
        category: "guest", accRequestId: r.id, passCode: newPassCode(), notes: notes.join(". ") || null,
      } });
      n++;
    } catch { /* another tab synced the same request first (accRequestId is unique) */ }
  }
  return n;
}

/**
 * Responses of the linked parking form (`park_form_slug`) become vehicles (once).
 * A number that's already registered (e.g. same car came in via Accommodation) is linked, not duplicated.
 */
// ponytail: no unique on responseId — two staff syncing in the same instant could import a response twice; add @unique if that shows up
export async function syncFromForm(): Promise<number> {
  const slug = (await db.setting.findUnique({ where: { key: "park_form_slug" } }))?.value;
  const form = slug ? await db.dynamicForm.findUnique({ where: { slug } }) : null;
  if (!form) return 0;

  const done = new Set((await db.parkVehicle.findMany({ where: { responseId: { not: null } }, select: { responseId: true } })).map(v => v.responseId));
  const fresh = (await db.dynamicFormResponse.findMany({ where: { formId: form.id }, orderBy: { submittedAt: "asc" } })).filter(r => !done.has(r.id));

  let n = 0;
  for (const r of fresh) {
    let d: Record<string, unknown> = {};
    try { d = JSON.parse(r.data); } catch { continue; }
    const number = normPlate(pick(d, /vehicle\s*(no|num|reg)|registration|plate/i));
    const cat = pick(d, /category|pass type|visitor type/i).toLowerCase();
    const owner = pick(d, /name|contact person|owner|driver/i) || "—";
    // Everything else staff may want at the gate / when assigning
    const info = [
      pick(d, /coming from|^from/i) && `From ${pick(d, /coming from|^from/i)}`,
      pick(d, /passenger|people|persons/i) && `${pick(d, /passenger|people|persons/i)} passengers`,
      pick(d, /arriv/i) && `Arrives ${pick(d, /arriv/i)}`,
      pick(d, /depart/i) && `Leaves ${pick(d, /depart/i)}`,
      pick(d, /remark|note|additional|comment/i),
    ].filter(Boolean).join(" · ");
    const category = /vip|guest of honou?r/.test(cat) ? "vip" : /staff|volunteer|seva/.test(cat) ? "staff" : /guest|accommodation/.test(cat) ? "guest" : "visitor";
    try {
      const existing = number ? await db.parkVehicle.findUnique({ where: { number } }) : null;
      if (existing) {
        if (!existing.responseId) await db.parkVehicle.update({ where: { id: existing.id }, data: { responseId: r.id } });
        else await db.parkVehicle.create({ data: { // same plate registered twice — keep it visible for staff
          number: null, type: parseVType(pick(d, /vehicle\s*type|type of vehicle/i)), ownerName: owner,
          mobile: pick(d, /mobile|phone|whatsapp/i) || null, category, responseId: r.id, passCode: newPassCode(),
          notes: [`Form gave ${number}, already registered to another vehicle`, info].filter(Boolean).join(". "),
        } });
        continue;
      }
      await db.parkVehicle.create({ data: {
        number, type: parseVType(pick(d, /vehicle\s*type|type of vehicle/i)), ownerName: owner,
        mobile: pick(d, /mobile|phone|whatsapp/i) || null, category, responseId: r.id, passCode: newPassCode(),
        notes: [number ? "" : "Vehicle number not given — fill in", info].filter(Boolean).join(". ") || null,
      } });
      n++;
    } catch { /* e.g. plate became taken meanwhile — picked up on the next sync */ }
  }
  return n;
}

/** Public address for pass links (BASE_URL in production; the request origin in dev). */
export const passUrl = (code: string, origin: string) => new URL(`/p/${code}`, process.env.BASE_URL || origin).toString();
