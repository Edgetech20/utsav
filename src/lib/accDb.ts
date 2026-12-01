// Server-side accommodation helpers (DB). Pure rules live in ./accommodation.
import { db } from "@/lib/db";
import { HOLDS_BEDS } from "@/lib/accommodation";

/** Beds held per room by proposed / allotted / checked-in groups. */
export async function roomUsage(client: { accAllotment: typeof db.accAllotment } = db): Promise<Map<number, number>> {
  // pass the transaction client when the result decides a booking
  const rows = await client.accAllotment.groupBy({
    by: ["roomId"], _sum: { beds: true },
    where: { request: { status: { in: HOLDS_BEDS } } },
  });
  return new Map(rows.map(r => [r.roomId, r._sum.beds ?? 0]));
}

// Form answer whose label matches; labels come from the form builder so match loosely
function pick(data: Record<string, unknown>, re: RegExp): string {
  for (const [label, val] of Object.entries(data)) if (re.test(label.trim())) return String(val ?? "").trim();
  return "";
}
const num = (s: string) => Math.max(0, parseInt(s) || 0);
const yes = (s: string) => /^y/i.test(s);

/** Turn new responses of the linked form into pending requests. Safe to call on every load. */
export async function syncFromForm(): Promise<number> {
  const slug = (await db.setting.findUnique({ where: { key: "acc_form_slug" } }))?.value;
  const form = slug ? await db.dynamicForm.findUnique({ where: { slug } }) : null;
  if (!form) return 0;

  const taken = await db.accRequest.findMany({ where: { responseId: { not: null } }, select: { responseId: true } });
  const takenIds = new Set(taken.map(t => t.responseId));
  const fresh = await db.dynamicFormResponse.findMany({
    where: { formId: form.id, id: { notIn: [...takenIds].filter((x): x is number => x !== null) } },
    orderBy: { submittedAt: "asc" },
  });
  if (!fresh.length) return 0;

  const data = fresh.flatMap(r => {
    let d: Record<string, unknown>;
    try { d = JSON.parse(r.data); } catch { return []; }
    return [{
      responseId:   r.id,
      createdAt:    r.submittedAt,
      name:         pick(d, /name/i) || "—",
      mobile:       pick(d, /mobile|phone|whatsapp|contact/i),
      comingFrom:   pick(d, /coming from|^from|village|district|address/i) || null,
      male:         num(pick(d, /^male\b/i)),
      female:       num(pick(d, /^female\b/i)),
      children:     num(pick(d, /child/i)),
      senior:       num(pick(d, /senior/i)),
      arrival:      pick(d, /arriv/i) || null,
      departure:    pick(d, /depart/i) || null,
      specialNeeds: yes(pick(d, /special|elderly|disab/i)),
      ownVehicle:   yes(pick(d, /own vehicle\s*\??$/i)), // not "Vehicle type (… own vehicle)"
      notes:        pick(d, /additional|note|remark|comment/i) || null,
    }];
  });
  // skipDuplicates: two tabs syncing at once both try the same responses — responseId is unique
  const res = await db.accRequest.createMany({ data, skipDuplicates: true });
  return res.count;
}

/** Room label for lists / messages: "Guest House A · 101". */
export const roomLabel = (r: { name: string; building: { name: string } }) => `${r.building.name} · ${r.name}`;
