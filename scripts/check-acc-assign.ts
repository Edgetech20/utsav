// Self-check for accommodation auto-assign.   npx jiti scripts/check-acc-assign.ts
import assert from "node:assert/strict";
import { planAssign, groupKind, bedsNeeded, fillTemplate } from "../src/lib/accommodation";

const g = (id: number, male: number, female: number, children = 0, senior = 0, specialNeeds = false) => ({ id, male, female, children, senior, specialNeeds });

assert.equal(bedsNeeded(g(1, 1, 3, 1, 1)), 5);         // children don't take beds
assert.equal(bedsNeeded(g(1, 0, 0, 2, 0)), 1);         // always at least one
assert.equal(groupKind(g(1, 3, 0)), "male");
assert.equal(groupKind(g(1, 0, 2)), "female");
assert.equal(groupKind(g(1, 2, 0, 1)), "family");      // children → family
assert.equal(groupKind(g(1, 1, 1)), "family");

type R = { id: number; free: number; gender: "male" | "female" | "family" | "any"; accessible: boolean; order: number; building?: number; beds?: number; dorm?: boolean; empty?: boolean };
// defaults: dormitory (shared beds), building 1, beds = free
const mk = (rs: R[]) => rs.map(r => ({ building: 1, beds: r.free, dorm: true, empty: true, ...r }));
const one = (p: Map<number, { roomId: number; beds: number }[] | null>, id: number) => p.get(id)?.length === 1 ? p.get(id)![0].roomId : p.get(id);

const rooms = mk([
  { id: 10, free: 40, gender: "male",   accessible: false, order: 0 },
  { id: 11, free: 4,  gender: "family", accessible: false, order: 1 },
  { id: 12, free: 4,  gender: "family", accessible: true,  order: 2 },
  { id: 13, free: 6,  gender: "female", accessible: false, order: 3 },
  { id: 14, free: 2,  gender: "any",    accessible: false, order: 4 },
]);

// Best fit puts a 2-man group in the 2-bed "any" room first
assert.equal(one(planAssign(rooms, [g(1, 2, 0)]), 1), 14);
// Senior family → accessible family room even though both family rooms fit
assert.equal(one(planAssign(rooms, [g(1, 1, 1, 0, 1)]), 1), 12);
// Capacity is consumed in order
{
  const p = planAssign(rooms, [g(1, 2, 2), g(2, 2, 2), g(3, 1, 1)]);
  assert.equal(one(p, 1), 11);
  assert.equal(one(p, 2), 12);
  assert.equal(one(p, 3), 14);
}
// Women never land in a male room
assert.equal(planAssign([rooms[0]], [g(1, 0, 1)]).get(1), null);

// Split: 7 people, 5-bed rooms → 5 + 2
{
  const rs = mk([{ id: 1, free: 5, gender: "any", accessible: false, order: 0 }, { id: 2, free: 5, gender: "any", accessible: false, order: 1 }]);
  const p = planAssign(rs, [g(1, 3, 4)]);
  assert.deepEqual(p.get(1), [{ roomId: 1, beds: 5 }, { roomId: 2, beds: 2 }]);
  // dormitory: the 3 left in room 2 go to the next group
  const q = planAssign(rs, [g(1, 3, 4), g(2, 3, 0)]);
  assert.deepEqual(q.get(2), [{ roomId: 2, beds: 3 }]);
  // private rooms: room 2 belongs to group 1, group 2 gets nothing
  const priv = rs.map(r => ({ ...r, dorm: false }));
  assert.equal(planAssign(priv, [g(1, 3, 4), g(2, 3, 0)]).get(2), null);
}
// Not enough beds in total → null, nothing half-assigned
assert.equal(planAssign(mk([{ id: 1, free: 3, gender: "any", accessible: false, order: 0 }]), [g(1, 4, 0)]).get(1), null);
// Private room already occupied by someone else is skipped; empty private room is used whole
{
  const rs = mk([
    { id: 1, free: 3, beds: 5, gender: "any", accessible: false, order: 0, dorm: false, empty: false },
    { id: 2, free: 5, gender: "any", accessible: false, order: 1, dorm: false },
  ]);
  assert.equal(one(planAssign(rs, [g(1, 2, 0)]), 1), 2);
}
// Split prefers one building that can hold the group over spreading across buildings
{
  const rs = mk([
    { id: 1, free: 6, gender: "any", accessible: false, order: 0, building: 1 },
    { id: 2, free: 2, gender: "any", accessible: false, order: 1, building: 2 },
    { id: 3, free: 2, gender: "any", accessible: false, order: 2, building: 2 },
    { id: 4, free: 2, gender: "any", accessible: false, order: 3, building: 2 },
    { id: 5, free: 2, gender: "any", accessible: false, order: 4, building: 1 },
  ]);
  const p = planAssign(rs, [g(1, 4, 4)]);
  assert.deepEqual(p.get(1), [{ roomId: 1, beds: 6 }, { roomId: 5, beds: 2 }]);
}

assert.equal(fillTemplate("Hi {name}, room {room} {x}", { name: "Asha", room: "101" }), "Hi Asha, room 101 {x}");
console.log("accommodation assign ok");
