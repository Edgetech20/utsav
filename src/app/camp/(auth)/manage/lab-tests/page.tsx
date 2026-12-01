"use client";

import { useEffect, useState, useCallback } from "react";
import { Plus, X, Pencil, FlaskConical } from "lucide-react";
import { C, Button, Card, Spinner, PageHeader, Table, Thead, Tbody, Th, Td, Tr, Empty } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import type { LabTest } from "@/lib/lab";

type Test = LabTest & { doneTotal: number };
const EMPTY_FORM = { name: "", unit: "", normalRange: "" };

function TestModal({ test, onClose, onSaved }: { test?: Test; onClose: () => void; onSaved: (t: Test) => void }) {
  const isEdit = !!test;
  const [form,   setForm]   = useState(isEdit ? { name: test.name, unit: test.unit ?? "", normalRange: test.normalRange ?? "" } : { ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const [error,  setError]  = useState("");

  function set(k: keyof typeof EMPTY_FORM, v: string) { setForm(f => ({ ...f, [k]: v })); setError(""); }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const r = await fetch("/api/camp/lab-tests", {
      method: isEdit ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(isEdit ? { id: test.id, ...form } : form),
    });
    const data = await r.json();
    setSaving(false);
    if (!r.ok) { setError(data.error ?? "Failed"); return; }
    onSaved({ ...data, doneTotal: test?.doneTotal ?? 0 });
  }

  const inputSt: React.CSSProperties = {
    padding: "9px 12px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text,
    background: C.surface, outline: "none", fontFamily: "inherit", width: "100%", boxSizing: "border-box",
  };
  const lbl = (t: string, htmlFor: string) => (
    <label htmlFor={htmlFor} style={{ fontSize: 11, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.06em", display: "block", marginBottom: 5 }}>{t}</label>
  );

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <div style={{ background: C.surface, borderRadius: 16, width: "100%", maxWidth: 420, boxShadow: "0 24px 64px rgba(0,0,0,0.18)" }} onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: `1px solid ${C.border}` }}>
          <p style={{ fontWeight: 700, fontSize: 14, color: C.text, margin: 0 }}>{isEdit ? "Edit Lab Test" : "Add Lab Test"}</p>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", cursor: "pointer", color: C.textMuted, display: "flex", padding: 4 }}><X size={17} /></button>
        </div>
        <form onSubmit={submit} style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
          {error && <div style={{ background: "#FFF5F5", border: "1px solid #FECACA", borderRadius: 8, padding: "10px 14px", fontSize: 13, color: "#EF4444" }}>{error}</div>}
          <div>
            {lbl("Test Name *", "lt-name")}
            <input id="lt-name" style={inputSt} value={form.name} onChange={e => set("name", e.target.value)} placeholder="e.g. Blood Sugar (Random)" required autoFocus />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>
              {lbl("Unit", "lt-unit")}
              <input id="lt-unit" style={inputSt} value={form.unit} onChange={e => set("unit", e.target.value)} placeholder="mg/dL" />
            </div>
            <div>
              {lbl("Normal Range", "lt-range")}
              <input id="lt-range" style={inputSt} value={form.normalRange} onChange={e => set("normalRange", e.target.value)} placeholder="70-140" />
            </div>
          </div>
          <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>
            Write the range as <b>70-140</b>, <b>&lt;200</b> or <b>&gt;12</b> and numeric results outside it are flagged red. Leave both blank for text results like ECG.
          </p>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", paddingTop: 4 }}>
            <Button variant="ghost" size="sm" onClick={onClose} type="button">Cancel</Button>
            <Button size="sm" loading={saving} type="submit">{isEdit ? "Save Changes" : "Add Test"}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function LabTestsPage() {
  const { toast } = useToast();
  const [tests,    setTests]    = useState<Test[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [addOpen,  setAddOpen]  = useState(false);
  const [editTest, setEditTest] = useState<Test | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetch("/api/camp/lab-tests?all=1");
    if (r.ok) setTests(await r.json());
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  function handleSaved(t: Test) {
    setTests(prev => prev.some(x => x.id === t.id) ? prev.map(x => x.id === t.id ? t : x) : [...prev, t]);
    setAddOpen(false); setEditTest(null);
    toast("Saved", "success");
  }

  async function toggle(t: Test) {
    const r = await fetch("/api/camp/lab-tests", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: t.id, isActive: !t.isActive }),
    });
    if (!r.ok) { toast("Failed to update", "error"); return; }
    setTests(prev => prev.map(x => x.id === t.id ? { ...x, isActive: !t.isActive } : x));
  }

  const active = tests.filter(t => t.isActive).length;

  return (
    <>
      <PageHeader
        title="Lab Tests"
        sub={`${active} active · ${tests.length - active} off`}
        actions={<Button size="sm" icon={<Plus size={14} />} onClick={() => setAddOpen(true)}>Add Test</Button>}
      />

      {loading ? (
        <Card><div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={24} /></div></Card>
      ) : tests.length === 0 ? (
        <Card><Empty icon={<FlaskConical size={32} color={C.textMuted} />} title="No lab tests yet" sub="Add tests like Blood Sugar, BP or ECG" /></Card>
      ) : (
        <Card padding={0}>
          <Table>
            <Thead>
              <Tr><Th>Test</Th><Th>Unit</Th><Th>Normal Range</Th><Th>Done</Th><Th>Active</Th><Th></Th></Tr>
            </Thead>
            <Tbody>
              {tests.map(t => (
                <Tr key={t.id} style={{ opacity: t.isActive ? 1 : 0.55 }}>
                  <Td><span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{t.name}</span></Td>
                  <Td><span style={{ fontSize: 12, color: C.textSub }}>{t.unit ?? "—"}</span></Td>
                  <Td><span style={{ fontSize: 12, color: C.textSub }}>{t.normalRange ?? "—"}</span></Td>
                  <Td><span style={{ fontSize: 13, color: C.textSub, fontVariantNumeric: "tabular-nums" }}>{t.doneTotal}</span></Td>
                  <Td>
                    <input type="checkbox" checked={t.isActive} onChange={() => toggle(t)} aria-label={`${t.name} active`} style={{ cursor: "pointer", width: 16, height: 16 }} />
                  </Td>
                  <Td>
                    <button onClick={() => setEditTest(t)} title="Edit" aria-label={`Edit ${t.name}`} style={{ border: "none", background: "none", cursor: "pointer", color: C.textMuted, padding: 6, borderRadius: 6, display: "flex" }}>
                      <Pencil size={13} />
                    </button>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </Card>
      )}

      {(addOpen || editTest) && (
        <TestModal test={editTest ?? undefined} onClose={() => { setAddOpen(false); setEditTest(null); }} onSaved={handleSaved} />
      )}
    </>
  );
}
