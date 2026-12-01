"use client";

import { useEffect, useState, useCallback } from "react";
import { FlaskConical, RefreshCw, Check } from "lucide-react";
import { C, Card, Spinner, Search, Empty, Badge } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { isAbnormal, type LabOrder } from "@/lib/lab";
import { useCampUser } from "../CampNav";

type Row = LabOrder & { patient: { id: number; token: string; name: string; age: number; gender: string; status: string; department: { name: string } } };

function ResultInput({ order, canEdit, onSaved }: { order: Row; canEdit: boolean; onSaved: (r: Row) => void }) {
  const [val,    setVal]    = useState(order.result ?? "");
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();
  const dirty = val.trim() !== (order.result ?? "");
  const bad   = isAbnormal(val, order.test.normalRange);

  async function save() {
    if (!dirty || saving) return;
    setSaving(true);
    const r = await fetch("/api/camp/lab", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: order.id, result: val }),
    });
    const data = await r.json();
    setSaving(false);
    if (!r.ok) { toast(data.error ?? "Failed to save", "error"); return; }
    onSaved({ ...order, ...data, patient: order.patient });
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" as const }}>
      <div style={{ flex: "1 1 160px", minWidth: 0 }}>
        <p style={{ fontSize: 13, fontWeight: 600, color: C.text, margin: 0 }}>{order.test.name}</p>
        {(order.test.normalRange || order.test.unit) && (
          <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>
            {order.test.normalRange ? `Normal ${order.test.normalRange}` : ""}{order.test.unit ? ` ${order.test.unit}` : ""}
          </p>
        )}
      </div>
      <div style={{ display: "flex", gap: 6, flex: "1 1 220px" }}>
        <input
          value={val} disabled={!canEdit}
          onChange={e => setVal(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") save(); }}
          placeholder={order.test.unit ? `Result (${order.test.unit})` : "Result / findings"}
          aria-label={`${order.test.name} result for ${order.patient.token}`}
          style={{
            flex: 1, minWidth: 0, padding: "7px 10px", borderRadius: 7, fontSize: 13, fontFamily: "inherit", outline: "none",
            border: `1px solid ${bad ? "#FCA5A5" : C.border}`, color: bad ? "#DC2626" : C.text, fontWeight: bad ? 700 : 400,
            background: bad ? "#FEF2F2" : C.surface,
          }}
        />
        {canEdit && (
          <button
            onClick={save} disabled={!dirty || saving}
            style={{ display: "flex", alignItems: "center", gap: 5, padding: "7px 12px", borderRadius: 7, border: "none", background: C.primary, color: "#fff", fontSize: 12, fontWeight: 600, cursor: dirty ? "pointer" : "default", opacity: dirty ? 1 : 0.35 }}
          >
            {saving ? <Spinner size={12} /> : <Check size={13} />} Save
          </button>
        )}
      </div>
    </div>
  );
}

export default function LabPage() {
  const user     = useCampUser();
  const canEdit  = user.role === "super" || user.permissions.some(p => p.resource === "camp" && p.action === "lab");
  const [tab,     setTab]     = useState<"pending" | "done">("pending");
  const [rows,    setRows]    = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [q,       setQ]       = useState("");

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const r = await fetch(`/api/camp/lab?status=${tab}`);
    if (r.ok) setRows(await r.json());
    setLoading(false);
  }, [tab]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => load(true), 10000);
    return () => clearInterval(t);
  }, [load]);

  function onSaved(r: Row) {
    // Pending tab: a saved result leaves the queue. Done tab: update in place (cleared result → back to pending).
    setRows(prev => tab === "pending"
      ? prev.filter(x => x.id !== r.id || r.status === "pending")
      : prev.map(x => x.id === r.id ? r : x).filter(x => x.status === "done"));
  }

  const ql = q.trim().toLowerCase();
  const filtered = ql
    ? rows.filter(r => r.patient.token.toLowerCase().includes(ql) || r.patient.name.toLowerCase().includes(ql) || r.test.name.toLowerCase().includes(ql))
    : rows;

  // Group by patient, keeping queue order
  const groups: Array<{ patient: Row["patient"]; orders: Row[] }> = [];
  for (const r of filtered) {
    const g = groups.find(x => x.patient.id === r.patient.id);
    if (g) g.orders.push(r); else groups.push({ patient: r.patient, orders: [r] });
  }

  const tabBtn = (key: "pending" | "done", label: string) => (
    <button
      onClick={() => setTab(key)}
      style={{
        padding: "6px 14px", borderRadius: 20, fontSize: 12, cursor: "pointer",
        border: `1px solid ${tab === key ? "rgba(201,169,110,0.30)" : C.border}`,
        background: tab === key ? "rgba(201,169,110,0.10)" : C.surface,
        color: tab === key ? "#C9A96E" : C.textSub, fontWeight: tab === key ? 700 : 500,
      }}
    >
      {label}
    </button>
  );

  return (
    <>
      <Card style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" as const }}>
          <div style={{ flexShrink: 0 }}>
            <p style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0, lineHeight: 1.2 }}>Lab</p>
            <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>
              {tab === "pending" ? `${rows.length} test${rows.length === 1 ? "" : "s"} pending` : `${rows.length} recent results`}
            </p>
          </div>
          <div style={{ display: "flex", gap: 6 }}>{tabBtn("pending", "Pending")}{tabBtn("done", "Completed")}</div>
          <div style={{ flex: 1, minWidth: 180 }}>
            <Search value={q} onChange={e => setQ(e.target.value)} placeholder="Search token, name, test…" />
          </div>
          <button
            onClick={() => load()}
            style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 14px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.surface, fontSize: 12, fontWeight: 600, color: C.textSub, cursor: "pointer", flexShrink: 0 }}
          >
            <RefreshCw size={13} style={{ animation: loading ? "spin 1s linear infinite" : "none" }} /> Refresh
          </button>
        </div>
      </Card>

      {loading ? (
        <Card><div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={24} /></div></Card>
      ) : groups.length === 0 ? (
        <Card>
          <Empty
            icon={<FlaskConical size={32} color={C.textMuted} />}
            title={q ? "No tests match" : tab === "pending" ? "No pending tests" : "No results yet"}
            sub={q ? "Adjust your search" : tab === "pending" ? "Tests ordered at registration or by doctors appear here" : undefined}
          />
        </Card>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {groups.map(g => (
            <Card key={g.patient.id} padding={0}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", borderBottom: `1px solid ${C.border}`, flexWrap: "wrap" as const }}>
                <span style={{ fontSize: 18, fontWeight: 900, color: "#C9A96E", letterSpacing: 1, fontVariantNumeric: "tabular-nums" }}>{g.patient.token}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 14, fontWeight: 700, color: C.text, margin: 0 }}>{g.patient.name}</p>
                  <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>Age {g.patient.age} · {g.patient.gender} · {g.patient.department.name}</p>
                </div>
                {g.patient.status === "completed" && <Badge variant="green" dot>Discharged</Badge>}
              </div>
              <div style={{ padding: "10px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
                {g.orders.map(o => <ResultInput key={o.id} order={o} canEdit={canEdit} onSaved={onSaved} />)}
              </div>
            </Card>
          ))}
        </div>
      )}
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </>
  );
}
