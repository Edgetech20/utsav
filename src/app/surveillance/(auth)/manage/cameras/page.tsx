"use client";

import { useEffect, useState, useCallback } from "react";
import dynamic from "next/dynamic";
import { Plus, Pencil, Trash2, Camera, X, Eye, Download } from "lucide-react";
import { C, Card, Button, Spinner, Empty, Table, Thead, Tbody, Th, Td, Tr, Badge, useDesktop } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { api, parseRing, ago, type Ring, type MapViewCfg } from "../../shared";

const MapView = dynamic(() => import("../../MapView"), { ssr: false });

type Cam = {
  id: number; name: string; zoneId: number | null; lat: number | null; lng: number | null;
  isHeadcount: boolean; isGate: boolean; notes: string | null; streamUrl: string | null; isActive: boolean; lastSeenAt: string | null; inside: number | null;
  zone: { id: number; name: string } | null;
  conn: { ok: boolean; error: string | null; at: number } | null;
};
type Zone = { id: number; name: string; polygon: string | null; isActive: boolean };

const inputSt: React.CSSProperties = { padding: "8px 11px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text, background: C.surface, outline: "none", fontFamily: "inherit", width: "100%", boxSizing: "border-box" };
const fresh = (at: number | null | undefined, ms = 20_000) => !!at && Date.now() - at < ms;

export default function CamerasPage() {
  const { toast } = useToast();
  const desktop = useDesktop();
  const [cams, setCams] = useState<Cam[] | null>(null);
  const [counterAt, setCounterAt] = useState<number | null>(null);
  const [setup, setSetup] = useState<Setup>({ downloadedAt: null, scriptAt: null, rejectedAt: null });
  const [zones, setZones] = useState<Zone[]>([]);
  const [map, setMap] = useState<{ geofence: Ring | null; view: MapViewCfg | null }>({ geofence: null, view: null });
  const [edit, setEdit] = useState<Cam | "new" | null>(null);
  const [preview, setPreview] = useState<Cam | null>(null);

  const load = useCallback(async () => {
    const [c, z, s] = await Promise.all([
      api<{ cameras: Cam[]; counterAt: number | null; setup: Setup }>("/api/surveillance/cameras"), api<Zone[]>("/api/surveillance/zones"),
      api<Record<string, string>>("/api/surveillance/settings"),
    ]);
    if (c.ok) { setCams(c.data.cameras); setCounterAt(c.data.counterAt); setSetup(c.data.setup); }
    if (z.ok) setZones(z.data);
    if (s.ok) { let v = null; try { v = s.data.surv_map_view ? JSON.parse(s.data.surv_map_view) : null; } catch {} setMap({ geofence: parseRing(s.data.surv_geofence), view: v }); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  async function remove(c: Cam) {
    if (!confirm(`Delete camera "${c.name}"? Its gate counts are deleted too. Switch it off instead to keep history.`)) return;
    const r = await fetch(`/api/surveillance/cameras?id=${c.id}`, { method: "DELETE" }).then(x => x.json()).catch(() => ({ error: "Network error" }));
    if (r.error) toast(r.error, "error"); else { toast("Camera deleted", "success"); load(); }
  }

  if (!cams) return <Card><div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div></Card>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Card style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" as const }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0 }}>Cameras</h1>
          <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>Add the DVR / NVR channel or RTSP URL and a zone — the server starts counting people on it by itself.</p>
        </div>
        <Button size="sm" icon={<Plus size={14} />} onClick={() => setEdit("new")}>Add camera</Button>
      </Card>

      {cams.length > 0 && !fresh(counterAt) && (
        <Card style={{ background: C.redBg, borderColor: "#FECACA" }}>
          <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: C.red }}>People counter is not running{counterAt ? ` — last seen ${ago(new Date(counterAt).toISOString())}` : ""}</p>
          <p style={{ margin: "4px 0 10px", fontSize: 12, color: C.textSub }}>Cameras can&apos;t connect until it runs. On a Windows PC on the <b>same Wi-Fi / network as the DVR</b>, open this page, download the counter and double-click it. Keep its window open.</p>
          <SetupSteps s={setup} />
          <a href="/api/surveillance/counter" onClick={e => { e.currentTarget.href = `/api/surveillance/counter?site=${encodeURIComponent(location.origin)}`; }} download style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 8, background: C.text, color: C.surface, fontSize: 12, fontWeight: 700, textDecoration: "none" }}><Download size={13} /> Download counter (Windows)</a>
        </Card>
      )}

      {cams.length === 0 ? <Card><Empty icon={<Camera size={32} />} title="No cameras yet" sub="Add one per camera — counting starts by itself" /></Card> : (
        <Card padding={0}>
          <Table>
            <Thead><Tr><Th>Camera</Th><Th>Zone</Th>{desktop && <Th>Counts</Th>}<Th>Status</Th><Th></Th></Tr></Thead>
            <Tbody>
              {cams.map(c => (
                <Tr key={c.id} style={{ opacity: c.isActive ? 1 : 0.55 }}>
                  <Td><span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{c.name}</span><p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>ID {c.id}{c.streamUrl ? "" : " · no video source"}{c.lat == null ? " · no map pin" : ""}</p></Td>
                  <Td><span style={{ fontSize: 13, color: c.zone ? C.text : C.textMuted }}>{c.zone?.name ?? "—"}</span></Td>
                  {desktop && <Td><span style={{ fontSize: 12, color: C.textSub }}>{[c.isHeadcount && "Headcount", c.isGate && "Gate in/out"].filter(Boolean).join(" · ") || "—"}</span></Td>}
                  <Td>
                    <ConnBadge c={c} counterUp={fresh(counterAt)} />
                  </Td>
                  <Td>
                    <div style={{ display: "flex", gap: 2 }}>
                      <button style={iconBtn} aria-label={`View ${c.name}`} title="View" onClick={() => setPreview(c)}><Eye size={13} /></button>
                      <button style={iconBtn} aria-label={`Edit ${c.name}`} onClick={() => setEdit(c)}><Pencil size={13} /></button>
                      <button style={iconBtn} aria-label={`Delete ${c.name}`} onClick={() => remove(c)}><Trash2 size={13} /></button>
                    </div>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </Card>
      )}

      {preview && <PreviewModal c={preview} onClose={() => setPreview(null)} />}
      {edit && <CamModal c={edit === "new" ? undefined : edit} zones={zones} map={map} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); toast("Saved", "success"); load(); }} />}
    </div>
  );
}

type Setup = { downloadedAt: number | null; scriptAt: number | null; rejectedAt: number | null };
function SetupSteps({ s }: { s: Setup }) {
  const step = (done: number | null, t: string) => <li style={{ color: done ? C.green : C.textMuted }}>{done ? "✓" : "○"} {t}{done ? ` — ${ago(new Date(done).toISOString())}` : ""}</li>;
  if (!s.downloadedAt && !s.scriptAt && !s.rejectedAt) return null;
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: "0 0 10px", fontSize: 12, display: "flex", flexDirection: "column", gap: 2 }}>
      {step(s.downloadedAt, "Counter file downloaded")}
      {step(s.scriptAt, "Counter started on that PC (Python + install OK)")}
      {fresh(s.rejectedAt, 120_000) && <li style={{ color: C.red }}>✕ A counter tried to connect with an old key — download the counter again</li>}
      <li style={{ color: C.textMuted }}>○ Counter connected — waiting{s.scriptAt ? "; if this stays, check that PC's window for “send failed”" : ""}</li>
    </ul>
  );
}

function ConnBadge({ c, counterUp }: { c: Cam; counterUp: boolean }) {
  const note = (t: string, color: string = C.textMuted) => <p style={{ fontSize: 11, color, margin: "3px 0 0", maxWidth: 260 }}>{t}</p>;
  if (!c.isActive) return <Badge>Off</Badge>;
  if (!c.streamUrl) return <><Badge>No video source</Badge>{note("Edit the camera and add the DVR / NVR details")}</>;
  if (!counterUp) return <><Badge>Not connected</Badge>{note("People counter is not running")}</>;
  if (!c.conn || !fresh(c.conn.at)) return <><Badge variant="orange" dot>Connecting…</Badge>{note("Takes a few seconds after saving")}</>;
  if (c.conn.ok) return <><Badge variant="green" dot>Connected</Badge>{c.inside != null && note(`${c.inside} people in view`)}</>;
  return <><Badge variant="red" dot>Not connected</Badge>{c.conn.error && note(c.conn.error, C.red)}</>;
}

function PreviewModal({ c, onClose }: { c: Cam; onClose: () => void }) {
  const [img, setImg] = useState<{ src: string; at: number } | null | "none">(null);
  useEffect(() => {
    let alive = true, last = "";
    async function tick() {
      const r = await fetch(`/api/surveillance/snapshot?cameraId=${c.id}`, { cache: "no-store" }).catch(() => null);
      if (!alive) return;
      if (!r?.ok || r.status === 204) { setImg(x => (x && x !== "none" ? x : "none")); return; }
      const src = URL.createObjectURL(await r.blob());
      if (last) URL.revokeObjectURL(last);
      last = src;
      setImg({ src, at: Number(r.headers.get("X-Snapshot-At")) || Date.now() });
    }
    tick();
    const t = setInterval(tick, 5000);
    return () => { alive = false; clearInterval(t); if (last) URL.revokeObjectURL(last); };
  }, [c.id]);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <div role="dialog" aria-label={`Preview ${c.name}`} onClick={e => e.stopPropagation()} style={{ background: C.surface, borderRadius: 16, width: "100%", maxWidth: 720, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <p style={{ flex: 1, margin: 0, fontWeight: 700, fontSize: 14, color: C.text }}>{c.name}</p>
          <button type="button" onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", cursor: "pointer", color: C.textMuted, display: "flex" }}><X size={17} /></button>
        </div>
        {img === null ? <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div>
          : img === "none" ? <p style={{ margin: 0, padding: "30px 10px", textAlign: "center", fontSize: 13, color: C.textMuted }}>No picture yet. One arrives about every 10 s once the server can open this camera. If it stays empty, check the IP, port, password and channel — and that the server can reach that IP.</p>
          : <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img.src} alt={`Latest picture from ${c.name} with people boxed`} style={{ width: "100%", borderRadius: 10, background: "#000" }} />
            <p style={{ margin: 0, fontSize: 11, color: C.textMuted }}>Picture from {ago(new Date(img.at).toISOString())} · refreshes by itself · boxes = people counted</p>
          </>}
      </div>
    </div>
  );
}

// Main stream of channel N on the common DVR/NVR brands
const BRANDS = {
  hik: { name: "Hikvision / HiWatch", path: (ch: number) => `/Streaming/Channels/${ch}01` },
  dahua: { name: "Dahua / CP Plus", path: (ch: number) => `/cam/realmonitor?channel=${ch}&subtype=0` },
};
type Src = { mode: "dvr" | "url"; brand: keyof typeof BRANDS; ip: string; port: string; user: string; pass: string; ch: string; url: string };

/** Saved (password-masked) URL → form fields; anything not from a known DVR pattern opens as a plain URL. */
function parseSrc(url: string | null): Src {
  const s: Src = { mode: "dvr", brand: "hik", ip: "", port: "554", user: "admin", pass: "", ch: "1", url: url ?? "" };
  const m = url?.match(/^rtsp:\/\/(?:([^:@/]*)(?::[^@]*)?@)?([^:/]+)(?::(\d+))?(\/.*)$/i);
  const hik = m?.[4].match(/^\/Streaming\/Channels\/(\d+)01$/i);
  const dahua = m?.[4].match(/^\/cam\/realmonitor\?channel=(\d+)&subtype=0$/i);
  if (!url) return s;
  if (!m || !(hik || dahua)) return { ...s, mode: "url" };
  return { ...s, brand: hik ? "hik" : "dahua", ch: (hik ?? dahua)![1], ip: m[2], port: m[3] ?? "554", user: decodeURIComponent(m[1] ?? "") };
}

function buildUrl(s: Src, keepSavedPass = false) {
  if (s.mode === "url") return s.url;
  if (!s.ip) return "";
  const pass = s.pass ? encodeURIComponent(s.pass) : keepSavedPass ? "****" : ""; // **** → server puts the saved password back
  const auth = s.user ? `${encodeURIComponent(s.user)}${pass ? `:${pass}` : ""}@` : ""; // "@" in a password must be %40
  return `rtsp://${auth}${s.ip}:${s.port || 554}${BRANDS[s.brand].path(Math.max(1, Number(s.ch) || 1))}`;
}

const iconBtn: React.CSSProperties = { border: "none", background: "none", cursor: "pointer", color: C.textMuted, padding: 6, borderRadius: 6, display: "flex" };

function CamModal({ c, zones, map, onClose, onSaved }: {
  c?: Cam; zones: Zone[]; map: { geofence: Ring | null; view: MapViewCfg | null }; onClose: () => void; onSaved: () => void;
}) {
  const [f, setF] = useState({
    name: c?.name ?? "", zoneId: String(c?.zoneId ?? ""),
    lat: c?.lat ?? null as number | null, lng: c?.lng ?? null as number | null,
    isHeadcount: c?.isHeadcount ?? true, isGate: c?.isGate ?? false, notes: c?.notes ?? "", isActive: c?.isActive ?? true,
  });
  const [src, setSrc] = useState<Src>(() => parseSrc(c?.streamUrl ?? null));
  const saved = !!c?.streamUrl; // an empty password then means "keep the saved one"
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF(x => ({ ...x, [k]: v })); setError(""); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const r = await api("/api/surveillance/cameras", c ? "PUT" : "POST", { ...(c && { id: c.id }), ...f, streamUrl: buildUrl(src, saved) });
    setSaving(false);
    if (!r.ok) { setError(r.data.error ?? "Failed"); return; }
    onSaved();
  }
  const lbl: React.CSSProperties = { fontSize: 11, fontWeight: 600, color: C.textSub, display: "flex", flexDirection: "column", gap: 5 };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <form role="dialog" aria-label={c ? "Edit camera" : "Add camera"} onSubmit={submit} onClick={e => e.stopPropagation()}
        style={{ background: C.surface, borderRadius: 16, width: "100%", maxWidth: 560, maxHeight: "92vh", overflowY: "auto", padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <p style={{ flex: 1, margin: 0, fontWeight: 700, fontSize: 14, color: C.text }}>{c ? `Edit ${c.name}` : "Add camera"}</p>
          <button type="button" onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", cursor: "pointer", color: C.textMuted, display: "flex" }}><X size={17} /></button>
        </div>
        {error && <p role="alert" style={{ fontSize: 12, color: C.red, margin: 0 }}>{error}</p>}
        <label style={lbl}>Name *<input style={inputSt} value={f.name} onChange={e => set("name", e.target.value)} required autoFocus placeholder="CAM-01 Stage left" /></label>
        <label style={lbl}>Zone<select style={inputSt} value={f.zoneId} onChange={e => set("zoneId", e.target.value)}>
            <option value="">—</option>{zones.filter(z => z.isActive).map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select></label>
        <fieldset style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: 12, margin: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          <legend style={{ fontSize: 11, fontWeight: 600, color: C.textSub, padding: "0 4px" }}>Video source</legend>
          <>
            <div role="radiogroup" style={{ display: "flex", gap: 6 }}>
              {([["dvr", "DVR / NVR"], ["url", "RTSP URL"]] as const).map(([m, t]) => (
                <button key={m} type="button" role="radio" aria-checked={src.mode === m} onClick={() => setSrc(x => ({ ...x, mode: m }))}
                  style={{ flex: 1, padding: "7px 10px", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${src.mode === m ? C.text : C.border}`, background: src.mode === m ? C.text : C.surface, color: src.mode === m ? C.surface : C.text }}>{t}</button>
              ))}
            </div>
            {src.mode === "dvr" ? <>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label style={lbl}>Brand<select style={inputSt} value={src.brand} onChange={e => setSrc(x => ({ ...x, brand: e.target.value as keyof typeof BRANDS }))}>
                  {Object.entries(BRANDS).map(([k, b]) => <option key={k} value={k}>{b.name}</option>)}
                </select></label>
                <label style={lbl}>Channel (camera no.)<input style={inputSt} type="number" min={1} max={256} value={src.ch} onChange={e => setSrc(x => ({ ...x, ch: e.target.value }))} /></label>
                <label style={lbl}>DVR / NVR IP address<input style={inputSt} value={src.ip} onChange={e => setSrc(x => ({ ...x, ip: e.target.value.trim() }))} placeholder="192.168.29.35" inputMode="decimal" /></label>
                <label style={lbl}>RTSP port<input style={inputSt} value={src.port} onChange={e => setSrc(x => ({ ...x, port: e.target.value.trim() }))} inputMode="numeric" /></label>
                <label style={lbl}>Username<input style={inputSt} value={src.user} onChange={e => setSrc(x => ({ ...x, user: e.target.value }))} autoComplete="off" /></label>
                <label style={lbl}>Password<input style={inputSt} type="password" value={src.pass} onChange={e => setSrc(x => ({ ...x, pass: e.target.value }))} autoComplete="new-password" placeholder={saved ? "Saved — leave empty to keep" : ""} /></label>
              </div>
              <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>The DVR login password (the one used on its screen), not the Hik-Connect verification code. IP: DVR menu → Network → General.</p>
            </> : (
              <label style={lbl}>RTSP URL<input style={inputSt} value={src.url} onChange={e => setSrc(x => ({ ...x, url: e.target.value.trim() }))} placeholder="rtsp://admin:password@192.168.1.64:554/Streaming/Channels/101" autoComplete="off" /></label>
            )}
          </>
        </fieldset>
        <label style={{ display: "flex", gap: 8, fontSize: 13, color: C.text, cursor: "pointer", alignItems: "flex-start" }}>
          <input type="checkbox" checked={f.isHeadcount} onChange={e => set("isHeadcount", e.target.checked)} style={{ marginTop: 2 }} />
          <span>Headcount — people in its counting area are the zone&apos;s occupancy<br /><span style={{ fontSize: 11, color: C.textMuted }}>Untick for cameras that overlap another one, so people aren&apos;t counted twice</span></span>
        </label>
        <label style={{ display: "flex", gap: 8, fontSize: 13, color: C.text, cursor: "pointer" }}>
          <input type="checkbox" checked={f.isGate} onChange={e => set("isGate", e.target.checked)} /> Gate line — counts people in / out (footfall)
        </label>
        <div>
          <p style={{ fontSize: 11, fontWeight: 600, color: C.textSub, margin: "0 0 5px" }}>Position — click the map {f.lat != null && <span style={{ fontWeight: 400 }}>({f.lat.toFixed(5)}, {f.lng!.toFixed(5)})</span>}</p>
          <MapView height={240} view={f.lat != null ? { lat: f.lat, lng: f.lng!, zoom: 18 } : map.view} geofence={map.geofence}
            zones={zones.filter(z => z.isActive).map(z => ({ id: z.id, name: z.name, ring: parseRing(z.polygon), color: z.id === Number(f.zoneId) ? "#C9A96E" : "#94A3B8" }))}
            pins={f.lat != null ? [{ id: 0, lat: f.lat, lng: f.lng!, color: "#C9A96E", label: f.name || "Camera" }] : []}
            onMapClick={(lat, lng) => setF(x => ({ ...x, lat, lng }))} />
        </div>
        <label style={lbl}>Notes<input style={inputSt} value={f.notes} onChange={e => set("notes", e.target.value)} placeholder="Mounted 5 m on the stage truss, facing the crowd" /></label>
        {c && <label style={{ display: "flex", gap: 8, fontSize: 13, color: C.text, cursor: "pointer" }}><input type="checkbox" checked={f.isActive} onChange={e => set("isActive", e.target.checked)} /> Active</label>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" type="button" onClick={onClose}>Cancel</Button>
          <Button size="sm" type="submit" loading={saving}>Save</Button>
        </div>
      </form>
    </div>
  );
}
