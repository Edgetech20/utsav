"use client";

import { useEffect, useState } from "react";
import { Save, KeyRound } from "lucide-react";
import { C, Card, PageHeader, Button, Spinner } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { CARD_SIZES } from "../card";
import { useCampUser } from "@/app/camp/(auth)/CampNav";

type AppAdmin = { email: string; name: string | null; code: string | null; pinSet: boolean; me: boolean };
type S = { vol_form_slug?: string; vol_card_size?: string; forms?: { slug: string; name: string }[]; appAdmins?: AppAdmin[] };

export default function VolunteerSettingsPage() {
  const { toast } = useToast();
  const [s, setS] = useState<S | null>(null);
  const [saving, setSaving] = useState(false);
  const isSuper = useCampUser().role === "super";
  const [shown, setShown] = useState<{ email: string; pin: string } | null>(null); // a new PIN, visible until the page is left

  useEffect(() => { fetch("/api/volunteer/settings").then(r => r.json()).then(setS); }, []);

  async function save() {
    setSaving(true);
    const res = await fetch("/api/volunteer/settings", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        vol_form_slug: s?.vol_form_slug ?? "", vol_card_size: s?.vol_card_size ?? "54x86",
      }),
    });
    setSaving(false);
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? "Failed to save", "error"); return; }
    toast("Settings saved", "success");
  }

  async function appPin(a: AppAdmin, action: "generate" | "off") {
    if (action === "off" && !confirm(`Turn off ${a.code}'s app login? They'll be signed out of the app.`)) return;
    if (action === "generate" && a.pinSet && !confirm(`Make a new PIN for ${a.code}? The old one stops working and they're signed out of the app.`)) return;
    const res = await fetch("/api/volunteer/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ appPin: { email: a.email, action } }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { toast(j.error ?? "Failed", "error"); return; }
    setS(x => x && { ...x, appAdmins: x.appAdmins?.map(y => y.email === a.email ? { ...y, pinSet: !!j.pin } : y) });
    setShown(j.pin ? { email: a.email, pin: j.pin } : null);
    toast(j.pin ? "New PIN made. Share it with them now." : "App login turned off", "success");
  }

  if (!s) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader title="Volunteer Settings" sub="ID card designs are set per department in Departments" actions={<Button icon={<Save size={14} />} loading={saving} onClick={save}>Save</Button>} />
      <Card style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={{ fontSize: 11, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.07em" }}>Linked registration form</span>
        <select value={s.vol_form_slug ?? ""} onChange={e => setS({ ...s, vol_form_slug: e.target.value })}
          style={{ padding: "8px 11px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text, background: C.surface, maxWidth: 420 }}>
          <option value="">— None —</option>
          {s.forms?.map(f => <option key={f.slug} value={f.slug}>{f.name}</option>)}
        </select>
        <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>
          Entries from this form appear under Volunteers → Import. Fields are matched by label: name, mobile/phone/whatsapp, address/village, department/team.
        </p>
      </Card>
      <Card style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={{ fontSize: 11, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.07em" }}>ID card print size</span>
        {Object.entries(CARD_SIZES).map(([k, z]) => (
          <label key={k} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: C.text, cursor: "pointer" }}>
            <input type="radio" name="card_size" checked={(s.vol_card_size || "54x86") === k} onChange={() => setS({ ...s, vol_card_size: k })} />
            {z.label}
          </label>
        ))}
        <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>
          Standard badge holders fit 54 × 86 mm only. Text and dragged field positions scale with the size.
        </p>
      </Card>
      {isSuper && (
        <Card style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.07em" }}>Super admin app logins</span>
          <p style={{ fontSize: 12.5, color: C.textSub, margin: 0, lineHeight: 1.55 }}>
            Every super admin gets an app ID automatically. They sign in at <strong>/app</strong> with that ID and a PIN made here,
            and see every team, take attendance, post gates and have full walkie-talkie access. It gives no admin-panel powers.
          </p>
          <div style={{ display: "flex", flexDirection: "column", border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden" }}>
            {s.appAdmins?.map((a, i) => (
              <div key={a.email} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", flexWrap: "wrap", borderTop: i ? `1px solid ${C.border}` : "none" }}>
                <span style={{ fontFamily: "monospace", fontWeight: 700, fontSize: 13, color: C.text, minWidth: 72 }}>{a.code ?? "—"}</span>
                <span style={{ flex: 1, minWidth: 160, fontSize: 13, color: C.text }}>
                  {a.name || a.email}{a.me && <span style={{ color: C.textMuted }}> (you)</span>}
                  <span style={{ display: "block", fontSize: 11.5, color: a.pinSet ? "#15803d" : C.textMuted }}>{a.pinSet ? "PIN set" : "No PIN: app login off"}</span>
                </span>
                {shown?.email === a.email && (
                  <span title="Shown once. Share it now." style={{ fontFamily: "monospace", fontSize: 18, fontWeight: 700, letterSpacing: "0.25em", padding: "4px 10px", borderRadius: 8, background: "#fef9c3", color: "#713f12" }}>{shown.pin}</span>
                )}
                <Button size="sm" variant="secondary" icon={<KeyRound size={13} />} disabled={!a.code} onClick={() => appPin(a, "generate")}>{a.pinSet ? "New PIN" : "Generate PIN"}</Button>
                {a.pinSet && <Button size="sm" variant="ghost" onClick={() => appPin(a, "off")}>Turn off</Button>}
              </div>
            ))}
          </div>
          <p style={{ fontSize: 12, color: C.textMuted, margin: 0 }}>A new PIN is shown once, here. Only a scrambled copy is stored, so a lost PIN can only be replaced, not looked up.</p>
        </Card>
      )}
    </div>
  );
}
