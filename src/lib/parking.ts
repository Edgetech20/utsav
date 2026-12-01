// Parking rules shared by API, UI and the self-check. No imports: client-safe.

export const VTYPES = ["2w", "car", "bus"] as const;
export type VType = (typeof VTYPES)[number];
export const VTYPE_LABEL: Record<VType, string> = { "2w": "2-wheeler", car: "Car", bus: "Bus / Mini-bus" };

export const CATEGORIES = ["guest", "staff", "vip", "visitor"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = { guest: "Guest", staff: "Staff", vip: "VIP", visitor: "Visitor" };

export const PSTATUSES = ["pending", "proposed", "allotted", "in", "out", "rejected"] as const;
export type PStatus = (typeof PSTATUSES)[number];
/** Statuses that take a space in their lot. Out frees it (gate redirects if full on return). */
export const HOLDS_SPACE: PStatus[] = ["proposed", "allotted", "in"];

/** "as 01 ab-1234" → "AS01AB1234" — one spelling so search and uniqueness work. */
export const normPlate = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "") || null;

/** Form answer → type. Anything unclear is a car (the common case). */
export function parseVType(s: string | null | undefined): VType {
  const t = (s ?? "").toLowerCase();
  if (/2|two|bike|scooter|motor/.test(t)) return "2w";
  if (/bus|tempo|traveller|van/.test(t)) return "bus";
  return "car";
}

export const capOf = (lot: { cap2w: number; capCar: number; capBus: number }, t: VType) =>
  t === "2w" ? lot.cap2w : t === "bus" ? lot.capBus : lot.capCar;

export type PlanLot = { id: number; free: Record<VType, number>; reservedFor: Category | null; nearBuildingId: number | null; order: number };
export type PlanVehicle = { id: number; type: VType; category: Category; buildingId?: number | null };

/**
 * Auto-assign in the given order (oldest first):
 *  1. a lot reserved for the vehicle's category,
 *  2. for guests, a lot linked to their accommodation building,
 *  3. any general (unreserved) lot, by lot order.
 * Reserved lots never take other categories. null = no space (stays pending).
 */
export function planParking(lots: PlanLot[], vehicles: PlanVehicle[]): Map<number, number | null> {
  const free = new Map(lots.map(l => [l.id, { ...l.free }]));
  const out = new Map<number, number | null>();
  const byOrder = [...lots].sort((a, b) => a.order - b.order || a.id - b.id);
  for (const v of vehicles) {
    const has = (l: PlanLot) => free.get(l.id)![v.type] > 0;
    const pick =
      byOrder.find(l => l.reservedFor === v.category && has(l)) ??
      (v.buildingId ? byOrder.find(l => l.reservedFor === null && l.nearBuildingId === v.buildingId && has(l)) : undefined) ??
      byOrder.find(l => l.reservedFor === null && has(l));
    out.set(v.id, pick ? pick.id : null);
    if (pick) free.get(pick.id)![v.type]--;
  }
  return out;
}

export const DEFAULT_PASS_TPL =
  "Namaskar {name} 🙏\n\nYour parking pass is ready.\n\n🚗 {vehicle}\n🅿️ {lot}\n📍 {address}\n{map}\n\nShow this pass at the parking gate:\n{pass}\n\nJai Guru!";
export const DEFAULT_PREJECT_TPL =
  "Namaskar {name} 🙏\n\nSorry — we could not arrange reserved parking for your vehicle. Please use public parking near the venue.\n\nJai Guru!";
