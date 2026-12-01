"use client";

import { useEffect, useState, useCallback } from "react";
import { Siren, Download, Check, Undo2 } from "lucide-react";
import { C, Card, Button, Spinner, Empty, Table, Thead, Tbody, Th, Td, Tr, useDesktop } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { useCampUser } from "@/app/camp/(auth)/CampNav";
import { ALARM_KINDS, type AlarmKind } from "@/lib/surveillance";
import { survCan } from "../SurvNav";
import { api, PRIORITY, dateTime, downloadCsv } from "../shared";

type Alarm = {
  id: number; kind: string; priority: number; message: string; where: string | null; raisedAt: string; clearedAt: string | null;
  ackBy: string | null; ackAt: string | null; shelvedUntil: string | null; shelveReason: string | null; shelvedBy: string | null;
};

export default function AlarmsPage() {
  const user = useCampUser();
  const canAck = survCan(user, "monitor");
  const desktop = useDesktop();
  const { toast } = useToast();
  const [state, setState] = useState<"open" | "all">("open");
  const [rows, setRows] = useState<Alarm[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());

  const load = useCallback(async () => {
    const r = await api<Alarm[]>(`/api/surveillance/alarms?state=${state}`);
    if (r.ok) setRows(r.data);
  }, [state]);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);

  async function act(action: "ack" | "unshelve", ids = [...picked]) {
    const r = await api<{ updated: number }>("/api/surveillance/alarms", "PATCH", { action, ids });
    if (!r.ok) { toast(r.data.error ?? "Failed", "error"); return; }
    toast(`${r.data.updated} updated`, "success"); setPicked(new Set()); load();
  }

  const kindLabel = (k: string) => ALARM_KINDS[k as AlarmKind]?.label ?? k;
  const shelved = (a: Alarm) => !!a.shelvedUntil && new Date(a.shelvedUntil) > new Date();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Card style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" as const }}>
        <div style={{ flex: 1, minWidth: 180 }}>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0 }}>Alarm journal</h1>
          <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>Every alarm raised, who acknowledged or shelved it, and when it cleared</p>
        </div>
        {(["open", "all"] as const).map(s => (
          <button key={s} onClick={() => setState(s)} aria-pressed={state === s} style={{ padding: "6px 12px", borderRadius: 20, fontSize: 12, cursor: "pointer", border: `1px solid ${state === s ? C.goldBorder : C.border}`, background: state === s ? C.goldBg : C.surface, color: state === s ? C.gold : C.textSub, fontWeight: state === s ? 700 : 500 }}>
            {s === "open" ? "Open" : "All (last 1000)"}
          </button>
        ))}
        <Button size="sm" variant="ghost" icon={<Download size={13} />} disabled={!rows?.length} onClick={() => downloadCsv("alarm-journal", (rows ?? []).map(a => ({
          raised: dateTime(a.raisedAt), priority: `P${a.priority}`, kind: kindLabel(a.kind), where: a.where ?? "", message: a.message,
          acked: dateTime(a.ackAt), ackedBy: a.ackBy ?? "", cleared: dateTime(a.clearedAt), shelvedBy: a.shelvedBy ?? "", shelveReason: a.shelveReason ?? "",
        })))}>CSV</Button>
      </Card>

      {canAck && picked.size > 0 && (
        <Card style={{ display: "flex", gap: 8, alignItems: "center", padding: "10px 14px", background: C.goldBg, borderColor: C.goldBorder }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{picked.size} selected</span>
          <Button size="sm" icon={<Check size={13} />} onClick={() => act("ack")}>Acknowledge</Button>
          <Button size="sm" variant="ghost" icon={<Undo2 size={13} />} onClick={() => act("unshelve")}>Unshelve</Button>
        </Card>
      )}

      {rows === null ? <Card><div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div></Card>
        : rows.length === 0 ? <Card><Empty icon={<Siren size={32} />} title={state === "open" ? "No open alarms" : "No alarms yet"} /></Card>
        : (
          <Card padding={0}>
            <Table>
              <Thead><Tr>
                {canAck && <Th style={{ width: 36 }}></Th>}
                <Th>Alarm</Th>{desktop && <Th>Raised</Th>}<Th>State</Th>
              </Tr></Thead>
              <Tbody>
                {rows.map(a => {
                  const p = PRIORITY[a.priority] ?? PRIORITY[4];
                  return (
                    <Tr key={a.id}>
                      {canAck && <Td><input type="checkbox" aria-label={`Select alarm ${a.id}`} checked={picked.has(a.id)} onChange={() => setPicked(s => { const n = new Set(s); if (n.has(a.id)) n.delete(a.id); else n.add(a.id); return n; })} /></Td>}
                      <Td>
                        <span style={{ fontSize: 12, fontWeight: 800, color: p.color }}>{p.shape} {p.label} · {kindLabel(a.kind)}</span>
                        <p style={{ fontSize: 13, color: C.text, margin: "2px 0 0" }}>{a.message}</p>
                        {!desktop && <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>{dateTime(a.raisedAt)}</p>}
                      </Td>
                      {desktop && <Td><span style={{ fontSize: 12, color: C.textSub }}>{dateTime(a.raisedAt)}</span></Td>}
                      <Td>
                        <p style={{ fontSize: 12, margin: 0, color: a.ackAt ? C.textSub : C.red, fontWeight: a.ackAt ? 400 : 700 }}>{a.ackAt ? `Acked ${dateTime(a.ackAt)} · ${a.ackBy}` : "Not acknowledged"}</p>
                        <p style={{ fontSize: 11, margin: 0, color: C.textMuted }}>{a.clearedAt ? `Cleared ${dateTime(a.clearedAt)}` : "Still active"}</p>
                        {shelved(a) && <p style={{ fontSize: 11, margin: 0, color: C.orange }}>Shelved until {dateTime(a.shelvedUntil)} by {a.shelvedBy}: {a.shelveReason}</p>}
                      </Td>
                    </Tr>
                  );
                })}
              </Tbody>
            </Table>
          </Card>
        )}
    </div>
  );
}
