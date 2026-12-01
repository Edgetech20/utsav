"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { BedDouble, Inbox, Users, DoorOpen, Accessibility, RefreshCw } from "lucide-react";
import { C, Card, PageHeader, StatCard, Spinner, Empty, Button } from "@/app/admin/dashboard/ui";
import { useCampUser } from "@/app/camp/(auth)/CampNav";
import { accCan } from "./AccNav";
import { api, GENDER_LABEL, type RoomsData, type Room } from "./shared";
import type { Gender } from "@/lib/accommodation";

const GENDER_COLOR: Record<Gender, string> = { male: "#2563EB", female: "#DB2777", family: "#7C3AED", any: "#64748B" };

function RoomTile({ r }: { r: Room }) {
  const free = r.beds - r.used;
  const pct = r.used / r.beds;
  const bar = pct >= 1 ? C.red : pct >= 0.75 ? C.orange : C.green;
  return (
    <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: "10px 12px", background: C.surface, opacity: r.isActive ? 1 : 0.45, display: "flex", flexDirection: "column", gap: 6, minHeight: 92 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 15, fontWeight: 800, color: C.text, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
        {r.accessible && <Accessibility size={13} color={C.textSub} aria-label="Accessible" />}
        <span style={{ fontSize: 10, fontWeight: 700, color: GENDER_COLOR[r.gender], border: `1px solid ${GENDER_COLOR[r.gender]}40`, borderRadius: 20, padding: "1px 7px" }}>{GENDER_LABEL[r.gender]}</span>
      </div>
      <div style={{ height: 6, background: C.borderLight, borderRadius: 99, overflow: "hidden" }} aria-hidden>
        <div style={{ width: `${Math.min(100, pct * 100)}%`, height: "100%", background: bar }} />
      </div>
      <p style={{ fontSize: 12, color: C.textSub, margin: 0, fontVariantNumeric: "tabular-nums" }}>
        <strong style={{ color: C.text }}>{r.used}/{r.beds}</strong> beds · {free > 0 ? `${free} free` : "full"}{r.type ? ` · ${r.type.name}` : ""}
      </p>
      {r.guests.length > 0 && (
        <p style={{ fontSize: 11, color: C.textMuted, margin: 0, lineHeight: 1.4 }}>
          {r.guests.map(g => `${g.name} (${g.beds})`).join(", ")}
        </p>
      )}
    </div>
  );
}

export default function RoomsDashboard() {
  const user = useCampUser();
  const [data,    setData]    = useState<RoomsData | null>(null);
  const [pending, setPending] = useState(0);
  const [bld,     setBld]     = useState("");
  const [gender,  setGender]  = useState("");
  const [freeOnly, setFreeOnly] = useState(false);

  const load = useCallback(async () => {
    const [rooms, reqs] = await Promise.all([
      api<RoomsData>("/api/accommodation/rooms"),
      api<{ counts: Record<string, number> }>("/api/accommodation/requests?status=pending"),
    ]);
    if (rooms.ok) setData(rooms.data);
    if (reqs.ok) setPending(reqs.data.counts.pending ?? 0);
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

  if (!data) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div>;

  const active = data.rooms.filter(r => r.isActive);
  const total = active.reduce((s, r) => s + r.beds, 0);
  const used  = active.reduce((s, r) => s + r.used, 0);
  const guestsIn = active.reduce((s, r) => s + r.guests.filter(g => g.status === "checked_in").reduce((a, g) => a + g.beds, 0), 0);
  const shown = data.rooms.filter(r =>
    (!bld || r.buildingId === Number(bld)) && (!gender || r.gender === gender) && (!freeOnly || (r.isActive && r.used < r.beds)));

  const sel: React.CSSProperties = { padding: "7px 11px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text, background: C.surface, fontFamily: "inherit" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader title="Rooms" sub="Live occupancy across all buildings" actions={
        <Button variant="ghost" size="sm" icon={<RefreshCw size={13} />} onClick={load}>Refresh</Button>
      } />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 16 }}>
        <StatCard label="Beds free" value={total - used} sub={`of ${total} beds`} icon={<BedDouble size={18} />} accent={C.green} accentBg={C.greenBg} />
        <StatCard label="Beds taken" value={used} sub={total ? `${Math.round((used / total) * 100)}% occupied` : undefined} icon={<DoorOpen size={18} />} accent={C.blue} accentBg={C.blueBg} />
        <StatCard label="Guests checked in" value={guestsIn} icon={<Users size={18} />} accent={C.purple} accentBg={C.purpleBg} />
        <Link href="/accommodation/requests?status=pending" style={{ textDecoration: "none" }}>
          <StatCard label="Requests pending" sub={accCan(user, "allocate") ? "Click to assign rooms" : undefined} value={pending} icon={<Inbox size={18} />} accent={C.orange} accentBg={C.orangeBg} />
        </Link>
      </div>

      <Card style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" as const }}>
        <select aria-label="Building" style={sel} value={bld} onChange={e => setBld(e.target.value)}>
          <option value="">All buildings</option>
          {data.buildings.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <select aria-label="Room gender" style={sel} value={gender} onChange={e => setGender(e.target.value)}>
          <option value="">All room types</option>
          {Object.entries(GENDER_LABEL).map(([k, v]) => <option key={k} value={k}>{v} rooms</option>)}
        </select>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: C.textSub, cursor: "pointer" }}>
          <input type="checkbox" checked={freeOnly} onChange={e => setFreeOnly(e.target.checked)} /> Free beds only
        </label>
      </Card>

      {data.rooms.length === 0 ? (
        <Card><Empty icon={<BedDouble size={32} />} title="No rooms yet" sub={accCan(user, "manage") ? "Add buildings and rooms under Manage → Buildings & Rooms" : "An admin needs to add rooms first"} /></Card>
      ) : data.buildings.filter(b => shown.some(r => r.buildingId === b.id)).map(b => {
        const rs = shown.filter(r => r.buildingId === b.id);
        const all = data.rooms.filter(r => r.buildingId === b.id && r.isActive);
        const bt = all.reduce((s, r) => s + r.beds, 0), bu = all.reduce((s, r) => s + r.used, 0);
        return (
          <Card key={b.id} style={{ opacity: b.isActive ? 1 : 0.55 }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 14, flexWrap: "wrap" as const }}>
              <h2 style={{ fontSize: 15, fontWeight: 700, color: C.text, margin: 0 }}>{b.name}</h2>
              <span style={{ fontSize: 12, color: C.textSub, fontVariantNumeric: "tabular-nums" }}>{bu}/{bt} beds · {bt - bu} free</span>
              {b.address && <span style={{ fontSize: 12, color: C.textMuted }}>{b.address}</span>}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 10 }}>
              {rs.map(r => <RoomTile key={r.id} r={r} />)}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
