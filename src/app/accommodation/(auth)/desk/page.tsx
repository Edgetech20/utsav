"use client";

import { useEffect, useState, useCallback } from "react";
import { LogIn, LogOut, Undo2, ConciergeBell, Printer } from "lucide-react";
import { C, Card, Button, Search, Spinner, Empty } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";
import { api, groupText, roomText, printSlips, StatusBadge, tokenText, type AccRequest } from "../shared";

type Tab = "expected" | "in" | "out";
/** Now, as a datetime-local value in the browser's time zone. */
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fmt = (s: string | null) => s ? new Date(s).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

const TAB_STATUS: Record<Tab, string[]> = { expected: ["allotted", "proposed"], in: ["checked_in"], out: ["checked_out"] };

export default function DeskPage() {
  const { toast } = useToast();
  const [tab,  setTab]  = useState<Tab>("expected");
  const [q,    setQ]    = useState("");
  const [all,  setAll]  = useState<AccRequest[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [eventTitle, setEventTitle] = useState("");
  const [ask, setAsk] = useState<{ r: AccRequest; action: "checkin" | "checkout"; at: string } | null>(null);

  const load = useCallback(async () => {
    const p = new URLSearchParams(q ? { q } : {});
    const r = await api<{ rows: AccRequest[] }>(`/api/accommodation/requests?${p}`);
    if (r.ok) setAll(r.data.rows);
  }, [q]);
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);
  useEffect(() => { api<Record<string, string>>("/api/accommodation/settings").then(r => setEventTitle(r.data.event_title ?? "")); }, []);

  async function act(r: AccRequest, action: "checkin" | "checkout" | "undo_checkin", at?: string) {
    setBusy(r.id);
    // datetime-local is browser-local time; send it as an absolute instant so the server's time zone doesn't matter
    const res = await api("/api/accommodation/requests", "PATCH", { action, id: r.id, ...(at && { at: new Date(at).toISOString() }) });
    setBusy(null);
    if (!res.ok) { toast(res.data.error ?? "Failed", "error"); return; }
    toast(action === "checkin" ? `${r.name} checked in` : action === "checkout" ? `${r.name} checked out` : "Undone", "success");
    load();
  }

  const rows = (all ?? []).filter(r => TAB_STATUS[tab].includes(r.status));
  const count = (t: Tab) => (all ?? []).filter(r => TAB_STATUS[t].includes(r.status)).length;
  const tabBtn = (t: Tab, label: string) => (
    <button key={t} onClick={() => setTab(t)} aria-pressed={tab === t} style={{
      flex: 1, padding: "10px 12px", borderRadius: 10, fontSize: 13, cursor: "pointer",
      border: `1px solid ${tab === t ? C.goldBorder : C.border}`, background: tab === t ? C.goldBg : C.surface,
      color: tab === t ? C.text : C.textSub, fontWeight: tab === t ? 700 : 500,
    }}>{label} <span style={{ fontVariantNumeric: "tabular-nums", color: C.textMuted }}>{count(t)}</span></button>
  );

  return (
    <div style={{ maxWidth: 760, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ width: 36, height: 36, borderRadius: 10, background: C.goldBg, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <ConciergeBell size={18} color={C.gold} />
        </div>
        <div>
          <h1 style={{ fontSize: 18, fontWeight: 700, color: C.text, margin: 0 }}>Check-in Desk</h1>
          <p style={{ fontSize: 12, color: C.textSub, margin: 0 }}>Search the guest, then check in or out</p>
        </div>
      </div>

      <Search value={q} onChange={e => setQ(e.target.value)} placeholder="Token, name, mobile or place…" width="100%" autoFocus style={{ padding: "12px 14px 12px 34px", fontSize: 15 }} />
      <div style={{ display: "flex", gap: 8 }}>{tabBtn("expected", "Not arrived")}{tabBtn("in", "Checked in")}{tabBtn("out", "Checked out")}</div>

      {all === null ? (
        <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div>
      ) : rows.length === 0 ? (
        <Card><Empty icon={<ConciergeBell size={32} />} title={q ? "No guest matches" : "Nobody here"} sub={q && tab === "expected" ? "Check the other tabs, or the guest may not have a room yet" : undefined} /></Card>
      ) : rows.map(r => (
        <Card key={r.id} style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" as const, padding: 16 }}>
          <div style={{ flex: "1 1 220px", minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" as const }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: C.gold, background: C.goldBg, border: `1px solid ${C.goldBorder}`, borderRadius: 6, padding: "1px 7px", fontVariantNumeric: "tabular-nums" }}>{tokenText(r.id)}</span>
              <span style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{r.name}</span>
              <StatusBadge s={r.status} />
            </div>
            <p style={{ fontSize: 12, color: C.textSub, margin: "3px 0 0" }}>{r.mobile}{r.comingFrom ? ` · ${r.comingFrom}` : ""} · {groupText(r)}</p>
            <p style={{ fontSize: 14, fontWeight: 800, color: C.text, margin: "6px 0 0" }}>{roomText(r.allotments) || "No room yet"}</p>
            {(r.checkedInAt || r.checkedOutAt) && (
              <p style={{ fontSize: 11, color: C.textMuted, margin: "2px 0 0" }}>
                {r.checkedInAt && `In ${fmt(r.checkedInAt)}`}{r.checkedInAt && r.checkedOutAt && " · "}{r.checkedOutAt && `Out ${fmt(r.checkedOutAt)}`}
              </p>
            )}
            {r.status === "proposed" && <p style={{ fontSize: 11, color: C.orange, margin: "2px 0 0" }}>Room not confirmed yet — check-in confirms it</p>}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <Button size="sm" variant="ghost" icon={<Printer size={13} />} onClick={() => printSlips([r], eventTitle)} aria-label={`Print slip for ${r.name}`}>Slip</Button>
            {tab === "expected" && <Button size="lg" icon={<LogIn size={16} />} loading={busy === r.id} onClick={() => setAsk({ r, action: "checkin", at: nowLocal() })}>Check in</Button>}
            {tab === "in" && (
              <>
                <Button size="sm" variant="ghost" icon={<Undo2 size={13} />} disabled={busy === r.id} onClick={() => act(r, "undo_checkin")}>Undo</Button>
                <Button size="lg" variant="secondary" icon={<LogOut size={16} />} loading={busy === r.id} onClick={() => setAsk({ r, action: "checkout", at: nowLocal() })}>Check out</Button>
              </>
            )}
            {tab === "out" && <Button size="sm" variant="ghost" icon={<Undo2 size={13} />} loading={busy === r.id} onClick={() => act(r, "undo_checkin")}>Undo check-out</Button>}
          </div>
        </Card>
      ))}

      {ask && (
        <div style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={() => setAsk(null)}>
          <form role="dialog" aria-label={ask.action === "checkin" ? "Check in" : "Check out"} onClick={e => e.stopPropagation()}
            onSubmit={async e => { e.preventDefault(); const a = ask; setAsk(null); await act(a.r, a.action, a.at); }}
            style={{ background: C.surface, borderRadius: 16, width: "100%", maxWidth: 380, padding: 20, display: "flex", flexDirection: "column", gap: 14, boxShadow: "0 24px 64px rgba(0,0,0,0.18)" }}>
            <div>
              <p style={{ fontWeight: 700, fontSize: 15, color: C.text, margin: 0 }}>{ask.action === "checkin" ? "Check in" : "Check out"} {ask.r.name}</p>
              <p style={{ fontSize: 12, color: C.textMuted, margin: "2px 0 0" }}>{roomText(ask.r.allotments)}</p>
            </div>
            <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 11, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.06em" }}>
              {ask.action === "checkin" ? "Arrived at" : "Left at"}
              <input type="datetime-local" required value={ask.at} onChange={e => setAsk({ ...ask, at: e.target.value })} autoFocus
                style={{ padding: "10px 12px", border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 15, color: C.text, background: C.surface, fontFamily: "inherit" }} />
            </label>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Button variant="ghost" size="sm" type="button" onClick={() => setAsk(null)}>Cancel</Button>
              <Button size="sm" type="submit" icon={ask.action === "checkin" ? <LogIn size={14} /> : <LogOut size={14} />}>{ask.action === "checkin" ? "Check in" : "Check out"}</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
