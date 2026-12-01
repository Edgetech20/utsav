"use client";

import { useEffect, useState, useCallback } from "react";
import { Plus, Pencil, X, Layers, Building2, Tags, ChevronDown, ChevronRight } from "lucide-react";
import { C, Card, PageHeader, Button, Spinner, Empty, Table, Thead, Tbody, Th, Td, Tr } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { GENDERS } from "@/lib/accommodation";
import { api, GENDER_LABEL, type RoomsData, type Building, type RoomType, type Room } from "../shared";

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

function Modal({ title, onClose, children, width = 440 }: { title: string; onClose: () => void; children: React.ReactNode; width?: number }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <div role="dialog" aria-label={title} style={{ background: C.surface, borderRadius: 16, width: "100%", maxWidth: width, boxShadow: "0 24px 64px rgba(0,0,0,0.18)", maxHeight: "90vh", overflowY: "auto" }} onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: `1px solid ${C.border}` }}>
          <p style={{ fontWeight: 700, fontSize: 14, color: C.text, margin: 0 }}>{title}</p>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", cursor: "pointer", color: C.textMuted, display: "flex", padding: 4 }}><X size={17} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Generic save form: fields → POST/PUT /api/accommodation/rooms with { kind }. */
function useSave(kind: string, onDone: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save(body: Record<string, unknown>, id?: number) {
    setSaving(true); setError("");
    const r = await api("/api/accommodation/rooms", id ? "PUT" : "POST", { kind, ...(id && { id }), ...body });
    setSaving(false);
    if (!r.ok) { setError(r.data.error ?? "Failed"); return; }
    onDone();
  }
  return { saving, error, save };
}

function BuildingModal({ b, onClose, onDone }: { b?: Building; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ name: b?.name ?? "", address: b?.address ?? "", mapUrl: b?.mapUrl ?? "", contactName: b?.contactName ?? "", contactPhone: b?.contactPhone ?? "", order: String(b?.order ?? 0) });
  const { saving, error, save } = useSave("building", onDone);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF(x => ({ ...x, [k]: e.target.value }));
  return (
    <Modal title={b ? "Edit building" : "Add building"} onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); save(f, b?.id); }} style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
        {error && <p role="alert" style={{ fontSize: 12, color: C.red, margin: 0 }}>{error}</p>}
        <Field label="Name *" id="b-name"><input id="b-name" style={inputSt} value={f.name} onChange={set("name")} placeholder="Guest House A" required autoFocus /></Field>
        <Field label="Address" id="b-addr"><textarea id="b-addr" style={{ ...inputSt, minHeight: 50, resize: "vertical" }} value={f.address} onChange={set("address")} /></Field>
        <Field label="Google Maps link" id="b-map"><input id="b-map" style={inputSt} value={f.mapUrl} onChange={set("mapUrl")} placeholder="https://maps.app.goo.gl/…" /></Field>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Contact person" id="b-cn"><input id="b-cn" style={inputSt} value={f.contactName} onChange={set("contactName")} /></Field>
          <Field label="Contact phone" id="b-cp"><input id="b-cp" style={inputSt} type="tel" value={f.contactPhone} onChange={set("contactPhone")} /></Field>
        </div>
        <Field label="Order (auto-assign fills lower first)" id="b-ord"><input id="b-ord" style={inputSt} type="number" min={0} value={f.order} onChange={set("order")} /></Field>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" type="button" onClick={onClose}>Cancel</Button>
          <Button size="sm" type="submit" loading={saving}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

function TypeModal({ t, onClose, onDone }: { t?: RoomType; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(t?.name ?? "");
  const [bedsN, setBedsN] = useState(String(t?.defaultBeds ?? 2));
  const { saving, error, save } = useSave("type", onDone);
  return (
    <Modal title={t ? "Edit room type" : "Add room type"} onClose={onClose} width={380}>
      <form onSubmit={e => { e.preventDefault(); save({ name, defaultBeds: bedsN }, t?.id); }} style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
        {error && <p role="alert" style={{ fontSize: 12, color: C.red, margin: 0 }}>{error}</p>}
        <Field label="Name *" id="t-name"><input id="t-name" style={inputSt} value={name} onChange={e => setName(e.target.value)} placeholder="Double Room / Dormitory" required autoFocus /></Field>
        <Field label="Default beds" id="t-beds"><input id="t-beds" style={inputSt} type="number" min={1} value={bedsN} onChange={e => setBedsN(e.target.value)} /></Field>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" type="button" onClick={onClose}>Cancel</Button>
          <Button size="sm" type="submit" loading={saving}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

function RoomModal({ r, data, defaultBuilding, onClose, onDone }: { r?: Room; data: RoomsData; defaultBuilding: string; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({
    buildingId: String(r?.buildingId ?? defaultBuilding ?? ""), typeId: String(r?.typeId ?? ""), name: r?.name ?? "",
    beds: String(r?.beds ?? ""), gender: r?.gender ?? "any", accessible: r?.accessible ?? false, notes: r?.notes ?? "",
    dorm: r?.dorm ?? false,
  });
  const { saving, error, save } = useSave("room", onDone);
  const set = (k: keyof typeof f, v: string | boolean) => setF(x => ({ ...x, [k]: v }));
  return (
    <Modal title={r ? "Edit room" : "Add room"} onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); save({ ...f, typeId: f.typeId || null }, r?.id); }} style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
        {error && <p role="alert" style={{ fontSize: 12, color: C.red, margin: 0 }}>{error}</p>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Building *" id="r-b"><select id="r-b" style={inputSt} value={f.buildingId} onChange={e => set("buildingId", e.target.value)} required>
            <option value="">Select…</option>{data.buildings.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></Field>
          <Field label="Room name / no. *" id="r-n"><input id="r-n" style={inputSt} value={f.name} onChange={e => set("name", e.target.value)} placeholder="101 / Dorm-1" required /></Field>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Type" id="r-t"><select id="r-t" style={inputSt} value={f.typeId} onChange={e => {
            const t = data.types.find(x => x.id === Number(e.target.value));
            setF(x => ({ ...x, typeId: e.target.value, beds: x.beds || (t ? String(t.defaultBeds) : ""), dorm: t ? /dorm/i.test(t.name) : x.dorm }));
          }}>
            <option value="">—</option>{data.types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select></Field>
          <Field label="Beds *" id="r-beds"><input id="r-beds" style={inputSt} type="number" min={1} value={f.beds} onChange={e => set("beds", e.target.value)} required /></Field>
        </div>
<Field label="Room or dormitory" id="r-k"><select id="r-k" style={inputSt} value={f.dorm ? "dorm" : "room"} onChange={e => set("dorm", e.target.value === "dorm")}>
          <option value="room">Room: one group only, spare beds stay empty</option>
          <option value="dorm">Dormitory: beds shared by different groups</option>
        </select></Field>
        <Field label="Who can stay" id="r-g"><select id="r-g" style={inputSt} value={f.gender} onChange={e => set("gender", e.target.value)}>
          {GENDERS.map(g => <option key={g} value={g}>{GENDER_LABEL[g]}{g === "family" ? " (mixed groups, with children)" : g === "any" ? " (anyone)" : " only"}</option>)}
        </select></Field>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.text, cursor: "pointer" }}>
          <input type="checkbox" checked={f.accessible} onChange={e => set("accessible", e.target.checked)} /> Ground floor / accessible (seniors placed here first)
        </label>
        <Field label="Notes" id="r-notes"><input id="r-notes" style={inputSt} value={f.notes} onChange={e => set("notes", e.target.value)} /></Field>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" type="button" onClick={onClose}>Cancel</Button>
          <Button size="sm" type="submit" loading={saving}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Many rooms at once: a numbered range (101–120) or pasted CSV lines. */
function BulkModal({ data, defaultBuilding, onClose, onDone }: { data: RoomsData; defaultBuilding: string; onClose: () => void; onDone: (msg: string) => void }) {
  const [mode, setMode] = useState<"range" | "csv">("range");
  const [f, setF] = useState({ buildingId: defaultBuilding, typeId: "", prefix: "", from: "101", to: "110", beds: "", gender: "any", accessible: false, dorm: false });
  const [csv, setCsv] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string | boolean) => { setF(x => ({ ...x, [k]: v })); setError(""); };

  const from = parseInt(f.from), to = parseInt(f.to);
  const count = isNaN(from) || isNaN(to) || to < from ? 0 : Math.min(500, to - from + 1);

  async function submit() {
    let items: Array<Record<string, unknown>>;
    if (mode === "range") {
      if (!f.buildingId) { setError("Pick a building"); return; }
      if (!count) { setError("Enter a valid range"); return; }
      const width = f.from.length; // keep leading zeros: 01–20
      items = Array.from({ length: count }, (_, i) => ({
        buildingId: f.buildingId, typeId: f.typeId || null, name: `${f.prefix}${String(from + i).padStart(width, "0")}`,
        beds: f.beds, gender: f.gender, accessible: f.accessible, dorm: f.dorm,
      }));
    } else {
      items = csv.trim().split(/\r?\n/).filter(l => l.trim() && !/^building\s*,/i.test(l)).map(l => {
        const [building, name, type, bedsV, gender, accessible, dorm] = l.split(",").map(s => s.trim());
        return { building, name, type, beds: bedsV, gender: (gender || "any").toLowerCase(), accessible, dorm };
      });
      if (!items.length) { setError("Paste at least one line"); return; }
    }
    setSaving(true);
    const r = await api<{ created: number; skipped: number; errors: string[] }>("/api/accommodation/rooms", "POST", { kind: "rooms", items });
    setSaving(false);
    if (!r.ok) { setError(r.data.error ?? "Failed"); return; }
    const { created, skipped, errors } = r.data;
    if (errors.length && !created) { setError(errors.slice(0, 3).join(" · ")); return; }
    onDone(`${created} room${created === 1 ? "" : "s"} added${skipped ? ` · ${skipped} already existed` : ""}${errors.length ? ` · ${errors.length} lines skipped` : ""}`);
  }

  const tabSt = (on: boolean): React.CSSProperties => ({ flex: 1, padding: "7px", borderRadius: 8, fontSize: 12, cursor: "pointer", border: `1px solid ${on ? C.goldBorder : C.border}`, background: on ? C.goldBg : C.surface, color: on ? C.text : C.textSub, fontWeight: on ? 700 : 500 });

  return (
    <Modal title="Add many rooms" onClose={onClose} width={500}>
      <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", gap: 6 }}>
          <button style={tabSt(mode === "range")} onClick={() => setMode("range")}>Numbered range</button>
          <button style={tabSt(mode === "csv")} onClick={() => setMode("csv")}>Paste CSV</button>
        </div>
        {mode === "range" ? (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <Field label="Building *" id="bk-b"><select id="bk-b" style={inputSt} value={f.buildingId} onChange={e => set("buildingId", e.target.value)}>
                <option value="">Select…</option>{data.buildings.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select></Field>
              <Field label="Type" id="bk-t"><select id="bk-t" style={inputSt} value={f.typeId} onChange={e => set("typeId", e.target.value)}>
                <option value="">—</option>{data.types.map(t => <option key={t.id} value={t.id}>{t.name} ({t.defaultBeds})</option>)}
              </select></Field>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 10 }}>
              <Field label="Prefix" id="bk-p"><input id="bk-p" style={inputSt} value={f.prefix} onChange={e => set("prefix", e.target.value)} placeholder="A-" /></Field>
              <Field label="From" id="bk-f"><input id="bk-f" style={inputSt} value={f.from} onChange={e => set("from", e.target.value)} inputMode="numeric" /></Field>
              <Field label="To" id="bk-to"><input id="bk-to" style={inputSt} value={f.to} onChange={e => set("to", e.target.value)} inputMode="numeric" /></Field>
              <Field label="Beds" id="bk-beds"><input id="bk-beds" style={inputSt} type="number" min={1} value={f.beds} onChange={e => set("beds", e.target.value)} placeholder="type" /></Field>
            </div>
<Field label="Room or dormitory" id="bk-k"><select id="bk-k" style={inputSt} value={f.dorm ? "dorm" : "room"} onChange={e => set("dorm", e.target.value === "dorm")}>
              <option value="room">Room: one group only, spare beds stay empty</option>
              <option value="dorm">Dormitory: beds shared by different groups</option>
            </select></Field>
            <Field label="Who can stay" id="bk-g"><select id="bk-g" style={inputSt} value={f.gender} onChange={e => set("gender", e.target.value)}>
              {GENDERS.map(g => <option key={g} value={g}>{GENDER_LABEL[g]}</option>)}
            </select></Field>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.text, cursor: "pointer" }}>
              <input type="checkbox" checked={f.accessible} onChange={e => set("accessible", e.target.checked)} /> Ground floor / accessible
            </label>
            <p style={{ fontSize: 12, color: C.textSub, margin: 0 }}>
              {count ? <>Creates <strong>{count}</strong> rooms: {f.prefix}{f.from} … {f.prefix}{String(to).padStart(f.from.length, "0")}</> : "Enter a range"}. Beds blank = the type&apos;s default.
            </p>
          </>
        ) : (
          <>
            <p style={{ fontSize: 12, color: C.textSub, margin: 0 }}>One room per line: <code>building, room, type, beds, gender, accessible, dorm</code>. Dorm = yes for a dormitory (or leave blank and name the type &quot;Dormitory&quot;). Building and type must already exist (matched by name). Gender: male / female / family / any.</p>
            <textarea aria-label="CSV lines" style={{ ...inputSt, minHeight: 160, fontFamily: "ui-monospace, monospace", fontSize: 12 }} value={csv} onChange={e => { setCsv(e.target.value); setError(""); }}
              placeholder={"Guest House A, 101, Double Room, 2, family, yes\nSchool Hall, Dorm-1, Dormitory, 40, male, no"} />
          </>
        )}
        {error && <p role="alert" style={{ fontSize: 12, color: C.red, margin: 0 }}>{error}</p>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" loading={saving} onClick={submit}>Add rooms</Button>
        </div>
      </div>
    </Modal>
  );
}

export default function ManagePage() {
  const { toast } = useToast();
  const [data, setData] = useState<RoomsData | null>(null);
  const [tab,  setTab]  = useState<"buildings" | "types">("buildings");
  const [closed, setClosed] = useState<Set<number>>(new Set()); // collapsed building cards
  const [modal, setModal] = useState<
    | { k: "building"; b?: Building } | { k: "type"; t?: RoomType } | { k: "room"; r?: Room; bld?: number } | { k: "bulk"; bld: number } | null
  >(null);

  const load = useCallback(async () => {
    const r = await api<RoomsData>("/api/accommodation/rooms");
    if (r.ok) setData(r.data);
  }, []);
  useEffect(() => { load(); }, [load]);
  const done = (msg = "Saved") => { setModal(null); toast(msg, "success"); load(); };

  async function toggle(kind: "building" | "room", id: number, isActive: boolean) {
    const r = await api("/api/accommodation/rooms", "PUT", { kind, id, isActive });
    if (!r.ok) { toast(r.data.error ?? "Failed", "error"); return; }
    load();
  }

  if (!data) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div>;

  const tabBtn = (k: typeof tab, label: string, Icon: React.ElementType, n: number) => (
    <button onClick={() => setTab(k)} aria-pressed={tab === k} style={{
      display: "flex", alignItems: "center", gap: 6, padding: "7px 14px", borderRadius: 20, fontSize: 12, cursor: "pointer",
      border: `1px solid ${tab === k ? C.goldBorder : C.border}`, background: tab === k ? C.goldBg : C.surface,
      color: tab === k ? C.gold : C.textSub, fontWeight: tab === k ? 700 : 500,
    }}><Icon size={13} /> {label} <span style={{ opacity: 0.75 }}>{n}</span></button>
  );
  const iconBtn: React.CSSProperties = { border: "none", background: "none", cursor: "pointer", color: C.textMuted, padding: 6, borderRadius: 6, display: "flex" };
  const flip = (id: number) => setClosed(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <PageHeader title="Buildings & Rooms" sub="Each building holds its rooms" actions={
        tab === "buildings"
          ? <Button size="sm" icon={<Plus size={14} />} onClick={() => setModal({ k: "building" })}>Add building</Button>
          : <Button size="sm" icon={<Plus size={14} />} onClick={() => setModal({ k: "type" })}>Add room type</Button>
      } />

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" as const }}>
        {tabBtn("buildings", "Buildings & rooms", Building2, data.buildings.length)}
        {tabBtn("types", "Room types", Tags, data.types.length)}
      </div>

      {tab === "types" && (data.types.length === 0
        ? <Card><Empty icon={<Tags size={32} />} title="No room types yet" sub="Optional — e.g. Double Room (2), Dormitory (40). Sets default beds when adding rooms." /></Card>
        : <Card padding={0}><Table>
            <Thead><Tr><Th>Room type</Th><Th>Default beds</Th><Th>Rooms</Th><Th></Th></Tr></Thead>
            <Tbody>{data.types.map(t => (
              <Tr key={t.id}>
                <Td><span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{t.name}</span></Td>
                <Td><span style={{ fontSize: 13, fontVariantNumeric: "tabular-nums" }}>{t.defaultBeds}</span></Td>
                <Td><span style={{ fontSize: 13, fontVariantNumeric: "tabular-nums" }}>{data.rooms.filter(r => r.typeId === t.id).length}</span></Td>
                <Td><button style={iconBtn} aria-label={`Edit ${t.name}`} onClick={() => setModal({ k: "type", t })}><Pencil size={13} /></button></Td>
              </Tr>
            ))}</Tbody>
          </Table></Card>)}

      {tab === "buildings" && data.buildings.length === 0 && (
        <Card><Empty icon={<Building2 size={32} />} title="No buildings yet" sub="Add a guest house, hall or hostel, then add its rooms inside it" /></Card>
      )}

      {tab === "buildings" && data.buildings.map(b => {
        const rs = data.rooms.filter(r => r.buildingId === b.id);
        const bedsT = rs.filter(r => r.isActive).reduce((s, r) => s + r.beds, 0);
        const usedT = rs.filter(r => r.isActive).reduce((s, r) => s + r.used, 0);
        const open = !closed.has(b.id);
        return (
          <Card key={b.id} padding={0} style={{ opacity: b.isActive ? 1 : 0.6 }}>
            {/* Building header */}
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 16px", flexWrap: "wrap" as const, borderBottom: open ? `1px solid ${C.border}` : "none" }}>
              <button onClick={() => flip(b.id)} aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} rooms of ${b.name}`} style={{ ...iconBtn, color: C.textSub }}>
                {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              </button>
              <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" as const }}>
                  <h2 style={{ fontSize: 15, fontWeight: 700, color: C.text, margin: 0 }}>{b.name}</h2>
                  <span style={{ fontSize: 12, color: C.textSub, fontVariantNumeric: "tabular-nums" }}>{rs.length} room{rs.length === 1 ? "" : "s"} · {bedsT} beds · {usedT} taken</span>
                  {!b.isActive && <span style={{ fontSize: 11, fontWeight: 700, color: C.textMuted }}>INACTIVE</span>}
                </div>
                <p style={{ fontSize: 11, color: C.textMuted, margin: "2px 0 0" }}>
                  {[b.address, [b.contactName, b.contactPhone].filter(Boolean).join(" ")].filter(Boolean).join(" · ") || "No address / contact yet"}
                </p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, color: C.textSub, cursor: "pointer", marginRight: 4 }}>
                  <input type="checkbox" checked={b.isActive} onChange={() => toggle("building", b.id, !b.isActive)} /> Active
                </label>
                <button style={iconBtn} title="Edit building" aria-label={`Edit ${b.name}`} onClick={() => setModal({ k: "building", b })}><Pencil size={14} /></button>
                <Button variant="ghost" size="sm" icon={<Layers size={13} />} onClick={() => setModal({ k: "bulk", bld: b.id })}>Add many</Button>
                <Button size="sm" icon={<Plus size={13} />} onClick={() => setModal({ k: "room", bld: b.id })}>Add room</Button>
              </div>
            </div>

            {/* Its rooms */}
            {open && (rs.length === 0
              ? <p style={{ fontSize: 13, color: C.textMuted, margin: 0, padding: "16px 20px" }}>No rooms in {b.name} yet — use <strong>Add room</strong> or <strong>Add many</strong>.</p>
              : <Table>
                  <Thead><Tr><Th>Room</Th><Th>Type</Th><Th>Beds</Th><Th>Who</Th><Th>In use</Th><Th>Active</Th><Th></Th></Tr></Thead>
                  <Tbody>{rs.map(r => (
                    <Tr key={r.id} style={{ opacity: r.isActive ? 1 : 0.55 }}>
                      <Td><span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{r.name}</span>{r.accessible && <span style={{ fontSize: 11, color: C.textMuted }}> ♿</span>}</Td>
                      <Td><span style={{ fontSize: 12, color: C.textSub }}>{r.dorm ? "Dormitory" : "Room"}{r.type ? ` · ${r.type.name}` : ""}</span></Td>
                      <Td><span style={{ fontSize: 13, fontVariantNumeric: "tabular-nums" }}>{r.beds}</span></Td>
                      <Td><span style={{ fontSize: 12, color: C.textSub }}>{GENDER_LABEL[r.gender]}</span></Td>
                      <Td><span style={{ fontSize: 13, fontVariantNumeric: "tabular-nums", color: r.used ? C.text : C.textMuted }}>{r.used}</span></Td>
                      <Td><input type="checkbox" aria-label={`${r.name} active`} checked={r.isActive} onChange={() => toggle("room", r.id, !r.isActive)} /></Td>
                      <Td><button style={iconBtn} aria-label={`Edit room ${r.name}`} onClick={() => setModal({ k: "room", r })}><Pencil size={13} /></button></Td>
                    </Tr>
                  ))}</Tbody>
                </Table>)}
          </Card>
        );
      })}

      {modal?.k === "building" && <BuildingModal b={modal.b} onClose={() => setModal(null)} onDone={() => done()} />}
      {modal?.k === "type" && <TypeModal t={modal.t} onClose={() => setModal(null)} onDone={() => done()} />}
      {modal?.k === "room" && <RoomModal r={modal.r} data={data} defaultBuilding={String(modal.bld ?? "")} onClose={() => setModal(null)} onDone={() => done()} />}
      {modal?.k === "bulk" && <BulkModal data={data} defaultBuilding={String(modal.bld)} onClose={() => setModal(null)} onDone={done} />}
    </div>
  );
}
