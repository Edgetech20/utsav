"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import dynamic from "next/dynamic";
import { Plus, Pencil, Trash2, PenTool, Undo2, Check, X, Crosshair, MapPinned, Search, CircleCheck } from "lucide-react";
import { C, Card, Button, Spinner, Empty, Table, Thead, Tbody, Th, Td, Tr, useDesktop } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { ZONE_TYPES, ZONE_TYPE_LABEL, insideRing, parseLatLng, type ZoneType } from "@/lib/surveillance";
import { api, parseRing, type Ring, type MapViewCfg } from "../../shared";

const MapView = dynamic(() => import("../../MapView"), { ssr: false });

type Zone = {
  id: number; name: string; type: ZoneType; polygon: string | null; capacity: number; amberPct: number; redPct: number;
  staffNormal: number; staffAmber: number; staffRed: number; order: number; isActive: boolean; _count: { cameras: number };
};
type Drawing = { kind: "geofence" } | { kind: "zone"; id: number; name: string };

const inputSt: React.CSSProperties = { padding: "8px 11px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text, background: C.surface, outline: "none", fontFamily: "inherit", width: "100%", boxSizing: "border-box" };
const PALETTE = ["#2563EB", "#9333EA", "#0D9488", "#DB2777", "#EA580C", "#4F46E5", "#16A34A", "#CA8A04"];

export default function MapManagePage() {
  const { toast } = useToast();
  const desktop = useDesktop();
  const [zones, setZones] = useState<Zone[] | null>(null);
  const [geofence, setGeofence] = useState<Ring | null>(null);
  const [view, setView] = useState<MapViewCfg | null | undefined>(undefined); // undefined = still loading
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [draft, setDraft] = useState<Ring>([]);
  const [edit, setEdit] = useState<Zone | "new" | null>(null);
  const [step, setStep] = useState<1 | 2 | 3 | null>(null); // null = pick from what is set up
  const [focus, setFocus] = useState<MapViewCfg | null>(null);
  const getView = useRef<(() => MapViewCfg) | null>(null);

  const load = useCallback(async () => {
    const [z, s] = await Promise.all([api<Zone[]>("/api/surveillance/zones"), api<Record<string, string>>("/api/surveillance/settings")]);
    if (z.ok) setZones(z.data);
    if (s.ok) {
      setGeofence(parseRing(s.data.surv_geofence));
      try { setView(s.data.surv_map_view ? JSON.parse(s.data.surv_map_view) : null); } catch { setView(null); }
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  function startDraw(d: Drawing) { setDrawing(d); setDraft([]); }
  async function finishDraw() {
    if (!drawing || draft.length < 3) { toast("Click at least 3 points on the map", "error"); return; }
    const r = drawing.kind === "geofence"
      ? await api("/api/surveillance/settings", "PUT", { surv_geofence: draft })
      : await api("/api/surveillance/zones", "PUT", { id: drawing.id, polygon: draft });
    if (!r.ok) { toast(r.data.error ?? "Failed", "error"); return; }
    if (drawing.kind === "geofence") {
      const v = getView.current?.();
      if (v) await api("/api/surveillance/settings", "PUT", { surv_map_view: v }); // dashboard opens on the venue
      setStep(3);
    }
    toast(drawing.kind === "geofence" ? "Event boundary saved — now add zones inside it" : `${drawing.name} shape saved`, "success");
    setDrawing(null); setDraft([]); load();
  }
  function mapClick(lat: number, lng: number) {
    if (drawing?.kind === "zone" && geofence && !insideRing([lng, lat], geofence)) { toast("Zones must be inside the event boundary", "error"); return; }
    setDraft(d => [...d, [lng, lat]]);
  }
  async function removeBoundary() {
    if (!confirm("Remove the event boundary? Zones stay as they are; you can draw a new boundary after.")) return;
    const r = await api("/api/surveillance/settings", "PUT", { surv_geofence: null });
    if (!r.ok) { toast(r.data.error ?? "Failed", "error"); return; }
    toast("Boundary removed — draw a new one", "success");
    setGeofence(null); setStep(2);
  }
  async function pickPlace(lat: number, lng: number) {
    const v = { lat, lng, zoom: 17 };
    setFocus(v);
    await api("/api/surveillance/settings", "PUT", { surv_map_view: v });
    setView(v); setStep(2);
  }
  async function saveView() {
    const v = getView.current?.();
    if (!v) return;
    const r = await api("/api/surveillance/settings", "PUT", { surv_map_view: v });
    toast(r.ok ? "This view is now the default for the dashboard" : r.data.error ?? "Failed", r.ok ? "success" : "error");
  }
  async function toggle(z: Zone) {
    const r = await api("/api/surveillance/zones", "PUT", { id: z.id, isActive: !z.isActive });
    if (!r.ok) toast(r.data.error ?? "Failed", "error"); else load();
  }
  async function remove(z: Zone) {
    if (!confirm(`Delete zone "${z.name}"? Its counts and alarms are deleted too. Switch it off instead to keep history.`)) return;
    const r = await fetch(`/api/surveillance/zones?id=${z.id}`, { method: "DELETE" }).then(x => x.json()).catch(() => ({ error: "Network error" }));
    if (r.error) toast(r.error, "error"); else { toast("Zone deleted", "success"); load(); }
  }

  const cur = step ?? (geofence ? 3 : view ? 2 : 1);
  if (!zones || view === undefined) return <Card><div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div></Card>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Card style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <h1 style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0 }}>Map &amp; zones</h1>
            <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>Find the venue, fence it, then mark zones inside the fence</p>
          </div>
          {!drawing && <Button size="sm" variant="ghost" icon={<Crosshair size={14} />} onClick={saveView} title="The dashboard opens at this position and zoom">Use this view</Button>}
        </div>
        {!drawing && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" as const }} role="tablist">
            {([[1, "Find venue", !!view || !!geofence], [2, "Draw boundary", !!geofence], [3, "Mark zones", zones.some(z => z.polygon)]] as const).map(([n, label, done]) => (
              <button key={n} role="tab" aria-selected={cur === n} disabled={n === 3 && !geofence} onClick={() => setStep(n)}
                style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 12px", borderRadius: 999, fontSize: 12, fontWeight: 600, fontFamily: "inherit",
                  cursor: n === 3 && !geofence ? "not-allowed" : "pointer", opacity: n === 3 && !geofence ? 0.5 : 1,
                  border: `1px solid ${cur === n ? C.gold : C.border}`, background: cur === n ? C.goldBg : C.surface, color: C.text }}>
                {done ? <CircleCheck size={14} color={C.green} /> : <span style={{ fontVariantNumeric: "tabular-nums" }}>{n}.</span>} {label}
              </button>
            ))}
          </div>
        )}
        {!drawing && cur === 1 && <PlaceSearch onPick={pickPlace} />}
        {!drawing && cur === 2 && (
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const }}>
            <span style={{ fontSize: 12, color: C.textSub, flex: 1, minWidth: 200 }}>Zoom so the whole venue is visible, then click around its outer edge.</span>
            {geofence && <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={removeBoundary}>Remove boundary</Button>}
            <Button size="sm" icon={<MapPinned size={14} />} onClick={() => startDraw({ kind: "geofence" })}>{geofence ? "Redraw boundary" : "Draw boundary"}</Button>
          </div>
        )}
        {!drawing && cur === 3 && (
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const }}>
            <span style={{ fontSize: 12, color: C.textSub, flex: 1, minWidth: 200 }}>Add a zone (Gate, Stage, Food court…), then click its corners inside the boundary.</span>
            <Button size="sm" icon={<Plus size={14} />} onClick={() => setEdit("new")}>Add zone</Button>
          </div>
        )}
        {drawing && (
          <div role="status" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const, background: C.goldBg, border: `1px solid ${C.goldBorder}`, borderRadius: 10, padding: "8px 12px" }}>
            <PenTool size={15} color={C.gold} />
            <span style={{ fontSize: 13, color: C.text, flex: 1, minWidth: 200 }}>
              Drawing <b>{drawing.kind === "geofence" ? "event boundary" : drawing.name}</b> — click the map at each corner ({draft.length} point{draft.length === 1 ? "" : "s"})
            </span>
            <Button size="sm" variant="ghost" icon={<Undo2 size={13} />} disabled={!draft.length} onClick={() => setDraft(d => d.slice(0, -1))}>Undo</Button>
            <Button size="sm" variant="ghost" icon={<X size={13} />} onClick={() => { setDrawing(null); setDraft([]); }}>Cancel</Button>
            <Button size="sm" icon={<Check size={13} />} disabled={draft.length < 3} onClick={finishDraw}>Finish</Button>
          </div>
        )}
        <MapView height={desktop ? 480 : 340} view={view} geofence={geofence} draft={draft} viewRef={getView} focus={focus}
          zones={zones.filter(z => z.isActive && !(drawing?.kind === "zone" && drawing.id === z.id)).map((z, i) => ({ id: z.id, name: z.name, ring: parseRing(z.polygon), color: PALETTE[i % PALETTE.length] }))}
          onMapClick={drawing ? mapClick : undefined}
          onZoneClick={drawing ? undefined : id => setEdit(zones.find(z => z.id === id) ?? null)} />
      </Card>

      {zones.length === 0 ? <Card><Empty icon={<MapPinned size={32} />} title="No zones yet" sub="Add Entry Gate, Stage, Food Court… then draw each on the map" /></Card> : (
        <Card padding={0}>
          <Table>
            <Thead><Tr><Th>Zone</Th><Th>Capacity</Th>{desktop && <Th>Thresholds</Th>}{desktop && <Th>Volunteers</Th>}<Th>Shape</Th><Th>On</Th><Th></Th></Tr></Thead>
            <Tbody>
              {zones.map(z => (
                <Tr key={z.id} style={{ opacity: z.isActive ? 1 : 0.55 }}>
                  <Td><span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{z.name}</span><p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>{ZONE_TYPE_LABEL[z.type] ?? z.type} · {z._count.cameras} camera{z._count.cameras === 1 ? "" : "s"}</p></Td>
                  <Td><span style={{ fontSize: 13, fontVariantNumeric: "tabular-nums", color: z.capacity ? C.text : C.red }}>{z.capacity || "not set"}</span></Td>
                  {desktop && <Td><span style={{ fontSize: 12, color: C.textSub }}>▲ {z.amberPct}% · ■ {z.redPct}%</span></Td>}
                  {desktop && <Td><span style={{ fontSize: 12, color: C.textSub }}>{z.staffNormal} / {z.staffAmber} / {z.staffRed}</span></Td>}
                  <Td>
                    <Button size="sm" variant="ghost" icon={<PenTool size={12} />} disabled={!!drawing} onClick={() => startDraw({ kind: "zone", id: z.id, name: z.name })}>
                      {z.polygon ? "Redraw" : "Draw"}
                    </Button>
                  </Td>
                  <Td><input type="checkbox" aria-label={`${z.name} active`} checked={z.isActive} onChange={() => toggle(z)} /></Td>
                  <Td>
                    <div style={{ display: "flex", gap: 2 }}>
                      <button style={iconBtn} aria-label={`Edit ${z.name}`} onClick={() => setEdit(z)}><Pencil size={13} /></button>
                      <button style={iconBtn} aria-label={`Delete ${z.name}`} onClick={() => remove(z)}><Trash2 size={13} /></button>
                    </div>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </Card>
      )}

      {edit && <ZoneModal z={edit === "new" ? undefined : edit} onClose={() => setEdit(null)}
        onSaved={(saved, isNew) => { setEdit(null); load(); if (isNew) { toast("Zone added — now click its corners on the map", "success"); startDraw({ kind: "zone", id: saved.id, name: saved.name }); } else toast("Saved", "success"); }} />}
    </div>
  );
}

const iconBtn: React.CSSProperties = { border: "none", background: "none", cursor: "pointer", color: C.textMuted, padding: 6, borderRadius: 6, display: "flex" };

type Place = { place_id: string; display_name: string; lat: number; lon: number };

/** Venue search (Google Places, OpenStreetMap fallback) on submit only, or jump to pasted coordinates. */
function PlaceSearch({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Place[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim() || busy) return;
    const ll = parseLatLng(q);
    if (ll) { setErr(""); setRes(null); onPick(ll.lat, ll.lng); return; }
    setBusy(true);
    const r = await api<Place[]>(`/api/surveillance/geocode?q=${encodeURIComponent(q.trim())}`);
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Search failed"); setRes(null); return; }
    setErr(""); setRes(r.data);
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <form onSubmit={go} style={{ display: "flex", gap: 8 }}>
        <input style={inputSt} value={q} onChange={e => setQ(e.target.value)} placeholder="Venue name, or paste coordinates / Google Maps link" aria-label="Search venue" autoFocus />
        <Button size="sm" type="submit" icon={<Search size={14} />} loading={busy}>Search</Button>
      </form>
      {err && <p role="alert" style={{ fontSize: 12, color: C.red, margin: 0 }}>{err}</p>}
      {res && (res.length === 0
        ? <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>Not found. Open the place in <b>Google Maps</b>, right-click it and click the numbers at the top (they copy), then paste them here. Or search the town and zoom in by hand.</p>
        : <div style={{ display: "flex", flexDirection: "column", border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
            {res.map(p => (
              <button key={p.place_id} type="button" onClick={() => { onPick(p.lat, p.lon); setRes(null); }}
                style={{ textAlign: "left", padding: "8px 11px", fontSize: 12, color: C.text, background: C.surface, border: "none", borderBottom: `1px solid ${C.border}`, cursor: "pointer", fontFamily: "inherit" }}>
                {p.display_name}
              </button>
            ))}
          </div>)}
    </div>
  );
}

function ZoneModal({ z, onClose, onSaved }: { z?: Zone; onClose: () => void; onSaved: (z: Zone, isNew: boolean) => void }) {
  const [f, setF] = useState({
    name: z?.name ?? "", type: z?.type ?? "other", capacity: String(z?.capacity ?? ""), amberPct: String(z?.amberPct ?? 60), redPct: String(z?.redPct ?? 85),
    staffNormal: String(z?.staffNormal ?? 0), staffAmber: String(z?.staffAmber ?? 0), staffRed: String(z?.staffRed ?? 0), order: String(z?.order ?? 0),
  });
  const [area, setArea] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => { setF(x => ({ ...x, [k]: v })); setError(""); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const r = await api<Zone>("/api/surveillance/zones", z ? "PUT" : "POST", { ...(z && { id: z.id }), ...f });
    setSaving(false);
    if (!r.ok) { setError(r.data.error ?? "Failed"); return; }
    onSaved(r.data, !z);
  }
  const num = (k: keyof typeof f, label: string, hint?: string) => (
    <label style={{ fontSize: 11, fontWeight: 600, color: C.textSub, display: "flex", flexDirection: "column", gap: 5 }}>
      {label}<input type="number" min={0} style={inputSt} value={f[k]} onChange={e => set(k, e.target.value)} />
      {hint && <span style={{ fontWeight: 400, color: C.textMuted }}>{hint}</span>}
    </label>
  );

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <form role="dialog" aria-label={z ? "Edit zone" : "Add zone"} onSubmit={submit} onClick={e => e.stopPropagation()}
        style={{ background: C.surface, borderRadius: 16, width: "100%", maxWidth: 520, maxHeight: "90vh", overflowY: "auto", padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <p style={{ flex: 1, margin: 0, fontWeight: 700, fontSize: 14, color: C.text }}>{z ? `Edit ${z.name}` : "Add zone"}</p>
          <button type="button" onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", cursor: "pointer", color: C.textMuted, display: "flex" }}><X size={17} /></button>
        </div>
        {error && <p role="alert" style={{ fontSize: 12, color: C.red, margin: 0 }}>{error}</p>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <label style={{ fontSize: 11, fontWeight: 600, color: C.textSub, display: "flex", flexDirection: "column", gap: 5 }}>Name *<input style={inputSt} value={f.name} onChange={e => set("name", e.target.value)} required autoFocus placeholder="Stage" /></label>
          <label style={{ fontSize: 11, fontWeight: 600, color: C.textSub, display: "flex", flexDirection: "column", gap: 5 }}>Type
            <select style={inputSt} value={f.type} onChange={e => set("type", e.target.value)}>{ZONE_TYPES.map(t => <option key={t} value={t}>{ZONE_TYPE_LABEL[t]}</option>)}</select>
          </label>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, alignItems: "start" }}>
          {num("capacity", "Safe capacity (people) *")}
          <label style={{ fontSize: 11, fontWeight: 600, color: C.textSub, display: "flex", flexDirection: "column", gap: 5 }}>
            or from area (m²)
            <input type="number" min={0} style={inputSt} value={area} onChange={e => { setArea(e.target.value); if (Number(e.target.value) > 0) set("capacity", String(Math.round(Number(e.target.value) * 2))); }} />
            <span style={{ fontWeight: 400, color: C.textMuted }}>2 people/m² comfortable; 4+/m² is dangerous</span>
          </label>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
          {num("amberPct", "Busy (▲) at %")}
          {num("redPct", "Critical (■) at %")}
          {num("order", "Order")}
        </div>
        <p style={{ fontSize: 12, fontWeight: 700, color: C.text, margin: "4px 0 -6px" }}>Volunteers needed</p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
          {num("staffNormal", "Normal")}
          {num("staffAmber", "When busy")}
          {num("staffRed", "When critical")}
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" type="button" onClick={onClose}>Cancel</Button>
          <Button size="sm" type="submit" loading={saving}>{z ? "Save" : "Add & draw on map"}</Button>
        </div>
      </form>
    </div>
  );
}
