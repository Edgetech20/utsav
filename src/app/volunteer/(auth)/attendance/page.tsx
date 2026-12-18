"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardCheck, Crown, CalendarPlus, X, Lock, CalendarDays, Plus } from "lucide-react";
import { C, Button, Search, PageHeader, Th, Td, Tr, Card, Empty, Spinner, Avatar, Pagination, useDesktop } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { useCampUser } from "@/app/camp/(auth)/CampNav";
import { volCanAttend } from "../VolNav";
import { leadTitle } from "@/lib/volRoles";

const PER_PAGE = 25;

type Dept = { id: number; code: string; name: string; isActive: boolean };
type Row = { id: number; code: string; name: string; mobile: string; isLeader: boolean; leadRank: number | null; departmentId: number; present: boolean | null; markedBy: string | null };
type Day = { date: string; label: string | null };
type Data = { date: string; today: string; schedule: Day[]; open: boolean; volunteers: Row[] };

const field: React.CSSProperties = { padding: "8px 10px", borderRadius: 8, border: `1px solid ${C.border}`, fontSize: 13, background: C.surface, color: C.text, fontFamily: "inherit", height: 36, boxSizing: "border-box" };
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
const fmt = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const parts = (d: string) => {
  const x = new Date(d + "T00:00:00");
  return { day: x.getDate(), mon: x.toLocaleDateString("en-IN", { month: "short" }), wk: x.toLocaleDateString("en-IN", { weekday: "long" }) };
};
const STATUS = {
  p: { label: "Present",    fg: "#047857", bg: C.greenBg, bar: C.green },
  a: { label: "Absent",     fg: "#B91C1C", bg: C.redBg,   bar: C.red },
  u: { label: "Not marked", fg: C.textSub, bg: "#F1F5F9", bar: "#E2E8F0" },
} as const;
const statusOf = (v: Row) => (v.present === true ? STATUS.p : v.present === false ? STATUS.a : STATUS.u);

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(15,23,42,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()} style={{ background: C.surface, borderRadius: 16, width: "100%", maxWidth: 440, boxShadow: "0 24px 64px -12px rgba(15,23,42,0.28)" }}>
        <div style={{ padding: "16px 22px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <p style={{ fontWeight: 700, fontSize: 15, color: C.text, margin: 0 }}>{title}</p>
          <button className="att-btn" onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", color: C.textMuted, display: "flex", padding: 4, borderRadius: 6 }}><X size={16} /></button>
        </div>
        <div style={{ padding: "18px 22px" }}>{children}</div>
      </div>
    </div>
  );
}

/** Present / absent / not-marked as one split bar. */
function SplitBar({ p, a, reg, h = 8 }: { p: number; a: number; reg: number; h?: number }) {
  return (
    <div aria-hidden style={{ display: "flex", height: h, borderRadius: 99, overflow: "hidden", background: STATUS.u.bar, gap: p && a ? 2 : 0 }}>
      {p > 0 && <span style={{ width: `${(p / reg) * 100}%`, background: STATUS.p.bar, transition: "width .4s cubic-bezier(.16,1,.3,1)" }} />}
      {a > 0 && <span style={{ width: `${(a / reg) * 100}%`, background: STATUS.a.bar, transition: "width .4s cubic-bezier(.16,1,.3,1)" }} />}
    </div>
  );
}

// Wide screens: list (left, large) + summary column (right). Narrow: stacked, summary first.
const CSS = `
.att-grid { display: grid; gap: 20px; align-items: start; }
.att-side { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
@media (min-width: 1100px) {
  .att-grid { grid-template-columns: minmax(0, 1fr) 360px; }
  .att-main { grid-column: 1; grid-row: 1; }
  .att-side { grid-column: 2; grid-row: 1; }
}
.att-root ::selection { background: ${C.goldBg}; color: ${C.text}; }
.att-btn:focus-visible, .att-root select:focus-visible, .att-root input:focus-visible { outline: 2px solid ${C.gold}; outline-offset: 2px; }
.att-row:hover { background: #FAFBFC; }
.att-dept { transition: background .15s; }
.att-dept:hover { background: #FAFBFC; }
.att-day { transition: background .15s, border-color .15s; }
.att-day:hover { border-color: ${C.goldBorder}; }
.att-day .att-rm { opacity: 0; transition: opacity .15s; }
.att-day:hover .att-rm, .att-day:focus-within .att-rm { opacity: 1; }
@media (hover: none) { .att-day .att-rm { opacity: 1; } }
.att-seg button { transition: background .15s, color .15s; }
.att-seg button:hover:not([aria-pressed="true"]):not(:disabled) { background: #F8FAFC; color: ${C.text}; }
`;
const panelHead: React.CSSProperties = { padding: "14px 18px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 };
const panelTitle: React.CSSProperties = { fontSize: 13.5, fontWeight: 700, color: C.text, margin: 0 };
const deptCols = "minmax(0, 1fr) 30px 32px 30px 30px 38px";
const num: React.CSSProperties = { textAlign: "right", fontVariantNumeric: "tabular-nums" };
const lbl: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 6, fontSize: 12, fontWeight: 600, color: C.textSub };

export default function AttendancePage() {
  const user = useCampUser();
  const canMark = volCanAttend(user); // schedule days + mark (marking also needs the day open)
  const desktop = useDesktop();
  const { toast } = useToast();
  const [date, setDate] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [depts, setDepts] = useState<Dept[]>([]);
  const [deptF, setDeptF] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<number | null>(null);
  const [newDay, setNewDay] = useState<{ date: string; label: string } | null>(null); // open = schedule dialog
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (d: string) => {
    const r = await fetch(`/api/volunteer/attendance${d ? `?date=${d}` : ""}`);
    if (!r.ok) { toast("Failed to load attendance", "error"); return; }
    const j: Data = await r.json();
    setData(j); setDate(j.date);
  }, [toast]);

  useEffect(() => {
    load("");
    fetch("/api/volunteer/departments").then(r => r.ok ? r.json() : []).then(d => Array.isArray(d) && setDepts(d));
  }, [load]);

  async function mark(v: Row, present: boolean) {
    if (!data) return;
    const next = v.present === present ? null : present; // click again to clear
    setBusy(v.id);
    const res = await fetch("/api/volunteer/attendance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ volunteerId: v.id, present: next }) });
    setBusy(null);
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? "Failed to save", "error"); return; }
    setData({ ...data, volunteers: data.volunteers.map(x => x.id === v.id ? { ...x, present: next, markedBy: next === null ? null : user.email } : x) });
  }

  async function schedule(method: "PUT" | "DELETE", body: { date: string; label?: string }) {
    setSaving(true);
    const res = await fetch("/api/volunteer/attendance", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setSaving(false);
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? "Failed", "error"); return; }
    toast(method === "PUT" ? `Attendance scheduled for ${fmt(body.date)}` : `${fmt(body.date)} removed from schedule`, "success");
    if (method === "PUT") setNewDay(null);
    load(data?.date ?? "");
  }

  // Registered vs present, per department
  const summary = useMemo(() => {
    const by = new Map<number, { reg: number; p: number; a: number }>();
    for (const v of data?.volunteers ?? []) {
      const s = by.get(v.departmentId) ?? { reg: 0, p: 0, a: 0 };
      s.reg++; if (v.present === true) s.p++; else if (v.present === false) s.a++;
      by.set(v.departmentId, s);
    }
    return depts.filter(d => by.has(d.id)).map(d => ({ dept: d, ...by.get(d.id)! }));
  }, [data, depts]);
  const total = summary.reduce((a, s) => ({ reg: a.reg + s.reg, p: a.p + s.p, a: a.a + s.a }), { reg: 0, p: 0, a: 0 });

  const term = q.trim().toLowerCase();
  const shown = (data?.volunteers ?? []).filter(v =>
    (!deptF || v.departmentId === Number(deptF)) &&
    (!term || v.name.toLowerCase().includes(term) || v.code.toLowerCase().includes(term) || v.mobile.includes(term)));
  // back to page 1 whenever the list changes shape (filter, search, day)
  useEffect(() => setPage(1), [deptF, q, date]);
  const paged = shown.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const deptName = (id: number) => depts.find(d => d.id === id)?.name ?? "";
  const isToday = data && data.date === data.today;

  const statusLine = !data ? "Loading…"
    : data.open ? "Open: marking today"
    : data.date > data.today ? "Upcoming, opens on the day"
    : data.date < data.today ? "Past day, view only"
    : "Not a scheduled day, closed";
  const longDate = data ? new Date(data.date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "";
  const unmarked = total.reg - total.p - total.a;

  return (
    <div className="att-root" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <style>{CSS}</style>
      <PageHeader
        title="Attendance"
        sub={data ? `${longDate}${isToday ? " · today" : ""}` : "Loading…"}
        actions={
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 36, padding: "0 12px", borderRadius: 8, fontSize: 12.5, fontWeight: 600, background: data?.open ? C.greenBg : "#F1F5F9", color: data?.open ? "#047857" : C.textSub }}>
              {data?.open ? <span style={{ width: 7, height: 7, borderRadius: 99, background: C.green, boxShadow: `0 0 0 3px rgba(16,185,129,0.18)` }} /> : <Lock size={12} />}
              {statusLine}
            </span>
            <input type="date" aria-label="View date" title="View attendance for a date" value={date} onChange={e => e.target.value && load(e.target.value)} style={field} />
          </div>
        }
      />

      {!data ? (
        <Card><div style={{ display: "flex", justifyContent: "center", padding: 48 }}><Spinner size={22} /></div></Card>
      ) : (
        <div className="att-grid">
          {/* ── Side column ── */}
          <aside className="att-side" aria-label="Summary">
            {data.volunteers.length > 0 && (
              <Card padding={0}>
                <div style={{ padding: "18px 18px 16px" }}>
                  <p style={{ fontSize: 12.5, fontWeight: 600, color: C.textSub, margin: 0 }}>Present</p>
                  <p style={{ display: "flex", alignItems: "baseline", gap: 8, margin: "6px 0 14px", fontVariantNumeric: "tabular-nums" }}>
                    <span style={{ fontSize: 34, fontWeight: 800, color: C.text, letterSpacing: "-0.02em", lineHeight: 1 }}>{total.p}</span>
                    <span style={{ fontSize: 15, fontWeight: 600, color: C.textMuted }}>of {total.reg} registered</span>
                    <span style={{ marginLeft: "auto", fontSize: 15, fontWeight: 700, color: STATUS.p.fg }}>{pct(total.p, total.reg)}%</span>
                  </p>
                  <SplitBar p={total.p} a={total.a} reg={total.reg} h={10} />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", borderTop: `1px solid ${C.border}` }}>
                  {([[STATUS.p, total.p], [STATUS.a, total.a], [STATUS.u, unmarked]] as const).map(([st, n], i) => (
                    <div key={st.label} style={{ padding: "12px 14px", borderLeft: i ? `1px solid ${C.border}` : "none" }}>
                      <p style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: C.textSub, margin: 0 }}>
                        <span style={{ width: 8, height: 8, borderRadius: 2, background: st.bar, flexShrink: 0 }} />{st.label}
                      </p>
                      <p style={{ fontSize: 18, fontWeight: 700, color: C.text, margin: "3px 0 0", fontVariantNumeric: "tabular-nums" }}>{n}</p>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {summary.length > 0 && (
              <Card padding={0}>
                <div style={panelHead}>
                  <p style={panelTitle}>By department</p>
                  {deptF && <button className="att-btn" onClick={() => setDeptF("")} style={{ border: "none", background: "none", padding: "2px 4px", borderRadius: 4, fontSize: 12, fontWeight: 600, color: "#9A7B45", cursor: "pointer" }}>Show all</button>}
                </div>
                <div style={{ fontSize: 12.5 }}>
                  <div aria-hidden style={{ display: "grid", gridTemplateColumns: deptCols, gap: 6, padding: "8px 18px", color: C.textMuted, fontSize: 10.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", background: "#FAFBFC", borderBottom: `1px solid ${C.border}` }}>
                    <span>Department</span>
                    <span title="Registered" style={num}>Reg</span>
                    <span title="Present" style={num}>Pres</span>
                    <span title="Absent" style={num}>Abs</span>
                    <span title="Not marked" style={num}>N/M</span>
                    <span style={num}>%</span>
                  </div>
                  {summary.map((s, i) => {
                    const on = deptF === String(s.dept.id);
                    return (
                      <button key={s.dept.id} className="att-btn att-dept" onClick={() => setDeptF(on ? "" : String(s.dept.id))} aria-pressed={on}
                        aria-label={`${s.dept.name}: ${s.p} of ${s.reg} present, ${s.a} absent, ${s.reg - s.p - s.a} not marked. ${on ? "Showing only this department" : "Show only this department"}`}
                        style={{ display: "grid", gridTemplateColumns: deptCols, gap: 6, alignItems: "center", width: "100%", padding: "11px 18px", border: "none", borderTop: i ? `1px solid ${C.borderLight}` : "none", background: on ? C.goldBg : "transparent", boxShadow: on ? `inset 2px 0 0 ${C.gold}` : "none", cursor: "pointer", fontFamily: "inherit", fontSize: "inherit", textAlign: "left", color: C.text }}>
                        <span aria-hidden style={{ minWidth: 0 }}>
                          <span style={{ display: "block", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginBottom: 6 }}>{s.dept.name}</span>
                          <SplitBar p={s.p} a={s.a} reg={s.reg} h={5} />
                        </span>
                        <span aria-hidden style={{ ...num, color: C.textSub }}>{s.reg}</span>
                        <span aria-hidden style={{ ...num, color: STATUS.p.fg, fontWeight: 700 }}>{s.p}</span>
                        <span aria-hidden style={{ ...num, color: s.a ? STATUS.a.fg : C.textMuted }}>{s.a}</span>
                        <span aria-hidden style={{ ...num, color: C.textMuted }}>{s.reg - s.p - s.a}</span>
                        <span aria-hidden style={{ ...num, fontWeight: 700, color: C.text }}>{pct(s.p, s.reg)}%</span>
                      </button>
                    );
                  })}
                </div>
              </Card>
            )}

            <Card padding={0}>
              <div style={panelHead}>
                <p style={panelTitle}>Attendance days</p>
                {canMark && (
                  <button className="att-btn" onClick={() => setNewDay({ date: "", label: "" })} aria-label="Schedule a day"
                    style={{ display: "flex", alignItems: "center", gap: 4, border: "none", background: "none", padding: "2px 4px", borderRadius: 4, fontSize: 12, fontWeight: 600, color: "#9A7B45", cursor: "pointer" }}>
                    <Plus size={13} /> Add
                  </button>
                )}
              </div>
              {data.schedule.length === 0 ? (
                <div style={{ padding: "22px 18px", textAlign: "center" }}>
                  <CalendarDays size={22} color={C.textMuted} style={{ marginBottom: 8 }} />
                  <p style={{ fontSize: 13, fontWeight: 600, color: C.text, margin: 0 }}>No days scheduled</p>
                  <p style={{ fontSize: 12.5, color: C.textSub, margin: "4px 0 0", lineHeight: 1.55 }}>
                    Attendance opens only on a scheduled day, for that day.
                  </p>
                  {canMark && <Button size="sm" icon={<CalendarPlus size={13} />} onClick={() => setNewDay({ date: "", label: "" })} style={{ marginTop: 12 }}>Schedule a day</Button>}
                </div>
              ) : (
                <ul style={{ listStyle: "none", margin: 0, padding: 8, display: "flex", flexDirection: "column", gap: 4 }}>
                  {data.schedule.map(d => {
                    const on = d.date === data.date, past = d.date < data.today, isToday = d.date === data.today;
                    const { day, mon, wk } = parts(d.date);
                    return (
                      <li key={d.date} className="att-day" style={{ display: "flex", alignItems: "center", borderRadius: 10, border: `1px solid ${on ? C.goldBorder : "transparent"}`, background: on ? C.goldBg : "transparent" }}>
                        <button className="att-btn" onClick={() => load(d.date)} aria-current={on ? "date" : undefined}
                          style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12, padding: "8px 10px", border: "none", background: "none", borderRadius: 10, cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}>
                          <span style={{ width: 40, flexShrink: 0, borderRadius: 8, overflow: "hidden", textAlign: "center", border: `1px solid ${isToday ? "rgba(16,185,129,0.35)" : C.border}`, background: C.surface, opacity: past && !on ? 0.6 : 1 }}>
                            <span style={{ display: "block", fontSize: 9.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", padding: "2px 0", color: "#fff", background: isToday ? C.green : past ? C.textMuted : C.text }}>{mon}</span>
                            <span style={{ display: "block", fontSize: 16, fontWeight: 800, color: C.text, padding: "2px 0 3px", fontVariantNumeric: "tabular-nums" }}>{day}</span>
                          </span>
                          <span style={{ minWidth: 0 }}>
                            <span style={{ display: "block", fontSize: 13, fontWeight: 600, color: past && !on ? C.textSub : C.text }}>
                              {wk}{isToday && <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, color: "#047857" }}>Today</span>}
                            </span>
                            <span style={{ display: "block", fontSize: 12, color: C.textMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {d.label || (past ? "Completed" : isToday ? "Open now" : "Upcoming")}
                            </span>
                          </span>
                        </button>
                        {canMark && !past && (
                          <button className="att-btn att-rm" onClick={() => confirm(`Remove ${fmt(d.date)} from the schedule?`) && schedule("DELETE", { date: d.date })} aria-label={`Remove ${fmt(d.date)} from schedule`} disabled={saving}
                            style={{ border: "none", background: "none", padding: 8, marginRight: 4, borderRadius: 6, color: C.textMuted, cursor: "pointer", display: "flex" }}><X size={14} /></button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </aside>

          {/* ── Main column: marking sheet ── */}
          <section className="att-main" aria-label="Volunteers" style={{ minWidth: 0 }}>
            {!data.volunteers.length ? (
              <Card><Empty icon={<ClipboardCheck size={36} />} title="No volunteers yet" sub="Register volunteers first" /></Card>
            ) : (
              <Card padding={0} style={{ overflow: "hidden" }}>
                <div style={{ ...panelHead, flexWrap: "wrap", padding: "14px 18px" }}>
                  <p style={panelTitle}>
                    Volunteers <span style={{ fontWeight: 500, color: C.textMuted, fontVariantNumeric: "tabular-nums" }}>· {shown.length}{shown.length !== data.volunteers.length && ` of ${data.volunteers.length}`}</span>
                  </p>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <Search placeholder="Search name, ID, mobile…" value={q} onChange={e => setQ(e.target.value)} width={desktop ? 240 : "100%"} style={{ height: 36 }} />
                    <select aria-label="Department" value={deptF} onChange={e => setDeptF(e.target.value)} style={field}>
                      <option value="">All departments</option>
                      {depts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </div>
                </div>

                {!data.open && (
                  <p role="status" style={{ display: "flex", alignItems: "center", gap: 8, margin: 0, padding: "10px 18px", background: "#FAFBFC", borderBottom: `1px solid ${C.border}`, fontSize: 12.5, color: C.textSub }}>
                    <Lock size={13} style={{ flexShrink: 0 }} />
                    {data.date > data.today ? "This day is still to come. Attendance opens on the day."
                      : data.date < data.today ? "Past day, view only."
                      : canMark ? "Today is not a scheduled attendance day. Schedule it to open marking." : "Today is not a scheduled attendance day, so marking is closed."}
                  </p>
                )}

                <div style={{ overflowX: "auto" }}>
                  <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 480 }}>
                    <thead style={{ background: "#FAFBFC" }}>
                      <Tr>
                        <Th style={{ paddingLeft: 18 }}>Volunteer</Th>
                        {!deptF && <Th>Department</Th>}
                        {desktop && <Th>Marked by</Th>}
                        <Th style={{ textAlign: "right", paddingRight: 18 }}>{canMark && data.open ? "Mark" : "Status"}</Th>
                      </Tr>
                    </thead>
                    <tbody>
                      {paged.map(v => {
                        const st = statusOf(v);
                        return (
                          <Tr key={v.id} className="att-row" style={{ opacity: busy === v.id ? 0.55 : 1 }}>
                            <Td style={{ paddingLeft: 18 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                                <Avatar name={v.name} size={34} style={v.isLeader ? { background: C.goldBg, color: "#9A7B45" } : undefined} />
                                <div style={{ minWidth: 0 }}>
                                  <p style={{ display: "flex", alignItems: "center", gap: 5, fontWeight: 600, color: C.text, margin: 0 }}>
                                    {v.name}{v.isLeader && <Crown size={12} color={C.gold} aria-label={leadTitle(v) ?? ""}><title>{leadTitle(v)}</title></Crown>}
                                  </p>
                                  <p style={{ fontSize: 11.5, fontWeight: 700, color: "#9A7B45", letterSpacing: "0.04em", margin: "1px 0 0", fontVariantNumeric: "tabular-nums" }}>{v.code}</p>
                                </div>
                              </div>
                            </Td>
                            {!deptF && <Td><span style={{ fontSize: 12.5, color: C.textSub }}>{deptName(v.departmentId)}</span></Td>}
                            {desktop && <Td><span style={{ fontSize: 12, color: C.textMuted }}>{v.markedBy?.replace(/^volunteer:/, "Leader ") ?? "—"}</span></Td>}
                            <Td style={{ paddingRight: 18 }}>
                              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                                {canMark && data.open ? (
                                  <div role="group" aria-label={`Attendance for ${v.name}`} className="att-seg" style={{ display: "inline-flex", padding: 3, gap: 3, borderRadius: 9, background: "#F1F5F9" }}>
                                    {([[true, STATUS.p], [false, STATUS.a]] as const).map(([val, sd]) => {
                                      const on = v.present === val;
                                      return (
                                        <button key={sd.label} className="att-btn" onClick={() => mark(v, val)} disabled={busy === v.id} aria-pressed={on}
                                          style={{ minWidth: 72, height: 30, padding: "0 12px", borderRadius: 7, border: "none", fontSize: 12.5, fontWeight: 700, fontFamily: "inherit", cursor: "pointer",
                                            background: on ? C.surface : "transparent", color: on ? sd.fg : C.textMuted, boxShadow: on ? "0 1px 2px rgba(15,23,42,0.08), 0 2px 6px -2px rgba(15,23,42,0.12)" : "none" }}>
                                          {sd.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px", borderRadius: 99, fontSize: 12, fontWeight: 600, background: st.bg, color: st.fg }}>
                                    <span style={{ width: 6, height: 6, borderRadius: 99, background: st === STATUS.u ? C.textMuted : st.bar }} />{st.label}
                                  </span>
                                )}
                              </div>
                            </Td>
                          </Tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div style={{ padding: "0 18px" }}><Pagination page={page} total={shown.length} perPage={PER_PAGE} onChange={setPage} /></div>
                {!shown.length && <p style={{ fontSize: 13, color: C.textMuted, margin: 0, padding: "28px 18px", textAlign: "center" }}>No volunteers match this search.</p>}
                {canMark && data.open && shown.length > 0 && (
                  <p style={{ fontSize: 12, color: C.textMuted, margin: 0, padding: "10px 18px", borderTop: `1px solid ${C.border}` }}>Click a choice again to clear it. Changes save instantly.</p>
                )}
              </Card>
            )}
          </section>
        </div>
      )}

      {newDay && data && (
        <Modal title="Schedule attendance day" onClose={() => setNewDay(null)}>
          <form onSubmit={e => { e.preventDefault(); schedule("PUT", newDay); }} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <label style={lbl}>
              Date *
              <input type="date" required autoFocus min={data.today} value={newDay.date} onChange={e => setNewDay({ ...newDay, date: e.target.value })} style={{ ...field, height: 40, padding: "0 12px", fontSize: 14 }} />
            </label>
            {newDay.date && data.schedule.some(d => d.date === newDay.date) && (
              <p style={{ fontSize: 12, color: C.orange, margin: "-6px 0 0" }}>Already scheduled. Saving updates its label.</p>
            )}
            <label style={lbl}>
              Label
              <input placeholder="e.g. Day 1 – setup" value={newDay.label} onChange={e => setNewDay({ ...newDay, label: e.target.value })} style={{ ...field, height: 40, padding: "0 12px", fontSize: 14 }} />
            </label>
            <p style={{ fontSize: 12, color: C.textMuted, margin: 0, lineHeight: 1.6 }}>
              On this day, you and each department&apos;s team leader can mark attendance. It stays closed on all other days.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button type="button" variant="ghost" onClick={() => setNewDay(null)}>Cancel</Button>
              <Button type="submit" icon={<CalendarPlus size={14} />} loading={saving} disabled={!newDay.date}>Schedule</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
