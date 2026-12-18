"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, Power, Gauge, Cpu } from "lucide-react";
import { C, Card, PageHeader, Spinner, Button } from "../ui";
import { useToast } from "../toast";

type Group = { key: string; name: string; procs: number; cpu: number; rss: number };
type Proc = { pid: number; name: string; cmd: string; cpu: number; rss: number; group: string | null };
type Service = { key: string; name: string; note: string; available: boolean; running: boolean; group: Group | null };
type Speed = { at: string; pingMs: number; downMbps: number; upMbps: number } | { at: string; error: string };
type Point = Record<string, number | null> & { t: number };
type Sys = {
  at: string; host: string; cores: number; uptime: number; linux: boolean; cpu: number; load: number[]; dbMs: number | null;
  mem: { total: number; used: number; swapTotal: number; swapUsed: number };
  disk: { total: number; used: number } | null;
  net: { rx: number; tx: number };
  app: { rss: number; heapUsed: number; heapLimit: number; uptime: number };
  groups: Group[]; procs: Proc[]; services: Service[];
  history: { bucketSec: number; points: Point[] } | null;
  speed: Speed | null; speedRunning: boolean;
};
type Range = "1h" | "6h" | "24h" | "7d";

// Categorical slots in fixed order (validated default palette), text stays in text tokens
const S = ["#257de0", "#f47230", "#00b894", "#f2a600"];
const WARN = 70, CRIT = 90;

const bytes = (b: number) => b >= 2 ** 30 ? `${(b / 2 ** 30).toFixed(1)} GB` : b >= 2 ** 20 ? `${Math.round(b / 2 ** 20)} MB` : `${Math.round(b / 1024)} KB`;
const rate = (bps: number) => { const bits = bps * 8; return bits >= 1e6 ? `${(bits / 1e6).toFixed(1)} Mbps` : `${Math.round(bits / 1e3)} kbps`; };
const dur = (s: number) => { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`; };
const pctOf = (a: number, b: number) => b ? Math.round(a / b * 100) : 0;
const tone = (p: number) => p >= CRIT ? C.red : p >= WARN ? C.orange : C.green;
const state = (p: number) => p >= CRIT ? "Critical" : p >= WARN ? "High" : "Normal";
const label: React.CSSProperties = { fontSize: 11.5, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.06em" };

// ── Live tile ────────────────────────────────────────────────────────────────
function Tile({ name, value, pct, detail }: { name: string; value: string; pct?: number; detail: string }) {
  return (
    <Card style={{ display: "flex", flexDirection: "column", gap: 8 }} padding={16}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <span style={label}>{name}</span>
        {pct !== undefined && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, fontWeight: 600, color: C.textSub }}>
            <span aria-hidden style={{ width: 7, height: 7, borderRadius: 99, background: tone(pct) }} />{state(pct)}
          </span>
        )}
      </div>
      <span style={{ fontSize: 26, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums", lineHeight: 1 }}>{value}</span>
      {pct !== undefined && (
        <div style={{ height: 6, borderRadius: 99, background: C.borderLight }}>
          <div style={{ width: `${Math.min(100, pct)}%`, height: "100%", borderRadius: 99, background: tone(pct), transition: "width .4s" }} />
        </div>
      )}
      <span style={{ fontSize: 12, color: C.textMuted, fontVariantNumeric: "tabular-nums" }}>{detail}</span>
    </Card>
  );
}

// ── Time-series chart: crosshair + one tooltip listing every series ──────────
type Series = { key: string; name: string; color: string };
function TimeChart({ title, points, series, fmt, max, thresholds, range, bucketSec }: {
  title: string; points: Point[]; series: Series[]; fmt: (v: number) => string;
  max?: number; thresholds?: boolean; range: Range; bucketSec: number;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 640, H = 200, P = { t: 12, r: 12, b: 26, l: 52 };
  const iw = W - P.l - P.r, ih = H - P.t - P.b;
  const end = Date.now(), start = end - { "1h": 3600, "6h": 21600, "24h": 86400, "7d": 604800 }[range] * 1000;
  const top = max ?? Math.max(1e-9, ...points.flatMap(p => series.map(s => Number(p[s.key] ?? 0)))) * 1.15;
  const x = (t: number) => P.l + (t - start) / (end - start) * iw;
  const y = (v: number) => P.t + ih - Math.min(1, v / top) * ih;
  const gap = bucketSec * 1000 * 2.5; // break the line where samples are missing (server was down)

  const path = (k: string) => points.reduce((d, p, i) => {
    const v = p[k]; if (v === null || v === undefined) return d;
    const jump = i === 0 || p.t - points[i - 1].t > gap || points[i - 1][k] === null;
    return d + `${jump ? "M" : "L"}${x(p.t).toFixed(1)},${y(v).toFixed(1)}`;
  }, "");

  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => top * f);
  const tfmt = (t: number) => new Date(t).toLocaleString("en-IN", range === "7d" ? { day: "numeric", month: "short" } : { hour: "2-digit", minute: "2-digit" });
  const hp = hover === null ? null : points[hover];

  function move(e: React.PointerEvent) {
    const r = ref.current?.getBoundingClientRect(); if (!r || !points.length) return;
    const t = start + ((e.clientX - r.left) / r.width * W - P.l) / iw * (end - start);
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(p.t - t) < Math.abs(points[best].t - t)) best = i; });
    setHover(best);
  }

  return (
    <Card padding={16} style={{ display: "flex", flexDirection: "column", gap: 8, position: "relative" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
        <span style={{ fontSize: 13.5, fontWeight: 700, color: C.text }}>{title}</span>
        {series.length > 1 && (
          <span style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            {series.map(s => <span key={s.key} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5, color: C.textSub }}>
              <span aria-hidden style={{ width: 10, height: 2, borderRadius: 2, background: s.color }} />{s.name}</span>)}
          </span>
        )}
      </div>
      {points.length === 0 ? (
        <p style={{ margin: 0, padding: "40px 0", textAlign: "center", fontSize: 12.5, color: C.textMuted }}>No history yet. A reading is saved every minute.</p>
      ) : (
        <svg ref={ref} viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block", touchAction: "none" }}
          onPointerMove={move} onPointerLeave={() => setHover(null)} role="img" aria-label={`${title}, ${range}`}>
          {ticks.map((v, i) => (
            <g key={i}>
              <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke={C.borderLight} strokeWidth={1} />
              <text x={P.l - 6} y={y(v) + 3.5} textAnchor="end" fontSize={10} fill={C.textMuted}>{fmt(v)}</text>
            </g>
          ))}
          {thresholds && [WARN, CRIT].map(v => (
            <g key={v}>
              <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke={v === CRIT ? C.red : C.orange} strokeWidth={1} strokeDasharray="4 4" opacity={0.7} />
              <text x={W - P.r} y={y(v) - 3} textAnchor="end" fontSize={9.5} fill={C.textMuted}>{v === CRIT ? "critical" : "high"}</text>
            </g>
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map(f => { const t = start + (end - start) * f; return (
            <text key={f} x={x(t)} y={H - 8} textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"} fontSize={10} fill={C.textMuted}>{f === 1 ? "now" : tfmt(t)}</text>
          ); })}
          {series.map(s => <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
          {hp && (
            <g>
              <line x1={x(hp.t)} x2={x(hp.t)} y1={P.t} y2={P.t + ih} stroke={C.textMuted} strokeWidth={1} />
              {series.map(s => hp[s.key] !== null && <circle key={s.key} cx={x(hp.t)} cy={y(Number(hp[s.key]))} r={4} fill={s.color} stroke={C.surface} strokeWidth={2} />)}
            </g>
          )}
        </svg>
      )}
      {hp && (
        <div role="status" style={{ position: "absolute", top: 40, [x(hp.t) > W / 2 ? "left" : "right"]: 20, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 10px", boxShadow: "0 4px 16px rgba(15,23,42,0.12)", fontSize: 12, pointerEvents: "none", minWidth: 140 }}>
          <p style={{ margin: "0 0 4px", color: C.textMuted, fontSize: 11 }}>{new Date(hp.t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
          {series.map(s => (
            <p key={s.key} style={{ margin: "2px 0 0", display: "flex", alignItems: "center", gap: 6, color: C.text }}>
              <span aria-hidden style={{ width: 8, height: 8, borderRadius: 99, background: s.color }} />
              <span style={{ color: C.textSub }}>{s.name}</span>
              <strong style={{ marginLeft: "auto", fontVariantNumeric: "tabular-nums" }}>{hp[s.key] === null ? "—" : fmt(Number(hp[s.key]))}</strong>
            </p>
          ))}
        </div>
      )}
    </Card>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function SystemPage() {
  const { toast } = useToast();
  const [s, setS] = useState<Sys | null>(null);
  const [hist, setHist] = useState<Sys["history"]>(null);
  const [range, setRange] = useState<Range>("1h");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, setAsk] = useState<Service | null>(null);

  const load = useCallback(async (withHist: boolean) => {
    const r = await fetch(`/api/admin/system?range=${range}&hist=${withHist ? 1 : 0}`, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) { setErr(r?.status === 403 ? "Only the super admin can see system load." : "Couldn't reach the server."); return; }
    const d: Sys = await r.json();
    setErr(""); setS(d);
    if (d.history) setHist(d.history);
  }, [range]);

  useEffect(() => {
    load(true);
    let n = 0;
    const id = setInterval(() => load(++n % 6 === 0), 10_000); // live every 10 s, history every minute
    return () => clearInterval(id);
  }, [load]);

  async function post(body: object) {
    const r = await fetch("/api/admin/system", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const d = await r?.json().catch(() => ({}));
    if (!r?.ok) toast(d?.error ?? "Failed", "error");
    return r?.ok ? d : null;
  }
  async function toggle(svc: Service) {
    setAsk(null); setBusy(svc.key);
    const d = await post({ service: svc.key, action: svc.running ? "stop" : "start" });
    setBusy(null);
    if (d) toast(`${svc.name} ${svc.running ? "stopped" : "starting"}`, "success");
    load(false);
  }
  async function speedtest() {
    setBusy("speed");
    await post({ speedtest: true });
    setBusy(null);
    load(false);
  }

  const pts = hist?.points ?? [];
  const pctFmt = (v: number) => `${Math.round(v)}%`;
  const speed = s?.speed;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <PageHeader title="System Load" sub={s ? `${s.host} · ${s.cores} cores · up ${dur(s.uptime)} · updated ${new Date(s.at).toLocaleTimeString("en-IN")}` : "Server health, live every 10 s"} />
      {err && <p role="alert" style={{ margin: 0, padding: "10px 12px", borderRadius: 8, background: C.redBg, color: C.red, fontSize: 13 }}>{err}</p>}
      {!s ? (!err && <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div>) : (
        <>
          {/* Live: whole server, since every site on it shares this CPU and memory */}
          <p style={{ ...label, margin: "0 0 -4px" }}>Whole server</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(190px,1fr))", gap: 12 }}>
            <Tile name="CPU" value={`${Math.round(s.cpu)}%`} pct={s.cpu} detail={`${s.cores} cores`} />
            <Tile name="Load" value={s.load[0].toFixed(2)} pct={pctOf(s.load[0], s.cores)} detail={`5 min ${s.load[1].toFixed(2)} · 15 min ${s.load[2].toFixed(2)}`} />
            <Tile name="Memory" value={`${pctOf(s.mem.used, s.mem.total)}%`} pct={pctOf(s.mem.used, s.mem.total)} detail={`${bytes(s.mem.used)} of ${bytes(s.mem.total)}`} />
            {s.mem.swapTotal > 0 && <Tile name="Swap" value={`${pctOf(s.mem.swapUsed, s.mem.swapTotal)}%`} pct={pctOf(s.mem.swapUsed, s.mem.swapTotal)} detail={`${bytes(s.mem.swapUsed)} used · any use slows everything`} />}
            {s.disk && <Tile name="Disk" value={`${pctOf(s.disk.used, s.disk.total)}%`} pct={pctOf(s.disk.used, s.disk.total)} detail={`${bytes(s.disk.used)} of ${bytes(s.disk.total)}`} />}
            <Tile name="Network" value={rate(s.net.rx)} detail={`in · out ${rate(s.net.tx)}`} />
            <Tile name="Database" value={s.dbMs === null ? "Down" : `${s.dbMs} ms`} pct={s.dbMs === null ? 100 : s.dbMs >= 500 ? 95 : s.dbMs >= 100 ? 75 : 10} detail="Round trip, trivial query" />
            <Tile name="App heap" value={`${pctOf(s.app.heapUsed, s.app.heapLimit)}%`} pct={pctOf(s.app.heapUsed, s.app.heapLimit)} detail={`${bytes(s.app.heapUsed)} of ${bytes(s.app.heapLimit)} · up ${dur(s.app.uptime)}`} />
          </div>

          {/* Services + internet speed */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 12 }}>
            <Card padding={0}>
              <p style={{ margin: 0, padding: "14px 16px", fontSize: 14, fontWeight: 700, color: C.text, borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: 8 }}>
                <Power size={15} color={C.gold} /> Services
              </p>
              {s.services.map((v, i) => (
                <div key={v.key} style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px 16px", borderTop: i ? `1px solid ${C.borderLight}` : "none" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 13.5, color: C.text }}>
                      {v.name}
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, fontWeight: 600, color: C.textSub }}>
                        <span aria-hidden style={{ width: 7, height: 7, borderRadius: 99, background: v.running ? C.green : C.textMuted }} />{!v.available ? "Not available here" : v.running ? "Running" : "Stopped"}
                      </span>
                    </p>
                    <p style={{ margin: "2px 0 0", fontSize: 12, color: C.textMuted, lineHeight: 1.45 }}>
                      {v.group && v.group.procs > 0 && <><strong style={{ color: C.textSub, fontVariantNumeric: "tabular-nums" }}>CPU {Math.round(v.group.cpu)}% · {bytes(v.group.rss)}</strong> · </>}{v.note}
                    </p>
                  </div>
                  <Button size="sm" variant={v.running ? "secondary" : "primary"} disabled={!v.available} loading={busy === v.key}
                    onClick={() => v.running ? setAsk(v) : toggle(v)}>{v.running ? "Stop" : "Start"}</Button>
                </div>
              ))}
              <p style={{ margin: 0, padding: "10px 16px", fontSize: 11.5, color: C.textMuted, borderTop: `1px solid ${C.border}` }}>A stopped service stays stopped after restarts and deploys until you start it here.</p>
            </Card>

            <Card padding={16} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: C.text, display: "flex", alignItems: "center", gap: 8 }}><Gauge size={15} color={C.gold} /> Internet speed</span>
                <Button size="sm" variant="secondary" loading={busy === "speed" || s.speedRunning} onClick={speedtest}>Run speed test</Button>
              </div>
              {speed && "error" in speed ? (
                <p role="alert" style={{ margin: 0, fontSize: 13, color: C.red }}>{speed.error}</p>
              ) : speed ? (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8 }}>
                  {([["Download", `${speed.downMbps.toFixed(1)}`, "Mbps"], ["Upload", `${speed.upMbps.toFixed(1)}`, "Mbps"], ["Latency", `${Math.round(speed.pingMs)}`, "ms"]] as const).map(([l, v, u]) => (
                    <div key={l}><p style={{ ...label, margin: 0 }}>{l}</p><p style={{ margin: "4px 0 0", fontSize: 22, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums" }}>{v} <span style={{ fontSize: 12, fontWeight: 600, color: C.textMuted }}>{u}</span></p></div>
                  ))}
                </div>
              ) : <p style={{ margin: 0, fontSize: 13, color: C.textMuted }}>Not tested yet.</p>}
              <p style={{ margin: 0, fontSize: 11.5, color: C.textMuted, lineHeight: 1.5 }}>
                Measured from the server to Cloudflare: downloads 25 MB, uploads 10 MB. Runs only when you click.
                {speed && ` Last run ${new Date(speed.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.`}
                {" "}Live traffic now: in {rate(s.net.rx)}, out {rate(s.net.tx)}.
              </p>
            </Card>
          </div>

          {/* History */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
            <span style={{ fontSize: 15, fontWeight: 700, color: C.text }}>History</span>
            <div role="group" aria-label="Time range" style={{ display: "inline-flex", padding: 3, gap: 3, borderRadius: 9, background: C.borderLight }}>
              {(["1h", "6h", "24h", "7d"] as const).map(r => (
                <button key={r} onClick={() => setRange(r)} aria-pressed={range === r}
                  style={{ padding: "5px 12px", borderRadius: 7, border: "none", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                    background: range === r ? C.surface : "transparent", color: range === r ? C.text : C.textMuted, boxShadow: range === r ? "0 1px 2px rgba(15,23,42,0.1)" : "none" }}>{r}</button>
              ))}
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(340px,1fr))", gap: 12 }}>
            <TimeChart title="CPU" points={pts} series={[{ key: "cpu", name: "Average", color: S[0] }, { key: "cpuMax", name: "Peak", color: S[1] }]} fmt={pctFmt} max={100} thresholds range={range} bucketSec={hist?.bucketSec ?? 60} />
            <TimeChart title="Memory" points={pts} series={[{ key: "mem", name: "Memory", color: S[0] }, ...(s.mem.swapTotal ? [{ key: "swap", name: "Swap", color: S[1] }] : [])]} fmt={pctFmt} max={100} thresholds range={range} bucketSec={hist?.bucketSec ?? 60} />
            <TimeChart title="CPU by module (% of one core)" points={pts} series={[
              { key: "appCpu", name: "Web app", color: S[0] }, { key: "waCpu", name: "WhatsApp", color: S[1] },
              { key: "survCpu", name: "Counter", color: S[2] }, { key: "dbCpu", name: "Database", color: S[3] },
            ]} fmt={pctFmt} range={range} bucketSec={hist?.bucketSec ?? 60} />
            <TimeChart title="Network traffic" points={pts} series={[{ key: "netRx", name: "In", color: S[0] }, { key: "netTx", name: "Out", color: S[1] }]} fmt={rate} range={range} bucketSec={hist?.bucketSec ?? 60} />
            <TimeChart title={`Load (1 min), ${s.cores} cores = 100%`} points={pts} series={[{ key: "load1", name: "Load", color: S[0] }]} fmt={v => v.toFixed(1)} range={range} bucketSec={hist?.bucketSec ?? 60} />
            <TimeChart title="Database response" points={pts} series={[{ key: "dbMs", name: "Round trip", color: S[0] }]} fmt={v => `${Math.round(v)} ms`} range={range} bucketSec={hist?.bucketSec ?? 60} />
          </div>

          {/* Processes */}
          <Card padding={0}>
            <p style={{ margin: 0, padding: "14px 18px", fontSize: 14, fontWeight: 700, color: C.text, borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: 8 }}>
              <Activity size={15} color={C.gold} /> Utsav processes by CPU
            </p>
            {!s.linux ? <p style={{ margin: 0, padding: 18, fontSize: 13, color: C.textMuted }}>Process list is available on the Linux server only.</p> : (
              <div style={{ overflowX: "auto" }}>
                <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead><tr>{["Process", "Module", "CPU", "Memory", "PID"].map((h, i) => <th key={h} style={{ textAlign: i > 1 ? "right" : "left", padding: "8px 18px", fontSize: 11, color: C.textMuted, fontWeight: 600, textTransform: "uppercase" }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {s.procs.map(p => (
                      <tr key={p.pid} style={{ borderTop: `1px solid ${C.borderLight}` }}>
                        <td style={{ padding: "8px 18px", maxWidth: 380 }}>
                          <span style={{ fontWeight: 600, color: C.text }}>{p.name}</span>
                          <span title={p.cmd} style={{ display: "block", fontSize: 11, color: C.textMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.cmd}</span>
                        </td>
                        <td style={{ padding: "8px 18px", fontSize: 12, color: C.textSub, whiteSpace: "nowrap" }}>{s.groups.find(g => g.key === p.group)?.name}</td>
                        <td style={{ padding: "8px 18px", textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700, color: C.text }}>{p.cpu.toFixed(1)}%</td>
                        <td style={{ padding: "8px 18px", textAlign: "right", fontVariantNumeric: "tabular-nums", color: C.textSub }}>{bytes(p.rss)}</td>
                        <td style={{ padding: "8px 18px", textAlign: "right", fontVariantNumeric: "tabular-nums", color: C.textMuted }}>{p.pid}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p style={{ margin: 0, padding: "10px 18px", fontSize: 11.5, color: C.textMuted, borderTop: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: 6 }}>
              <Cpu size={12} /> Only utsav and what it launched, plus the shared database and web server. Other sites on this server are hidden. CPU is % of one core, like <code>top</code>: {s.cores} cores flat out = {s.cores * 100}%.
            </p>
          </Card>
        </>
      )}

      {ask && (
        <div onClick={() => setAsk(null)} style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(15,23,42,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div role="dialog" aria-label={`Stop ${ask.name}`} onClick={e => e.stopPropagation()} style={{ background: C.surface, borderRadius: 16, width: "100%", maxWidth: 400, padding: 20, display: "flex", flexDirection: "column", gap: 12, boxShadow: "0 24px 64px rgba(0,0,0,0.18)" }}>
            <p style={{ margin: 0, fontWeight: 700, fontSize: 15, color: C.text }}>Stop {ask.name}?</p>
            <p style={{ margin: 0, fontSize: 13, color: C.textSub, lineHeight: 1.55 }}>{ask.note} It stays off after restarts until you start it here.</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Button variant="ghost" size="sm" onClick={() => setAsk(null)}>Cancel</Button>
              <Button size="sm" onClick={() => toggle(ask)} style={{ background: C.red, borderColor: C.red }}>Stop</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
