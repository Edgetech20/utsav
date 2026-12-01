// Self-check for parking rules.   npx jiti scripts/check-parking.ts
import assert from "node:assert/strict";
import { planParking, normPlate, parseVType } from "../src/lib/parking";

assert.equal(normPlate(" as 01 ab-1234 "), "AS01AB1234");
assert.equal(normPlate("  "), null);
assert.equal(parseVType("2-wheeler"), "2w");
assert.equal(parseVType("Bus/Mini bus"), "bus");
assert.equal(parseVType("Car"), "car");
assert.equal(parseVType(""), "car");

const f = (w: number, c: number, b: number) => ({ "2w": w, car: c, bus: b });
const lots = [
  { id: 1, free: f(0, 2, 0), reservedFor: "vip" as const,  nearBuildingId: null, order: 0 },
  { id: 2, free: f(5, 2, 1), reservedFor: null,             nearBuildingId: 7,    order: 2 },
  { id: 3, free: f(5, 5, 1), reservedFor: null,             nearBuildingId: null, order: 1 },
];
const v = (id: number, type: "2w" | "car" | "bus", category: "guest" | "staff" | "vip" | "visitor", buildingId: number | null = null) => ({ id, type, category, buildingId });

// VIP → reserved lot; guest of building 7 → its linked lot; visitor → general lot by order (3 before 2)
{
  const p = planParking(lots, [v(1, "car", "vip"), v(2, "car", "guest", 7), v(3, "car", "visitor")]);
  assert.equal(p.get(1), 1);
  assert.equal(p.get(2), 2);
  assert.equal(p.get(3), 3);
}
// Reserved VIP lot never takes a visitor even when it is the only one with space
{
  const p = planParking([lots[0]], [v(1, "car", "visitor")]);
  assert.equal(p.get(1), null);
}
// VIP lot full → VIP falls back to general lots
{
  const p = planParking(lots, [v(1, "car", "vip"), v(2, "car", "vip"), v(3, "car", "vip")]);
  assert.deepEqual([p.get(1), p.get(2), p.get(3)], [1, 1, 3]);
}
// Capacity is per type and consumed in order
{
  const p = planParking(lots, [v(1, "bus", "visitor"), v(2, "bus", "visitor"), v(3, "bus", "visitor")]);
  assert.deepEqual([p.get(1), p.get(2), p.get(3)], [3, 2, null]);
}
console.log("parking ok");
