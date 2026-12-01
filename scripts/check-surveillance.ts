// Self-check for surveillance rules.   npx jiti scripts/check-surveillance.ts
import assert from "node:assert/strict";
import { levelFor, stepLevel, trend, suggest, pctOf, insideRing, parseLatLng, HOLD_MS, type ZoneLevelState } from "../src/lib/surveillance";

assert.equal(pctOf(45, 100), 45);
assert.equal(pctOf(null, 100), null);
assert.equal(pctOf(10, 0), null);

// thresholds 60 / 85
assert.equal(levelFor(59, 60, 85), "green");
assert.equal(levelFor(60, 60, 85), "amber");
assert.equal(levelFor(85, 60, 85), "red");
// hysteresis: red holds down to 80, amber holds down to 55
assert.equal(levelFor(82, 60, 85, "red"), "red");
assert.equal(levelFor(79, 60, 85, "red"), "amber");
assert.equal(levelFor(56, 60, 85, "amber"), "amber");
assert.equal(levelFor(54, 60, 85, "amber"), "green");
assert.equal(levelFor(56, 60, 85, "red"), "amber");

// raise waits HOLD_MS, lowering is immediate
{
  let s: ZoneLevelState = { level: "green", pendingLevel: null, pendingSince: null };
  let r = stepLevel(s, 90, 60, 85, 0);
  assert.equal(r.level, "green"); assert.equal(r.pendingLevel, "red"); assert.equal(r.raised, false);
  s = r;
  r = stepLevel(s, 92, 60, 85, HOLD_MS - 1);
  assert.equal(r.level, "green");
  s = r;
  r = stepLevel(s, 92, 60, 85, HOLD_MS);
  assert.equal(r.level, "red"); assert.equal(r.raised, true);
  s = r;
  // a blip back down cancels a pending raise
  r = stepLevel({ level: "green", pendingLevel: "amber", pendingSince: 0 }, 40, 60, 85, 10_000);
  assert.equal(r.level, "green"); assert.equal(r.pendingLevel, null);
  // lowering is immediate
  r = stepLevel(s, 30, 60, 85, HOLD_MS + 1);
  assert.equal(r.level, "green"); assert.equal(r.lowered, true);
}

// trend
assert.deepEqual(trend([{ at: 0, inside: 100 }, { at: 5 * 60_000, inside: 150 }], 200), { perMin: 10, fullInMin: 5 });
assert.deepEqual(trend([{ at: 0, inside: 150 }, { at: 60_000, inside: 140 }], 200), { perMin: -10, fullInMin: null });
assert.deepEqual(trend([{ at: 0, inside: 1 }], 200), { perMin: 0, fullInMin: null });

// suggest: standby first, then green zones' surplus, never amber/red, never the target, never below normal
{
  const zones = [
    { id: 1, level: "red" as const,   staffing: { normal: 2, amber: 4, red: 6 }, posted: [11, 12] },     // target
    { id: 2, level: "green" as const, staffing: { normal: 2, amber: 3, red: 4 }, posted: [21, 22, 23, 24] }, // 2 spare
    { id: 3, level: "amber" as const, staffing: { normal: 1, amber: 2, red: 3 }, posted: [31, 32, 33] },   // busy — skip
    { id: 4, level: "green" as const, staffing: { normal: 1, amber: 1, red: 1 }, posted: [41, 42] },       // 1 spare
  ];
  const s = suggest(4, [90], zones, 1);
  assert.deepEqual(s, [
    { volunteerId: 90, fromZoneId: null },
    { volunteerId: 21, fromZoneId: 2 },
    { volunteerId: 22, fromZoneId: 2 },
    { volunteerId: 41, fromZoneId: 4 },
  ]);
  assert.equal(suggest(10, [], zones, 1).length, 3); // only 3 spare in total
}

{
  const sq: Array<[number, number]> = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(insideRing([5, 5], sq), true);
  assert.equal(insideRing([15, 5], sq), false);
  assert.equal(insideRing([5, -1], sq), false);
}

assert.deepEqual(parseLatLng("24.8312, 92.7789"), { lat: 24.8312, lng: 92.7789 });
assert.deepEqual(parseLatLng("https://www.google.com/maps/place/X/@24.83,92.77,17z/data=!3d24.8312!4d92.7789"), { lat: 24.8312, lng: 92.7789 });
assert.deepEqual(parseLatLng("https://www.google.com/maps/@24.83,92.77,17z"), { lat: 24.83, lng: 92.77 });
assert.equal(parseLatLng("Alinagar play ground"), null);

console.log("surveillance ok");
