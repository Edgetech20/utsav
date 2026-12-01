"use client";

import { useEffect, useState } from "react";
import { Download, Printer } from "lucide-react";
import { C, Card, PageHeader, Button, Spinner, Table, Thead, Tbody, Th, Td, Tr } from "@/app/admin/dashboard/ui";
import { STATUSES } from "@/lib/accommodation";
import { api, beds, roomText, STATUS_META, GENDER_LABEL, type AccRequest, type RoomsData } from "../shared";

const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export default function AccReportsPage() {
  const [rooms, setRooms] = useState<RoomsData | null>(null);
  const [reqs,  setReqs]  = useState<AccRequest[] | null>(null);

  useEffect(() => {
    api<RoomsData>("/api/accommodation/rooms").then(r => r.ok && setRooms(r.data));
    api<{ rows: AccRequest[] }>("/api/accommodation/requests").then(r => r.ok && setReqs(r.data.rows));
  }, []);

  if (!rooms || !reqs) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div>;

  const perBuilding = rooms.buildings.map(b => {
    const rs = rooms.rooms.filter(r => r.buildingId === b.id && r.isActive);
    const total = rs.reduce((s, r) => s + r.beds, 0), used = rs.reduce((s, r) => s + r.used, 0);
    const inside = rs.reduce((s, r) => s + r.guests.filter(g => g.status === "checked_in").reduce((a, g) => a + g.beds, 0), 0);
    return { b, rooms: rs.length, total, used, inside };
  });
  const people = (st: string) => reqs.filter(r => r.status === st).reduce((s, r) => s + r.male + r.female + r.children + r.senior, 0);

  function exportCsv() {
    const head = ["Name", "Mobile", "Coming from", "Male", "Female", "Children", "Senior", "Beds", "Arrival", "Departure", "Special needs", "Own vehicle", "Status", "Room(s)", "Notes"];
    const lines = reqs!.map(r => [r.name, r.mobile, r.comingFrom, r.male, r.female, r.children, r.senior, beds(r), r.arrival, r.departure, r.specialNeeds ? "Yes" : "No", r.ownVehicle ? "Yes" : "No", STATUS_META[r.status].label, roomText(r.allotments), r.notes].map(csvCell).join(","));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + [head.map(csvCell).join(","), ...lines].join("\n")], { type: "text/csv" }));
    a.download = `accommodation-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  // Room-wise guest list for the building in-charges
  function printGuestList() {
    const w = window.open("", "_blank", "width=820,height=900");
    if (!w) return;
    const esc = (v: string) => v.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
    const body = rooms!.buildings.map(b => {
      const rs = rooms!.rooms.filter(r => r.buildingId === b.id && r.isActive && r.guests.length);
      if (!rs.length) return "";
      return `<h2>${esc(b.name)}</h2><table><tr><th>Room</th><th>Guest</th><th>Mobile</th><th>Beds</th><th>Status</th></tr>${
        rs.flatMap(r => r.guests.map((g, i) => `<tr><td>${i ? "" : esc(r.name) + ` <small>(${r.used}/${r.beds})</small>`}</td><td>${esc(g.name)}</td><td>${esc(g.mobile)}</td><td>${g.beds}</td><td>${STATUS_META[g.status].label}</td></tr>`)).join("")
      }</table>`;
    }).join("");
    w.document.write(`<!DOCTYPE html><html><head><title>Room-wise guest list</title><style>
      body{font-family:system-ui,sans-serif;color:#0F172A;padding:24px} h2{font-size:16px;margin:20px 0 8px}
      table{width:100%;border-collapse:collapse;font-size:12px} th,td{text-align:left;padding:5px 8px;border-bottom:1px solid #E8ECF0}
      th{font-size:10px;text-transform:uppercase;color:#64748B} small{color:#94A3B8} h2{break-after:avoid} table{break-inside:auto}
    </style></head><body><h1 style="font-size:18px">Room-wise guest list</h1>${body || "<p>No guests yet.</p>"}</body></html>`);
    w.document.close(); w.focus(); w.print(); w.close();
  }

  const totals = perBuilding.reduce((s, x) => ({ rooms: s.rooms + x.rooms, total: s.total + x.total, used: s.used + x.used, inside: s.inside + x.inside }), { rooms: 0, total: 0, used: 0, inside: 0 });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader title="Reports" actions={<>
        <Button variant="ghost" size="sm" icon={<Printer size={13} />} onClick={printGuestList}>Room-wise guest list</Button>
        <Button size="sm" icon={<Download size={13} />} onClick={exportCsv}>Export CSV</Button>
      </>} />

      <Card padding={0}>
        <div style={{ padding: "14px 20px", borderBottom: `1px solid ${C.border}` }}><h2 style={{ fontSize: 13, fontWeight: 700, color: C.text, margin: 0 }}>Occupancy by building</h2></div>
        <Table>
          <Thead><Tr><Th>Building</Th><Th>Rooms</Th><Th>Beds</Th><Th>Taken</Th><Th>Free</Th><Th>Checked in</Th><Th>Occupancy</Th></Tr></Thead>
          <Tbody>
            {[...perBuilding.map(x => ({ key: String(x.b.id), name: x.b.name, ...x })), { key: "total", name: "Total", ...totals }].map(x => {
              const pct = x.total ? Math.round((x.used / x.total) * 100) : 0;
              const bold = x.key === "total" ? 800 : 500;
              return (
                <Tr key={x.key} style={x.key === "total" ? { background: C.bg } : undefined}>
                  <Td><span style={{ fontSize: 13, fontWeight: x.key === "total" ? 800 : 600, color: C.text }}>{x.name}</span></Td>
                  {[x.rooms, x.total, x.used, x.total - x.used, x.inside].map((n, i) => <Td key={i}><span style={{ fontSize: 13, fontWeight: bold, color: C.text, fontVariantNumeric: "tabular-nums" }}>{n}</span></Td>)}
                  <Td>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 120 }}>
                      <div style={{ flex: 1, height: 6, background: C.borderLight, borderRadius: 99, overflow: "hidden" }} aria-hidden>
                        <div style={{ width: `${pct}%`, height: "100%", background: pct >= 100 ? C.red : pct >= 75 ? C.orange : C.green }} />
                      </div>
                      <span style={{ fontSize: 12, color: C.textSub, fontVariantNumeric: "tabular-nums", width: 36, textAlign: "right" }}>{pct}%</span>
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </Tbody>
        </Table>
      </Card>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20 }}>
        <Card padding={0}>
          <div style={{ padding: "14px 20px", borderBottom: `1px solid ${C.border}` }}><h2 style={{ fontSize: 13, fontWeight: 700, color: C.text, margin: 0 }}>Requests by status</h2></div>
          <Table>
            <Thead><Tr><Th>Status</Th><Th>Groups</Th><Th>People</Th></Tr></Thead>
            <Tbody>
              {STATUSES.map(s => (
                <Tr key={s}>
                  <Td><span style={{ fontSize: 13, color: C.text }}>{STATUS_META[s].label}</span></Td>
                  <Td><span style={{ fontSize: 13, fontVariantNumeric: "tabular-nums" }}>{reqs.filter(r => r.status === s).length}</span></Td>
                  <Td><span style={{ fontSize: 13, fontVariantNumeric: "tabular-nums" }}>{people(s)}</span></Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </Card>
        <Card padding={0}>
          <div style={{ padding: "14px 20px", borderBottom: `1px solid ${C.border}` }}><h2 style={{ fontSize: 13, fontWeight: 700, color: C.text, margin: 0 }}>Beds by room kind</h2></div>
          <Table>
            <Thead><Tr><Th>Kind</Th><Th>Beds</Th><Th>Free</Th></Tr></Thead>
            <Tbody>
              {(Object.keys(GENDER_LABEL) as Array<keyof typeof GENDER_LABEL>).map(g => {
                const rs = rooms.rooms.filter(r => r.isActive && r.gender === g);
                const t = rs.reduce((s, r) => s + r.beds, 0), u = rs.reduce((s, r) => s + r.used, 0);
                return (
                  <Tr key={g}>
                    <Td><span style={{ fontSize: 13, color: C.text }}>{GENDER_LABEL[g]}</span></Td>
                    <Td><span style={{ fontSize: 13, fontVariantNumeric: "tabular-nums" }}>{t}</span></Td>
                    <Td><span style={{ fontSize: 13, fontVariantNumeric: "tabular-nums", color: t && t === u ? C.red : C.text }}>{t - u}</span></Td>
                  </Tr>
                );
              })}
            </Tbody>
          </Table>
        </Card>
      </div>
      <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>Pending requests still need {reqs.filter(r => r.status === "pending").reduce((s, r) => s + beds(r), 0)} beds.</p>
    </div>
  );
}
