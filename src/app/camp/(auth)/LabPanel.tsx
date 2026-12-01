"use client";

import { useEffect, useState, useCallback } from "react";
import { FlaskConical, Plus, X } from "lucide-react";
import { isAbnormal, type LabOrder, type LabTest } from "@/lib/lab";

const C = {
  surface: "#ffffff", border: "#E8ECF0", text: "#0F172A", textSub: "#64748B", textMuted: "#94A3B8",
  orange: "#B45309", orangeBg: "#FFFBEB", red: "#DC2626", redBg: "#FEF2F2", green: "#047857", primary: "#0F172A",
} as const;

/** A patient's lab tests: results, pending tests and (if allowed) ordering/cancelling. */
export default function LabPanel({ patientId, canOrder, live = false }: { patientId: number; canOrder: boolean; live?: boolean }) {
  const [orders, setOrders] = useState<LabOrder[] | null>(null);
  const [tests,  setTests]  = useState<LabTest[]>([]);
  const [pick,   setPick]   = useState("");
  const [busy,   setBusy]   = useState(false);
  const [error,  setError]  = useState("");

  const load = useCallback(async () => {
    const r = await fetch(`/api/camp/lab?patientId=${patientId}`);
    if (r.ok) setOrders(await r.json());
  }, [patientId]);

  useEffect(() => { setOrders(null); load(); }, [load]);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(load, 15000); // results arrive from the lab while the doctor is looking
    return () => clearInterval(t);
  }, [live, load]);
  useEffect(() => {
    if (canOrder) fetch("/api/camp/lab-tests").then(r => r.ok ? r.json() : []).then(setTests);
  }, [canOrder]);

  async function add() {
    if (!pick) return;
    setBusy(true); setError("");
    const r = await fetch("/api/camp/lab", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientId, testIds: [parseInt(pick)] }),
    });
    const data = await r.json();
    setBusy(false);
    if (!r.ok) { setError(data.error ?? "Failed"); return; }
    setOrders(data); setPick("");
  }

  async function cancel(id: number) {
    setError("");
    const r = await fetch(`/api/camp/lab?id=${id}`, { method: "DELETE" });
    if (!r.ok) { setError((await r.json()).error ?? "Failed"); return; }
    setOrders(o => o?.filter(x => x.id !== id) ?? o);
  }

  const available = tests.filter(t => !orders?.some(o => o.testId === t.id));

  return (
    <div>
      <p style={{ fontSize: 11, fontWeight: 700, color: C.textMuted, margin: "0 0 10px", textTransform: "uppercase", letterSpacing: "0.08em", display: "flex", alignItems: "center", gap: 6 }}>
        <FlaskConical size={12} /> Lab Tests
      </p>

      {orders === null ? (
        <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>Loading…</p>
      ) : orders.length === 0 ? (
        <p style={{ fontSize: 12, color: C.textMuted, fontStyle: "italic", margin: 0 }}>No tests ordered.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {orders.map(o => {
            const bad = isAbnormal(o.result, o.test.normalRange);
            return (
              <div key={o.id} style={{ display: "flex", alignItems: "center", gap: 10, background: bad ? C.redBg : "#F8FAFC", border: `1px solid ${bad ? "#FECACA" : C.border}`, borderRadius: 8, padding: "7px 12px" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 13, fontWeight: 600, color: C.text, margin: 0 }}>{o.test.name}</p>
                  {o.test.normalRange && <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>Normal: {o.test.normalRange}{o.test.unit ? ` ${o.test.unit}` : ""}</p>}
                </div>
                {o.status === "done" ? (
                  <span style={{ fontSize: 13, fontWeight: 700, color: bad ? C.red : C.green, textAlign: "right" }}>
                    {o.result}{o.test.unit && !isNaN(parseFloat(o.result ?? "")) ? ` ${o.test.unit}` : ""}{bad ? " ⚠" : ""}
                  </span>
                ) : (
                  <>
                    <span style={{ fontSize: 11, fontWeight: 700, color: C.orange, background: C.orangeBg, padding: "2px 8px", borderRadius: 20 }}>Pending</span>
                    {canOrder && (
                      <button onClick={() => cancel(o.id)} title="Cancel test" aria-label={`Cancel ${o.test.name}`} style={{ border: "none", background: "none", cursor: "pointer", color: C.textMuted, padding: 2, display: "flex" }}>
                        <X size={13} />
                      </button>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {canOrder && available.length > 0 && (
        <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
          <select
            value={pick} onChange={e => setPick(e.target.value)} aria-label="Add lab test"
            style={{ flex: 1, minWidth: 0, padding: "6px 9px", border: `1px solid ${C.border}`, borderRadius: 7, fontSize: 13, color: C.text, background: C.surface, fontFamily: "inherit" }}
          >
            <option value="">Add a test…</option>
            {available.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <button
            onClick={add} disabled={!pick || busy}
            style={{ display: "flex", alignItems: "center", gap: 5, padding: "6px 12px", borderRadius: 7, border: "none", background: C.primary, color: "#fff", fontSize: 12, fontWeight: 600, cursor: !pick || busy ? "not-allowed" : "pointer", opacity: !pick || busy ? 0.5 : 1 }}
          >
            <Plus size={13} /> Order
          </button>
        </div>
      )}
      {error && <p style={{ fontSize: 12, color: C.red, margin: "6px 0 0" }}>{error}</p>}
    </div>
  );
}
