"use client";

import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { C, Card, PageHeader, Button, Spinner } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { DEFAULT_ALLOT_TPL, DEFAULT_REJECT_TPL } from "@/lib/accommodation";
import { api } from "../shared";

type S = { acc_form_slug?: string; acc_wa_allot?: string; acc_wa_reject?: string; forms?: { slug: string; name: string }[] };

const heading: React.CSSProperties = { fontSize: 11, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.07em" };
const area: React.CSSProperties = { padding: "10px 12px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text, background: C.surface, fontFamily: "inherit", minHeight: 170, resize: "vertical", lineHeight: 1.5 };

export default function AccSettingsPage() {
  const { toast } = useToast();
  const [s, setS] = useState<S | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { api<S>("/api/accommodation/settings").then(r => setS(r.data)); }, []);

  async function save() {
    setSaving(true);
    const r = await api("/api/accommodation/settings", "PUT", { acc_form_slug: s?.acc_form_slug ?? "", acc_wa_allot: s?.acc_wa_allot ?? "", acc_wa_reject: s?.acc_wa_reject ?? "" });
    setSaving(false);
    toast(r.ok ? "Settings saved" : "Failed to save", r.ok ? "success" : "error");
  }

  if (!s) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 760 }}>
      <PageHeader title="Accommodation Settings" actions={<Button icon={<Save size={14} />} loading={saving} onClick={save}>Save</Button>} />

      <Card style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <label htmlFor="acc-form" style={heading}>Linked registration form</label>
        <select id="acc-form" value={s.acc_form_slug ?? ""} onChange={e => setS({ ...s, acc_form_slug: e.target.value })}
          style={{ padding: "8px 11px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text, background: C.surface, maxWidth: 420 }}>
          <option value="">— None —</option>
          {s.forms?.map(f => <option key={f.slug} value={f.slug}>{f.name}</option>)}
        </select>
        <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>
          New entries become pending requests automatically. Fields are matched by label: name, mobile/phone, coming from, Male, Female, Children, Senior, arrival, departure, elderly/special needs, own vehicle, additional information.
        </p>
      </Card>

      <Card style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <label htmlFor="acc-allot" style={heading}>WhatsApp — room confirmed</label>
        <textarea id="acc-allot" style={area} value={s.acc_wa_allot ?? ""} onChange={e => setS({ ...s, acc_wa_allot: e.target.value })} />
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" as const }}>
          <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>Placeholders: {"{name} {building} {room} {address} {map} {contact}"}</p>
          <button onClick={() => setS({ ...s, acc_wa_allot: DEFAULT_ALLOT_TPL })} style={{ border: "none", background: "none", color: C.gold, fontSize: 12, cursor: "pointer", padding: 0 }}>Reset to default</button>
        </div>
      </Card>

      <Card style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <label htmlFor="acc-reject" style={heading}>WhatsApp — no room available</label>
        <textarea id="acc-reject" style={{ ...area, minHeight: 110 }} value={s.acc_wa_reject ?? ""} onChange={e => setS({ ...s, acc_wa_reject: e.target.value })} />
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" as const }}>
          <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>Placeholder: {"{name}"}. Sent only when you tick it while rejecting.</p>
          <button onClick={() => setS({ ...s, acc_wa_reject: DEFAULT_REJECT_TPL })} style={{ border: "none", background: "none", color: C.gold, fontSize: 12, cursor: "pointer", padding: 0 }}>Reset to default</button>
        </div>
      </Card>

      <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>
        Messages go through the WhatsApp bot queue, which spaces sends out and respects its daily cap and sending hours (Admin → WhatsApp).
      </p>
    </div>
  );
}
