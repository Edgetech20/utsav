"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { Wand2, Send, Printer, Undo2, Ban, Plus, X, Pencil, ParkingSquare, AlertTriangle, RotateCcw, Car, Download, ExternalLink } from "lucide-react";
import { C, Card, Button, Search, Spinner, Empty, Table, Thead, Tbody, Th, Td, Tr, useDesktop } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { useCampUser } from "@/app/camp/(auth)/CampNav";
import { VTYPES, CATEGORIES, CATEGORY_LABEL, PSTATUSES, type PStatus, type VType, type Category } from "@/lib/parking";
import { parkCan } from "../ParkNav";
import { api, capOf, typeLabel, printStickers, StatusBadge, CategoryBadge, STATUS_META, type Vehicle, type LotsData } from "../shared";

const inputSt: React.CSSProperties = {
  padding: "8px 11px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text,
  background: C.surface, outline: "none", fontFamily: "inherit", width: "100%", boxSizing: "border-box",
};
const Label = ({ t, htmlFor }: { t: string; htmlFor: string }) => (
  <label htmlFor={htmlFor} style={{ fontSize: 11, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.06em", display: "block", marginBottom: 5 }}>{t}</label>
);
const iconBtn: React.CSSProperties = { border: "none", background: "none", cursor: "pointer", color: C.textMuted, padding: 6, borderRadius: 6, display: "flex" };

function Modal({ title, sub, onClose, children, width = 460 }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode; width?: number }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <div role="dialog" aria-label={title} style={{ background: C.surface, borderRadius: 16, width: "100%", maxWidth: width, boxShadow: "0 24px 64px rgba(0,0,0,0.18)", maxHeight: "90vh", overflowY: "auto" }} onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: `1px solid ${C.border}` }}>
          <div>
            <p style={{ fontWeight: 700, fontSize: 14, color: C.text, margin: 0 }}>{title}</p>
            {sub && <p style={{ fontSize: 12, color: C.textMuted, margin: "2px 0 0" }}>{sub}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" style={iconBtn}><X size={17} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

type Vol = { id: number; code: string; name: string; mobile: string; department: { name: string } };

function VehicleModal({ v, onClose, onSaved }: { v?: Vehicle; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    category: v?.category ?? "staff" as Category, type: v?.type ?? "car" as VType, number: v?.number ?? "",
    ownerName: v?.ownerName ?? "", mobile: v?.mobile ?? "", notes: v?.notes ?? "", volunteerId: v?.volunteerId ? String(v.volunteerId) : "",
  });
  const [vols, setVols] = useState<Vol[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, val: string) => { setF(x => ({ ...x, [k]: val })); setError(""); };

  useEffect(() => { if (f.category === "staff" && !vols.length) api<Vol[]>("/api/parking/vehicles?volunteers=1").then(r => r.ok && setVols(r.data)); }, [f.category, vols.length]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const r = await api("/api/parking/vehicles", v ? "PUT" : "POST", { ...(v && { id: v.id }), ...f, volunteerId: f.volunteerId || null });
    setSaving(false);
    if (!r.ok) { setError(r.data.error ?? "Failed"); return; }
    onSaved();
  }

  return (
    <Modal title={v ? "Edit vehicle" : "Add vehicle"} sub={v ? undefined : "Staff, VIP or any vehicle — guests come in automatically from Accommodation"} onClose={onClose}>
      <form onSubmit={submit} style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
        {error && <div role="alert" style={{ background: C.redBg, border: "1px solid #FECACA", borderRadius: 8, padding: "10px 14px", fontSize: 13, color: C.red }}>{error}</div>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div><Label t="Category" htmlFor="v-cat" /><select id="v-cat" style={inputSt} value={f.category} onChange={e => set("category", e.target.value)}>
            {CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select></div>
          <div><Label t="Vehicle type" htmlFor="v-type" /><select id="v-type" style={inputSt} value={f.type} onChange={e => set("type", e.target.value)}>
            {VTYPES.map(t => <option key={t} value={t}>{typeLabel(t)}</option>)}
          </select></div>
        </div>
        {f.category === "staff" && vols.length > 0 && (
          <div><Label t="Volunteer (fills name & mobile)" htmlFor="v-vol" /><select id="v-vol" style={inputSt} value={f.volunteerId} onChange={e => {
            const vol = vols.find(x => x.id === Number(e.target.value));
            setF(x => ({ ...x, volunteerId: e.target.value, ...(vol && { ownerName: vol.name, mobile: vol.mobile }) }));
          }}>
            <option value="">— Not a listed volunteer —</option>
            {vols.map(x => <option key={x.id} value={x.id}>{x.code} · {x.name} ({x.department.name})</option>)}
          </select></div>
        )}
        <div><Label t="Vehicle number" htmlFor="v-num" /><input id="v-num" style={{ ...inputSt, textTransform: "uppercase", letterSpacing: 1 }} value={f.number} onChange={e => set("number", e.target.value)} placeholder="AS01AB1234" /></div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div><Label t="Owner name *" htmlFor="v-own" /><input id="v-own" style={inputSt} value={f.ownerName} onChange={e => set("ownerName", e.target.value)} required /></div>
          <div><Label t="Mobile (for pass)" htmlFor="v-mob" /><input id="v-mob" style={inputSt} type="tel" value={f.mobile} onChange={e => set("mobile", e.target.value)} /></div>
        </div>
        <div><Label t="Notes" htmlFor="v-notes" /><input id="v-notes" style={inputSt} value={f.notes} onChange={e => set("notes", e.target.value)} /></div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" type="button" onClick={onClose}>Cancel</Button>
          <Button size="sm" type="submit" loading={saving}>{v ? "Save" : "Add vehicle"}</Button>
        </div>
      </form>
    </Modal>
  );
}

function AssignModal({ v, lots, onClose, onSaved }: { v: Vehicle; lots: LotsData; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState("");
  const options = lots.lots.filter(l => l.isActive).map(l => {
    const own = v.lotId === l.id && ["proposed", "allotted", "in"].includes(v.status) ? 1 : 0;
    return { l, free: capOf(l, v.type) - l.held[v.type] + own };
  }).filter(o => capOf(o.l, v.type) > 0).sort((a, b) => Number(b.l.reservedFor === v.category) - Number(a.l.reservedFor === v.category) || b.free - a.free);

  async function pick(lotId: number) {
    setBusy(lotId); setError("");
    const r = await api("/api/parking/vehicles", "PATCH", { action: "assign", id: v.id, lotId });
    setBusy(null);
    if (!r.ok) { setError(r.data.error ?? "Failed"); return; }
    onSaved();
  }

  return (
    <Modal title={v.lotId ? "Move to another lot" : "Assign lot"} sub={`${v.number ?? "No number"} · ${typeLabel(v.type)} · ${CATEGORY_LABEL[v.category]}`} onClose={onClose}>
      <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 8 }}>
        {options.length === 0 && <p style={{ fontSize: 13, color: C.textMuted, margin: 0 }}>No lot takes {typeLabel(v.type)}s.</p>}
        {options.map(({ l, free }) => {
          const otherReserved = l.reservedFor && l.reservedFor !== v.category;
          return (
            <button key={l.id} disabled={free <= 0 || busy !== null} onClick={() => pick(l.id)} style={{
              display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 9, textAlign: "left",
              border: `1px solid ${v.lotId === l.id ? C.goldBorder : C.border}`, background: v.lotId === l.id ? C.goldBg : C.surface,
              cursor: free > 0 ? "pointer" : "not-allowed", opacity: free > 0 ? 1 : 0.5, fontFamily: "inherit",
            }}>
              <ParkingSquare size={16} color={C.textSub} />
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: 13, fontWeight: 600, color: C.text, margin: 0 }}>{l.name}{v.lotId === l.id ? " (current)" : ""}</p>
                <p style={{ fontSize: 11, color: otherReserved ? C.orange : C.textMuted, margin: 0 }}>
                  {free > 0 ? `${free} ${typeLabel(v.type)} space${free === 1 ? "" : "s"} free` : "Full"}
                  {l.reservedFor ? ` · reserved for ${CATEGORY_LABEL[l.reservedFor]}` : ""}
                  {l.nearBuilding ? ` · near ${l.nearBuilding.name}` : ""}
                </p>
              </div>
              {busy === l.id && <Spinner size={14} />}
            </button>
          );
        })}
        {error && <p role="alert" style={{ fontSize: 12, color: C.red, margin: 0 }}>{error}</p>}
      </div>
    </Modal>
  );
}

export default function VehiclesPage() {
  const user = useCampUser();
  const desktop = useDesktop();
  const { toast } = useToast();
  const canAlloc = parkCan(user, "allocate");
  const [status,  setStatus]  = useState<"" | PStatus>("");
  const [q,       setQ]       = useState("");
  const [rows,    setRows]    = useState<Vehicle[] | null>(null);
  const [counts,  setCounts]  = useState<Record<string, number>>({});
  const [lots,    setLots]    = useState<LotsData | null>(null);
  const [sel,     setSel]     = useState<Set<number>>(new Set());
  const [busy,    setBusy]    = useState("");
  const [editing, setEditing] = useState<Vehicle | "new" | null>(null);
  const [assign,  setAssign]  = useState<Vehicle | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectWa,   setRejectWa]   = useState(false);
  const [eventTitle, setEventTitle] = useState("");

  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get("status");
    if (s && (PSTATUSES as readonly string[]).includes(s)) setStatus(s as PStatus);
    api<Record<string, string>>("/api/parking/settings").then(r => setEventTitle(r.data.event_title ?? ""));
  }, []);

  const load = useCallback(async () => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    if (q) p.set("q", q);
    const [r, l] = await Promise.all([
      api<{ rows: Vehicle[]; counts: Record<string, number>; imported: number }>(`/api/parking/vehicles?${p}`),
      api<LotsData>("/api/parking/lots"),
    ]);
    if (r.ok) {
      setRows(r.data.rows); setCounts(r.data.counts);
      if (r.data.imported) toast(`${r.data.imported} guest vehicle${r.data.imported > 1 ? "s" : ""} added from Accommodation`, "success");
    }
    if (l.ok) setLots(l.data);
  }, [status, q, toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setSel(new Set()); }, [status, q]);

  const selected = useMemo(() => (rows ?? []).filter(r => sel.has(r.id)), [rows, sel]);
  const has = (...st: PStatus[]) => selected.some(r => st.includes(r.status));

  async function act(action: string, extra: object = {}, ids = [...sel]) {
    setBusy(action);
    const r = await api<{ updated?: number; sent?: number; assigned?: number; noFit?: number }>("/api/parking/vehicles", "PATCH", { action, ids, ...extra });
    setBusy("");
    if (!r.ok) { toast(r.data.error ?? "Failed", "error"); return; }
    const d = r.data;
    toast(action === "auto" ? `${d.assigned} assigned${d.noFit ? ` · ${d.noFit} have no space` : ""}` : `${d.updated} updated${d.sent ? ` · ${d.sent} WhatsApp queued` : ""}`, "success");
    setSel(new Set());
    load();
  }

  function exportCsv() {
    const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["Number", "Type", "Category", "Owner", "Mobile", "Lot", "Status", "Pass code", "Notes"];
    const lines = (rows ?? []).map(v => [v.number, typeLabel(v.type), CATEGORY_LABEL[v.category], v.ownerName, v.mobile, v.lot?.name, STATUS_META[v.status].label, v.passCode, v.notes].map(cell).join(","));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + [head.map(cell).join(","), ...lines].join("\n")], { type: "text/csv" }));
    a.download = `parking-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  const all = Object.values(counts).reduce((s, n) => s + n, 0);
  const tab = (k: "" | PStatus, label: string, n: number) => (
    <button key={k || "all"} onClick={() => setStatus(k)} style={{
      padding: "6px 12px", borderRadius: 20, fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" as const,
      border: `1px solid ${status === k ? C.goldBorder : C.border}`, background: status === k ? C.goldBg : C.surface,
      color: status === k ? C.gold : C.textSub, fontWeight: status === k ? 700 : 500,
    }}>{label} <span style={{ fontVariantNumeric: "tabular-nums", opacity: 0.8 }}>{n}</span></button>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Card style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" as const }}>
          <div style={{ flexShrink: 0 }}>
            <h1 style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0, lineHeight: 1.2 }}>Vehicles</h1>
            <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>Guests from Accommodation, staff, VIPs and walk-ins</p>
          </div>
          <div style={{ flex: 1, minWidth: 180 }}><Search value={q} onChange={e => setQ(e.target.value)} placeholder="Number, owner, mobile…" width="100%" /></div>
          <Button size="sm" variant="ghost" icon={<Download size={14} />} onClick={exportCsv} disabled={!rows?.length}>CSV</Button>
          {canAlloc && <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => setEditing("new")}>Add vehicle</Button>}
          {canAlloc && (
            <Button size="sm" icon={<Wand2 size={14} />} loading={busy === "auto"} disabled={!counts.pending} onClick={() => act("auto", {}, [])}>
              Auto-assign pending{counts.pending ? ` (${counts.pending})` : ""}
            </Button>
          )}
        </div>
        <div style={{ display: "flex", gap: 6, overflowX: "auto" as const }}>
          {tab("", "All", all)}
          {PSTATUSES.map(s => tab(s, STATUS_META[s].label, counts[s] ?? 0))}
        </div>
      </Card>

      {canAlloc && selected.length > 0 && (
        <Card style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const, padding: "10px 14px", background: C.goldBg, borderColor: C.goldBorder }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: C.text, marginRight: 6 }}>{selected.length} selected</span>
          {has("proposed", "allotted") && <Button size="sm" icon={<Send size={13} />} loading={busy === "confirm"} onClick={() => act("confirm")}>Confirm &amp; send pass</Button>}
          {has("proposed", "allotted", "in", "out") && <Button size="sm" variant="ghost" icon={<Printer size={13} />} onClick={() => printStickers(selected.filter(v => v.lot), eventTitle)}>Print stickers</Button>}
          {has("proposed", "allotted") && <Button size="sm" variant="ghost" icon={<Undo2 size={13} />} loading={busy === "unassign"} onClick={() => act("unassign")}>Unassign</Button>}
          {has("pending", "proposed", "allotted") && <Button size="sm" variant="danger" icon={<Ban size={13} />} onClick={() => setRejectOpen(true)}>Reject</Button>}
          {has("rejected") && <Button size="sm" variant="ghost" icon={<RotateCcw size={13} />} loading={busy === "reopen"} onClick={() => act("reopen")}>Reopen</Button>}
          <button onClick={() => setSel(new Set())} style={{ marginLeft: "auto", border: "none", background: "none", color: C.textSub, fontSize: 12, cursor: "pointer" }}>Clear</button>
        </Card>
      )}

      {rows === null ? (
        <Card><div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div></Card>
      ) : rows.length === 0 ? (
        <Card><Empty icon={<Car size={32} />} title={q ? "No vehicles match" : "No vehicles here"} sub={!q && !status ? "Guests who said 'own vehicle' in Accommodation appear here; add staff/VIP with Add vehicle" : undefined} /></Card>
      ) : (
        <Card padding={0}>
          <Table>
            <Thead>
              <Tr>
                {canAlloc && (
                  <Th style={{ width: 36 }}><input type="checkbox" aria-label="Select all" checked={rows.every(r => sel.has(r.id))} onChange={e => setSel(e.target.checked ? new Set(rows.map(r => r.id)) : new Set())} /></Th>
                )}
                <Th>Vehicle</Th><Th>Owner</Th>{desktop && <Th>Category</Th>}<Th>Lot</Th><Th>Status</Th><Th></Th>
              </Tr>
            </Thead>
            <Tbody>
              {rows.map(v => (
                <Tr key={v.id} style={{ background: sel.has(v.id) ? "#FFFDF7" : undefined }}>
                  {canAlloc && <Td><input type="checkbox" aria-label={`Select ${v.number ?? v.ownerName}`} checked={sel.has(v.id)} onChange={() => setSel(s => { const n = new Set(s); if (n.has(v.id)) n.delete(v.id); else n.add(v.id); return n; })} /></Td>}
                  <Td>
                    <span style={{ fontSize: 14, fontWeight: 800, color: v.number ? C.text : C.orange, letterSpacing: 0.5 }}>{v.number ?? "No number"}</span>
                    <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>{typeLabel(v.type)}</p>
                  </Td>
                  <Td>
                    <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{v.ownerName}</span>
                    <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>
                      {v.mobile ?? "no mobile"}
                      {v.accRequest?.allotments[0] && ` · stays at ${v.accRequest.allotments[0].room.building.name}`}
                    </p>
                    {v.notes && <p style={{ fontSize: 11, color: C.orange, margin: 0 }}>{v.notes}</p>}
                  </Td>
                  {desktop && <Td><CategoryBadge c={v.category} /></Td>}
                  <Td>
                    {v.lot ? <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{v.lot.name}</span>
                      : v.noFit && v.status === "pending"
                        ? <span style={{ fontSize: 11, fontWeight: 700, color: C.orange, display: "inline-flex", alignItems: "center", gap: 4 }}><AlertTriangle size={12} /> No space</span>
                        : <span style={{ fontSize: 12, color: C.textMuted }}>—</span>}
                  </Td>
                  <Td>
                    <StatusBadge s={v.status} />
                    {v.status === "allotted" && v.notifiedAt && <p style={{ fontSize: 10, color: C.textMuted, margin: "3px 0 0" }}>Pass sent</p>}
                  </Td>
                  <Td>
                    <div style={{ display: "flex", gap: 2 }}>
                      {canAlloc && ["pending", "proposed", "allotted", "in"].includes(v.status) && (
                        <button onClick={() => setAssign(v)} title={v.lot ? "Move" : "Assign lot"} aria-label={`Assign lot for ${v.number ?? v.ownerName}`} style={iconBtn}><ParkingSquare size={14} /></button>
                      )}
                      {canAlloc && v.status === "proposed" && (
                        <button onClick={() => act("confirm", {}, [v.id])} title="Confirm & send pass" aria-label="Confirm and send pass" style={iconBtn}><Send size={14} /></button>
                      )}
                      <a href={`/p/${v.passCode}`} target="_blank" rel="noopener noreferrer" title="Open pass" aria-label="Open pass" style={iconBtn}><ExternalLink size={14} /></a>
                      {canAlloc && <button onClick={() => setEditing(v)} title="Edit" aria-label={`Edit ${v.number ?? v.ownerName}`} style={iconBtn}><Pencil size={14} /></button>}
                    </div>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </Card>
      )}

      {editing && <VehicleModal v={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); toast("Saved", "success"); load(); }} />}
      {assign && lots && <AssignModal v={assign} lots={lots} onClose={() => setAssign(null)} onSaved={() => { setAssign(null); toast("Lot proposed — confirm to send the pass", "success"); load(); }} />}
      {rejectOpen && (
        <Modal title="Reject selected vehicles?" sub="Their spaces are freed." onClose={() => setRejectOpen(false)} width={400}>
          <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.text, cursor: "pointer" }}>
              <input type="checkbox" checked={rejectWa} onChange={e => setRejectWa(e.target.checked)} /> Send the &quot;no parking&quot; WhatsApp message
            </label>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Button variant="ghost" size="sm" onClick={() => setRejectOpen(false)}>Cancel</Button>
              <Button variant="danger" size="sm" loading={busy === "reject"} onClick={async () => { await act("reject", { notify: rejectWa }); setRejectOpen(false); }}>Reject</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
