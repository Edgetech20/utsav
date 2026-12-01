"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Car, ParkingSquare, Inbox, MapPin } from "lucide-react";
import { C, Card, PageHeader, StatCard, Spinner, Empty, Badge } from "@/app/admin/dashboard/ui";
import { VTYPES, CATEGORY_LABEL, type VType } from "@/lib/parking";
import { api, capOf, typeLabel, type LotsData, type Lot } from "./shared";

/** One type row: solid = inside now, light = expected (allotted, not yet in), track = capacity. */
function TypeRow({ lot, t }: { lot: Lot; t: VType }) {
  const cap = capOf(lot, t);
  if (!cap && !lot.held[t]) return null;
  const inside = lot.inside[t], held = lot.held[t], expected = Math.max(0, held - inside);
  const free = cap - held;
  const tone = free <= 0 ? C.red : free / cap <= 0.15 ? C.orange : C.green;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "92px 1fr auto", alignItems: "center", gap: 10 }}>
      <span style={{ fontSize: 12, color: C.textSub }}>{typeLabel(t)}</span>
      <div style={{ height: 10, background: C.borderLight, borderRadius: 99, overflow: "hidden", display: "flex" }} aria-hidden>
        <div style={{ width: `${cap ? (inside / cap) * 100 : 0}%`, background: tone }} />
        <div style={{ width: `${cap ? (expected / cap) * 100 : 0}%`, background: tone, opacity: 0.35 }} />
      </div>
      <span style={{ fontSize: 13, fontWeight: 700, color: free <= 0 ? C.red : C.text, fontVariantNumeric: "tabular-nums", minWidth: 128, textAlign: "right" }}>
        {inside} in{expected ? ` · ${expected} due` : ""} / {cap}
        {free <= 0 && <span style={{ fontSize: 10, marginLeft: 6, letterSpacing: "0.06em" }}>FULL</span>}
      </span>
    </div>
  );
}

export default function ParkingBoard() {
  const [data, setData] = useState<LotsData | null>(null);
  const [pending, setPending] = useState(0);
  const [at, setAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    const [l, v] = await Promise.all([
      api<LotsData>("/api/parking/lots"),
      api<{ counts: Record<string, number> }>("/api/parking/vehicles?status=pending"),
    ]);
    if (l.ok) { setData(l.data); setAt(new Date()); }
    if (v.ok) setPending(v.data.counts.pending ?? 0);
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);

  if (!data) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div>;

  const lots = data.lots.filter(l => l.isActive);
  const sum = (f: (l: Lot, t: VType) => number) => lots.reduce((s, l) => s + VTYPES.reduce((a, t) => a + f(l, t), 0), 0);
  const inside = sum((l, t) => l.inside[t]), cap = sum((l, t) => capOf(l, t)), held = sum((l, t) => l.held[t]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader title="Live board" sub={at ? `Updates every 10 s · last ${at.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : undefined} />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 16 }}>
        <StatCard label="Vehicles inside" value={inside} icon={<Car size={18} />} accent={C.green} accentBg={C.greenBg} />
        <StatCard label="Spaces free" value={cap - held} sub={`of ${cap} · ${held - inside} more expected`} icon={<ParkingSquare size={18} />} accent={C.blue} accentBg={C.blueBg} />
        <Link href="/parking/vehicles?status=pending" style={{ textDecoration: "none" }}>
          <StatCard label="Waiting for a lot" value={pending} sub="Click to assign" icon={<Inbox size={18} />} accent={C.orange} accentBg={C.orangeBg} />
        </Link>
      </div>

      {lots.length === 0 ? (
        <Card><Empty icon={<ParkingSquare size={32} />} title="No parking lots yet" sub="Add lots and their capacity under Manage → Lots" /></Card>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: 16 }}>
          {lots.map(l => {
            const full = VTYPES.every(t => capOf(l, t) === 0 || l.held[t] >= capOf(l, t));
            return (
              <Card key={l.id} style={{ display: "flex", flexDirection: "column", gap: 12, borderColor: full ? "#FECACA" : undefined }}>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" as const }}>
                      <h2 style={{ fontSize: 15, fontWeight: 700, color: C.text, margin: 0 }}>{l.name}</h2>
                      {l.reservedFor && <Badge variant="gold">{CATEGORY_LABEL[l.reservedFor]} only</Badge>}
                      {full && <Badge variant="red">Full</Badge>}
                      {!l.tracking && <Badge variant="gray">No gate tracking</Badge>}
                    </div>
                    {(l.address || l.nearBuilding) && (
                      <p style={{ fontSize: 11, color: C.textMuted, margin: "3px 0 0" }}>
                        {[l.address, l.nearBuilding && `near ${l.nearBuilding.name}`].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </div>
                  {l.mapUrl && <a href={l.mapUrl} target="_blank" rel="noopener noreferrer" aria-label={`Map for ${l.name}`} style={{ color: C.textMuted, display: "flex", padding: 4 }}><MapPin size={15} /></a>}
                </div>
                {VTYPES.map(t => <TypeRow key={t} lot={l} t={t} />)}
              </Card>
            );
          })}
        </div>
      )}
      <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>Solid bar = parked now · light bar = assigned but not arrived yet. A lot shows FULL when every space is parked or promised.</p>
    </div>
  );
}
