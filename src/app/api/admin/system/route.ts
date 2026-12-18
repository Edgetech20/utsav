import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePerm, getIp } from "@/lib/auth";
import { logChange } from "@/lib/changelog";
import { snapshot, history, RANGES } from "@/lib/sysMetrics";
import { survRunning, startSurvWorker, stopSurvWorker } from "@/lib/survWorker";

type WaGlobals = { __waStart?: () => Promise<void>; __waStop?: () => Promise<void>; __waRunning?: () => boolean };
const wa = globalThis as unknown as WaGlobals;

// Heavy services this app runs that can be switched off for the day. Only these — never arbitrary PIDs,
// one wrong click on mysqld / nginx / sshd would need SSH to undo.
const SERVICES = {
  wa: {
    name: "WhatsApp bot", note: "Headless Chrome. Stopping keeps the login, no QR needed to start again. Queued messages wait.",
    available: () => !!wa.__waStop, running: () => !!wa.__waRunning?.(),
    start: () => wa.__waStart?.(), stop: () => wa.__waStop?.(),
  },
  surv: {
    name: "People counter", note: "Surveillance camera counting (Python + YOLO). Stopping freezes zone counts.",
    available: () => process.env.SURV_WORKER !== "off", running: survRunning,
    start: async () => startSurvWorker(), stop: async () => stopSurvWorker(),
  },
} as const;
type Key = keyof typeof SERVICES;
const flag = (k: Key) => `svc_${k}_stopped`;

// Last internet speed test, shared by every viewer; one run at a time
type Speed = { at: string; pingMs: number; downMbps: number; upMbps: number } | { at: string; error: string };
const sg = globalThis as unknown as { sysSpeed?: Speed; sysSpeedRunning?: boolean };

async function speedTest(): Promise<Speed> {
  const at = new Date().toISOString();
  try {
    const base = "https://speed.cloudflare.com";
    const pings: number[] = [];
    for (let i = 0; i < 4; i++) {
      const t = performance.now();
      await fetch(`${base}/__down?bytes=0`, { cache: "no-store", signal: AbortSignal.timeout(5000) }).then(r => r.arrayBuffer());
      pings.push(performance.now() - t);
    }
    const down = 25_000_000, up = 10_000_000;
    let t = performance.now();
    const got = (await fetch(`${base}/__down?bytes=${down}`, { cache: "no-store", signal: AbortSignal.timeout(30_000) }).then(r => r.arrayBuffer())).byteLength;
    const downMbps = got * 8 / ((performance.now() - t) / 1000) / 1e6;
    t = performance.now();
    await fetch(`${base}/__up`, { method: "POST", body: new Uint8Array(up), signal: AbortSignal.timeout(30_000) }).then(r => r.arrayBuffer());
    const upMbps = up * 8 / ((performance.now() - t) / 1000) / 1e6;
    return { at, pingMs: Math.min(...pings.slice(1)), downMbps, upMbps }; // first ping pays for DNS + TLS
  } catch (e) {
    return { at, error: (e as Error).name === "TimeoutError" ? "Timed out — the connection is very slow or blocked" : (e as Error).message };
  }
}

/** ?range=1h|6h|24h|7d → live snapshot, history and service states. Super admin (or a role with "system"). */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "system", "view");
  if (err) return err;
  const sp = new URL(req.url).searchParams;
  const r = sp.get("range");
  const range = (r && r in RANGES ? r : "1h") as keyof typeof RANGES;
  // &hist=0 → live numbers only (the page polls those every 10 s, history once a minute)
  const [snap, hist] = await Promise.all([snapshot(), sp.get("hist") === "0" ? null : history(range)]);
  const services = (Object.keys(SERVICES) as Key[]).map(k => ({
    key: k, name: SERVICES[k].name, note: SERVICES[k].note,
    available: SERVICES[k].available(), running: SERVICES[k].running(),
    group: snap.groups.find(gr => gr.key === k) ?? null,
  }));
  return NextResponse.json({ ...snap, range, history: hist, services, speed: sg.sysSpeed ?? null, speedRunning: !!sg.sysSpeedRunning },
    { headers: { "Cache-Control": "no-store" } });
}

/** { service: "wa" | "surv", action: "start" | "stop" } or { speedtest: true }. */
export async function POST(req: NextRequest) {
  const { user, err } = await requirePerm(req, "system", "manage");
  if (err) return err;
  const body = await req.json().catch(() => ({}));

  if (body.speedtest) {
    if (sg.sysSpeedRunning) return NextResponse.json({ error: "A speed test is already running" }, { status: 409 });
    sg.sysSpeedRunning = true;
    try { sg.sysSpeed = await speedTest(); } finally { sg.sysSpeedRunning = false; }
    return NextResponse.json(sg.sysSpeed);
  }

  const key = body.service as Key, action = body.action;
  const svc = SERVICES[key];
  if (!svc || !["start", "stop"].includes(action)) return NextResponse.json({ error: "Unknown service or action" }, { status: 400 });
  if (!svc.available()) return NextResponse.json({ error: `${svc.name} isn't running under this server (dev mode or disabled)` }, { status: 503 });

  // remember "stopped" so restarts and deploys keep it off until started here
  if (action === "stop") await db.setting.upsert({ where: { key: flag(key) }, create: { key: flag(key), value: "1" }, update: { value: "1" } });
  else await db.setting.deleteMany({ where: { key: flag(key) } });
  await (action === "stop" ? svc.stop() : svc.start());
  await logChange(user.email, "update", `service:${key}`, { action }, getIp(req));
  return NextResponse.json({ ok: true, running: svc.running() });
}
