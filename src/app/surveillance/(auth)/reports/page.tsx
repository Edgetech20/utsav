"use client";

import { useEffect, useState, useCallback } from "react";
import { Download, BarChart2 } from "lucide-react";
import { C, Card, Button, Spinner, Empty, Table, Thead, Tbody, Th, Td, Tr, StatCard } from "@/app/admin/dashboard/ui";
import { ALARM_KINDS, type AlarmKind } from "@/lib/surveillance";
import { api, fmtN, time, dateTime, downloadCsv } from "../shared";

type Report = {
  totals: { in: number; out: number; peakHour: { hour: string; in: number; out: number } | null };
  footfall: Array<{ hour: string; in: number; out: number }>;
  gates: Array<{ camera: string; in: number; out: number }>;
  peaks: Array<{ zone: string; capacity: number; peak: number | null; at: string | null; pct: number | null }>;
  alarms: Array<{ id: number; kind: string; priority: number; message: string; where: string | null; raisedAt: string; ackAt: string | null; ackBy: string | null; clearedAt: string | null; ackMins: number | null }>;
  deployments: Array<{ id: number; volunteer: string; code: string; zone: string; status: string; sentAt: string; sentBy: string; reachedAt: string | null; replyMins: number | null; reachMins: number | null }>;
  fieldReports: Array<{ at: string; volunteer: string; zone: string; message: string }>;
};

/** datetime-local value for a Date, in the browser's time zone */
const local = (d: Date) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const inputSt: React.CSSProperties = { padding: "8px 10px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, background: C.surface, color: C.text, fontFamily: "inherit" };

function Section({ title, onCsv, children }: { title: string; onCsv?: () => void; children: React.ReactNode }) {
  return (
    <Card padding={0}>
      <div style={{ display: "flex", alignItems: "center", padding: "12px 16px", borderBottom: `1px solid ${C.border}` }}>
        <p style={{ flex: 1, margin: 0, fontSize: 13, fontWeight: 700, color: C.text }}>{title}</p>
        {onCsv && <Button size="sm" variant="ghost" icon={<Download size={13} />} onClick={onCsv}>CSV</Button>}
      </div>
      {children}
    </Card>
  );
}

export default function ReportsPage() {
  const [from, setFrom] = useState(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return local(d); });
  const [to, setTo] = useState(() => local(new Date()));
  const [rep, setRep] = useState<Report | null>(null);

  const load = useCallback(async () => {
    setRep(null);
    const p = new URLSearchParams({ from: new Date(from).toISOString(), to: new Date(to).toISOString() });
    const r = await api<Report>(`/api/surveillance/reports?${p}`);
    if (r.ok) setRep(r.data);
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  const maxIn = Math.max(1, ...(rep?.footfall ?? []).map(h => Math.max(h.in, h.out)));
  const reach = median((rep?.deployments ?? []).flatMap(d => (d.reachMins == null ? [] : [d.reachMins])));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Card style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" as const }}>
        <div style={{ flex: 1, minWidth: 160 }}>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0 }}>Reports</h1>
          <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>Footfall, peaks, alarms and volunteer response</p>
        </div>
        <label style={{ fontSize: 11, color: C.textSub, display: "flex", flexDirection: "column", gap: 4 }}>From<input type="datetime-local" value={from} onChange={e => setFrom(e.target.value)} style={inputSt} /></label>
        <label style={{ fontSize: 11, color: C.textSub, display: "flex", flexDirection: "column", gap: 4 }}>To<input type="datetime-local" value={to} onChange={e => setTo(e.target.value)} style={inputSt} /></label>
      </Card>

      {!rep ? <Card><div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div></Card> : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
            <StatCard label="Entries" value={fmtN(rep.totals.in)} icon={<BarChart2 size={16} />} accent={C.gold} accentBg={C.goldBg} />
            <StatCard label="Exits" value={fmtN(rep.totals.out)} icon={<BarChart2 size={16} />} accent={C.gold} accentBg={C.goldBg} />
            <StatCard label="Peak hour" value={rep.totals.peakHour ? time(rep.totals.peakHour.hour) : "—"} sub={rep.totals.peakHour ? `${fmtN(rep.totals.peakHour.in)} in` : undefined} icon={<BarChart2 size={16} />} accent={C.gold} accentBg={C.goldBg} />
            <StatCard label="Alarms" value={fmtN(rep.alarms.length)} sub={`${rep.alarms.filter(a => a.priority === 1).length} critical`} icon={<BarChart2 size={16} />} accent={C.gold} accentBg={C.goldBg} />
            <StatCard label="Deployments" value={fmtN(rep.deployments.length)} sub={reach != null ? `median ${reach} min to reach` : undefined} icon={<BarChart2 size={16} />} accent={C.gold} accentBg={C.goldBg} />
          </div>

          <Section title="Footfall per hour (all gates)" onCsv={rep.footfall.length ? () => downloadCsv("footfall", rep.footfall.map(h => ({ hour: dateTime(h.hour), in: h.in, out: h.out }))) : undefined}>
            {rep.footfall.length === 0 ? <Empty icon={<BarChart2 size={28} />} title="No gate counts in this period" /> : (
              <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 6 }}>
                {rep.footfall.map(h => (
                  <div key={h.hour} style={{ display: "grid", gridTemplateColumns: "56px 1fr 90px", gap: 10, alignItems: "center", fontSize: 12 }}>
                    <span style={{ color: C.textSub, fontVariantNumeric: "tabular-nums" }}>{time(h.hour)}</span>
                    <span style={{ display: "flex", flexDirection: "column", gap: 2 }} aria-hidden>
                      <span style={{ height: 8, width: `${(h.in / maxIn) * 100}%`, background: C.gold, borderRadius: 3 }} />
                      <span style={{ height: 8, width: `${(h.out / maxIn) * 100}%`, background: "#94A3B8", borderRadius: 3 }} />
                    </span>
                    <span style={{ color: C.text, fontVariantNumeric: "tabular-nums", textAlign: "right" }}>{fmtN(h.in)} in · {fmtN(h.out)} out</span>
                  </div>
                ))}
              </div>
            )}
          </Section>

          {rep.gates.length > 0 && (
            <Section title="By gate camera" onCsv={() => downloadCsv("gates", rep.gates)}>
              <Table><Thead><Tr><Th>Camera</Th><Th>In</Th><Th>Out</Th></Tr></Thead>
                <Tbody>{rep.gates.map(g => <Tr key={g.camera}><Td>{g.camera}</Td><Td>{fmtN(g.in)}</Td><Td>{fmtN(g.out)}</Td></Tr>)}</Tbody></Table>
            </Section>
          )}

          <Section title="Peak occupancy per zone" onCsv={rep.peaks.length ? () => downloadCsv("zone-peaks", rep.peaks.map(p => ({ ...p, at: dateTime(p.at) }))) : undefined}>
            {rep.peaks.length === 0 ? <Empty icon={<BarChart2 size={28} />} title="No zone counts in this period" /> : (
              <Table><Thead><Tr><Th>Zone</Th><Th>Peak</Th><Th>At</Th></Tr></Thead>
                <Tbody>{rep.peaks.map(p => (
                  <Tr key={p.zone}><Td>{p.zone}</Td>
                    <Td><b style={{ color: p.pct != null && p.pct >= 85 ? C.red : C.text }}>{fmtN(p.peak)}</b> <span style={{ color: C.textMuted, fontSize: 12 }}>/ {fmtN(p.capacity)}{p.pct != null ? ` · ${p.pct}%` : ""}</span></Td>
                    <Td>{dateTime(p.at)}</Td></Tr>
                ))}</Tbody></Table>
            )}
          </Section>

          <Section title="Volunteer deployments" onCsv={rep.deployments.length ? () => downloadCsv("deployments", rep.deployments.map(d => ({ volunteer: d.volunteer, id: d.code, zone: d.zone, sent: dateTime(d.sentAt), by: d.sentBy, status: d.status, replyMins: d.replyMins ?? "", reachMins: d.reachMins ?? "" }))) : undefined}>
            {rep.deployments.length === 0 ? <Empty icon={<BarChart2 size={28} />} title="No deployments in this period" /> : (
              <Table><Thead><Tr><Th>Volunteer</Th><Th>Zone</Th><Th>Sent</Th><Th>Reached in</Th></Tr></Thead>
                <Tbody>{rep.deployments.map(d => (
                  <Tr key={d.id}><Td>{d.volunteer} <span style={{ color: C.textMuted, fontSize: 11 }}>{d.code}</span></Td><Td>{d.zone}</Td>
                    <Td><span style={{ fontSize: 12 }}>{dateTime(d.sentAt)}</span><p style={{ margin: 0, fontSize: 11, color: C.textMuted }}>by {d.sentBy}</p></Td>
                    <Td>{d.reachMins != null ? `${d.reachMins} min` : <span style={{ color: C.orange }}>{d.status === "released" ? "released" : "not yet"}</span>}</Td></Tr>
                ))}</Tbody></Table>
            )}
          </Section>

          <Section title="Alarms" onCsv={rep.alarms.length ? () => downloadCsv("alarms", rep.alarms.map(a => ({ raised: dateTime(a.raisedAt), priority: `P${a.priority}`, kind: ALARM_KINDS[a.kind as AlarmKind]?.label ?? a.kind, where: a.where ?? "", message: a.message, ackedBy: a.ackBy ?? "", ackMins: a.ackMins ?? "", cleared: dateTime(a.clearedAt) }))) : undefined}>
            {rep.alarms.length === 0 ? <Empty icon={<BarChart2 size={28} />} title="No alarms in this period" /> : (
              <Table><Thead><Tr><Th>Raised</Th><Th>Alarm</Th><Th>Acked in</Th></Tr></Thead>
                <Tbody>{rep.alarms.map(a => (
                  <Tr key={a.id}><Td><span style={{ fontSize: 12 }}>{dateTime(a.raisedAt)}</span></Td><Td><span style={{ fontSize: 12, fontWeight: 700 }}>P{a.priority}</span> {a.message}</Td>
                    <Td>{a.ackMins != null ? `${a.ackMins} min · ${a.ackBy}` : <span style={{ color: C.red }}>never</span>}</Td></Tr>
                ))}</Tbody></Table>
            )}
          </Section>

          {rep.fieldReports.length > 0 && (
            <Section title="Field reports from volunteers" onCsv={() => downloadCsv("field-reports", rep.fieldReports.map(r => ({ ...r, at: dateTime(r.at) })))}>
              <Table><Thead><Tr><Th>When</Th><Th>From</Th><Th>Report</Th></Tr></Thead>
                <Tbody>{rep.fieldReports.map((r, i) => <Tr key={i}><Td><span style={{ fontSize: 12 }}>{dateTime(r.at)}</span></Td><Td>{r.volunteer} · {r.zone}</Td><Td>{r.message}</Td></Tr>)}</Tbody></Table>
            </Section>
          )}
        </>
      )}
    </div>
  );
}
