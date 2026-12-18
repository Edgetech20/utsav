// Server health: live snapshot for /admin/dashboard/system + a 1-minute sampler kept 7 days in SysSample.
// Linux reads /proc for real numbers; elsewhere (dev on Windows) the Linux-only parts come back empty.
import os from "node:os";
import v8 from "node:v8";
import { statfs, readFile, readdir } from "node:fs/promises";
import { db } from "@/lib/db";

const HZ = 100;          // Linux USER_HZ (clock ticks per second in /proc/*/stat) — 100 on every mainstream distro
const PAGE = 4096;
const KEEP_DAYS = 7;

/** The "modules" on the System Load page. app / wa / surv are utsav's own process tree (this server and what
 *  it launched), so other sites on the same machine never count; db / web are shared services utsav depends on. */
export const GROUPS = [
  { key: "app",  name: "Web app",        own: true },
  { key: "wa",   name: "WhatsApp bot",   own: true,  test: (c: string) => /wwebjs|chrom(e|ium)/i.test(c) },
  { key: "surv", name: "People counter", own: true,  test: (c: string) => /edge_counter\.py/.test(c) },
  { key: "db",   name: "Database (shared)",   own: false, test: (c: string) => /mysqld|mariadbd/.test(c) },
  { key: "web",  name: "Web server (shared)", own: false, test: (c: string) => /nginx|apache2|caddy/.test(c) },
] as const;

// utsav's pids: this process and every descendant (WhatsApp Chrome, its helpers, the people counter)
function ownTree(table: Array<{ pid: number; ppid: number }>) {
  const mine = new Set([process.pid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of table) if (!mine.has(p.pid) && mine.has(p.ppid)) { mine.add(p.pid); grew = true; }
  }
  return mine;
}

function groupOf(p: { pid: number; cmd: string }, mine: Set<number>): string | null {
  if (mine.has(p.pid)) return GROUPS.find(x => x.own && "test" in x && x.test(p.cmd))?.key ?? "app";
  return GROUPS.find(x => !x.own && x.test(p.cmd))?.key ?? null; // null = another app, not shown
}

type Ticks = { at: number; cpuIdle: number; cpuTotal: number; net: { rx: number; tx: number }; procs: Map<number, number> };
type Proc = { pid: number; name: string; cmd: string; cpu: number; rss: number; group: string | null };

const g = globalThis as unknown as { sysPrev?: Ticks; sysLast?: Snapshot; sysSampler?: boolean };

function cpuTimes() {
  return os.cpus().reduce((a, c) => { const t = c.times; a.idle += t.idle; a.total += t.user + t.nice + t.sys + t.idle + t.irq; return a; }, { idle: 0, total: 0 });
}

async function netBytes() {
  const txt = await readFile("/proc/net/dev", "utf8").catch(() => "");
  return txt.split("\n").slice(2).reduce((a, l) => {
    const [iface, rest] = l.split(":");
    if (!rest || iface.trim() === "lo") return a;
    const f = rest.trim().split(/\s+/).map(Number);
    return { rx: a.rx + f[0], tx: a.tx + f[8] };
  }, { rx: 0, tx: 0 });
}

// Every process: cumulative CPU ticks, RSS, command line
async function procTable() {
  if (process.platform !== "linux") return [];
  const pids = (await readdir("/proc").catch(() => [] as string[])).filter(d => /^\d+$/.test(d));
  const rows = await Promise.all(pids.map(async pid => {
    const [stat, cmdline] = await Promise.all([
      readFile(`/proc/${pid}/stat`, "utf8").catch(() => ""),
      readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => ""),
    ]);
    if (!stat) return null;
    const name = stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")"));
    const f = stat.slice(stat.lastIndexOf(")") + 2).split(" "); // f[0] = field 3 (state)
    return { pid: Number(pid), ppid: Number(f[1]), name, cmd: cmdline.replace(/\0/g, " ").trim() || `[${name}]`, ticks: Number(f[11]) + Number(f[12]), rss: Number(f[21]) * PAGE };
  }));
  return rows.filter(r => r !== null);
}

async function memory() {
  const info = await readFile("/proc/meminfo", "utf8").catch(() => "");
  const kb = (k: string) => Number(info.match(new RegExp(`^${k}:\\s+(\\d+)`, "m"))?.[1] ?? NaN) * 1024;
  const total = os.totalmem();
  const avail = Number.isNaN(kb("MemAvailable")) ? os.freemem() : kb("MemAvailable"); // counts reclaimable cache
  const swapTotal = kb("SwapTotal") || 0, swapFree = kb("SwapFree") || 0;
  return { total, used: total - avail, swapTotal, swapUsed: swapTotal ? swapTotal - swapFree : 0 };
}

export type Snapshot = Awaited<ReturnType<typeof takeSnapshot>>;

async function readTicks(): Promise<Ticks & { table: Awaited<ReturnType<typeof procTable>> }> {
  const [table, net] = await Promise.all([procTable(), netBytes()]);
  const c = cpuTimes();
  return { at: Date.now(), cpuIdle: c.idle, cpuTotal: c.total, net, procs: new Map(table.map(p => [p.pid, p.ticks])), table };
}

/** Rates (CPU %, net B/s) are measured since the previous call; the first call samples over 1 s. */
async function takeSnapshot() {
  let prev = g.sysPrev;
  if (!prev || Date.now() - prev.at > 10 * 60_000) { prev = await readTicks(); await new Promise(r => setTimeout(r, 1000)); }
  const cur = await readTicks();
  g.sysPrev = cur;
  const secs = (cur.at - prev.at) / 1000;

  const cores = os.cpus().length;
  const dTotal = cur.cpuTotal - prev.cpuTotal;
  const cpu = dTotal > 0 ? Math.max(0, Math.min(100, (1 - (cur.cpuIdle - prev.cpuIdle) / dTotal) * 100)) : 0;

  // per-process CPU, % of ONE core (like top): 200 = two cores flat out
  const mine = ownTree(cur.table);
  const procs: Proc[] = cur.table.map(p => {
    const before = prev.procs.get(p.pid);
    const pct = before === undefined ? 0 : ((p.ticks - before) / HZ) / secs * 100;
    return { pid: p.pid, name: p.name, cmd: p.cmd.slice(0, 160), cpu: Math.max(0, pct), rss: p.rss, group: groupOf(p, mine) };
  }).filter(p => p.group !== null);
  const groups = GROUPS.map(x => {
    const mine = procs.filter(p => p.group === x.key);
    return { key: x.key, name: x.name, procs: mine.length, cpu: mine.reduce((a, p) => a + p.cpu, 0), rss: mine.reduce((a, p) => a + p.rss, 0) };
  });

  const t0 = Date.now();
  const dbMs = await db.$queryRaw`SELECT 1`.then(() => Date.now() - t0, () => null);
  const [mem, disk] = await Promise.all([
    memory(),
    statfs("/").then(s => ({ total: s.blocks * s.bsize, used: (s.blocks - s.bavail) * s.bsize })).catch(() => null),
  ]);
  const pm = process.memoryUsage();

  return {
    at: new Date(cur.at).toISOString(),
    host: os.hostname(), cores, uptime: os.uptime(), linux: process.platform === "linux",
    cpu, load: os.loadavg(), mem, disk, dbMs,
    net: { rx: Math.max(0, (cur.net.rx - prev.net.rx) / secs), tx: Math.max(0, (cur.net.tx - prev.net.tx) / secs) },
    app: { rss: pm.rss, heapUsed: pm.heapUsed, heapLimit: v8.getHeapStatistics().heap_size_limit, uptime: process.uptime() },
    groups,
    procs: procs.sort((a, b) => b.cpu - a.cpu || b.rss - a.rss).slice(0, 12),
  };
}

/** Page polls every 10 s; several open tabs share one reading per 5 s instead of each forcing a scan. */
export async function snapshot() {
  const last = g.sysLast;
  if (last && Date.now() - new Date(last.at).getTime() < 5000) return last;
  return (g.sysLast = await takeSnapshot());
}

const pct = (a: number, b: number) => b ? (a / b) * 100 : 0;

/** One row a minute into SysSample; trims to 7 days once an hour. */
export function startSampler() {
  if (g.sysSampler || process.env.SYS_SAMPLER === "off") return;
  g.sysSampler = true;
  let n = 0;
  const tick = async () => {
    try {
      const s = await snapshot();
      const grp = (k: string) => s.groups.find(x => x.key === k)?.cpu ?? 0;
      await db.sysSample.create({ data: {
        at: new Date(s.at), cpu: s.cpu, load1: s.load[0], mem: pct(s.mem.used, s.mem.total), swap: pct(s.mem.swapUsed, s.mem.swapTotal),
        disk: s.disk ? pct(s.disk.used, s.disk.total) : 0, heap: pct(s.app.heapUsed, s.app.heapLimit),
        netRx: s.net.rx, netTx: s.net.tx, dbMs: s.dbMs,
        appCpu: grp("app"), waCpu: grp("wa"), survCpu: grp("surv"), dbCpu: grp("db"),
      } });
      if (n++ % 60 === 0) await db.sysSample.deleteMany({ where: { at: { lt: new Date(Date.now() - KEEP_DAYS * 86400_000) } } });
    } catch (e) { console.error("[sys] sample failed:", (e as Error).message); }
  };
  setTimeout(tick, 15_000); // let the server finish starting first
  setInterval(tick, 60_000).unref();
}

export const RANGES = { "1h": 3600, "6h": 6 * 3600, "24h": 86400, "7d": 7 * 86400 } as const;

/** History for a range, averaged into at most ~360 buckets so the chart stays light. */
export async function history(range: keyof typeof RANGES) {
  const secs = RANGES[range];
  const rows = await db.sysSample.findMany({ where: { at: { gte: new Date(Date.now() - secs * 1000) } }, orderBy: { at: "asc" } });
  const bucket = Math.max(60, Math.ceil(secs / 360 / 60) * 60) * 1000;
  const out: Array<Record<string, number | null>> = [];
  let cur: typeof rows = [];
  const flush = () => {
    if (!cur.length) return;
    const avg = (k: keyof (typeof rows)[number]) => cur.reduce((a, r) => a + Number(r[k] ?? 0), 0) / cur.length;
    const maxOf = (k: keyof (typeof rows)[number]) => Math.max(...cur.map(r => Number(r[k] ?? 0)));
    out.push({
      t: Math.floor(cur[0].at.getTime() / bucket) * bucket,
      cpu: avg("cpu"), cpuMax: maxOf("cpu"), load1: avg("load1"), mem: avg("mem"), swap: avg("swap"), disk: avg("disk"), heap: avg("heap"),
      netRx: avg("netRx"), netTx: avg("netTx"), dbMs: cur.some(r => r.dbMs === null) ? null : avg("dbMs"),
      appCpu: avg("appCpu"), waCpu: avg("waCpu"), survCpu: avg("survCpu"), dbCpu: avg("dbCpu"),
    });
    cur = [];
  };
  for (const r of rows) {
    if (cur.length && Math.floor(r.at.getTime() / bucket) !== Math.floor(cur[0].at.getTime() / bucket)) flush();
    cur.push(r);
  }
  flush();
  return { bucketSec: bucket / 1000, points: out };
}
