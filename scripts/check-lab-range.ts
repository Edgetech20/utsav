// Self-check for lab result flagging.   npx jiti scripts/check-lab-range.ts
import assert from "node:assert/strict";
import { isAbnormal } from "../src/lib/lab";

assert.equal(isAbnormal("120", "70-140"), false);
assert.equal(isAbnormal("190", "70 – 140"), true);
assert.equal(isAbnormal("65.5", "70-140"), true);
assert.equal(isAbnormal("199", "<200"), false);
assert.equal(isAbnormal("200", "<200"), true);
assert.equal(isAbnormal("11", ">12"), true);
assert.equal(isAbnormal("Normal sinus rhythm", "70-140"), false);
assert.equal(isAbnormal("120", null), false);
assert.equal(isAbnormal("120", "Normal"), false);
console.log("lab range ok");
