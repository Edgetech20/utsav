// Sends made-up counts for cameras that have NO video source yet, so the whole surveillance flow
// (colours, alarms, WhatsApp, mobilise) can be tested without real cameras. Cameras with a video
// source are left to the real counter.
// Needs the same SURV_WORKER_KEY in .env as the running server (any value starting "surv_"; restart after adding).
//
//   npx jiti scripts/surv-simulate.ts <site url> [surge zoneId]
//   e.g. npx jiti scripts/surv-simulate.ts http://localhost:3000 2
//
// Headcount cameras random-walk; with a zoneId its cameras climb steadily to trigger busy → critical.
// Gate cameras send a few in/out crossings each tick. Ctrl+C to stop.

import { readFileSync } from "node:fs";
const [url, surge] = process.argv.slice(2);
const key = process.env.SURV_WORKER_KEY ?? (() => { try { return readFileSync(".env", "utf8").match(/^SURV_WORKER_KEY=["']?([^"'\r\n]+)/m)?.[1]; } catch { return undefined; } })();
if (!url || !key) { console.error("usage: npx jiti scripts/surv-simulate.ts <site url> [surge zoneId]   (SURV_WORKER_KEY must be in .env)"); process.exit(1); }
if (url.startsWith("https://localhost") || url.includes("192.168.")) process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // dev self-signed cert

type Cam = { id: number; name: string; zoneId: number | null; isHeadcount: boolean; isGate: boolean; url?: string | null };
const inside = new Map<number, number>();
let cams: Cam[] = [];

async function tick() {
  const samples = cams.map(c => {
    const s: { cameraId: number; inside?: number; in?: number; out?: number } = { cameraId: c.id };
    if (c.isHeadcount) {
      const cur = inside.get(c.id) ?? 20 + Math.floor(Math.random() * 40);
      const next = surge && c.zoneId === Number(surge) ? cur + 3 + Math.floor(Math.random() * 4) : Math.max(0, cur + Math.round((Math.random() - 0.45) * 6));
      inside.set(c.id, next); s.inside = next;
    }
    if (c.isGate) { s.in = Math.floor(Math.random() * 8); s.out = Math.floor(Math.random() * 5); }
    return s;
  });
  const r = await fetch(new URL("/api/surveillance/ingest", url), {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ version: "sim-1", samples }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("rejected:", r.status, body.error ?? body); return; }
  if (!cams.length || body.cameras?.length !== cams.length) {
    cams = (body.cameras ?? []).filter((c: Cam) => !c.url);
    console.log(`simulating ${cams.length} camera(s):`, cams.map(c => `${c.id} ${c.name}`).join(", ") || "none — add a camera without a video source");
  }
  console.log(new Date().toLocaleTimeString(), samples.map(s => `#${s.cameraId}${s.inside != null ? ` in-view ${s.inside}` : ""}${s.in != null ? ` +${s.in}/-${s.out}` : ""}`).join(" | "));
}

tick();
setInterval(() => tick().catch(e => console.error(e.message)), 3000);
