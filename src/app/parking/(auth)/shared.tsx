"use client";
// Types + small helpers shared by the parking pages.

import QRCode from "qrcode";
import { Badge } from "@/app/admin/dashboard/ui";
import { VTYPE_LABEL, CATEGORY_LABEL, type VType, type Category, type PStatus } from "@/lib/parking";

export type Counts = Record<VType, number>;
export type Lot = {
  id: number; name: string; address: string | null; mapUrl: string | null; contactName: string | null; contactPhone: string | null;
  cap2w: number; capCar: number; capBus: number; reservedFor: Category | null; nearBuildingId: number | null;
  nearBuilding: { name: string } | null; tracking: boolean; isActive: boolean; order: number;
  held: Counts; inside: Counts;
};
export type LotsData = { lots: Lot[]; buildings: Array<{ id: number; name: string }> };
export type Vehicle = {
  id: number; number: string | null; type: VType; ownerName: string; mobile: string | null; category: Category;
  accRequestId: number | null; volunteerId: number | null; lotId: number | null; status: PStatus; noFit: boolean;
  passCode: string; notifiedAt: string | null; notes: string | null; createdAt: string;
  lot: Lot | null;
  accRequest: { id: number; status: string; allotments: Array<{ room: { name: string; building: { name: string } } }> } | null;
};

export const STATUS_META: Record<PStatus, { label: string; variant: "orange" | "blue" | "green" | "gray" | "red" | "purple" }> = {
  pending:  { label: "Pending",  variant: "orange" },
  proposed: { label: "Proposed", variant: "blue" },
  allotted: { label: "Allotted", variant: "purple" },
  in:       { label: "In",       variant: "green" },
  out:      { label: "Out",      variant: "gray" },
  rejected: { label: "Rejected", variant: "red" },
};
export const StatusBadge = ({ s }: { s: PStatus }) => <Badge variant={STATUS_META[s].variant} dot>{STATUS_META[s].label}</Badge>;
export const CATEGORY_VARIANT: Record<Category, "gold" | "blue" | "purple" | "gray"> = { vip: "gold", staff: "blue", guest: "purple", visitor: "gray" };
export const CategoryBadge = ({ c }: { c: Category }) => <Badge variant={CATEGORY_VARIANT[c]}>{CATEGORY_LABEL[c]}</Badge>;

export const capOf = (l: Pick<Lot, "cap2w" | "capCar" | "capBus">, t: VType) => (t === "2w" ? l.cap2w : t === "bus" ? l.capBus : l.capCar);
export const typeLabel = (t: VType) => VTYPE_LABEL[t];

const esc = (v: string) => v.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Dashboard stickers with QR — 2 per row on A4. */
export async function printStickers(vs: Vehicle[], eventTitle: string) {
  const w = window.open("", "_blank", "width=760,height=900");
  if (!w) return;
  const qrs = await Promise.all(vs.map(v => QRCode.toDataURL(v.passCode, { margin: 1, width: 300 })));
  const card = (v: Vehicle, i: number) => `<div class="s">
    <div class="ev">${esc(eventTitle)} · PARKING</div>
    <div class="row"><img src="${qrs[i]}"/><div>
      <div class="num">${esc(v.number ?? "—")}</div>
      <div class="m">${esc(VTYPE_LABEL[v.type])} · ${esc(CATEGORY_LABEL[v.category])}</div>
      <div class="lot">${esc(v.lot?.name ?? "")}</div>
      <div class="code">${v.passCode}</div>
    </div></div></div>`;
  w.document.write(`<!DOCTYPE html><html><head><title>Parking stickers</title><style>
    *{box-sizing:border-box;margin:0;padding:0} body{font-family:system-ui,sans-serif;color:#0F172A;padding:10mm}
    .g{display:grid;grid-template-columns:1fr 1fr;gap:6mm} .s{border:2px solid #0F172A;border-radius:10px;padding:12px;break-inside:avoid}
    .ev{font-size:10px;font-weight:800;letter-spacing:.1em;color:#64748B;margin-bottom:8px} .row{display:flex;gap:12px;align-items:center}
    img{width:110px;height:110px} .num{font-size:22px;font-weight:900;letter-spacing:1px} .m{font-size:12px;color:#475569;margin-top:2px}
    .lot{font-size:16px;font-weight:800;margin-top:8px} .code{font-family:ui-monospace,monospace;font-size:11px;color:#94A3B8;margin-top:4px;letter-spacing:2px}
  </style></head><body><div class="g">${vs.map(card).join("")}</div></body></html>`);
  w.document.close();
  // images are data URLs, but give layout a tick before printing
  setTimeout(() => { w.focus(); w.print(); w.close(); }, 300);
}

export async function api<T = unknown>(url: string, method = "GET", body?: unknown): Promise<{ ok: boolean; status: number; data: T & { error?: string; code?: string } }> {
  // network drop (offline, page reloading) → a normal failed result instead of an unhandled rejection
  const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  if (!r) return { ok: false, status: 0, data: { error: "Network error — check the connection and try again" } as never };
  const data = await r.json().catch(() => ({ error: `Server error (${r.status})` }));
  return { ok: r.ok, status: r.status, data };
}
