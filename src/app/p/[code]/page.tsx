// Public parking pass — the link sent on WhatsApp. No login: the 8-character code is the key.
import QRCode from "qrcode";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { VTYPE_LABEL, type VType } from "@/lib/parking";

export const dynamic = "force-dynamic";
export const metadata = { title: "Parking pass", robots: { index: false } };

const STATUS: Record<string, [string, string]> = {
  pending:  ["Waiting for a lot", "#B45309"],
  proposed: ["Being arranged", "#B45309"],
  allotted: ["Valid", "#047857"],
  in:       ["Parked", "#047857"],
  out:      ["Exited — valid for re-entry", "#475569"],
  rejected: ["Not valid", "#B91C1C"],
};

export default async function PassPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const v = await db.parkVehicle.findUnique({ where: { passCode: code.toUpperCase() }, include: { lot: true } });
  if (!v) notFound();
  const title = (await db.setting.findUnique({ where: { key: "event_title" } }))?.value ?? "";
  const qr = await QRCode.toDataURL(v.passCode, { margin: 1, width: 560, errorCorrectionLevel: "M" });
  const [label, color] = STATUS[v.status] ?? ["—", "#475569"];

  return (
    <main style={{ minHeight: "100vh", background: "#F5F7FA", display: "flex", justifyContent: "center", padding: "24px 16px", fontFamily: "system-ui, -apple-system, sans-serif", color: "#0F172A" }}>
      <div style={{ width: "100%", maxWidth: 380, background: "#fff", borderRadius: 18, border: "1px solid #E8ECF0", boxShadow: "0 8px 30px rgba(15,23,42,0.08)", overflow: "hidden" }}>
        <div style={{ background: "linear-gradient(135deg,#1a1a2e,#16213e)", padding: "16px 20px", color: "#fff" }}>
          <p style={{ fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: "#C9A96E", margin: 0, fontWeight: 700 }}>{title} · Parking pass</p>
          <p style={{ fontSize: 26, fontWeight: 900, margin: "6px 0 0", letterSpacing: 1 }}>{v.number ?? "Number pending"}</p>
          <p style={{ fontSize: 13, opacity: 0.8, margin: "2px 0 0" }}>{VTYPE_LABEL[v.type as VType]} · {v.ownerName}</p>
        </div>
        <div style={{ padding: 20, display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt={`QR code for pass ${v.passCode}`} width={260} height={260} style={{ imageRendering: "pixelated" }} />
          <p style={{ fontSize: 13, fontFamily: "ui-monospace, monospace", letterSpacing: 3, color: "#64748B", margin: 0 }}>{v.passCode}</p>
          <p style={{ fontSize: 13, fontWeight: 700, color, margin: 0 }}>● {label}</p>
          <div style={{ width: "100%", borderTop: "1px dashed #E8ECF0", paddingTop: 14 }}>
            <p style={{ fontSize: 11, fontWeight: 700, color: "#94A3B8", textTransform: "uppercase", letterSpacing: "0.08em", margin: 0 }}>Parking lot</p>
            <p style={{ fontSize: 20, fontWeight: 800, margin: "4px 0 0" }}>{v.lot?.name ?? "To be assigned"}</p>
            {v.lot?.address && <p style={{ fontSize: 13, color: "#475569", margin: "4px 0 0" }}>{v.lot.address}</p>}
            {v.lot?.mapUrl && (
              <a href={v.lot.mapUrl} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", marginTop: 12, padding: "10px 16px", borderRadius: 10, background: "#0F172A", color: "#fff", fontSize: 14, fontWeight: 600, textDecoration: "none" }}>
                Open in Maps
              </a>
            )}
          </div>
          <p style={{ fontSize: 12, color: "#94A3B8", margin: 0, textAlign: "center" }}>Show this screen at the parking gate. Keep it for re-entry.</p>
        </div>
      </div>
    </main>
  );
}
