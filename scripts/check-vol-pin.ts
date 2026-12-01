// Self-check for volunteer app PINs.   npx jiti scripts/check-vol-pin.ts
import assert from "node:assert/strict";
import { genPin, hashPin, checkPin } from "../src/lib/volApp";

for (let i = 0; i < 200; i++) assert.match(genPin(), /^\d{4}$/);
const h = hashPin("0420");
assert.ok(!h.includes("0420"));
assert.ok(checkPin("0420", h));
assert.ok(!checkPin("0421", h));
assert.ok(!checkPin("420", h));
assert.ok(!checkPin("0420", null));
assert.notEqual(hashPin("0420"), h); // salted
console.log("vol pin ok");
process.exit(0);
