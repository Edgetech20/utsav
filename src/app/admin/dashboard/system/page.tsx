"use client";

import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import { C, Card, PageHeader, Spinner } from "../ui";

type Proc = { pid: number; cpu: number; mem: number; rss: number; name: string; cmd: string };
type Sys = {
  at: string; host: string; cores: number; uptime: number; cpu: number; load: number[]; dbMs: number | null;
  mem: { total: number; used: number; swapTotal: number; swapUsed: number };
  disk: { total: number; used: number } | null;
  app: { rss: number; heapUsed: number; heapLimit: number; uptime: number };
  procs: Proc[];
};

const POLL = 10_000, KEEP = 60; // 10 min of history in the page (not stored)
const gb = (b: number) => b >= 1 << 30 ? `${(b / 2 ** 30).toFixed(1)} GB` : `${Math.round(b / 2 ** 20)} MB`;
const dur = (s: number) => { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`; };
const tone = (pct: number) => pct >= 90 ? C.red : pct >= 70 ? C.orange : C.green;
const pctOf = (a: number, b: number) => b ? Math.round(a / b * 100) : 0;

function Meter({ label, pct, detail, history }: { label: string; pct: number; detail: string; history?: number[] }) {
  return (
    <Card style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</span>
        <span style={{ fontSize: 24, fontWeight: 800, color: tone(pct), fontVariantNumeric: "tabular-nums" }}>{pct}%</span>
      </div>
      <div role="meter" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} style={{ height: 8, borderRadius: 99, background: C.borderLight }}>
        <div style={{ width: `${Math.min(100, pct)}%`, height: "100%", borderRadius: 99, background: tone(pct), transition: "width .4s" }} />
      </div>
      <span style={{ fontSize: 12, color: C.textMuted, fontVariantNumeric: "tabular-nums" }}>{detail}</span>
      {history && history.length > 1 && (
        <svg viewBox={`0 0 ${KEEP - 1} 100`} preserveAspectRatio="none" style={{ width: "100%", height: 36 }} aria-hidden>
          <polyline fill="none" stroke={tone(pct)} strokeWidth={2} vectorEffect="non-scaling-stroke"
            points={history.map((v, i) => `${i + KEEP - history.length},${100 - Math.min(100, v)}`).join(" ")} />
        </svg>
      )}
    </Card>
  );
}

export default function SystemPage() {
  const [s, setS] = useState<Sys | null>(null);
  const [err, setErr] = useState("");
  const [hist, setHist] = useState<{ cpu: number[]; mem: number[] }>({ cpu: [], mem: [] });

  useEffect(() => {
    let live = true;
    async function tick() {
      const r = await fetch("/api/admin/system", { cache: "no-store" }).catch(() => null);
      if (!live) return;
      if (!r?.ok) { setErr(r?.status === 403 ? "Only the super admin can see system load." : "Couldn't reach the server."); return; }
      const d: Sys = await r.json();
      setErr(""); setS(d);
      setHist(h => ({ cpu: [...h.cpu, d.cpu].slice(-KEEP), mem: [...h.mem, pctOf(d.mem.used, d.mem.total)].slice(-KEEP) }));
    }
    tick();
    const id = setInterval(tick, POLL);
    return () => { live = false; clearInterval(id); };
  }, []);

  const loadPct = s ? Math.round(s.load[0] / s.cores * 100) : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <PageHeader title="System Load" sub={s ? `${s.host} · up ${dur(s.uptime)} · refreshes every 10 s · updated ${new Date(s.at).toLocaleTimeString("en-IN")}` : "Server health, refreshes every 10 s"} />
      {err && <p role="alert" style={{ margin: 0, padding: "10px 12px", borderRadius: 8, background: C.redBg, color: C.red, fontSize: 13 }}>{err}</p>}
      {!s ? (!err && <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div>) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 14 }}>
            <Meter label="CPU" pct={s.cpu} detail={`${s.cores} cores`} history={hist.cpu} />
            <Meter label="Load (1 min)" pct={loadPct} detail={`${s.load.map(l => l.toFixed(2)).join(" · ")} (1 · 5 · 15 min)`} />
            <Meter label="Memory" pct={pctOf(s.mem.used, s.mem.total)} detail={`${gb(s.mem.used)} of ${gb(s.mem.total)}`} history={hist.mem} />
            {s.mem.swapTotal > 0 && <Meter label="Swap" pct={pctOf(s.mem.swapUsed, s.mem.swapTotal)} detail={`${gb(s.mem.swapUsed)} of ${gb(s.mem.swapTotal)} · any use slows everything`} />}
            {s.disk && <Meter label="Disk" pct={pctOf(s.disk.used, s.disk.total)} detail={`${gb(s.disk.used)} of ${gb(s.disk.total)}`} />}
            <Meter label="App heap" pct={pctOf(s.app.heapUsed, s.app.heapLimit)} detail={`${gb(s.app.heapUsed)} of ${gb(s.app.heapLimit)} · process ${gb(s.app.rss)} · up ${dur(s.app.uptime)}`} />
            <Card style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.06em" }}>Database</span>
              <span style={{ fontSize: 24, fontWeight: 800, fontVariantNumeric: "tabular-nums", color: s.dbMs === null ? C.red : tone(s.dbMs >= 500 ? 95 : s.dbMs >= 100 ? 75 : 0) }}>
                {s.dbMs === null ? "Down" : `${s.dbMs} ms`}
              </span>
              <span style={{ fontSize: 12, color: C.textMuted }}>Round trip for a trivial query</span>
            </Card>
          </div>

          <Card padding={0}>
            <p style={{ margin: 0, padding: "14px 18px", fontSize: 14, fontWeight: 700, color: C.text, borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: 8 }}>
              <Activity size={15} color={C.gold} /> Top processes by CPU
            </p>
            {s.procs.length === 0 ? <p style={{ margin: 0, padding: 18, fontSize: 13, color: C.textMuted }}>Process list is available on the Linux server only.</p> : (
              <div style={{ overflowX: "auto" }}>
                <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead><tr>{["Process", "CPU", "Memory", "PID"].map((h, i) => <th key={h} style={{ textAlign: i ? "right" : "left", padding: "8px 18px", fontSize: 11, color: C.textMuted, fontWeight: 600, textTransform: "uppercase" }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {s.procs.map(p => (
                      <tr key={p.pid} style={{ borderTop: `1px solid ${C.borderLight}` }}>
                        <td style={{ padding: "8px 18px", maxWidth: 420 }}>
                          <span style={{ fontWeight: 600, color: C.text }}>{p.name}</span>
                          <span title={p.cmd} style={{ display: "block", fontSize: 11, color: C.textMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.cmd}</span>
                        </td>
                        <td style={{ padding: "8px 18px", textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700, color: tone(p.cpu / s.cores) }}>{p.cpu.toFixed(1)}%</td>
                        <td style={{ padding: "8px 18px", textAlign: "right", fontVariantNumeric: "tabular-nums", color: C.textSub }}>{gb(p.rss)}</td>
                        <td style={{ padding: "8px 18px", textAlign: "right", fontVariantNumeric: "tabular-nums", color: C.textMuted }}>{p.pid}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p style={{ margin: 0, padding: "10px 18px", fontSize: 11.5, color: C.textMuted, borderTop: `1px solid ${C.border}` }}>
              CPU per process is out of 100% per core. "chrome" is the WhatsApp bot, "mysqld" the database, "node" this app.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}
