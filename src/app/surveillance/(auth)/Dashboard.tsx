"use client";
// Control-room dashboard (ISA-101 display, ISA-18.2 alarms). Used in the module and full-screen as TV mode.

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import dynamic from "next/dynamic";
import { Maximize2, Volume2, VolumeX, Send, Undo2, RotateCcw, X, Check } from "lucide-react";
import { useToast } from "@/app/admin/dashboard/toast";
import { ZONE_TYPE_LABEL } from "@/lib/surveillance";
import { api, parseRing, LEVEL, PRIORITY, ago, fmtN, type Live, type LiveZone, type LiveAlarm } from "./shared";

const MapView = dynamic(() => import("./MapView"), { ssr: false });

// Dark control-room palette. Grey = normal; colour only for abnormal.
const D = {
  bg: "#0B1220", panel: "#111A2E", panel2: "#16213A", border: "#24314F",
  text: "#E2E8F0", sub: "#94A3B8", muted: "#64748B", amber: "#F59E0B", red: "#EF4444", ok: "#94A3B8", accent: "#C9A96E",
};
const POLL_MS = 2000;

type Perms = { monitor: boolean; mobilise: boolean };
export type Panel = "all" | "map" | "ops";

// ── sound: distinct tone per priority, P1 repeats until acked ───────────────
function beep(priority: number) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const tones = priority === 1 ? [880, 660, 880, 660] : priority === 2 ? [660, 660] : [520];
    tones.forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; o.type = "square"; g.gain.value = 0.06;
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.18); o.stop(ctx.currentTime + i * 0.18 + 0.14);
    });
    setTimeout(() => ctx.close(), 1200);
  } catch {}
}

export default function Dashboard({ perms, tv = false, panel = "all", eventTitle = "" }: { perms: Perms; tv?: boolean; panel?: Panel; eventTitle?: string }) {
  const { toast } = useToast();
  const [live, setLive] = useState<Live | null>(null);
  const [lastOk, setLastOk] = useState(0);
  const [clock, setClock] = useState(() => Date.now());
  const [sel, setSel] = useState<number | null>(null);
  const [selAlarm, setSelAlarm] = useState<number | null>(null);
  const [mobilise, setMobilise] = useState<{ zoneId: number; alarmId?: number } | null>(null);
  const [shelve, setShelve] = useState<LiveAlarm | null>(null);
  const [sound, setSound] = useState(false); // browsers need a click before audio
  const heard = useRef(new Set<number>());

  const load = useCallback(async () => {
    const r = await api<Live>("/api/surveillance/live");
    if (r.ok) { setLive(r.data); setLastOk(Date.now()); }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS), c = setInterval(() => setClock(Date.now()), 1000);
    return () => { clearInterval(t); clearInterval(c); };
  }, [load]);
  useEffect(() => { try { setSound(localStorage.getItem("surv_sound") === "1"); } catch {} }, []);

  // Audible alarms: new unacked → its tone once; P1 unacked → repeat every 6 s
  useEffect(() => {
    if (!sound || !live) return;
    const unacked = live.alarms.filter(a => !a.ackAt);
    const fresh = unacked.filter(a => !heard.current.has(a.id));
    fresh.forEach(a => heard.current.add(a.id));
    if (fresh.length) beep(Math.min(...fresh.map(a => a.priority)));
  }, [live, sound]);
  useEffect(() => {
    if (!sound) return;
    const t = setInterval(() => { if (live?.alarms.some(a => !a.ackAt && a.priority === 1)) beep(1); }, 6000);
    return () => clearInterval(t);
  }, [live, sound]);
  const toggleSound = () => { const v = !sound; setSound(v); if (v) beep(4); try { localStorage.setItem("surv_sound", v ? "1" : "0"); } catch {} };

  const ack = useCallback(async (ids: number[]) => {
    if (!perms.monitor || !ids.length) return;
    const r = await api("/api/surveillance/alarms", "PATCH", { action: "ack", ids });
    if (!r.ok) toast(r.data.error ?? "Failed", "error"); else load();
  }, [perms.monitor, toast, load]);

  // Keyboard: A ack, M mobilise, 1–9 zone, F full screen, Esc close
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.target as HTMLElement)?.closest("input, textarea, select")) return;
      if (!live) return;
      const k = e.key.toLowerCase();
      if (k === "a") { const a = live.alarms.find(x => x.id === selAlarm && !x.ackAt) ?? live.alarms.find(x => !x.ackAt); if (a) ack([a.id]); }
      else if (k === "m" && sel && perms.mobilise) setMobilise({ zoneId: sel });
      else if (k === "f") { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }
      else if (k === "escape") { setSel(null); setMobilise(null); setShelve(null); }
      else if (/^[1-9]$/.test(k)) { const z = live.zones[Number(k) - 1]; if (z) setSel(z.id); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [live, sel, selAlarm, perms.mobilise, ack]);

  const zoneById = useMemo(() => new Map((live?.zones ?? []).map(z => [z.id, z])), [live]);
  const age = lastOk ? Math.round((clock - lastOk) / 1000) : null;
  const offline = age == null || age > 10;

  if (!live) return <div style={{ background: D.bg, color: D.sub, padding: 40, borderRadius: tv ? 0 : 16, minHeight: tv ? "100vh" : 400 }}>Connecting…</div>;

  const t = live.totals;
  const byLevel = (l: string) => live.zones.filter(z => !z.stale && z.level === l).length;
  const insideTotal = t.inToday || t.outToday ? t.insideVenue : t.zonesInside;
  const recent = live.alarms.filter(a => clock - new Date(a.raisedAt).getTime() < 10 * 60_000).length;
  const selZone = sel ? zoneById.get(sel) ?? null : null;

  const statusBar = (
    <div style={{ display: "flex", flexWrap: "wrap" as const, alignItems: "center", gap: "8px 22px", padding: "10px 16px", background: D.panel, borderRadius: 12, border: `1px solid ${D.border}` }}>
      <span style={{ fontWeight: 800, letterSpacing: 1, color: D.text }}>{eventTitle || "CONTROL ROOM"}</span>
      <span style={{ fontVariantNumeric: "tabular-nums", color: D.text, fontWeight: 700 }}>{new Date(clock).toLocaleTimeString("en-IN", { hour12: false })}</span>
      <span style={{ fontWeight: 800, color: offline ? D.red : D.ok }} role="status">
        {offline ? "■ OFFLINE — data not updating" : `● LIVE (${age}s)`}
      </span>
      <Stat label="Inside" value={fmtN(insideTotal)} big />
      <Stat label="In / hr" value={fmtN(t.inHour)} />
      <Stat label="Out / hr" value={fmtN(t.outHour)} />
      <span style={{ color: D.sub, fontSize: 13 }}>
        Zones <b style={{ color: D.ok }}>● {byLevel("green")}</b>{" "}
        <b style={{ color: byLevel("amber") ? D.amber : D.muted }}>▲ {byLevel("amber")}</b>{" "}
        <b style={{ color: byLevel("red") ? D.red : D.muted }}>■ {byLevel("red")}</b>
      </span>
      <span style={{ color: D.sub, fontSize: 13 }}>
        Volunteers <b style={{ color: D.text }}>{t.onDuty}</b> on duty · <b style={{ color: D.text }}>{t.deployed}</b> deployed
        {t.noReply > 0 && <> · <b style={{ color: D.red }}>{t.noReply} no reply</b></>}
      </span>
      <span style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
        <IconBtn label={sound ? "Mute alarms" : "Turn on alarm sound"} onClick={toggleSound}>{sound ? <Volume2 size={16} /> : <VolumeX size={16} />}</IconBtn>
        <IconBtn label="Full screen (F)" onClick={() => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {})}><Maximize2 size={16} /></IconBtn>
      </span>
    </div>
  );

  const map = (
    <div style={{ position: "relative", background: D.panel, borderRadius: 12, border: `1px solid ${D.border}`, padding: 6, minHeight: 0 }}>
      <MapView dark height={tv ? "calc(100vh - 330px)" : 460} view={live.mapView} geofence={live.geofence}
        zones={live.zones.map(z => ({
          id: z.id, name: z.name, ring: parseRing(z.polygon), selected: z.id === sel, dashed: z.stale,
          color: z.stale ? D.muted : LEVEL[z.level].fill, fillOpacity: z.level === "green" || z.stale ? 0.12 : 0.35,
          label: `${LEVEL[z.level].shape} ${z.name} ${z.stale ? "STALE" : z.pct != null ? `${z.pct}%` : ""}`,
        }))}
        pins={live.cameras.filter(c => c.lat != null && c.lng != null).map(c => ({ id: c.id, lat: c.lat!, lng: c.lng!, color: c.online ? "#38BDF8" : D.red, label: `${c.name} — ${c.online ? "online" : "offline"}` }))}
        onZoneClick={id => setSel(id)} />
    </div>
  );

  const alarms = (
    <section aria-label="Alarms" style={{ background: D.panel, borderRadius: 12, border: `1px solid ${D.border}`, display: "flex", flexDirection: "column", minHeight: 0 }}>
      <header style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderBottom: `1px solid ${D.border}` }}>
        <b style={{ color: D.text, letterSpacing: 1, fontSize: 13 }}>ALARMS</b>
        <span style={{ color: D.sub, fontSize: 12 }}>{live.alarms.length} active</span>
        {perms.monitor && live.alarms.some(a => !a.ackAt) && (
          <button onClick={() => ack(live.alarms.filter(a => !a.ackAt).map(a => a.id))} style={{ ...btnDark, marginLeft: "auto" }}>ACK ALL</button>
        )}
      </header>
      {recent > 10 && <p style={{ margin: 0, padding: "6px 14px", fontSize: 12, color: D.amber, background: "#2A1F0A" }}>Alarm flood: {recent} in 10 min — highest priority first</p>}
      <div style={{ overflowY: "auto", flex: 1, maxHeight: tv ? undefined : 300 }}>
        {live.alarms.length === 0 && <p style={{ color: D.muted, fontSize: 13, padding: 14, margin: 0 }}>No active alarms</p>}
        {live.alarms.map(a => {
          const p = PRIORITY[a.priority] ?? PRIORITY[4];
          const z = a.zoneId ? zoneById.get(a.zoneId) : null;
          return (
            <div key={a.id} onClick={() => { setSelAlarm(a.id); if (a.zoneId) setSel(a.zoneId); }}
              className={!a.ackAt ? "surv-blink" : undefined}
              style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "9px 14px", borderBottom: `1px solid ${D.border}`, cursor: "pointer",
                background: selAlarm === a.id ? D.panel2 : undefined, opacity: a.clearedAt ? 0.6 : 1 }}>
              <span style={{ color: p.color, fontWeight: 900, fontSize: 13, width: 34, flexShrink: 0 }}>{p.shape} {p.label}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ margin: 0, color: D.text, fontSize: 13, fontWeight: 600 }}>{a.message}</p>
                <p style={{ margin: "2px 0 0", color: D.sub, fontSize: 11 }}>
                  {ago(a.raisedAt, clock)} ago{a.clearedAt ? " · back to normal" : ""}{a.ackAt ? ` · acked by ${a.ackBy}` : " · NOT ACKNOWLEDGED"}
                  {z && ` · ${z.staff.present}/${z.staff.need} vol`}
                </p>
              </div>
              <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                {perms.monitor && !a.ackAt && <button onClick={e => { e.stopPropagation(); ack([a.id]); }} style={btnDark} aria-label={`Acknowledge ${a.message}`}>ACK</button>}
                {perms.mobilise && a.zoneId && !a.clearedAt && <button onClick={e => { e.stopPropagation(); setMobilise({ zoneId: a.zoneId!, alarmId: a.id }); }} style={btnDark}>Mobilise</button>}
                {perms.monitor && <button onClick={e => { e.stopPropagation(); setShelve(a); }} style={{ ...btnDark, color: D.sub }} title="Shelve">⋯</button>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );

  const deployments = (
    <section aria-label="Deployments" style={{ background: D.panel, borderRadius: 12, border: `1px solid ${D.border}`, display: "flex", flexDirection: "column", minHeight: 0 }}>
      <header style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderBottom: `1px solid ${D.border}` }}>
        <b style={{ color: D.text, letterSpacing: 1, fontSize: 13 }}>DEPLOYMENTS</b>
        <span style={{ color: D.sub, fontSize: 12 }}>sent → on way → reached</span>
      </header>
      <div style={{ overflowY: "auto", flex: 1, maxHeight: tv ? undefined : 240 }}>
        {live.deployments.length === 0 && <p style={{ color: D.muted, fontSize: 13, padding: 14, margin: 0 }}>Nobody deployed</p>}
        {live.deployments.map(d => {
          const z = zoneById.get(d.toZoneId);
          const step = d.status === "reached" ? 3 : d.status === "on_way" ? 2 : 1;
          return (
            <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 14px", borderBottom: `1px solid ${D.border}` }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ margin: 0, color: D.text, fontSize: 13, fontWeight: 600 }}>{d.volunteer?.name ?? "?"} → {z?.name ?? "?"}</p>
                <p style={{ margin: "2px 0 0", fontSize: 11, color: d.noReply ? D.red : D.sub, fontWeight: d.noReply ? 800 : 400 }}>
                  {["", "Sent", "On the way", "Reached"][step]} · {ago(d.reachedAt ?? d.onWayAt ?? d.sentAt, clock)}{d.noReply && " · NO REPLY"}
                </p>
              </div>
              <span aria-hidden style={{ display: "flex", gap: 3 }}>{[1, 2, 3].map(i => <span key={i} style={{ width: 14, height: 4, borderRadius: 2, background: i <= step ? (d.noReply ? D.red : D.accent) : D.border }} />)}</span>
              {perms.mobilise && <>
                {d.status !== "reached" && <IconBtn label={`Resend link to ${d.volunteer?.name}`} onClick={async () => { const r = await api("/api/surveillance/deploy", "POST", { action: "resend", id: d.id }); toast(r.ok ? "Link sent again" : r.data.error ?? "Failed", r.ok ? "success" : "error"); load(); }}><RotateCcw size={14} /></IconBtn>}
                <IconBtn label={`Release ${d.volunteer?.name}`} onClick={async () => { const r = await api("/api/surveillance/deploy", "POST", { action: "release", ids: [d.id] }); toast(r.ok ? "Released" : r.data.error ?? "Failed", r.ok ? "success" : "error"); load(); }}><Undo2 size={14} /></IconBtn>
              </>}
            </div>
          );
        })}
      </div>
    </section>
  );

  const tiles = (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 8 }}>
      {live.zones.map((z, i) => <ZoneTile key={z.id} z={z} n={i + 1} selected={z.id === sel} onClick={() => setSel(z.id)} />)}
    </div>
  );

  const trendChart = <Trend series={live.series} />;

  // Camera wall: latest picture the counter sent for each camera, refreshed on every poll.
  // ponytail: snapshots every ~3 s, not live video; real video needs RTSP→WebRTC (go2rtc) on the site PC
  const cameraWall = live.cameras.length > 0 && (
    <section aria-label="Cameras" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 10 }}>
      {live.cameras.map(c => <CamTile key={c.id} id={c.id} name={c.name} online={c.online} tick={lastOk} />)}
    </section>
  );

  return (
    <div style={{ background: D.bg, color: D.text, borderRadius: tv ? 0 : 16, padding: tv ? 12 : 12, minHeight: tv ? "100vh" : undefined, display: "flex", flexDirection: "column", gap: 10, fontFamily: "system-ui, sans-serif" }}>
      <style>{`@keyframes survBlink { 50% { background: #3B1212; } } .surv-blink { animation: survBlink 1s step-start infinite; }
        @media (prefers-reduced-motion: reduce) { .surv-blink { animation: none; border-left: 4px solid ${D.red}; } }`}</style>
      {statusBar}
      {offline && <div role="alert" style={{ background: "#3B1212", color: "#FCA5A5", padding: "8px 14px", borderRadius: 10, fontWeight: 700, fontSize: 13 }}>Lost connection to the server — numbers below may be old. Retrying…</div>}

      {panel !== "ops" && (
        <div style={{ display: "grid", gridTemplateColumns: panel === "map" ? "1fr" : "minmax(0, 3fr) minmax(320px, 2fr)", gap: 10 }} className="surv-grid">
          {map}
          {panel === "all" && <div style={{ display: "flex", flexDirection: "column", gap: 10, minHeight: 0 }}>{alarms}{deployments}</div>}
        </div>
      )}
      {panel === "ops" && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }} className="surv-grid">{alarms}{deployments}</div>}
      {panel !== "map" && cameraWall}
      {panel !== "map" && tiles}
      {panel !== "map" && trendChart}
      <style>{`@media (max-width: 900px) { .surv-grid { grid-template-columns: 1fr !important; } }`}</style>

      {selZone && <ZonePanel z={selZone} perms={perms} onClose={() => setSel(null)} onMobilise={() => setMobilise({ zoneId: selZone.id })} onSaved={load}
        cameras={live.cameras.filter(c => c.zoneId === selZone.id)} />}
      {mobilise && zoneById.get(mobilise.zoneId) && <MobiliseModal zone={zoneById.get(mobilise.zoneId)!} alarmId={mobilise.alarmId} onClose={() => setMobilise(null)} onDone={() => { setMobilise(null); load(); }} />}
      {shelve && <ShelveModal alarm={shelve} onClose={() => setShelve(null)} onDone={() => { setShelve(null); load(); }} />}
    </div>
  );
}

// ── pieces ───────────────────────────────────────────────────────────────────
function CamTile({ id, name, online, tick }: { id: number; name: string; online: boolean; tick: number }) {
  const [hasPic, setHasPic] = useState(true);
  return (
    <figure style={{ margin: 0, background: D.panel, borderRadius: 12, border: `1px solid ${online ? D.border : D.red}`, overflow: "hidden" }}>
      <div style={{ aspectRatio: "16 / 9", background: "#000", display: "grid", placeItems: "center" }}>
        <img src={`/api/surveillance/snapshot?cameraId=${id}&t=${tick}`} alt={`${name} camera`} onLoad={() => setHasPic(true)} onError={() => setHasPic(false)}
          style={{ width: "100%", height: "100%", objectFit: "contain", display: hasPic ? "block" : "none" }} />
        {!hasPic && <span style={{ color: D.muted, fontSize: 13 }}>No picture yet</span>}
      </div>
      <figcaption style={{ padding: "6px 10px", fontSize: 13, fontWeight: 700, display: "flex", justifyContent: "space-between" }}>
        <span>{name}</span><span style={{ color: online ? "#38BDF8" : D.red }}>{online ? "● online" : "■ offline"}</span>
      </figcaption>
    </figure>
  );
}

const btnDark: React.CSSProperties = { border: `1px solid ${D.border}`, background: D.panel2, color: D.text, borderRadius: 6, padding: "4px 8px", fontSize: 11, fontWeight: 800, cursor: "pointer", letterSpacing: 0.5 };

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button onClick={onClick} title={label} aria-label={label} style={{ border: `1px solid ${D.border}`, background: D.panel2, color: D.sub, borderRadius: 8, padding: 6, display: "flex", cursor: "pointer" }}>{children}</button>;
}

function Stat({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "baseline", gap: 6 }}>
      <span style={{ fontSize: 11, color: D.sub, textTransform: "uppercase", letterSpacing: 1 }}>{label}</span>
      <b style={{ fontSize: big ? 22 : 16, color: D.text, fontVariantNumeric: "tabular-nums" }}>{value}</b>
    </span>
  );
}

function arrow(perMin: number) { return perMin > 0.5 ? "▲" : perMin < -0.5 ? "▼" : "─"; }

function CapacityBar({ z }: { z: LiveZone }) {
  const pct = Math.min(120, z.pct ?? 0);
  const scale = (v: number) => `${Math.min(100, (v / 120) * 100)}%`;
  return (
    <div style={{ position: "relative", height: 8, background: D.border, borderRadius: 4 }} aria-hidden>
      <div style={{ position: "absolute", inset: 0, width: scale(pct), background: z.stale ? D.muted : z.level === "green" ? D.ok : LEVEL[z.level].color, borderRadius: 4 }} />
      <div style={{ position: "absolute", left: scale(z.amberPct), top: -2, bottom: -2, width: 2, background: D.amber }} />
      <div style={{ position: "absolute", left: scale(z.redPct), top: -2, bottom: -2, width: 2, background: D.red }} />
    </div>
  );
}

function ZoneTile({ z, n, selected, onClick }: { z: LiveZone; n: number; selected: boolean; onClick: () => void }) {
  const L = LEVEL[z.level];
  const abnormal = !z.stale && z.level !== "green";
  const short = z.staff.present < z.staff.need;
  return (
    <button onClick={onClick} style={{
      textAlign: "left", background: abnormal ? (z.level === "red" ? "#2A0F12" : "#2A1F0A") : D.panel, border: `${selected ? 2 : 1}px solid ${selected ? D.text : abnormal ? L.color : D.border}`,
      borderRadius: 10, padding: "9px 11px", cursor: "pointer", color: D.text, display: "flex", flexDirection: "column", gap: 6, fontFamily: "inherit",
    }}>
      <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
        <span style={{ color: D.muted, fontWeight: 700 }}>{n <= 9 ? n : ""}</span>
        <b style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{z.name}</b>
        <span style={{ color: z.stale ? D.muted : L.color, fontWeight: 900 }}>{z.stale ? "STALE" : `${L.shape} ${L.word}`}</span>
      </span>
      <span style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <b style={{ fontSize: 22, fontVariantNumeric: "tabular-nums", color: z.stale ? D.muted : D.text }}>{z.pct != null ? `${z.pct}%` : "—"}</b>
        <span style={{ fontSize: 12, color: D.sub, fontVariantNumeric: "tabular-nums" }}>{fmtN(z.inside)}/{fmtN(z.capacity)}</span>
        <span style={{ marginLeft: "auto", fontSize: 12, color: D.sub }} title={`${z.trend.perMin}/min`}>{arrow(z.trend.perMin)} {z.trend.perMin > 0 ? `+${z.trend.perMin}` : z.trend.perMin}/m</span>
      </span>
      <CapacityBar z={z} />
      <span style={{ display: "flex", fontSize: 11, color: D.sub, gap: 8 }}>
        <span style={{ color: short ? (z.level === "green" ? D.amber : D.red) : D.sub, fontWeight: short ? 800 : 400 }}>Vol {z.staff.present}/{z.staff.need}{z.staff.incoming ? ` +${z.staff.incoming}` : ""}</span>
        {z.trend.fullInMin != null && z.trend.fullInMin < 60 && <span style={{ color: D.amber, fontWeight: 700 }}>full in ~{z.trend.fullInMin}m</span>}
        {z.manual && <span style={{ marginLeft: "auto" }}>manual</span>}
      </span>
    </button>
  );
}

function Trend({ series }: { series: Array<{ t: number; inside: number }> }) {
  const W = 1000, H = 90;
  const max = Math.max(1, ...series.map(s => s.inside));
  const pts = series.map((s, i) => `${(i / Math.max(1, series.length - 1)) * W},${H - (s.inside / max) * (H - 10) - 4}`).join(" ");
  return (
    <section aria-label="Inside, last 60 minutes" style={{ background: D.panel, borderRadius: 12, border: `1px solid ${D.border}`, padding: "8px 14px" }}>
      <p style={{ margin: "0 0 4px", fontSize: 11, color: D.sub, letterSpacing: 1 }}>INSIDE ZONES · LAST 60 MIN · peak {fmtN(max)}</p>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: "100%", height: 70, display: "block" }} role="img" aria-label="Trend line">
        <polyline points={pts} fill="none" stroke={D.accent} strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
    </section>
  );
}

// ── zone side panel ──────────────────────────────────────────────────────────
function ZonePanel({ z, perms, cameras, onClose, onMobilise, onSaved }: {
  z: LiveZone; perms: Perms; cameras: Live["cameras"]; onClose: () => void; onMobilise: () => void; onSaved: () => void;
}) {
  const { toast } = useToast();
  const [count, setCount] = useState("");
  const L = LEVEL[z.level];
  async function saveCount(e: React.FormEvent) {
    e.preventDefault();
    const r = await api("/api/surveillance/zones", "PATCH", { id: z.id, inside: Number(count) });
    if (!r.ok) { toast(r.data.error ?? "Failed", "error"); return; }
    setCount(""); toast("Count updated", "success"); onSaved();
  }
  return (
    <aside role="dialog" aria-label={`Zone ${z.name}`} style={{ position: "fixed", top: 0, right: 0, bottom: 0, width: "min(380px, 100vw)", background: D.panel, borderLeft: `1px solid ${D.border}`, zIndex: 60, padding: 18, overflowY: "auto", color: D.text, display: "flex", flexDirection: "column", gap: 14, boxShadow: "-12px 0 40px rgba(0,0,0,.4)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ flex: 1 }}>
          <p style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>{z.name}</p>
          <p style={{ margin: 0, fontSize: 12, color: D.sub }}>{ZONE_TYPE_LABEL[z.type] ?? z.type}</p>
        </div>
        <IconBtn label="Close" onClick={onClose}><X size={16} /></IconBtn>
      </div>
      <div>
        <p style={{ margin: 0, color: z.stale ? D.muted : L.color, fontWeight: 900 }}>{z.stale ? "STALE — no fresh count" : `${L.shape} ${L.word}`}{z.pendingLevel && !z.stale ? ` (turning ${z.pendingLevel})` : ""}</p>
        <p style={{ margin: "4px 0 8px", fontSize: 34, fontWeight: 900, fontVariantNumeric: "tabular-nums" }}>{fmtN(z.inside)} <span style={{ fontSize: 15, color: D.sub, fontWeight: 600 }}>/ {fmtN(z.capacity)} · {z.pct ?? "—"}%</span></p>
        <CapacityBar z={z} />
        <p style={{ margin: "8px 0 0", fontSize: 12, color: D.sub }}>
          {arrow(z.trend.perMin)} {z.trend.perMin}/min{z.trend.fullInMin != null ? ` · full in ~${z.trend.fullInMin} min` : ""} · amber {z.amberPct}% · red {z.redPct}%
          {z.insideAt && ` · ${z.manual ? "typed" : "counted"} ${ago(z.insideAt)} ago`}
        </p>
      </div>
      <div style={{ background: D.panel2, borderRadius: 10, padding: 12 }}>
        <p style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>Volunteers {z.staff.present} present / {z.staff.need} needed{z.staff.incoming ? ` · ${z.staff.incoming} on the way` : ""}</p>
        <p style={{ margin: "2px 0 10px", fontSize: 11, color: D.sub }}>Rule: {z.staff.normal} normal · {z.staff.amber} busy · {z.staff.red} critical</p>
        {perms.mobilise && <button onClick={onMobilise} style={{ ...btnDark, background: D.accent, color: "#1a1a2e", border: "none", padding: "9px 14px", fontSize: 13, width: "100%" }}>Mobilise volunteers (M)</button>}
      </div>
      {perms.monitor && (
        <form onSubmit={saveCount} style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
          <label style={{ flex: 1, fontSize: 11, color: D.sub, display: "flex", flexDirection: "column", gap: 4 }}>
            Manual count (no camera / camera down)
            <input type="number" min={0} inputMode="numeric" value={count} onChange={e => setCount(e.target.value)} required
              style={{ background: D.bg, border: `1px solid ${D.border}`, color: D.text, borderRadius: 8, padding: "8px 10px", fontSize: 15 }} />
          </label>
          <button type="submit" style={{ ...btnDark, padding: "10px 12px" }}><Check size={14} /></button>
        </form>
      )}
      <div>
        <p style={{ margin: "0 0 6px", fontSize: 12, color: D.sub, letterSpacing: 1 }}>CAMERAS</p>
        {cameras.length === 0 && <p style={{ margin: 0, fontSize: 13, color: D.muted }}>No camera linked</p>}
        {cameras.map(c => <p key={c.id} style={{ margin: "0 0 4px", fontSize: 13 }}><span style={{ color: c.online ? "#38BDF8" : D.red }}>{c.online ? "●" : "■"}</span> {c.name} {c.online ? "" : "— offline"}{c.isGate ? " · gate" : ""}</p>)}
        <p style={{ margin: "6px 0 0", fontSize: 11, color: D.muted }}>Live video comes with phase 4 (stream relay).</p>
      </div>
    </aside>
  );
}

// ── mobilise ─────────────────────────────────────────────────────────────────
type Pick = { volunteerId: number; fromZoneId: number | null; name?: string; code?: string; from?: string };
type DutyVol = { id: number; code: string; name: string; onDuty: boolean; zoneId: number | null; deployment: unknown };

function MobiliseModal({ zone, alarmId, onClose, onDone }: { zone: LiveZone; alarmId?: number; onClose: () => void; onDone: () => void }) {
  const { toast } = useToast();
  const [sug, setSug] = useState<{ need: number; present: number; incoming: number; short: number; picks: Pick[] } | null>(null);
  const [duty, setDuty] = useState<{ volunteers: DutyVol[]; zones: Array<{ id: number; name: string }> } | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<NonNullable<typeof sug>>(`/api/surveillance/deploy?zoneId=${zone.id}`).then(r => { if (r.ok) { setSug(r.data); setChosen(new Set(r.data.picks.map(p => p.volunteerId))); } });
    api<NonNullable<typeof duty>>("/api/surveillance/duty").then(r => { if (r.ok) setDuty(r.data); });
  }, [zone.id]);

  const zName = (id: number | null) => (id == null ? "Standby" : duty?.zones.find(z => z.id === id)?.name ?? "?");
  // anyone not already deployed and not posted here; on-duty first
  const others = (duty?.volunteers ?? [])
    .filter(v => !v.deployment && v.zoneId !== zone.id && !sug?.picks.some(p => p.volunteerId === v.id))
    .filter(v => !q || `${v.name} ${v.code}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(b.onDuty) - Number(a.onDuty))
    .slice(0, 30);
  const toggle = (id: number) => setChosen(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function send() {
    setBusy(true);
    const r = await api<{ deployed: number; sent: number }>("/api/surveillance/deploy", "POST", { action: "mobilise", zoneId: zone.id, volunteerIds: [...chosen], alarmId });
    setBusy(false);
    if (!r.ok) { toast(r.data.error ?? "Failed", "error"); return; }
    toast(`${r.data.deployed} sent to ${zone.name} · ${r.data.sent} WhatsApp queued`, "success");
    onDone();
  }

  const row = (id: number, name: string, sub: string) => (
    <label key={id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 10px", borderRadius: 8, background: chosen.has(id) ? D.panel2 : undefined, cursor: "pointer" }}>
      <input type="checkbox" checked={chosen.has(id)} onChange={() => toggle(id)} style={{ width: 16, height: 16 }} />
      <span style={{ flex: 1, fontSize: 13 }}>{name}</span>
      <span style={{ fontSize: 11, color: D.sub }}>{sub}</span>
    </label>
  );

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <div role="dialog" aria-label={`Mobilise to ${zone.name}`} onClick={e => e.stopPropagation()} style={{ background: D.panel, color: D.text, border: `1px solid ${D.border}`, borderRadius: 14, width: "100%", maxWidth: 520, maxHeight: "88vh", display: "flex", flexDirection: "column" }}>
        <div style={{ padding: "14px 18px", borderBottom: `1px solid ${D.border}`, display: "flex", alignItems: "center" }}>
          <div style={{ flex: 1 }}>
            <p style={{ margin: 0, fontWeight: 800 }}>Mobilise to {zone.name}</p>
            {sug && <p style={{ margin: "2px 0 0", fontSize: 12, color: D.sub }}>{sug.present} present + {sug.incoming} on the way · needs {sug.need} · short {sug.short}</p>}
          </div>
          <IconBtn label="Close" onClick={onClose}><X size={16} /></IconBtn>
        </div>
        <div style={{ padding: 14, overflowY: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
          <p style={{ margin: 0, fontSize: 11, color: D.sub, letterSpacing: 1 }}>SUGGESTED — Standby first, then busy-free zones above their minimum</p>
          {!sug ? <p style={{ margin: 0, color: D.muted }}>Working out who to send…</p>
            : sug.picks.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: D.muted }}>{sug.short ? "Nobody spare — pick by name below." : "This zone has enough volunteers."}</p>
            : sug.picks.map(p => row(p.volunteerId, `${p.name} · ${p.code}`, `from ${p.from}`))}
          <p style={{ margin: "6px 0 0", fontSize: 11, color: D.sub, letterSpacing: 1 }}>ADD BY NAME</p>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name or ID…" aria-label="Search volunteers"
            style={{ background: D.bg, border: `1px solid ${D.border}`, color: D.text, borderRadius: 8, padding: "8px 10px", fontSize: 13 }} />
          {others.map(v => row(v.id, `${v.name} · ${v.code}`, v.onDuty ? zName(v.zoneId) : "off duty"))}
        </div>
        <div style={{ padding: 14, borderTop: `1px solid ${D.border}`, display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button onClick={onClose} style={{ ...btnDark, padding: "9px 14px" }}>Cancel</button>
          <button onClick={send} disabled={!chosen.size || busy} style={{ ...btnDark, padding: "9px 14px", background: D.accent, color: "#1a1a2e", border: "none", opacity: !chosen.size || busy ? 0.5 : 1, display: "flex", gap: 6, alignItems: "center" }}>
            <Send size={13} /> {busy ? "Sending…" : `Send ${chosen.size} on WhatsApp`}
          </button>
        </div>
      </div>
    </div>
  );
}

function ShelveModal({ alarm, onClose, onDone }: { alarm: LiveAlarm; onClose: () => void; onDone: () => void }) {
  const { toast } = useToast();
  const [minutes, setMinutes] = useState("30");
  const [reason, setReason] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await api("/api/surveillance/alarms", "PATCH", { action: "shelve", ids: [alarm.id], minutes: Number(minutes), reason });
    if (!r.ok) { toast(r.data.error ?? "Failed", "error"); return; }
    toast(`Shelved for ${minutes} min`, "success"); onDone();
  }
  const field: React.CSSProperties = { background: D.bg, border: `1px solid ${D.border}`, color: D.text, borderRadius: 8, padding: "8px 10px", fontSize: 13 };
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <form role="dialog" aria-label="Shelve alarm" onSubmit={submit} onClick={e => e.stopPropagation()} style={{ background: D.panel, color: D.text, border: `1px solid ${D.border}`, borderRadius: 14, width: "100%", maxWidth: 400, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
        <p style={{ margin: 0, fontWeight: 800 }}>Shelve alarm</p>
        <p style={{ margin: 0, fontSize: 13, color: D.sub }}>{alarm.message}</p>
        <select value={minutes} onChange={e => setMinutes(e.target.value)} aria-label="For how long" style={field}>
          {["15", "30", "60", "120", "240"].map(m => <option key={m} value={m}>{m} minutes</option>)}
        </select>
        <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason (required, logged)" required aria-label="Reason" style={field} />
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" onClick={onClose} style={{ ...btnDark, padding: "9px 14px" }}>Cancel</button>
          <button type="submit" style={{ ...btnDark, padding: "9px 14px", background: D.accent, color: "#1a1a2e", border: "none" }}>Shelve</button>
        </div>
      </form>
    </div>
  );
}
