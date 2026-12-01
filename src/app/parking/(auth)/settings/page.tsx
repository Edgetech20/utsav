"use client";

import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { C, Card, PageHeader, Button, Spinner } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { DEFAULT_PASS_TPL, DEFAULT_PREJECT_TPL } from "@/lib/parking";
import { api } from "../shared";

type S = { park_form_slug?: string; park_wa_pass?: string; park_wa_reject?: string; forms?: { slug: string; name: string }[] };
const heading: React.CSSProperties = { fontSize: 11, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.07em" };
const area: React.CSSProperties = { padding: "10px 12px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text, background: C.surface, fontFamily: "inherit", minHeight: 170, resize: "vertical", lineHeight: 1.5 };

export default function ParkingSettingsPage() {
  const { toast } = useToast();
  const [s, setS] = useState<S | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { api<S>("/api/parking/settings").then(r => setS(r.data)); }, []);

  async function save() {
    setSaving(true);
    const r = await api("/api/parking/settings", "PUT", { park_form_slug: s?.park_form_slug ?? "", park_wa_pass: s?.park_wa_pass ?? "", park_wa_reject: s?.park_wa_reject ?? "" });
    setSaving(false);
    toast(r.ok ? "Settings saved" : "Failed to save", r.ok ? "success" : "error");
  }

  if (!s) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 760 }}>
      <PageHeader title="Parking Settings" actions={<Button icon={<Save size={14} />} loading={saving} onClick={save}>Save</Button>} />
      <Card style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <label htmlFor="pk-form" style={heading}>Linked parking registration form</label>
        <select id="pk-form" value={s.park_form_slug ?? ""} onChange={e => setS({ ...s, park_form_slug: e.target.value })}
          style={{ padding: "8px 11px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text, background: C.surface, maxWidth: 420 }}>
          <option value="">— None —</option>
          {s.forms?.map(f => <option key={f.slug} value={f.slug}>{f.name}</option>)}
        </select>
        <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>
          New entries become pending vehicles automatically (in addition to guests from Accommodation). Fields are matched by label:
          name, mobile/phone, vehicle type (2-wheeler / car / bus), vehicle number, and optional category (VIP / staff / guest — anything else is visitor).
          A number that is already registered is linked to the existing vehicle, not duplicated.
        </p>
      </Card>

      <Card style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <label htmlFor="pk-pass" style={heading}>WhatsApp — parking pass</label>
        <textarea id="pk-pass" style={area} value={s.park_wa_pass ?? ""} onChange={e => setS({ ...s, park_wa_pass: e.target.value })} />
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" as const }}>
          <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>Placeholders: {"{name} {vehicle} {lot} {address} {map} {pass}"} — {"{pass}"} is the link to the QR pass.</p>
          <button onClick={() => setS({ ...s, park_wa_pass: DEFAULT_PASS_TPL })} style={{ border: "none", background: "none", color: C.gold, fontSize: 12, cursor: "pointer", padding: 0 }}>Reset to default</button>
        </div>
      </Card>
      <Card style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <label htmlFor="pk-rej" style={heading}>WhatsApp — no parking</label>
        <textarea id="pk-rej" style={{ ...area, minHeight: 110 }} value={s.park_wa_reject ?? ""} onChange={e => setS({ ...s, park_wa_reject: e.target.value })} />
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" as const }}>
          <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>Placeholder: {"{name}"}. Sent only when ticked while rejecting.</p>
          <button onClick={() => setS({ ...s, park_wa_reject: DEFAULT_PREJECT_TPL })} style={{ border: "none", background: "none", color: C.gold, fontSize: 12, cursor: "pointer", padding: 0 }}>Reset to default</button>
        </div>
      </Card>
      <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>
        Guest vehicles also come from the Accommodation form fields labelled “Vehicle type” and “Vehicle number”. Pass links use the BASE_URL address in production.
      </p>
    </div>
  );
}
