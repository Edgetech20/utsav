// Self-check for walkie-talkie access rules.   npx tsx --tsconfig tsconfig.json scripts/check-radio.ts
import assert from "node:assert/strict";
import { accessFor, radioOpen, canManageRadio, takeFloor, releaseFloor, type Who, type RadioSettings } from "../src/lib/radio";

const sup: Who = { kind: "super", identity: "admin-x", name: "Admin", role: "Super Admin" };
const lead: Who = { kind: "leader", identity: "vol-1", name: "L", role: "Leader", volunteerId: 1, department: "PAR" };
const vol: Who = { kind: "volunteer", identity: "vol-2", name: "V", role: "Volunteer", volunteerId: 2, department: "PAR" };

const S = (access: RadioSettings["access"], enabled = true): RadioSettings => ({ enabled, access });
const ch = (o: Partial<{ adminVolunteerId: number | null; archived: boolean }> = {}) => ({ id: 1, adminVolunteerId: null, archived: false, ...o });
const talk = { canTalk: true }, listen = { canTalk: false };

// Admins: always talk, whatever the settings
for (const s of [S("all"), S("leaders"), S("admin"), S("all", false)]) {
  assert.equal(accessFor(sup, ch({ archived: true }), s), "talk");
  assert.equal(radioOpen(sup, s), true);
}

// Leaders / volunteers: only the channel they're assigned to, with the talk / listen they were given
assert.equal(accessFor(lead, ch(), S("all")), null);          // not assigned → no access
assert.equal(accessFor(vol, ch(), S("all")), null);
assert.equal(accessFor(lead, ch(), S("all"), talk), "talk");
assert.equal(accessFor(vol, ch(), S("all"), listen), "listen");

// Leaders only: volunteers never in, even when assigned
assert.equal(radioOpen(vol, S("leaders")), false);
assert.equal(radioOpen(lead, S("leaders")), true);
assert.equal(accessFor(vol, ch(), S("leaders"), talk), null);
assert.equal(accessFor(lead, ch(), S("leaders"), talk), "talk");

// Admins only / radio off: nobody else
assert.equal(accessFor(lead, ch(), S("admin"), talk), null);
assert.equal(radioOpen(lead, S("admin")), false);
assert.equal(accessFor(lead, ch(), S("all", false), talk), null);
assert.equal(radioOpen(vol, S("all", false)), false);

// Channel admin: always talk there (if their role is let in at all)
assert.equal(accessFor(vol, ch({ adminVolunteerId: 2 }), S("all")), "talk");
assert.equal(accessFor(vol, ch({ adminVolunteerId: 2 }), S("leaders")), null);

// Archived: closed to all but admins
assert.equal(accessFor(lead, ch({ archived: true }), S("all"), talk), null);

// Who may manage: super admin or staff with radio:manage — never a volunteer-app session, whatever its role says
const U = (o: object) => ({ email: "x", name: null, role: "member", roles: [], permissions: [], ...o });
const mg = [{ resource: "radio", action: "manage" }];
assert.equal(canManageRadio(U({ role: "super" })), true);
assert.equal(canManageRadio(U({ permissions: mg })), true);
assert.equal(canManageRadio(U({})), false);
assert.equal(canManageRadio(U({ permissions: mg, volunteerId: 5 })), false);
assert.equal(canManageRadio(U({ appAdmin: true, permissions: mg })), false);
assert.equal(canManageRadio(null), false);

// Floor queue: talkers who pressed while busy go one after another, in order
{
  const P = (n: string, kind: Who["kind"] = "volunteer") => ({ kind, identity: n, name: n, role: "", volunteerId: 1, department: null } as Who);
  const [a, b, c, boss] = [P("A"), P("B"), P("C"), P("Boss", "super")];
  assert.equal(takeFloor(99, a).ok, true);                        // A talks live
  assert.equal(takeFloor(99, b).ok, false);                       // B pressed live: busy
  assert.deepEqual(takeFloor(99, b, true), { ok: false, holder: "A", position: 1 }); // B's recording waits, 1st
  assert.deepEqual(takeFloor(99, c, true), { ok: false, holder: "A", position: 2 }); // C's waits, 2nd
  assert.equal(takeFloor(99, a).ok, true);                        // A renews
  releaseFloor(99, a);
  assert.equal(takeFloor(99, c, true).ok, false);                 // C can't jump B
  assert.equal(takeFloor(99, P("D")).ok, false);                  // nor can a new live talker
  assert.equal(takeFloor(99, b, true).ok, true);                  // B's message plays
  releaseFloor(99, b);
  assert.equal(takeFloor(99, c, true).ok, true);                  // then C's
  assert.equal(takeFloor(99, boss).ok, true);                     // super admin breaks in
  releaseFloor(99, boss);
}

// The site header must let our own pages use the microphone, or Chrome refuses with no prompt at all
import("node:fs").then(fs => assert.match(fs.readFileSync("next.config.ts", "utf8"), /microphone=\(self\)/, "next.config.ts Permissions-Policy blocks the microphone"));
// livekit-client never plays remote audio on its own: without track.attach() listeners hear nothing
import("node:fs").then(fs => assert.match(fs.readFileSync("src/app/radio/RadioProvider.tsx", "utf8"), /track\.attach\(\)/, "RadioProvider never attaches remote audio"));
// minimized app: new <audio> elements don't start on Android, Web Audio does
import("node:fs").then(fs => assert.match(fs.readFileSync("src/app/radio/RadioProvider.tsx", "utf8"), /webAudioMix: \{ audioContext: actx \}/, "RadioProvider must mix voices through Web Audio (background playback)"));
// keep-alive clip under 5 s gets no media notification on Android → minimized app is paused
import("node:fs").then(fs => assert.match(fs.readFileSync("src/app/radio/RadioProvider.tsx", "utf8"), /const n = 8000 \* (\d{2,}|[5-9])\b/, "silent keep-alive clip must be ≥ 5 s"));

console.log("radio access rules: all checks passed");
