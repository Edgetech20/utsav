"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Users, Archive, ArchiveRestore, Trash2, Siren, X, Radio as RadioIcon, Search as SearchIcon } from "lucide-react";
import { C, Card, PageHeader, Button, Badge, Spinner, useDesktop } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import RadioConsole from "@/app/radio/RadioConsole";
import { useRadio } from "@/app/radio/RadioProvider";

type Level = "talk" | "listen" | "none";
type Mode = "all" | "leaders" | "admin";
type Vol = { id: number; name: string; code: string; isLeader: boolean; department: { name: string } };
type Member = { channelId: number; volunteerId: number; canTalk: boolean; volunteer: Vol };
type Chan = {
  id: number; name: string; description: string | null; leaders: Level; volunteers: Level; membersOnly: boolean;
  adminVolunteerId: number | null; priority: boolean; archived: boolean; members: Member[]; online: number; speaker: string | null;
};
type Data = { configured: boolean; settings: { enabled: boolean; access: Mode }; channels: Chan[]; volunteers: Vol[] };

const MODES: Array<[Mode, string, string]> = [
  ["all", "All users", "Leaders and volunteers, on their assigned channel"],
  ["leaders", "Leaders only", "Volunteers can't see or join the radio"],
  ["admin", "Admins only", "Super admin and walkie-talkie managers"],
];
const field: React.CSSProperties = { padding: "8px 11px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text, background: C.surface, width: "100%", boxSizing: "border-box", fontFamily: "inherit" };
const lbl: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 5, fontSize: 11, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.06em" };

async function call(url: string, method: string, body?: unknown) {
  const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  const d = await r?.json().catch(() => ({}));
  return { ok: !!r?.ok, error: (d?.error as string) ?? (r ? `Failed (${r.status})` : "No connection") };
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(15,23,42,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-label={title} onClick={e => e.stopPropagation()} style={{ background: C.surface, borderRadius: 16, width: "100%", maxWidth: 520, maxHeight: "90vh", display: "flex", flexDirection: "column", boxShadow: "0 8px 40px rgba(0,0,0,0.18)" }}>
        <div style={{ padding: "14px 20px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <p style={{ fontWeight: 700, fontSize: 15, color: C.text, margin: 0 }}>{title}</p>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", color: C.textMuted, display: "flex" }}><X size={16} /></button>
        </div>
        <div style={{ padding: "16px 20px", overflowY: "auto" }}>{children}</div>
      </div>
    </div>
  );
}

export default function RadioAdminPage() {
  const desktop = useDesktop();
  const radio = useRadio();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/radio/channels", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) { setErr(r?.status === 403 ? "Only the super admin can manage the walkie-talkie." : "Couldn't load the walkie-talkie."); return; }
    setErr(""); setData(await r.json());
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-and-poll; state is set after the await
  useEffect(() => { load(); const id = setInterval(load, 5000); return () => clearInterval(id); }, [load]);

  const changed = () => { load(); radio?.refresh(); }; // my own console picks up channel changes at once

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <PageHeader title="Walkie-Talkie" sub="Push-to-talk voice channels for leaders and volunteers. You always have full access." />
      {err && <p role="alert" style={{ margin: 0, padding: "10px 12px", borderRadius: 8, background: C.redBg, color: C.red, fontSize: 13 }}>{err}</p>}
      {data && !data.configured && (
        <Card style={{ borderColor: "#FCD34D", background: "#FFFBEB" }}>
          <p style={{ margin: 0, fontSize: 13.5, color: "#92400E", lineHeight: 1.6 }}>
            <strong>Voice server not set up.</strong> Create a free project at livekit.io → Settings → Keys, then add
            <code> LIVEKIT_URL</code>, <code>LIVEKIT_API_KEY</code> and <code>LIVEKIT_API_SECRET</code> to the server&apos;s <code>.env</code> and restart.
            Channels and permissions below already work; talking starts once the keys are in.
          </p>
        </Card>
      )}
      <div style={{ display: "grid", gridTemplateColumns: desktop ? "minmax(320px,420px) 1fr" : "1fr", gap: 16, alignItems: "start" }}>
        <div style={desktop ? { position: "sticky", top: 16 } : undefined}><RadioConsole title={false} /></div>
        {!data ? (!err && <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div>) : <Manage data={data} changed={changed} />}
      </div>
    </div>
  );
}

// ── Manage ───────────────────────────────────────────────────────────────────
function Manage({ data, changed }: { data: Data; changed: () => void }) {
  const { toast } = useToast();
  const [edit, setEdit] = useState<Partial<Chan> | null>(null);
  const [membersOf, setMembersOf] = useState<number | null>(null);
  const [del, setDel] = useState<Chan | null>(null);
  const [saving, setSaving] = useState(false);
  const s = data.settings;
  const volName = (id: number | null) => data.volunteers.find(v => v.id === id)?.name;
  const assigned = new Set(data.channels.filter(c => !c.archived).flatMap(c => c.members.map(m => m.volunteerId)));
  const unassigned = data.volunteers.filter(v => !assigned.has(v.id)).length;

  async function settings(body: Partial<Data["settings"]>) {
    const r = await call("/api/radio/settings", "PUT", body);
    if (!r.ok) { toast(r.error, "error"); return; }
    toast("Walkie-talkie access updated. Applied to everyone connected.", "success"); changed();
  }
  async function saveChannel() {
    if (!edit?.name?.trim()) { toast("Channel name is required", "error"); return; }
    setSaving(true);
    const r = await call("/api/radio/channels", edit.id ? "PUT" : "POST", edit);
    setSaving(false);
    if (!r.ok) { toast(r.error, "error"); return; }
    toast(edit.id ? "Channel saved" : "Channel created", "success"); setEdit(null); changed();
  }
  async function archive(c: Chan) {
    const r = await call("/api/radio/channels", "PUT", { id: c.id, archived: !c.archived });
    if (!r.ok) { toast(r.error, "error"); return; }
    toast(c.archived ? `${c.name} restored` : `${c.name} archived, everyone in it was disconnected`, "success"); changed();
  }
  async function remove() {
    if (!del) return;
    const r = await call(`/api/radio/channels?id=${del.id}`, "DELETE");
    if (!r.ok) { toast(r.error, "error"); return; }
    toast(`${del.name} deleted`, "success"); setDel(null); changed();
  }

  const active = data.channels.filter(c => !c.archived), archived = data.channels.filter(c => c.archived);
  const totalOnline = active.reduce((a, c) => a + c.online, 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
      {/* Access */}
      <Card style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: C.text }}>Who can use the walkie-talkie</span>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600, color: s.enabled ? C.green : C.textSub, cursor: "pointer" }}>
            <input type="checkbox" checked={s.enabled} onChange={e => settings({ enabled: e.target.checked })} style={{ width: 16, height: 16 }} />
            {s.enabled ? "On" : "Off for everyone but you"}
          </label>
        </div>
        <div role="radiogroup" aria-label="Access" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 8, opacity: s.enabled ? 1 : 0.5 }}>
          {MODES.map(([m, label, sub]) => {
            const on = s.access === m;
            return (
              <button key={m} role="radio" aria-checked={on} disabled={!s.enabled} onClick={() => !on && settings({ access: m })}
                style={{ textAlign: "left", padding: "10px 12px", borderRadius: 10, border: `1.5px solid ${on ? C.gold : C.border}`, background: on ? C.goldBg : C.surface, cursor: s.enabled ? "pointer" : "not-allowed", fontFamily: "inherit" }}>
                <span style={{ display: "block", fontSize: 13.5, fontWeight: 700, color: C.text }}>{label}</span>
                <span style={{ display: "block", fontSize: 11.5, color: C.textMuted, marginTop: 2 }}>{sub}</span>
              </button>
            );
          })}
        </div>
        <p style={{ margin: 0, fontSize: 12, color: C.textMuted, lineHeight: 1.5 }}>
          Changes apply at once. Leaders and volunteers only get the channel you assign them to (under Assign people) and can&apos;t switch; admins see every channel.
        </p>
      </Card>

      {/* Channels */}
      <Card padding={0}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "14px 16px", borderBottom: `1px solid ${C.border}` }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: C.text }}>Channels <span style={{ fontWeight: 500, color: C.textMuted }}>· {totalOnline} online now · {unassigned} volunteer{unassigned === 1 ? "" : "s"} without a channel</span></span>
          <Button size="sm" icon={<Plus size={13} />} onClick={() => setEdit({ name: "", description: "", priority: false, adminVolunteerId: null })}>New channel</Button>
        </div>
        {[...active, ...archived].map((c, i) => (
          <div key={c.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px 16px", borderTop: i ? `1px solid ${C.borderLight}` : "none", opacity: c.archived ? 0.6 : 1, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 260px", minWidth: 0 }}>
              <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: 14, fontWeight: 700, color: C.text }}>
                {c.priority ? <Siren size={15} color={C.red} aria-hidden /> : <RadioIcon size={15} color={C.gold} aria-hidden />}
                {c.name}
                {c.priority && <Badge variant="red">Emergency</Badge>}
                {c.archived && <Badge variant="gray">Archived</Badge>}
              </p>
              <p style={{ margin: "3px 0 0", fontSize: 12, color: C.textSub }}>
                <strong>{c.members.length}</strong> assigned{c.members.length ? ` (${c.members.filter(m => !m.canTalk).length} listen only)` : ""}
                {c.adminVolunteerId && ` · Admin: ${volName(c.adminVolunteerId) ?? "—"}`}
              </p>
              {!c.archived && (
                <p style={{ margin: "3px 0 0", fontSize: 12, color: c.speaker ? C.red : C.textMuted, fontWeight: c.speaker ? 700 : 400 }}>
                  {c.online} online{c.speaker ? ` · ${c.speaker} is talking` : ""}
                </p>
              )}
            </div>
            <div style={{ display: "flex", gap: 4 }}>
              <Button variant="ghost" size="sm" icon={<Users size={12} />} onClick={() => setMembersOf(c.id)} title="Assign people">Assign people</Button>
              <Button variant="ghost" size="sm" icon={<Pencil size={12} />} style={{ padding: "5px 8px" }} onClick={() => setEdit(c)} title="Edit" aria-label={`Edit ${c.name}`} />
              <Button variant="ghost" size="sm" icon={c.archived ? <ArchiveRestore size={12} /> : <Archive size={12} />} style={{ padding: "5px 8px" }} onClick={() => archive(c)} title={c.archived ? "Restore" : "Archive"} aria-label={c.archived ? `Restore ${c.name}` : `Archive ${c.name}`} />
              <Button variant="ghost" size="sm" icon={<Trash2 size={12} />} style={{ padding: "5px 8px", color: C.red }} onClick={() => setDel(c)} title="Delete" aria-label={`Delete ${c.name}`} />
            </div>
          </div>
        ))}
      </Card>

      {edit && (
        <Modal title={edit.id ? `Edit ${edit.name || "channel"}` : "New channel"} onClose={() => setEdit(null)}>
          <form onSubmit={e => { e.preventDefault(); saveChannel(); }} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <label style={lbl}>Name *<input autoFocus required value={edit.name ?? ""} onChange={e => setEdit({ ...edit, name: e.target.value })} style={field} /></label>
            <label style={lbl}>Description<input value={edit.description ?? ""} onChange={e => setEdit({ ...edit, description: e.target.value })} style={field} placeholder="What this channel is for" /></label>
            <label style={lbl}>Channel admin (always joins and talks)
              <select value={edit.adminVolunteerId ?? ""} onChange={e => setEdit({ ...edit, adminVolunteerId: Number(e.target.value) || null })} style={field}>
                <option value="">None</option>
                {data.volunteers.map(v => <option key={v.id} value={v.id}>{v.name} · {v.code} · {v.department.name}</option>)}
              </select>
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.text, cursor: "pointer" }}>
              <input type="checkbox" checked={!!edit.priority} onChange={e => setEdit({ ...edit, priority: e.target.checked })} />
              Emergency channel: listed first, notifies every time someone talks
            </label>
            <p style={{ margin: 0, fontSize: 12, color: C.textMuted }}>Assign people after saving, with Assign people. The global setting still applies: with &quot;Leaders only&quot;, volunteers can&apos;t join.</p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button variant="ghost" size="sm" type="button" onClick={() => setEdit(null)}>Cancel</Button>
              <Button size="sm" type="submit" loading={saving}>{edit.id ? "Save" : "Create"}</Button>
            </div>
          </form>
        </Modal>
      )}

      {membersOf !== null && (() => {
        const c = data.channels.find(x => x.id === membersOf);
        return c ? <Members c={c} data={data} onClose={() => setMembersOf(null)} changed={changed} /> : null;
      })()}

      {del && (
        <Modal title={`Delete ${del.name}?`} onClose={() => setDel(null)}>
          <p style={{ margin: "0 0 14px", fontSize: 13.5, color: C.textSub, lineHeight: 1.55 }}>
            Everyone in it is disconnected and its member list is removed. To keep it for later, archive it instead.
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Button variant="ghost" size="sm" onClick={() => setDel(null)}>Cancel</Button>
            <Button variant="danger" size="sm" onClick={remove}>Delete channel</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Members({ c, data, onClose, changed }: { c: Chan; data: Data; onClose: () => void; changed: () => void }) {
  const { toast } = useToast();
  const volunteers = data.volunteers;
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<Set<number>>(new Set());
  const [talk, setTalk] = useState(true);
  const inIds = new Set(c.members.map(m => m.volunteerId));
  const elsewhere = new Map(data.channels.filter(x => x.id !== c.id).flatMap(x => x.members.map(m => [m.volunteerId, x.name] as const)));
  const depts = [...new Set(volunteers.map(v => v.department.name))].sort();
  const term = q.trim().toLowerCase();
  const found = term ? volunteers.filter(v => !inIds.has(v.id) && [v.name, v.code, v.department.name].some(x => x.toLowerCase().includes(term))).slice(0, 30) : [];
  const moving = [...pick].filter(id => elsewhere.has(id)).length;

  async function add() {
    const r = await call("/api/radio/members", "POST", { channelId: c.id, volunteerIds: [...pick], canTalk: talk });
    if (!r.ok) { toast(r.error, "error"); return; }
    toast(`Assigned ${pick.size}`, "success"); setPick(new Set()); setQ(""); changed();
  }
  const pickDept = (d: string) => setPick(new Set(volunteers.filter(v => v.department.name === d && !inIds.has(v.id)).map(v => v.id)));
  async function setCanTalk(m: Member, canTalk: boolean) {
    const r = await call("/api/radio/members", "PATCH", { channelId: c.id, volunteerId: m.volunteerId, canTalk });
    if (!r.ok) toast(r.error, "error"); else changed();
  }
  async function drop(m: Member) {
    const r = await call(`/api/radio/members?channelId=${c.id}&volunteerId=${m.volunteerId}`, "DELETE");
    if (!r.ok) toast(r.error, "error"); else { toast(`${m.volunteer.name} removed`, "success"); changed(); }
  }

  return (
    <Modal title={`Assign people · ${c.name}`} onClose={onClose}>
      <p style={{ margin: "0 0 12px", fontSize: 12.5, color: C.textSub, lineHeight: 1.5 }}>
        Only the people assigned here can use this channel, and they can&apos;t switch to another. Each person has one channel: assigning someone here moves them out of their old one.
      </p>
      <select value="" onChange={e => e.target.value && pickDept(e.target.value)} style={{ ...field, marginBottom: 6 }} aria-label="Pick a whole department">
        <option value="">Pick a whole department…</option>
        {depts.map(d => <option key={d} value={d}>{d} ({volunteers.filter(v => v.department.name === d && !inIds.has(v.id)).length} not here yet)</option>)}
      </select>
      <div style={{ position: "relative" }}>
        <SearchIcon size={14} color={C.textMuted} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }} aria-hidden />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="…or search a volunteer" aria-label="Search volunteers" style={{ ...field, paddingLeft: 30 }} />
      </div>
      {found.length > 0 && (
        <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, marginTop: 6, maxHeight: 200, overflowY: "auto" }}>
          {found.map(v => (
            <label key={v.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", fontSize: 13, cursor: "pointer", borderTop: `1px solid ${C.borderLight}` }}>
              <input type="checkbox" checked={pick.has(v.id)} onChange={() => setPick(p => { const n = new Set(p); if (n.has(v.id)) n.delete(v.id); else n.add(v.id); return n; })} />
              <span style={{ fontWeight: 600, color: C.text }}>{v.name}</span>
              <span style={{ color: C.textMuted, fontSize: 12 }}>{v.code} · {v.department.name}{v.isLeader ? " · Leader" : ""}</span>
              {elsewhere.has(v.id) && <span style={{ marginLeft: "auto", fontSize: 11.5, color: "#9A7B45" }}>now in {elsewhere.get(v.id)}</span>}
            </label>
          ))}
        </div>
      )}
      {pick.size > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8, flexWrap: "wrap" }}>
          <select value={talk ? "talk" : "listen"} onChange={e => setTalk(e.target.value === "talk")} style={{ ...field, width: "auto" }} aria-label="Access for new members">
            <option value="talk">Can talk</option><option value="listen">Listen only</option>
          </select>
          <Button size="sm" icon={<Plus size={12} />} onClick={add}>Assign {pick.size}</Button>
          <Button size="sm" variant="ghost" onClick={() => setPick(new Set())}>Clear</Button>
          {moving > 0 && <span style={{ fontSize: 12, color: "#9A7B45" }}>{moving} will move from another channel</span>}
        </div>
      )}

      <p style={{ fontSize: 11, fontWeight: 700, color: C.textMuted, textTransform: "uppercase", letterSpacing: "0.07em", margin: "16px 0 6px" }}>Assigned · {c.members.length}</p>
      {c.members.length === 0 && <p style={{ margin: 0, fontSize: 13, color: C.textMuted }}>Nobody assigned yet.</p>}
      {c.members.map(m => (
        <div key={m.volunteerId} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 0", borderTop: `1px solid ${C.borderLight}` }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 13 }}>
            <span style={{ fontWeight: 600, color: C.text }}>{m.volunteer.name}</span>
            <span style={{ color: C.textMuted, fontSize: 12 }}> · {m.volunteer.code} · {m.volunteer.department.name}</span>
          </span>
          <select value={m.canTalk ? "talk" : "listen"} onChange={e => setCanTalk(m, e.target.value === "talk")} aria-label={`Access for ${m.volunteer.name}`} style={{ ...field, width: "auto", padding: "4px 8px", fontSize: 12 }}>
            <option value="talk">Can talk</option><option value="listen">Listen only</option>
          </select>
          <Button variant="ghost" size="sm" icon={<Trash2 size={12} />} style={{ padding: "5px 8px", color: C.red }} onClick={() => drop(m)} aria-label={`Remove ${m.volunteer.name}`} />
        </div>
      ))}
    </Modal>
  );
}
