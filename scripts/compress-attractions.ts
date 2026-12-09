// Shrink attraction photos uploaded before upload-time compression (v3.4.3): PNG/JPEG → WebP ≤1600 px.
// Updates AttractionImage.imageUrl, then removes the old file. Safe to re-run: only touches non-WebP/GIF files.
// Run: npx --no-install jiti scripts/compress-attractions.ts
import { PrismaClient } from "@prisma/client";
import { readFile, writeFile, unlink } from "fs/promises";
import { join, extname, basename } from "path";
import { webPhoto } from "../src/lib/image";

const db = new PrismaClient();
const dir = join(process.cwd(), "public", "attractions");

async function main() {
  const rows = await db.attractionImage.findMany();
  let done = 0, saved = 0;
  for (const r of rows) {
    const ext = extname(r.imageUrl).toLowerCase();
    if (ext === ".webp" || ext === ".gif") continue;
    const old = join(dir, basename(r.imageUrl));
    const raw = await readFile(old).catch(() => null);
    if (!raw) { console.log("missing file, skipped:", r.imageUrl); continue; }
    const out = await webPhoto(raw);
    const name = basename(r.imageUrl, ext) + ".webp";
    await writeFile(join(dir, name), out);
    await db.attractionImage.update({ where: { id: r.id }, data: { imageUrl: `/attractions/${name}` } });
    // another row may share the same file (copied attraction): only delete when nothing points at it any more
    if (!(await db.attractionImage.count({ where: { imageUrl: r.imageUrl } }))) await unlink(old).catch(() => {});
    done++; saved += raw.length - out.length;
  }
  console.log(`[compress-attractions] ${done} image(s) converted, ${(saved / 1048576).toFixed(1)} MB saved`);
}

main().catch(e => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
