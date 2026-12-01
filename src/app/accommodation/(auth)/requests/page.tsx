"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { Wand2, Send, Printer, Undo2, Ban, UserPlus, X, Pencil, BedDouble, Car, Accessibility, AlertTriangle, RotateCcw, Inbox } from "lucide-react";
import { C, Card, Button, Search, Spinner, Empty, Table, Thead, Tbody, Th, Td, Tr, useDesktop } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { useCampUser } from "@/app/camp/(auth)/CampNav";
import { groupKind, roomFits, STATUSES, type Status } from "@/lib/accommodation";
import { accCan } from "../AccNav";
import { api, beds, groupText, roomText, printSlips, StatusBadge, STATUS_META, GENDER_LABEL, type AccRequest, type RoomsData } from "../shared";

const inputSt: React.CSSProperties = {
  padding: "8px 11px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text,
  background: C.surface, outline: "none", fontFamily: "inherit", width: "100%", boxSizing: "border-box",
};
const Label = ({ t, htmlFor }: { t: string; htmlFor?: string }) => (
  <label htmlFor={htmlFor} style={{ fontSize: 11, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.06em", display: "block", marginBottom: 5 }}>{t}</label>
);

function Modal({ title, sub, onClose, children, width = 480 }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode; width?: number }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <div role="dialog" aria-label={title} style={{ background: C.surface, borderRadius: 16, width: "100%", maxWidth: width, boxShadow: "0 24px 64px rgba(0,0,0,0.18)", maxHeight: "90vh", display: "flex", flexDirection: "column" }} onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
          <div>
            <p style={{ fontWeight: 700, fontSize: 14, color: C.text, margin: 0 }}>{title}</p>
            {sub && <p style={{ fontSize: 12, color: C.textMuted, margin: "2px 0 0" }}>{sub}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", cursor: "pointer", color: C.textMuted, display: "flex", padding: 4 }}><X size={17} /></button>
        </div>
        <div style={{ overflowY: "auto" }}>{children}</div>
      </div>
    </div>
  );
}

// ── Add / edit request ────────────────────────────────────────────────────────
function RequestModal({ req, onClose, onSaved }: { req?: AccRequest; onClose: () => void; onSaved: (row: AccRequest) => void }) {
  const [f, setF] = useState({
    name: req?.name ?? "", mobile: req?.mobile ?? "", comingFrom: req?.comingFrom ?? "",
    male: String(req?.male ?? 0), female: String(req?.female ?? 0), children: String(req?.children ?? 0), senior: String(req?.senior ?? 0),
    arrival: req?.arrival ?? "", departure: req?.departure ?? "", notes: req?.notes ?? "",
    specialNeeds: req?.specialNeeds ?? false, ownVehicle: req?.ownVehicle ?? false,
  });
  const [saving, setSaving] = useState(false);
  const [error,  setError]  = useState("");
  const set = (k: keyof typeof f, v: string | boolean) => { setF(x => ({ ...x, [k]: v })); setError(""); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const r = await api<AccRequest>("/api/accommodation/requests", req ? "PUT" : "POST", { ...(req && { id: req.id }), ...f });
    setSaving(false);
    if (!r.ok) { setError(r.data.error ?? "Failed"); return; }
    onSaved(r.data);
  }

  return (
    <Modal title={req ? "Edit request" : "Add walk-in request"} onClose={onClose} width={520}>
      <form onSubmit={submit} style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
        {error && <div role="alert" style={{ background: C.redBg, border: "1px solid #FECACA", borderRadius: 8, padding: "10px 14px", fontSize: 13, color: C.red }}>{error}</div>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div><Label t="Name *" htmlFor="rq-name" /><input id="rq-name" style={inputSt} value={f.name} onChange={e => set("name", e.target.value)} required autoFocus /></div>
          <div><Label t="Mobile *" htmlFor="rq-mobile" /><input id="rq-mobile" style={inputSt} type="tel" value={f.mobile} onChange={e => set("mobile", e.target.value)} required /></div>
        </div>
        <div><Label t="Coming from" htmlFor="rq-from" /><input id="rq-from" style={inputSt} value={f.comingFrom} onChange={e => set("comingFrom", e.target.value)} /></div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10 }}>
          {(["male", "female", "children", "senior"] as const).map(k => (
            <div key={k}><Label t={k} htmlFor={`rq-${k}`} /><input id={`rq-${k}`} style={inputSt} type="number" min={0} value={f[k]} onChange={e => set(k, e.target.value)} /></div>
          ))}
        </div>
        <p style={{ fontSize: 11, color: C.textMuted, margin: "-6px 0 0" }}>Beds needed = male + female + senior. Children share a parent&apos;s bed.</p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div><Label t="Arrival" htmlFor="rq-arr" /><input id="rq-arr" style={inputSt} type="datetime-local" value={f.arrival} onChange={e => set("arrival", e.target.value)} /></div>
          <div><Label t="Departure" htmlFor="rq-dep" /><input id="rq-dep" style={inputSt} type="datetime-local" value={f.departure} onChange={e => set("departure", e.target.value)} /></div>
        </div>
        <div style={{ display: "flex", gap: 18, flexWrap: "wrap" as const }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: C.text, cursor: "pointer" }}><input type="checkbox" checked={f.specialNeeds} onChange={e => set("specialNeeds", e.target.checked)} /> Elderly / special needs</label>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: C.text, cursor: "pointer" }}><input type="checkbox" checked={f.ownVehicle} onChange={e => set("ownVehicle", e.target.checked)} /> Own vehicle</label>
        </div>
        <div><Label t="Notes" htmlFor="rq-notes" /><textarea id="rq-notes" style={{ ...inputSt, minHeight: 60, resize: "vertical" }} value={f.notes} onChange={e => set("notes", e.target.value)} /></div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" type="button" onClick={onClose}>Cancel</Button>
          <Button size="sm" type="submit" loading={saving}>{req ? "Save" : "Add request"}</Button>
        </div>
      </form>
    </Modal>
  );
}

// ── Assign / move / split ────────────────────────────────────────────────────
function AssignModal({ req, rooms, onClose, onSaved }: { req: AccRequest; rooms: RoomsData; onClose: () => void; onSaved: () => void }) {
  const need = beds(req), kind = groupKind(req);
  // The group's own current beds are free to it
  const mine = new Map(req.allotments.map(a => [a.roomId, a.beds]));
  const [pick, setPick] = useState<Map<number, number>>(() => new Map(mine));
  const [q, setQ] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const options = rooms.rooms
    .filter(r => r.isActive && rooms.buildings.find(b => b.id === r.buildingId)?.isActive)
    .map(r => ({ ...r, free: r.beds - r.used + (mine.get(r.id) ?? 0), others: r.used - (mine.get(r.id) ?? 0), bld: rooms.buildings.find(b => b.id === r.buildingId)!.name }))
    // a private room already given to another group is not offered
    .filter(r => r.free > 0 && (r.dorm || r.others === 0) && (!q || `${r.bld} ${r.name}`.toLowerCase().includes(q.toLowerCase())))
    // matching gender + whole group fits first, then tightest fit
    .sort((a, b) => Number(roomFits(b.gender, kind)) - Number(roomFits(a.gender, kind)) || Number(b.free >= need) - Number(a.free >= need) || a.free - b.free);

  const total = [...pick.values()].reduce((s, n) => s + n, 0);
  function toggle(id: number, free: number) {
    setError("");
    setPick(p => {
      const n = new Map(p);
      if (n.has(id)) n.delete(id); else n.set(id, Math.min(free, Math.max(1, need - total)));
      return n;
    });
  }

  async function save() {
    setSaving(true);
    const r = await api("/api/accommodation/requests", "PATCH", { action: "assign", id: req.id, rooms: [...pick].map(([roomId, beds]) => ({ roomId, beds })) });
    setSaving(false);
    if (!r.ok) { setError(r.data.error ?? "Failed"); return; }
    onSaved();
  }

  return (
    <Modal title={req.allotments.length ? "Move / split" : "Assign room"} sub={`${req.name} · ${groupText(req)} · needs ${need} bed${need > 1 ? "s" : ""} · ${GENDER_LABEL[kind]} group`} onClose={onClose} width={560}>
      <div style={{ padding: "14px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
        <Search value={q} onChange={e => setQ(e.target.value)} placeholder="Search building or room…" width="100%" />
        <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 340, overflowY: "auto" }}>
          {options.length === 0 && <p style={{ fontSize: 13, color: C.textMuted, margin: 0 }}>No rooms with free beds.</p>}
          {options.map(r => {
            const on = pick.has(r.id), match = roomFits(r.gender, kind);
            return (
              <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 9, border: `1px solid ${on ? C.goldBorder : C.border}`, background: on ? C.goldBg : C.surface }}>
                <input type="checkbox" checked={on} onChange={() => toggle(r.id, r.free)} aria-label={`${r.bld} ${r.name}`} style={{ width: 16, height: 16 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 13, fontWeight: 600, color: C.text, margin: 0 }}>{r.bld} · {r.name}{r.accessible ? " ♿" : ""}</p>
                  <p style={{ fontSize: 11, color: match ? C.textMuted : C.orange, margin: 0 }}>
                    {r.dorm ? "Dormitory" : "Room"} · {GENDER_LABEL[r.gender]} · {r.free} free{!match ? " · doesn't match this group" : ""}
                  </p>
                </div>
                {on && (
                  <input type="number" min={1} max={r.free} value={pick.get(r.id)} aria-label={`Beds in ${r.name}`}
                    onChange={e => { const v = Math.min(r.free, Math.max(1, parseInt(e.target.value) || 1)); setPick(p => new Map(p).set(r.id, v)); }}
                    style={{ ...inputSt, width: 64, textAlign: "center" }} />
                )}
              </div>
            );
          })}
        </div>
        <p style={{ fontSize: 12, margin: 0, color: total === need ? C.green : C.textSub, fontWeight: 600 }}>
          {total} of {need} bed{need > 1 ? "s" : ""} selected{pick.size > 1 ? " — group will be split" : ""}
        </p>
        {error && <p role="alert" style={{ fontSize: 12, color: C.red, margin: 0 }}>{error}</p>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" loading={saving} disabled={total !== need} onClick={save}>Save as proposed</Button>
        </div>
      </div>
    </Modal>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function RequestsPage() {
  const user = useCampUser();
  const desktop = useDesktop();
  const { toast } = useToast();
  const canAlloc = accCan(user, "allocate");
  const isSuper = user.role === "super";
  /** Once allotted only super admin can change it. */
  const canChange = (r: AccRequest) => canAlloc && (isSuper || !["allotted", "checked_in"].includes(r.status));
  const [status,  setStatus]  = useState<"" | Status>("");
  const [q,       setQ]       = useState("");
  const [rows,    setRows]    = useState<AccRequest[] | null>(null);
  const [counts,  setCounts]  = useState<Record<string, number>>({});
  const [rooms,   setRooms]   = useState<RoomsData | null>(null);
  const [sel,     setSel]     = useState<Set<number>>(new Set());
  const [busy,    setBusy]    = useState("");
  const [editing, setEditing] = useState<AccRequest | "new" | null>(null);
  const [assign,  setAssign]  = useState<AccRequest | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectWa,   setRejectWa]   = useState(true);
  const [eventTitle, setEventTitle] = useState("");

  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get("status");
    if (s && (STATUSES as readonly string[]).includes(s)) setStatus(s as Status);
    api<Record<string, string>>("/api/accommodation/settings").then(r => setEventTitle(r.data.event_title ?? ""));
  }, []);

  const load = useCallback(async () => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    if (q) p.set("q", q);
    const [r, rm] = await Promise.all([
      api<{ rows: AccRequest[]; counts: Record<string, number>; imported: number }>(`/api/accommodation/requests?${p}`),
      api<RoomsData>("/api/accommodation/rooms"),
    ]);
    if (r.ok) {
      setRows(r.data.rows); setCounts(r.data.counts);
      if (r.data.imported) toast(`${r.data.imported} new request${r.data.imported > 1 ? "s" : ""} imported from the form`, "success");
    }
    if (rm.ok) setRooms(rm.data);
  }, [status, q, toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setSel(new Set()); }, [status, q]);

  const selected = useMemo(() => (rows ?? []).filter(r => sel.has(r.id)), [rows, sel]);
  const has = (...st: Status[]) => selected.some(r => st.includes(r.status));

  async function act(action: string, extra: object = {}, ids = [...sel]) {
    setBusy(action);
    const r = await api<{ updated?: number; sent?: number; assigned?: number; noFit?: number }>("/api/accommodation/requests", "PATCH", { action, ids, ...extra });
    setBusy("");
    if (!r.ok) { toast(r.data.error ?? "Failed", "error"); return; }
    const d = r.data;
    toast(action === "auto" ? `${d.assigned} assigned${d.noFit ? ` · ${d.noFit} need a manual room` : ""}`
      : `${d.updated} updated${d.sent ? ` · ${d.sent} WhatsApp queued` : ""}`, "success");
    setSel(new Set());
    load();
  }

  const all = Object.values(counts).reduce((s, n) => s + n, 0);
  const tab = (k: "" | Status, label: string, n: number) => (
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
            <h1 style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0, lineHeight: 1.2 }}>Requests</h1>
            <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>From the linked form, plus walk-ins</p>
          </div>
          <div style={{ flex: 1, minWidth: 180 }}><Search value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, mobile, place…" width="100%" /></div>
          {canAlloc && <Button size="sm" variant="ghost" icon={<UserPlus size={14} />} onClick={() => setEditing("new")}>Walk-in</Button>}
          {canAlloc && (
            <Button size="sm" icon={<Wand2 size={14} />} loading={busy === "auto"} disabled={!counts.pending} onClick={() => act("auto", {}, [])}
              title="Propose a room for every pending request">
              Auto-assign pending{counts.pending ? ` (${counts.pending})` : ""}
            </Button>
          )}
        </div>
        <div style={{ display: "flex", gap: 6, overflowX: "auto" as const }}>
          {tab("", "All", all)}
          {STATUSES.map(s => tab(s, STATUS_META[s].label, counts[s] ?? 0))}
        </div>
      </Card>

      {/* Bulk bar */}
      {canAlloc && selected.length > 0 && (
        <Card style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const, padding: "10px 14px", background: C.goldBg, borderColor: C.goldBorder }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: C.text, marginRight: 6 }}>{selected.length} selected</span>
          {has("proposed", "allotted") && <Button size="sm" icon={<Send size={13} />} loading={busy === "confirm"} onClick={() => act("confirm")}>Confirm &amp; notify</Button>}
          {has("proposed", "allotted", "checked_in") && <Button size="sm" variant="ghost" icon={<Printer size={13} />} onClick={() => printSlips(selected.filter(r => r.allotments.length), eventTitle)}>Print slips</Button>}
          {(isSuper ? has("proposed", "allotted") : has("proposed")) && <Button size="sm" variant="ghost" icon={<Undo2 size={13} />} loading={busy === "unassign"} onClick={() => act("unassign")}>Unassign</Button>}
          {(isSuper ? has("pending", "proposed", "allotted") : has("pending", "proposed")) && <Button size="sm" variant="danger" icon={<Ban size={13} />} onClick={() => setRejectOpen(true)}>Reject</Button>}
          {has("rejected") && <Button size="sm" variant="ghost" icon={<RotateCcw size={13} />} loading={busy === "reopen"} onClick={() => act("reopen")}>Reopen</Button>}
          <button onClick={() => setSel(new Set())} style={{ marginLeft: "auto", border: "none", background: "none", color: C.textSub, fontSize: 12, cursor: "pointer" }}>Clear</button>
        </Card>
      )}

      {rows === null ? (
        <Card><div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div></Card>
      ) : rows.length === 0 ? (
        <Card><Empty icon={<Inbox size={32} />} title={q ? "No requests match" : "No requests here"} sub={!q && !status ? "Connect the accommodation form in Settings, or add a walk-in" : undefined} /></Card>
      ) : (
        <Card padding={0}>
          <Table>
            <Thead>
              <Tr>
                {canAlloc && (
                  <Th style={{ width: 36 }}>
                    <input type="checkbox" aria-label="Select all" checked={rows.length > 0 && rows.every(r => sel.has(r.id))}
                      onChange={e => setSel(e.target.checked ? new Set(rows.map(r => r.id)) : new Set())} />
                  </Th>
                )}
                <Th>Guest</Th><Th>Group</Th>{desktop && <Th>Arrival</Th>}<Th>Room</Th><Th>Status</Th><Th></Th>
              </Tr>
            </Thead>
            <Tbody>
              {rows.map(r => (
                <Tr key={r.id} style={{ background: sel.has(r.id) ? "#FFFDF7" : undefined }}>
                  {canAlloc && (
                    <Td><input type="checkbox" aria-label={`Select ${r.name}`} checked={sel.has(r.id)}
                      onChange={() => setSel(s => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} /></Td>
                  )}
                  <Td>
                    <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{r.name}</span>
                    <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>{r.mobile}{r.comingFrom ? ` · ${r.comingFrom}` : ""}{r.responseId ? "" : " · walk-in"}</p>
                  </Td>
                  <Td>
                    <span style={{ fontSize: 12, color: C.text }}>{groupText(r)}</span>
                    <p style={{ fontSize: 11, color: C.textMuted, margin: 0, display: "flex", alignItems: "center", gap: 6 }}>
                      {beds(r)} bed{beds(r) > 1 ? "s" : ""}
                      {r.specialNeeds && <Accessibility size={12} aria-label="Special needs" />}
                      {r.ownVehicle && <Car size={12} aria-label="Own vehicle" />}
                    </p>
                  </Td>
                  {desktop && <Td><span style={{ fontSize: 12, color: C.textSub }}>{r.arrival ? new Date(r.arrival).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—"}</span></Td>}
                  <Td>
                    {r.allotments.length
                      ? <>
                          <span style={{ fontSize: 12, fontWeight: 600, color: C.text }}>{roomText(r.allotments)}</span>
                          {r.allotments.reduce((n, a) => n + a.beds, 0) !== beds(r) && <p style={{ fontSize: 11, fontWeight: 700, color: C.orange, margin: "2px 0 0" }}>Beds don&apos;t match the group — use Move / split</p>}
                        </>
                      : r.noFit && r.status === "pending"
                        ? <span style={{ fontSize: 11, fontWeight: 700, color: C.orange, display: "inline-flex", alignItems: "center", gap: 4 }}><AlertTriangle size={12} /> No room fits — assign manually</span>
                        : <span style={{ fontSize: 12, color: C.textMuted }}>—</span>}
                  </Td>
                  <Td>
                    <StatusBadge s={r.status} />
                    {r.status === "allotted" && r.notifiedAt && <p style={{ fontSize: 10, color: C.textMuted, margin: "3px 0 0" }}>WhatsApp queued</p>}
                  </Td>
                  <Td>
                    <div style={{ display: "flex", gap: 2 }}>
                      {canChange(r) && ["pending", "proposed", "allotted", "checked_in"].includes(r.status) && (
                        <button onClick={() => setAssign(r)} title={r.allotments.length ? "Move / split" : "Assign room"} aria-label={`Assign room for ${r.name}`} style={iconBtn}><BedDouble size={14} /></button>
                      )}
                      {canAlloc && r.status === "proposed" && (
                        <button onClick={() => act("confirm", {}, [r.id])} title="Confirm & notify" aria-label={`Confirm ${r.name}`} style={iconBtn}><Send size={14} /></button>
                      )}
                      {r.allotments.length > 0 && (
                        <button onClick={() => printSlips([r], eventTitle)} title="Print slip" aria-label={`Print slip for ${r.name}`} style={iconBtn}><Printer size={14} /></button>
                      )}
                      {canChange(r) && <button onClick={() => setEditing(r)} title="Edit" aria-label={`Edit ${r.name}`} style={iconBtn}><Pencil size={14} /></button>}
                    </div>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </Card>
      )}

      {editing && <RequestModal req={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={row => {
        setEditing(null); toast("Saved", "success"); load();
        if (row.allotments?.length && row.allotments.reduce((n, a) => n + a.beds, 0) !== beds(row)) setAssign(row);
      }} />}
      {assign && rooms && <AssignModal req={assign} rooms={rooms} onClose={() => setAssign(null)} onSaved={() => { setAssign(null); toast("Room proposed — confirm to notify the guest", "success"); load(); }} />}
      {rejectOpen && (
        <Modal title={`Reject ${selected.filter(r => ["pending", "proposed", "allotted"].includes(r.status)).length} request(s)?`} sub="Their rooms are freed." onClose={() => setRejectOpen(false)} width={400}>
          <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.text, cursor: "pointer" }}>
              <input type="checkbox" checked={rejectWa} onChange={e => setRejectWa(e.target.checked)} /> Send the &quot;sorry&quot; WhatsApp message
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

const iconBtn: React.CSSProperties = { border: "none", background: "none", cursor: "pointer", color: C.textMuted, padding: 6, borderRadius: 6, display: "flex" };
