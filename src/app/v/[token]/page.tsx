"use client";
// Volunteer's one-tap page from the mobilise WhatsApp. No login: the link's token is the key.

import { useEffect, useState, use } from "react";

type D = { name: string; zone: string; status: "sent" | "on_way" | "reached" | "released"; error?: string };

const big: React.CSSProperties = { width: "100%", padding: "18px 16px", fontSize: 18, fontWeight: 800, borderRadius: 14, border: "none", cursor: "pointer", fontFamily: "inherit" };

export default function VolunteerTaskPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [d, setD] = useState<D | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState("");
  const [sentReport, setSentReport] = useState(false);

  const load = () => fetch(`/api/surveillance/v/${token}`).then(r => r.json()).then(x => (x.error ? setErr(x.error) : setD(x))).catch(() => setErr("No connection — try again"));
  useEffect(() => { load(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  async function post(body: object) {
    setBusy(true);
    const r = await fetch(`/api/surveillance/v/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(x => x.json()).catch(() => ({ error: "No connection — try again" }));
    setBusy(false);
    if (r.error) { setErr(r.error); return false; }
    setErr(""); await load(); return true;
  }

  return (
    <main style={{ minHeight: "100vh", background: "#F5F7FA", display: "flex", justifyContent: "center", padding: 16, fontFamily: "system-ui, sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 420, display: "flex", flexDirection: "column", gap: 14 }}>
        {!d && !err && <p style={{ textAlign: "center", color: "#64748B", marginTop: 60 }}>Loading…</p>}
        {err && <p role="alert" style={{ background: "#FEF2F2", color: "#B91C1C", border: "1px solid #FECACA", borderRadius: 12, padding: 14, margin: 0, fontWeight: 600 }}>{err}</p>}
        {d && (
          <>
            <div style={{ background: "#fff", borderRadius: 16, padding: 20, border: "1px solid #E2E8F0" }}>
              <p style={{ margin: 0, color: "#64748B", fontSize: 14 }}>Namaskar {d.name.split(" ")[0]} 🙏</p>
              <p style={{ margin: "6px 0 0", fontSize: 14, color: "#334155" }}>{d.status === "released" ? "You were needed at" : "Please go to"}</p>
              <p style={{ margin: "2px 0 0", fontSize: 30, fontWeight: 900, color: "#0F172A" }}>{d.zone}</p>
              <p style={{ margin: "10px 0 0", fontSize: 14, fontWeight: 700, color: d.status === "reached" ? "#047857" : d.status === "released" ? "#64748B" : "#B45309" }}>
                {{ sent: "Waiting for you to confirm", on_way: "You are on the way", reached: "You have reached — thank you!", released: "Released — return to your post" }[d.status]}
              </p>
            </div>
            {d.status === "sent" && <button disabled={busy} onClick={() => post({ action: "on_way" })} style={{ ...big, background: "#C9A96E", color: "#1a1a2e" }}>🚶 On my way</button>}
            {(d.status === "sent" || d.status === "on_way") && <button disabled={busy} onClick={() => post({ action: "reached" })} style={{ ...big, background: "#059669", color: "#fff" }}>✅ I have reached</button>}
            {d.status !== "released" && (
              <form onSubmit={async e => { e.preventDefault(); if (await post({ action: "report", message: report })) { setReport(""); setSentReport(true); } }}
                style={{ background: "#fff", borderRadius: 16, padding: 16, border: "1px solid #E2E8F0", display: "flex", flexDirection: "column", gap: 10 }}>
                <label htmlFor="rep" style={{ fontSize: 14, fontWeight: 700, color: "#0F172A" }}>Report a problem here</label>
                <textarea id="rep" value={report} onChange={e => { setReport(e.target.value); setSentReport(false); }} required maxLength={500} placeholder="e.g. Crowd pushing at the barrier, need 4 more people"
                  style={{ minHeight: 80, padding: 12, fontSize: 16, borderRadius: 10, border: "1px solid #CBD5E1", fontFamily: "inherit", resize: "vertical" }} />
                <button type="submit" disabled={busy || !report.trim()} style={{ ...big, padding: 14, fontSize: 16, background: "#DC2626", color: "#fff", opacity: busy || !report.trim() ? 0.5 : 1 }}>⚠️ Send to control room</button>
                {sentReport && <p role="status" style={{ margin: 0, color: "#047857", fontWeight: 600, fontSize: 14 }}>Sent — the control room has been alerted.</p>}
              </form>
            )}
          </>
        )}
      </div>
    </main>
  );
}
