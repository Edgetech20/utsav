"use client";

import { useEffect, useState, useCallback } from "react";
import { Plus, Pencil, X, ParkingSquare } from "lucide-react";
import { C, Card, PageHeader, Button, Spinner, Empty, Table, Thead, Tbody, Th, Td, Tr, Badge } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { CATEGORIES, CATEGORY_LABEL } from "@/lib/parking";
import { api, type Lot, type LotsData } from "../shared";

const inputSt: React.CSSProperties = {
  padding: "8px 11px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text,
  background: C.surface, outline: "none", fontFamily: "inherit", width: "100%", boxSizing: "border-box",
};
const Field = ({ label, id, children }: { label: string; id: string; children: React.ReactNode }) => (
  <div>
    <label htmlFor={id} style={{ fontSize: 11, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.06em", display: "block", marginBottom: 5 }}>{label}</label>
    {children}
  </div>
);

function LotModal({ lot, buildings, onClose, onDone }: { lot?: Lot; buildings: LotsData["buildings"]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({
    name: lot?.name ?? "", address: lot?.address ?? "", mapUrl: lot?.mapUrl ?? "", contactName: lot?.contactName ?? "", contactPhone: lot?.contactPhone ?? "",
    cap2w: String(lot?.cap2w ?? 0), capCar: String(lot?.capCar ?? 0), capBus: String(lot?.capBus ?? 0),
    reservedFor: lot?.reservedFor ?? "", nearBuildingId: lot?.nearBuildingId ? String(lot.nearBuildingId) : "",
    tracking: lot?.tracking ?? true, order: String(lot?.order ?? 0),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string | boolean) => { setF(x => ({ ...x, [k]: v })); setError(""); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const r = await api("/api/parking/lots", lot ? "PUT" : "POST", { ...(lot && { id: lot.id }), ...f });
    setSaving(false);
    if (!r.ok) { setError(r.data.error ?? "Failed"); return; }
    onDone();
  }

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <div role="dialog" aria-label={lot ? "Edit lot" : "Add lot"} style={{ background: C.surface, borderRadius: 16, width: "100%", maxWidth: 500, boxShadow: "0 24px 64px rgba(0,0,0,0.18)", maxHeight: "90vh", overflowY: "auto" }} onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: `1px solid ${C.border}` }}>
          <p style={{ fontWeight: 700, fontSize: 14, color: C.text, margin: 0 }}>{lot ? "Edit lot" : "Add parking lot"}</p>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", cursor: "pointer", color: C.textMuted, display: "flex", padding: 4 }}><X size={17} /></button>
        </div>
        <form onSubmit={submit} style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
          {error && <p role="alert" style={{ fontSize: 12, color: C.red, margin: 0 }}>{error}</p>}
          <Field label="Name *" id="l-name"><input id="l-name" style={inputSt} value={f.name} onChange={e => set("name", e.target.value)} placeholder="Field A" required autoFocus /></Field>
          <div>
            <p style={{ fontSize: 11, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.06em", margin: "0 0 5px" }}>Capacity</p>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
              {([["cap2w", "2-wheelers"], ["capCar", "Cars"], ["capBus", "Buses"]] as const).map(([k, l]) => (
                <Field key={k} label={l} id={`l-${k}`}><input id={`l-${k}`} style={inputSt} type="number" min={0} value={f[k]} onChange={e => set(k, e.target.value)} /></Field>
              ))}
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Reserved for" id="l-res"><select id="l-res" style={inputSt} value={f.reservedFor} onChange={e => set("reservedFor", e.target.value)}>
              <option value="">Anyone (general)</option>
              {CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABEL[c]} only</option>)}
            </select></Field>
            <Field label="Near accommodation" id="l-near"><select id="l-near" style={inputSt} value={f.nearBuildingId} onChange={e => set("nearBuildingId", e.target.value)}>
              <option value="">—</option>
              {buildings.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select></Field>
          </div>
          <Field label="Address" id="l-addr"><input id="l-addr" style={inputSt} value={f.address} onChange={e => set("address", e.target.value)} /></Field>
          <Field label="Google Maps link" id="l-map"><input id="l-map" style={inputSt} value={f.mapUrl} onChange={e => set("mapUrl", e.target.value)} placeholder="https://maps.app.goo.gl/…" /></Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 90px", gap: 12 }}>
            <Field label="Contact" id="l-cn"><input id="l-cn" style={inputSt} value={f.contactName} onChange={e => set("contactName", e.target.value)} /></Field>
            <Field label="Phone" id="l-cp"><input id="l-cp" style={inputSt} type="tel" value={f.contactPhone} onChange={e => set("contactPhone", e.target.value)} /></Field>
            <Field label="Order" id="l-ord"><input id="l-ord" style={inputSt} type="number" min={0} value={f.order} onChange={e => set("order", e.target.value)} /></Field>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.text, cursor: "pointer" }}>
            <input type="checkbox" checked={f.tracking} onChange={e => set("tracking", e.target.checked)} /> Gate volunteers mark vehicles in / out here
          </label>
          <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>Auto-assign: reserved lots first for their category, then guests to the lot near their accommodation, then general lots by order (lowest first).</p>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="ghost" size="sm" type="button" onClick={onClose}>Cancel</Button>
            <Button size="sm" type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function LotsPage() {
  const { toast } = useToast();
  const [data, setData] = useState<LotsData | null>(null);
  const [modal, setModal] = useState<Lot | "new" | null>(null);

  const load = useCallback(async () => {
    const r = await api<LotsData>("/api/parking/lots");
    if (r.ok) setData(r.data);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function toggle(l: Lot) {
    const r = await api("/api/parking/lots", "PUT", { id: l.id, isActive: !l.isActive });
    if (!r.ok) { toast(r.data.error ?? "Failed", "error"); return; }
    load();
  }

  if (!data) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div>;

  const num = (n: number) => <span style={{ fontSize: 13, fontVariantNumeric: "tabular-nums", color: n ? C.text : C.textMuted }}>{n}</span>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <PageHeader title="Parking lots" sub="Capacity per vehicle type, reservations and links to accommodation" actions={
        <Button size="sm" icon={<Plus size={14} />} onClick={() => setModal("new")}>Add lot</Button>
      } />
      {data.lots.length === 0 ? (
        <Card><Empty icon={<ParkingSquare size={32} />} title="No lots yet" sub="Add each parking area with how many 2-wheelers, cars and buses it holds" /></Card>
      ) : (
        <Card padding={0}>
          <Table>
            <Thead><Tr><Th>Lot</Th><Th>2W</Th><Th>Cars</Th><Th>Buses</Th><Th>For</Th><Th>Assigned</Th><Th>Active</Th><Th></Th></Tr></Thead>
            <Tbody>
              {data.lots.map(l => (
                <Tr key={l.id} style={{ opacity: l.isActive ? 1 : 0.55 }}>
                  <Td>
                    <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{l.name}</span>
                    <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>
                      {[l.nearBuilding && `near ${l.nearBuilding.name}`, !l.tracking && "no gate tracking", l.address].filter(Boolean).join(" · ") || "—"}
                    </p>
                  </Td>
                  <Td>{num(l.cap2w)}</Td><Td>{num(l.capCar)}</Td><Td>{num(l.capBus)}</Td>
                  <Td>{l.reservedFor ? <Badge variant="gold">{CATEGORY_LABEL[l.reservedFor]}</Badge> : <span style={{ fontSize: 12, color: C.textMuted }}>Anyone</span>}</Td>
                  <Td>{num(l.held["2w"] + l.held.car + l.held.bus)}</Td>
                  <Td><input type="checkbox" aria-label={`${l.name} active`} checked={l.isActive} onChange={() => toggle(l)} /></Td>
                  <Td><button aria-label={`Edit ${l.name}`} onClick={() => setModal(l)} style={{ border: "none", background: "none", cursor: "pointer", color: C.textMuted, padding: 6, display: "flex" }}><Pencil size={13} /></button></Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </Card>
      )}
      {modal && <LotModal lot={modal === "new" ? undefined : modal} buildings={data.buildings} onClose={() => setModal(null)} onDone={() => { setModal(null); toast("Saved", "success"); load(); }} />}
    </div>
  );
}
