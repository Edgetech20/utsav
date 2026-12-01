"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { Users, Megaphone, X } from "lucide-react";
import { C, Card, Button, Search, Spinner, Empty, Table, Thead, Tbody, Th, Td, Tr, Badge, useDesktop } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { useCampUser } from "@/app/camp/(auth)/CampNav";
import { survCan } from "../SurvNav";
import { api, LEVEL } from "../shared";
import type { Level } from "@/lib/surveillance";

type Vol = { id: number; code: string; name: string; mobile: string; departmentId: number; onDuty: boolean; zoneId: number | null; deployment: { id: number; toZoneId: number; status: string } | null };
type Duty = { volunteers: Vol[]; departments: Array<{ id: number; name: string; code: string }>; zones: Array<{ id: number; name: string; level: Level }> };
type LiveZ = { id: number; staff: { present: number; need: number; incoming: number } };

const sel: React.CSSProperties = { padding: "8px 10px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, background: C.surface, color: C.text, fontFamily: "inherit" };

export default function VolunteersPage() {
  const user = useCampUser();
  const canPost = survCan(user, "mobilise");
  const desktop = useDesktop();
  const { toast } = useToast();
  const [data, setData] = useState<Duty | null>(null);
  const [staff, setStaff] = useState<Map<number, LiveZ["staff"]>>(new Map());
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [where, setWhere] = useState("all"); // all | duty | off | standby | z:<id>
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [target, setTarget] = useState("standby");
  const [busy, setBusy] = useState(false);
  const [bc, setBc] = useState(false);

  const load = useCallback(async () => {
    const [d, l] = await Promise.all([api<Duty>("/api/surveillance/duty"), api<{ zones: LiveZ[] }>("/api/surveillance/live")]);
    if (d.ok) setData(d.data);
    if (l.ok) setStaff(new Map(l.data.zones.map(z => [z.id, z.staff])));
  }, []);
  useEffect(() => { load(); }, [load]);

  const zName = (id: number | null) => (id == null ? "Standby" : data?.zones.find(z => z.id === id)?.name ?? "?");
  const rows = useMemo(() => (data?.volunteers ?? []).filter(v =>
    (!q || `${v.name} ${v.code} ${v.mobile}`.toLowerCase().includes(q.toLowerCase())) &&
    (!dept || v.departmentId === Number(dept)) &&
    (where === "all" || (where === "duty" && v.onDuty) || (where === "off" && !v.onDuty) ||
      (where === "standby" && v.onDuty && v.zoneId == null) || (where.startsWith("z:") && v.zoneId === Number(where.slice(2))))
  ), [data, q, dept, where]);

  async function post(off = false) {
    setBusy(true);
    const r = await api<{ updated: number }>("/api/surveillance/duty", "PUT", off
      ? { volunteerIds: [...picked], off: true }
      : { volunteerIds: [...picked], zoneId: target === "standby" ? null : Number(target) });
    setBusy(false);
    if (!r.ok) { toast(r.data.error ?? "Failed", "error"); return; }
    toast(off ? `${r.data.updated} taken off duty` : `${r.data.updated} posted to ${target === "standby" ? "Standby" : zName(Number(target))}`, "success");
    setPicked(new Set()); load();
  }

  if (!data) return <Card><div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div></Card>;
  const standby = data.volunteers.filter(v => v.onDuty && v.zoneId == null && !v.deployment).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Card style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" as const }}>
          <div style={{ flex: 1, minWidth: 180 }}>
            <h1 style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0 }}>Duty posting</h1>
            <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>Post each volunteer to a zone or the Standby pool. Mobilise sends them where the crowd is.</p>
          </div>
          {canPost && <Button size="sm" variant="ghost" icon={<Megaphone size={14} />} onClick={() => setBc(true)}>Broadcast</Button>}
        </div>
        {/* zone staffing at a glance */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" as const }}>
          <button onClick={() => setWhere("standby")} style={{ ...chip, borderColor: where === "standby" ? C.goldBorder : C.border }}>Standby <b>{standby}</b></button>
          {data.zones.map(z => {
            const s = staff.get(z.id);
            const short = s && s.present < s.need;
            return (
              <button key={z.id} onClick={() => setWhere(`z:${z.id}`)} style={{ ...chip, borderColor: where === `z:${z.id}` ? C.goldBorder : C.border }}>
                <span style={{ color: z.level === "green" ? C.textMuted : LEVEL[z.level].color }}>{LEVEL[z.level].shape}</span> {z.name}{" "}
                <b style={{ color: short ? C.red : C.text }}>{s ? `${s.present}/${s.need}` : "—"}</b>{s?.incoming ? <span style={{ color: C.textMuted }}> +{s.incoming}</span> : null}
              </button>
            );
          })}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" as const }}>
          <div style={{ flex: 1, minWidth: 180 }}><Search value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, ID, mobile…" width="100%" /></div>
          <select aria-label="Department" value={dept} onChange={e => setDept(e.target.value)} style={sel}>
            <option value="">All departments</option>{data.departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select aria-label="Posting" value={where} onChange={e => setWhere(e.target.value)} style={sel}>
            <option value="all">Everyone</option><option value="duty">On duty</option><option value="off">Off duty</option><option value="standby">Standby</option>
            {data.zones.map(z => <option key={z.id} value={`z:${z.id}`}>{z.name}</option>)}
          </select>
        </div>
      </Card>

      {canPost && picked.size > 0 && (
        <Card style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" as const, padding: "10px 14px", background: C.goldBg, borderColor: C.goldBorder }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{picked.size} selected</span>
          <span style={{ fontSize: 13, color: C.textSub }}>Post to</span>
          <select aria-label="Post to" value={target} onChange={e => setTarget(e.target.value)} style={sel}>
            <option value="standby">Standby pool</option>{data.zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
          <Button size="sm" loading={busy} onClick={() => post()}>Post</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => post(true)}>Off duty</Button>
          <button onClick={() => setPicked(new Set())} style={{ marginLeft: "auto", border: "none", background: "none", color: C.textSub, fontSize: 12, cursor: "pointer" }}>Clear</button>
        </Card>
      )}

      {rows.length === 0 ? (
        <Card><Empty icon={<Users size={32} />} title="No volunteers here" sub={data.volunteers.length ? undefined : "Add volunteers in the Volunteers module first"} /></Card>
      ) : (
        <Card padding={0}>
          <Table>
            <Thead><Tr>
              {canPost && <Th style={{ width: 36 }}><input type="checkbox" aria-label="Select all" checked={rows.every(r => picked.has(r.id))} onChange={e => setPicked(e.target.checked ? new Set(rows.map(r => r.id)) : new Set())} /></Th>}
              <Th>Volunteer</Th>{desktop && <Th>Department</Th>}<Th>Posted at</Th><Th>Now</Th>
            </Tr></Thead>
            <Tbody>
              {rows.map(v => (
                <Tr key={v.id}>
                  {canPost && <Td><input type="checkbox" aria-label={`Select ${v.name}`} checked={picked.has(v.id)} onChange={() => setPicked(s => { const n = new Set(s); if (n.has(v.id)) n.delete(v.id); else n.add(v.id); return n; })} /></Td>}
                  <Td><span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{v.name}</span><p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>{v.code} · {v.mobile}</p></Td>
                  {desktop && <Td><span style={{ fontSize: 12, color: C.textSub }}>{data.departments.find(d => d.id === v.departmentId)?.name ?? "—"}</span></Td>}
                  <Td>{v.onDuty ? <span style={{ fontSize: 13, color: C.text }}>{zName(v.zoneId)}</span> : <span style={{ fontSize: 12, color: C.textMuted }}>Off duty</span>}</Td>
                  <Td>{v.deployment
                    ? <Badge variant={v.deployment.status === "reached" ? "green" : "orange"}>{v.deployment.status === "reached" ? "At" : "→"} {zName(v.deployment.toZoneId)}</Badge>
                    : <span style={{ fontSize: 12, color: C.textMuted }}>{v.onDuty ? "At post" : "—"}</span>}</Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </Card>
      )}

      {bc && <BroadcastModal duty={data} onClose={() => setBc(false)} />}
    </div>
  );
}

const chip: React.CSSProperties = { padding: "6px 11px", borderRadius: 20, fontSize: 12, cursor: "pointer", border: `1px solid ${C.border}`, background: C.surface, color: C.textSub, fontFamily: "inherit" };

function BroadcastModal({ duty, onClose }: { duty: Duty; onClose: () => void }) {
  const { toast } = useToast();
  const [to, setTo] = useState("all");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const body: Record<string, unknown> = { action: "broadcast", message: msg };
    if (to === "standby") body.zoneId = null;
    else if (to.startsWith("z:")) body.zoneId = Number(to.slice(2));
    else if (to.startsWith("d:")) body.departmentId = Number(to.slice(2));
    const r = await api<{ sent: number }>("/api/surveillance/deploy", "POST", body);
    setBusy(false);
    if (!r.ok) { toast(r.data.error ?? "Failed", "error"); return; }
    toast(`${r.data.sent} WhatsApp queued`, "success"); onClose();
  }
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <form role="dialog" aria-label="Broadcast" onSubmit={send} onClick={e => e.stopPropagation()} style={{ background: C.surface, borderRadius: 16, width: "100%", maxWidth: 460, padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <p style={{ flex: 1, margin: 0, fontWeight: 700, fontSize: 14, color: C.text }}>Broadcast to volunteers on duty</p>
          <button type="button" onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", cursor: "pointer", color: C.textMuted, display: "flex" }}><X size={17} /></button>
        </div>
        <select aria-label="Send to" value={to} onChange={e => setTo(e.target.value)} style={sel}>
          <option value="all">Everyone on duty</option><option value="standby">Standby pool</option>
          <optgroup label="Zone">{duty.zones.map(z => <option key={z.id} value={`z:${z.id}`}>{z.name}</option>)}</optgroup>
          <optgroup label="Department (on duty)">{duty.departments.map(d => <option key={d.id} value={`d:${d.id}`}>{d.name}</option>)}</optgroup>
        </select>
        <textarea value={msg} onChange={e => setMsg(e.target.value)} required placeholder="e.g. Open Gate 3 now. {name} = first name" aria-label="Message"
          style={{ ...sel, minHeight: 100, resize: "vertical" }} />
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" type="button" onClick={onClose}>Cancel</Button>
          <Button size="sm" type="submit" loading={busy} icon={<Megaphone size={13} />}>Send</Button>
        </div>
      </form>
    </div>
  );
}
