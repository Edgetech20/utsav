"use client";

// WhatsApp messages one module queued (accommodation / parking), shown inside that module.

import { useEffect, useState, useCallback, Fragment } from "react";
import { MessageCircle, RotateCcw, ChevronDown, ChevronRight } from "lucide-react";
import { C, Card, Button, Badge, Search, Spinner, Empty, Table, Thead, Tbody, Th, Td, Tr, useDesktop } from "@/app/admin/dashboard/ui";
import { useToast } from "@/app/admin/dashboard/toast";

type Row = { id: number; whatsapp: string; recipientName: string; message: string; status: "pending" | "sent" | "failed"; error: string | null; createdAt: string; sentAt: string | null };
const STATUS: Record<Row["status"], { label: string; v: "orange" | "green" | "red" }> = {
  pending: { label: "Waiting", v: "orange" },
  sent:    { label: "Sent",    v: "green" },
  failed:  { label: "Failed",  v: "red" },
};
const fmt = (s: string | null) => s ? new Date(s).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

export default function WaLog({ source, canRetry }: { source: "accommodation" | "parking" | "surveillance"; canRetry: boolean }) {
  const { toast } = useToast();
  const desktop = useDesktop();
  const [status, setStatus] = useState<"" | Row["status"]>("");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const p = new URLSearchParams({ source, ...(status && { status }), ...(q && { q }) });
    const r = await fetch(`/api/wa-queue?${p}`).then(x => x.json()).catch(() => null);
    if (r?.rows) { setRows(r.rows); setCounts(r.counts); }
  }, [source, status, q]);
  // refresh while open: the bot sends every ~10s
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  async function retry(ids: number[]) {
    setBusy(true);
    const r = await fetch("/api/wa-queue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, ids }) })
      .then(x => x.json()).catch(() => ({ error: "Network error" }));
    setBusy(false);
    if (r.error) { toast(r.error, "error"); return; }
    toast(`${r.updated} message${r.updated === 1 ? "" : "s"} queued again`, "success");
    load();
  }

  const all = Object.values(counts).reduce((s, n) => s + n, 0);
  const failedIds = (rows ?? []).filter(r => r.status === "failed").map(r => r.id);
  const tab = (k: "" | Row["status"], label: string, n: number) => (
    <button key={k || "all"} onClick={() => setStatus(k)} aria-pressed={status === k} style={{
      padding: "6px 12px", borderRadius: 20, fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" as const,
      border: `1px solid ${status === k ? C.goldBorder : C.border}`, background: status === k ? C.goldBg : C.surface,
      color: status === k ? C.gold : C.textSub, fontWeight: status === k ? 700 : 500,
    }}>{label} <span style={{ fontVariantNumeric: "tabular-nums", opacity: 0.8 }}>{n}</span></button>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Card style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" as const }}>
          <div style={{ flexShrink: 0 }}>
            <h1 style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0, lineHeight: 1.2 }}>WhatsApp log</h1>
            <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>Messages this module sent through the bot</p>
          </div>
          <div style={{ flex: 1, minWidth: 180 }}><Search value={q} onChange={e => setQ(e.target.value)} placeholder="Search name or number…" width="100%" /></div>
          {canRetry && failedIds.length > 0 && (
            <Button size="sm" variant="ghost" icon={<RotateCcw size={13} />} loading={busy} onClick={() => retry(failedIds)}>Retry failed ({failedIds.length})</Button>
          )}
        </div>
        <div style={{ display: "flex", gap: 6, overflowX: "auto" as const }}>
          {tab("", "All", all)}{tab("pending", "Waiting", counts.pending ?? 0)}{tab("sent", "Sent", counts.sent ?? 0)}{tab("failed", "Failed", counts.failed ?? 0)}
        </div>
      </Card>

      {rows === null ? (
        <Card><div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner size={22} /></div></Card>
      ) : rows.length === 0 ? (
        <Card><Empty icon={<MessageCircle size={32} />} title={q || status ? "No messages match" : "No WhatsApp messages yet"} /></Card>
      ) : (
        <Card padding={0}>
          <Table>
            <Thead><Tr><Th style={{ width: 28 }}></Th><Th>Recipient</Th>{desktop && <Th>Queued</Th>}<Th>Sent</Th><Th>Status</Th>{canRetry && <Th></Th>}</Tr></Thead>
            <Tbody>
              {rows.map(r => (
                <Fragment key={r.id}>
                  <Tr onClick={() => setOpen(open === r.id ? null : r.id)} style={{ cursor: "pointer" }}>
                    <Td>{open === r.id ? <ChevronDown size={14} color={C.textMuted} /> : <ChevronRight size={14} color={C.textMuted} />}</Td>
                    <Td>
                      <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{r.recipientName || "—"}</span>
                      <p style={{ fontSize: 11, color: C.textMuted, margin: 0 }}>{r.whatsapp}</p>
                    </Td>
                    {desktop && <Td><span style={{ fontSize: 12, color: C.textSub }}>{fmt(r.createdAt)}</span></Td>}
                    <Td><span style={{ fontSize: 12, color: C.textSub }}>{fmt(r.sentAt)}</span></Td>
                    <Td>
                      <Badge variant={STATUS[r.status]?.v ?? "gray"}>{STATUS[r.status]?.label ?? r.status}</Badge>
                      {r.error && <p style={{ fontSize: 11, color: C.red, margin: "3px 0 0", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={r.error}>{r.error}</p>}
                    </Td>
                    {canRetry && (
                      <Td>{r.status === "failed" && (
                        <button onClick={e => { e.stopPropagation(); retry([r.id]); }} disabled={busy} title="Retry" aria-label={`Retry message to ${r.recipientName}`}
                          style={{ border: "none", background: "none", cursor: "pointer", color: C.textMuted, padding: 6, borderRadius: 6, display: "flex" }}><RotateCcw size={14} /></button>
                      )}</Td>
                    )}
                  </Tr>
                  {open === r.id && (
                    <Tr><Td colSpan={canRetry ? (desktop ? 6 : 5) : (desktop ? 5 : 4)} style={{ background: C.bg }}>
                      <pre style={{ margin: 0, fontFamily: "inherit", fontSize: 12, color: C.text, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{r.message}</pre>
                    </Td></Tr>
                  )}
                </Fragment>
              ))}
            </Tbody>
          </Table>
        </Card>
      )}
    </div>
  );
}
