"use client";

import { useEffect, useState } from "react";
import { C, Card, Button, Spinner } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { DEFAULT_MOBILISE_TPL, DEFAULT_RELEASE_TPL, DEFAULT_ALERT_TPL } from "@/lib/surveillance";
import { api } from "../shared";

const inputSt: React.CSSProperties = { padding: "9px 11px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13, color: C.text, background: C.surface, outline: "none", fontFamily: "inherit", width: "100%", boxSizing: "border-box" };

export default function SurvSettingsPage() {
  const { toast } = useToast();
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { api<Record<string, string>>("/api/surveillance/settings").then(r => r.ok && setF(r.data)); }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f) return;
    setSaving(true);
    const { surv_alert_wa, surv_tpl_mobilise, surv_tpl_release, surv_tpl_alert } = f;
    const r = await api("/api/surveillance/settings", "PUT", { surv_alert_wa, surv_tpl_mobilise, surv_tpl_release, surv_tpl_alert });
    setSaving(false);
    toast(r.ok ? "Settings saved" : r.data.error ?? "Failed", r.ok ? "success" : "error");
  }
  if (!f) return <Card><div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div></Card>;

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF(x => ({ ...x!, [k]: e.target.value }));
  const tpl = (k: string, label: string, def: string, vars: string) => (
    <label style={{ fontSize: 11, fontWeight: 600, color: C.textSub, display: "flex", flexDirection: "column", gap: 5 }}>
      {label}
      <textarea style={{ ...inputSt, minHeight: 80, resize: "vertical" }} value={f[k]} onChange={set(k)} placeholder={def} />
      <span style={{ fontWeight: 400, color: C.textMuted }}>Blank = the default shown. Placeholders: {vars}</span>
    </label>
  );

  return (
    <form onSubmit={save} style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 680 }}>
      <Card style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <h1 style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0 }}>Surveillance settings</h1>
          <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>Messages go through the WhatsApp bot.</p>
        </div>
        <label style={{ fontSize: 11, fontWeight: 600, color: C.textSub, display: "flex", flexDirection: "column", gap: 5 }}>
          Duty team WhatsApp numbers
          <input style={inputSt} value={f.surv_alert_wa} onChange={set("surv_alert_wa")} placeholder="9876543210, 9123456780" />
          <span style={{ fontWeight: 400, color: C.textMuted }}>Get critical (P1) and busy (P2) zone alarms and field reports. Comma separated.</span>
        </label>
        {tpl("surv_tpl_alert", "Alarm message (duty team)", DEFAULT_ALERT_TPL, "{level} {zone} {pct} {inside} {capacity} {time}")}
        {tpl("surv_tpl_mobilise", "Mobilise message (volunteer)", DEFAULT_MOBILISE_TPL, "{name} {zone} {link} — keep {link}, it is their confirm button")}
        {tpl("surv_tpl_release", "Release message (volunteer)", DEFAULT_RELEASE_TPL, "{name} {zone} {post}")}
        <div><Button type="submit" size="sm" loading={saving}>Save</Button></div>
      </Card>
    </form>
  );
}
