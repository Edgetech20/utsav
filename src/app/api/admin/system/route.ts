import { NextRequest, NextResponse } from "next/server";
import os from "node:os";
import v8 from "node:v8";
import { statfs, readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { db } from "@/lib/db";
import { requirePerm } from "@/lib/auth";

const run = promisify(execFile);

// CPU busy % over a short sample (os.cpus() times are cumulative since boot)
async function cpuPct(ms = 300) {
  const snap = () => os.cpus().reduce((a, c) => { const t = c.times; a.idle += t.idle; a.total += t.user + t.nice + t.sys + t.idle + t.irq; return a; }, { idle: 0, total: 0 });
  const a = snap(); await new Promise(r => setTimeout(r, ms)); const b = snap();
  const total = b.total - a.total;
  return total > 0 ? Math.round((1 - (b.idle - a.idle) / total) * 100) : 0;
}

// Linux: MemAvailable counts reclaimable cache (os.freemem doesn't), plus swap. Elsewhere: os numbers, no swap.
async function memory() {
  const info = await readFile("/proc/meminfo", "utf8").catch(() => "");
  const kb = (k: string) => Number(info.match(new RegExp(`^${k}:\\s+(\\d+)`, "m"))?.[1] ?? NaN) * 1024;
  const total = os.totalmem();
  const avail = Number.isNaN(kb("MemAvailable")) ? os.freemem() : kb("MemAvailable");
  const swapTotal = kb("SwapTotal"), swapFree = kb("SwapFree");
  return { total, used: total - avail, swapTotal: swapTotal || 0, swapUsed: swapTotal ? swapTotal - swapFree : 0 };
}

// Top processes by CPU — shows WhatsApp bot's Chrome, MySQL, nginx, other sites. Linux only.
async function topProcs() {
  if (process.platform !== "linux") return [];
  const { stdout } = await run("ps", ["-eo", "pid,%cpu,%mem,rss,comm,args", "--sort=-%cpu", "--no-headers"], { timeout: 3000 }).catch(() => ({ stdout: "" }));
  return stdout.trim().split("\n").filter(Boolean).slice(0, 8).map(l => {
    const [pid, cpu, mem, rss, comm, ...args] = l.trim().split(/\s+/);
    return { pid: Number(pid), cpu: Number(cpu), mem: Number(mem), rss: Number(rss) * 1024, name: comm, cmd: args.join(" ").slice(0, 120) };
  });
}

/** Server health for the admin dashboard. Super admin (or a role with "system" permission). */
export async function GET(req: NextRequest) {
  const { err } = await requirePerm(req, "system", "view");
  if (err) return err;

  const t0 = Date.now();
  const dbMs = await db.$queryRaw`SELECT 1`.then(() => Date.now() - t0, () => null);
  const [cpu, mem, disk, procs] = await Promise.all([
    cpuPct(), memory(),
    statfs("/").then(s => ({ total: s.blocks * s.bsize, used: (s.blocks - s.bavail) * s.bsize })).catch(() => null),
    topProcs(),
  ]);
  const pm = process.memoryUsage();

  return NextResponse.json({
    at: new Date().toISOString(),
    host: os.hostname(), cores: os.cpus().length, uptime: os.uptime(),
    cpu, load: os.loadavg(), mem, disk, dbMs,
    app: { rss: pm.rss, heapUsed: pm.heapUsed, heapLimit: v8.getHeapStatistics().heap_size_limit, uptime: process.uptime() },
    procs,
  }, { headers: { "Cache-Control": "no-store" } });
}
