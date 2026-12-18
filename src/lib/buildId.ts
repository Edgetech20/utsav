import { readFileSync } from "node:fs";
import { join } from "node:path";

// Which build is running: Next writes .next/BUILD_ID on every `next build` (so every deploy). "dev" under next dev.
let id: string | null = null;
export const buildId = () => (id ??= (() => {
  try { return readFileSync(join(process.cwd(), ".next/BUILD_ID"), "utf8").trim(); } catch { return "dev"; }
})());
